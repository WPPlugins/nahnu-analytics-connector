<?php
/**
 * WooCommerce orders as "Purchase" events with their total.
 *
 * Two ways, so every order is counted once:
 *
 * 1. From this server, when the order is paid (or placed, for pay-later methods). This works with
 *    the classic and the block checkout, when the payment confirms later (PayPal, bank transfer),
 *    and when the buyer's browser blocks the tracker. The event is sent the way forwarded visits
 *    go, with the buyer's address and browser from the order, so it joins their visit. Needs a
 *    connection code with the first-party details (every code since connector 0.12).
 * 2. From the buyer's browser on the order-received page, when 1 could not run (an older code, or
 *    no address on the order). Detected from the order-received endpoint, which both checkouts use.
 *
 * While a consent tool on the site asks visitors first (and "Count visitors before they choose" is
 * off), only 2 is used: the consent tool decides whether the tracking script runs in the buyer's
 * browser, and this server sends nothing about them.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Commerce {

	private const SENT = '_nahnu_analytics_sent';

	public function boot(): void {
		// Paid: gateways that confirm at once or later (Stripe, PayPal…) call payment_complete.
		add_action( 'woocommerce_payment_complete', array( $this, 'record' ), 20 );
		// Placed with a pay-later method (bank transfer, cheque, cash on delivery), or moved on by hand.
		add_action( 'woocommerce_order_status_on-hold', array( $this, 'record' ), 20 );
		add_action( 'woocommerce_order_status_processing', array( $this, 'record' ), 20 );
		add_action( 'woocommerce_order_status_completed', array( $this, 'record' ), 20 );
	}

	/** Which WooCommerce order the current page confirms (both checkouts use /order-received/<id>/?key=…), or 0. */
	public static function received_order_id(): int {
		global $wp;
		if ( ! function_exists( 'wc_get_order' ) || empty( $wp->query_vars['order-received'] ) ) {
			return 0;
		}
		$id    = (int) $wp->query_vars['order-received'];
		$key   = isset( $_GET['key'] ) ? sanitize_text_field( wp_unslash( (string) $_GET['key'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- WooCommerce's own order key.
		$order = $id > 0 ? wc_get_order( $id ) : null;
		return $order && '' !== $key && hash_equals( (string) $order->get_order_key(), $key ) ? $id : 0;
	}

	/**
	 * The "Purchase" event for an order: its total and currency as revenue, and a few properties.
	 *
	 * @return array{c: string, m: array{a: float, c: string}, p: array<string, string>}
	 */
	public static function event( WC_Order $order ): array {
		$props = array(
			'items'   => (string) $order->get_item_count(),
			'payment' => substr( (string) $order->get_payment_method_title(), 0, 60 ),
		);
		if ( $order->get_coupon_codes() ) {
			$props['coupon'] = substr( implode( ', ', $order->get_coupon_codes() ), 0, 60 );
		}
		$paid  = strtoupper( (string) $order->get_currency() );
		$total = (float) $order->get_total();
		$store = self::in_store_currency( $order );
		if ( null !== $store ) {
			// Paid in another currency through a multi-currency plugin: counted in the store's own
			// currency at the rate the order was made at, with what the buyer paid kept alongside.
			$props['paid_currency'] = $paid;
			$props['paid_amount']   = number_format( $total, 2, '.', '' );
		}
		$event = array(
			'c' => 'Purchase',
			'm' => null !== $store ? $store : array( 'a' => round( $total, 2 ), 'c' => $paid ),
			'p' => $props,
		);
		/**
		 * Filters the Purchase event for an order: c (name), m (revenue: a amount, c currency), p (properties).
		 *
		 * @param array    $event The event.
		 * @param WC_Order $order The order.
		 */
		return (array) apply_filters( 'nahnu_analytics_connector_purchase', $event, $order );
	}

	/**
	 * An order paid in another currency than the store's, converted to the store's currency with
	 * the exchange rate its multi-currency plugin saved on the order at checkout (so later rate
	 * changes do not change past sales). null when the order is in the store's currency, or no
	 * saved rate is known (then it is sent as paid, and the main plugin estimates it).
	 *
	 * Known: WC Currency Switch (_wccs_order_*), CURCY / WooCommerce Multi Currency by VillaTheme
	 * (wmc_order_info), FOX / WOOCS (_woocs_order_*), Aelia Currency Switcher (_order_total_base_currency).
	 *
	 * @return array{a: float, c: string}|null
	 */
	public static function in_store_currency( WC_Order $order ): ?array {
		$paid  = strtoupper( (string) $order->get_currency() );
		$total = (float) $order->get_total();
		$base  = '';
		$a     = null;

		// WC Currency Switch: 1 base = rate × order currency.
		$rate = (float) $order->get_meta( '_wccs_order_rate' );
		if ( $rate > 0 ) {
			$base = strtoupper( (string) $order->get_meta( '_wccs_order_base' ) );
			$a    = $total / $rate;
		}

		// CURCY: every currency's rate against the main one (marked is_main) at checkout.
		$info = $order->get_meta( 'wmc_order_info' );
		if ( null === $a && is_array( $info ) ) {
			foreach ( $info as $code => $row ) {
				if ( is_array( $row ) && ! empty( $row['is_main'] ) ) {
					$base = strtoupper( (string) $code );
					$main = (float) ( $row['rate'] ?? 1 );
					$cur  = (float) ( $info[ $paid ]['rate'] ?? ( $info[ strtolower( $paid ) ]['rate'] ?? 0 ) );
					if ( $cur > 0 ) {
						$a = $total * ( $main > 0 ? $main : 1 ) / $cur;
					}
					break;
				}
			}
		}

		// FOX (WOOCS): 1 base = rate × order currency.
		$rate = (float) $order->get_meta( '_woocs_order_rate' );
		if ( null === $a && $rate > 0 ) {
			$base = strtoupper( (string) $order->get_meta( '_woocs_order_base_currency' ) );
			$a    = $total / $rate;
		}

		// Aelia: the total in the base currency is saved on the order.
		$saved = $order->get_meta( '_order_total_base_currency' );
		if ( null === $a && is_numeric( $saved ) ) {
			$base = strtoupper( (string) get_option( 'woocommerce_currency', '' ) );
			$a    = (float) $saved;
		}

		$out = ( null !== $a && preg_match( '/^[A-Z]{3}$/', $base ) && $base !== $paid && is_finite( $a ) && $a >= 0 )
			? array( 'a' => round( $a, 2 ), 'c' => $base )
			: null;
		/**
		 * Filters an order's revenue in the store's currency (another multi-currency plugin can
		 * answer here): array( 'a' => amount, 'c' => 'USD' ), or null to send the order as paid.
		 *
		 * @param array|null $out   The converted revenue, or null.
		 * @param WC_Order   $order The order.
		 */
		$out = apply_filters( 'nahnu_analytics_connector_store_currency', $out, $order );
		return is_array( $out ) && isset( $out['a'], $out['c'] ) ? array( 'a' => round( (float) $out['a'], 2 ), 'c' => strtoupper( (string) $out['c'] ) ) : null;
	}

	/** Orders not to count: failed or cancelled, and test orders by excluded roles. */
	private static function countable( WC_Order $order ): bool {
		if ( $order->has_status( array( 'failed', 'cancelled', 'refunded', 'draft', 'checkout-draft' ) ) ) {
			return false;
		}
		$user = $order->get_user();
		if ( $user && array_intersect( (array) $user->roles, Nahnu_Analytics_Connector::settings()['exclude'] ) ) {
			return false;
		}
		return true;
	}

	/** Records an order from this server, once. */
	public function record( $order_id ): void {
		$s = Nahnu_Analytics_Connector::settings();
		if ( ! $s['woo'] || ! Nahnu_Analytics_Connector::connected() || ! Nahnu_Analytics_Connector_Proxy::possible() || ! function_exists( 'wc_get_order' ) ) {
			return;
		}
		if ( ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return; // Consent is asked first: the order-received page records it, in the buyer's browser.
		}
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof WC_Order || $order->get_meta( self::SENT ) || ! self::countable( $order ) ) {
			return;
		}
		$ip = (string) $order->get_customer_ip_address();
		if ( '' === $ip || false === filter_var( $ip, FILTER_VALIDATE_IP ) ) {
			return; // No buyer address (an order made by hand): the order-received page records it instead.
		}
		// Marked before sending: a retry would count the order twice, a lost request loses one event.
		$order->update_meta_data( self::SENT, 1 );
		$order->save_meta_data();

		$ua   = substr( (string) $order->get_customer_user_agent(), 0, 512 );
		$body = array_merge(
			array(
				'k' => $s['key'],
				'n' => 'c',
				'u' => $order->get_checkout_order_received_url(),
				'r' => '',
				'w' => 0,
			),
			self::event( $order )
		);
		$sent = wp_remote_post(
			Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'],
			array(
				'body'        => (string) wp_json_encode( $body ),
				'headers'     => array( 'Content-Type' => 'text/plain', 'X-Nq-Proxy' => $s['secret'], 'X-Nq-Ip' => $ip ),
				'user-agent'  => '' !== $ua ? $ua : 'Mozilla/5.0',
				'timeout'     => 5,
				'redirection' => 0,
			)
		);
		if ( is_wp_error( $sent ) || 202 !== (int) wp_remote_retrieve_response_code( $sent ) ) {
			// Not taken: let the order-received page try from the browser.
			$order->delete_meta_data( self::SENT );
			$order->save_meta_data();
		}
	}

	/**
	 * The browser snippet for the order-received page, when the order was not recorded from this
	 * server. Empty when there is nothing to print.
	 */
	public function received_snippet( string $fn ): string {
		$s = Nahnu_Analytics_Connector::settings();
		if ( ! $s['woo'] || Nahnu_Analytics_Connector::skip() ) {
			return '';
		}
		$id = self::received_order_id();
		if ( ! $id ) {
			return '';
		}
		$order = wc_get_order( $id );
		if ( ! $order instanceof WC_Order || $order->get_meta( self::SENT ) || ! self::countable( $order ) ) {
			return '';
		}
		$order->update_meta_data( self::SENT, 1 );
		$order->save_meta_data();
		$e = self::event( $order );
		return sprintf( 'f("Purchase",%s);', wp_json_encode( array( 'm' => $e['m'], 'p' => $e['p'] ) ) );
	}
}
