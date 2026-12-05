<?php
/**
 * FluentCart and Easy Digital Downloads: the same shop events as WooCommerce and SureCart
 * ("Added to cart", "Checkout started", "Purchase" with its total), so the shop goals and the
 * "Shop checkout" funnel set themselves up on the platform. Each only when that store is installed
 * and its switch is on.
 *
 * A purchase is counted once per order:
 * - when the store marks it paid on a request from the buyer (its address is the order's), from
 *   this server with that request: it joins the buyer's visit;
 * - otherwise (a payment provider's webhook, a payment marked later) when the buyer opens the
 *   receipt, from their browser;
 * - and if they never do, from this server 30 minutes later with the order's address (neither
 *   store keeps the buyer's browser).
 * While a consent tool on the site asks visitors first (and "Count visitors before they choose" is
 * off), only the receipt page records a purchase (the consent tool decides whether the tracking
 * script runs there); this server sends nothing about the buyer.
 * Test-mode orders are left out (filter nahnu_analytics_connector_store_test), as are orders by the
 * roles that are not counted, and subscription renewals (no visit to count them in).
 *
 * Filters: nahnu_analytics_connector_store_purchase ( array $event, string $store, object $order ) → return null to skip.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Stores {

	public const SENT  = '_nahnu_analytics_sent';
	public const LATER = 'nahnu_analytics_connector_store_later';

	/** A purchase to print on the receipt page in this request (the buyer's browser records it). */
	private static ?array $receipt = null;

	public function boot(): void {
		add_action( 'fluent_cart/order_paid', array( $this, 'fluent_paid' ), 20, 1 );
		add_action( 'fluent_cart/after_receipt', array( $this, 'fluent_receipt' ), 20, 1 );
		add_action( 'edd_complete_purchase', array( $this, 'edd_paid' ), 5, 1 ); // Early: before other plugins' handlers (see SureCart).
		add_action( 'edd_order_receipt_after_table', array( $this, 'edd_receipt' ), 20, 1 );
		add_action( self::LATER, array( $this, 'later' ), 10, 2 );
	}

	// ---- Which stores -----------------------------------------------------------------------------

	/** Whether FluentCart is installed and active. */
	public static function fluent_installed(): bool {
		return defined( 'FLUENTCART_VERSION' );
	}

	/** Whether Easy Digital Downloads is installed and active (EDD() exists only once it passed its requirements). */
	public static function edd_installed(): bool {
		return function_exists( 'EDD' ) && defined( 'EDD_VERSION' );
	}

	public static function on( string $store ): bool {
		$s = Nahnu_Analytics_Connector::settings();
		return 'fluentcart' === $store ? self::fluent_installed() && $s['fluentcart'] : self::edd_installed() && $s['edd'];
	}

	private static function count_tests(): bool {
		/**
		 * Filters whether test-mode orders in FluentCart and Easy Digital Downloads are counted.
		 *
		 * @param bool $count Default false.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_store_test', false );
	}

	// ---- The Purchase event -----------------------------------------------------------------------

	/**
	 * The Purchase event for a FluentCart order (amounts in cents), or null when it is not one to count.
	 *
	 * @param object $order FluentCart\App\Models\Order.
	 */
	public static function fluent_event( $order ): ?array {
		if ( ! is_object( $order ) || 'renewal' === (string) ( $order->type ?? '' ) ) {
			return null;
		}
		if ( 'test' === (string) ( $order->mode ?? '' ) && ! self::count_tests() ) {
			return null;
		}
		$currency = strtoupper( (string) ( $order->currency ?? '' ) );
		if ( ! preg_match( '/^[A-Z]{3}$/', $currency ) ) {
			return null;
		}
		$items = 0;
		foreach ( ( is_iterable( $order->order_items ?? null ) ? $order->order_items : array() ) as $line ) { // A collection: iterate it, never cast it.
			$items += max( 1, (int) ( is_object( $line ) ? ( $line->quantity ?? 1 ) : ( $line['quantity'] ?? 1 ) ) );
		}
		$codes = array();
		foreach ( ( is_iterable( $order->appliedCoupons ?? null ) ? $order->appliedCoupons : array() ) as $c ) {
			$code = (string) ( is_object( $c ) ? ( $c->code ?? '' ) : ( $c['code'] ?? '' ) );
			if ( '' !== $code ) {
				$codes[] = $code;
			}
		}
		return self::shaped( 'fluentcart', $order, round( (int) ( $order->total_amount ?? 0 ) / 100, 2 ), $currency, $items, $codes );
	}

	/**
	 * The Purchase event for an Easy Digital Downloads order (amounts in units).
	 *
	 * @param object $order EDD\Orders\Order.
	 */
	public static function edd_event( $order ): ?array {
		if ( ! is_object( $order ) || 'sale' !== (string) ( $order->type ?? 'sale' ) ) {
			return null;
		}
		if ( 'test' === (string) ( $order->mode ?? '' ) && ! self::count_tests() ) {
			return null;
		}
		$currency = strtoupper( (string) ( $order->currency ?? '' ) );
		if ( ! preg_match( '/^[A-Z]{3}$/', $currency ) ) {
			return null;
		}
		$items = 0;
		$lines = method_exists( $order, 'get_items' ) ? $order->get_items() : (array) ( $order->items ?? array() );
		foreach ( ( is_iterable( $lines ) ? $lines : array() ) as $line ) {
			$items += max( 1, (int) ( $line->quantity ?? 1 ) );
		}
		$codes = array();
		$discounts = method_exists( $order, 'get_discounts' ) ? $order->get_discounts() : array();
		foreach ( ( is_iterable( $discounts ) ? $discounts : array() ) as $d ) {
			if ( '' !== (string) ( $d->description ?? '' ) ) {
				$codes[] = (string) $d->description;
			}
		}
		return self::shaped( 'edd', $order, round( (float) ( $order->total ?? 0 ), 2 ), $currency, $items, $codes );
	}

	/** @param list<string> $codes */
	private static function shaped( string $store, $order, float $amount, string $currency, int $items, array $codes ): ?array {
		$event = array(
			'c' => 'Purchase',
			'm' => array( 'a' => $amount, 'c' => $currency ),
			'p' => array( 'items' => (string) $items, 'store' => 'fluentcart' === $store ? 'FluentCart' : 'Easy Digital Downloads' ),
		);
		if ( $codes ) {
			$event['p']['coupon'] = substr( implode( ', ', $codes ), 0, 60 );
		}
		/**
		 * Filters the Purchase event for a FluentCart or Easy Digital Downloads order: c (name),
		 * m (revenue: a amount, c currency), p (properties). Return null to leave the order out.
		 *
		 * @param array  $event The event.
		 * @param string $store fluentcart or edd.
		 * @param object $order The store's order.
		 */
		$event = apply_filters( 'nahnu_analytics_connector_store_purchase', $event, $store, $order );
		return is_array( $event ) ? $event : null;
	}

	// ---- Paid ------------------------------------------------------------------------------------

	/** @param array<string, mixed> $data FluentCart: order, customer, transaction, source. */
	public function fluent_paid( $data ): void {
		$order = is_array( $data ) ? ( $data['order'] ?? null ) : null;
		if ( ! self::on( 'fluentcart' ) || ! is_object( $order ) ) {
			return;
		}
		$this->paid( 'fluentcart', $order, (string) ( $order->ip_address ?? '' ), self::fluent_event( $order ) );
	}

	/** @param int|string $order_id */
	public function edd_paid( $order_id ): void {
		if ( ! self::on( 'edd' ) || ! function_exists( 'edd_get_order' ) ) {
			return;
		}
		$order = edd_get_order( (int) $order_id );
		if ( ! is_object( $order ) ) {
			return;
		}
		$this->paid( 'edd', $order, (string) ( $order->ip ?? '' ), self::edd_event( $order ) );
	}

	/**
	 * An order just paid: recorded now when this request is the buyer's own, else left for the
	 * receipt page, with the server as the last resort.
	 */
	private function paid( string $store, $order, string $ip, ?array $event ): void {
		if ( null === $event || ! Nahnu_Analytics_Connector::connected() || self::sent( $store, $order ) || self::by_staff( $store, $order ) ) {
			return;
		}
		if ( ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return; // Consent is asked first: the receipt page records it, in the buyer's browser.
		}
		$here = Nahnu_Analytics_Connector_Proxy::client_ip();
		if ( '' !== $ip && $ip === $here && Nahnu_Analytics_Connector_Proxy::possible() && ! Nahnu_Analytics_Connector::skip() ) {
			self::mark( $store, $order );
			if ( ! self::send( $event, array() ) ) {
				self::unmark( $store, $order );
				self::later_at( $store, $order );
			}
			return;
		}
		self::later_at( $store, $order );
	}

	// ---- Receipt page (the buyer's browser) ------------------------------------------------------

	/** @param array<string, mixed> $data FluentCart: order, is_first_time, order_operation. */
	public function fluent_receipt( $data ): void {
		$order = is_array( $data ) ? ( $data['order'] ?? null ) : null;
		if ( ! self::on( 'fluentcart' ) || ! is_object( $order ) || 'paid' !== (string) ( $order->payment_status ?? '' ) ) {
			return;
		}
		$this->receipt( 'fluentcart', $order, self::fluent_event( $order ) );
	}

	/** @param object $order */
	public function edd_receipt( $order ): void {
		if ( ! self::on( 'edd' ) || ! is_object( $order ) || ! function_exists( 'edd_get_complete_order_statuses' ) || ! in_array( (string) ( $order->status ?? '' ), (array) edd_get_complete_order_statuses(), true ) ) {
			return;
		}
		$this->receipt( 'edd', $order, self::edd_event( $order ) );
	}

	private function receipt( string $store, $order, ?array $event ): void {
		if ( null === $event || Nahnu_Analytics_Connector::skip() || self::sent( $store, $order ) || self::by_staff( $store, $order ) ) {
			return;
		}
		self::mark( $store, $order );
		self::$receipt = array( 'm' => $event['m'], 'p' => $event['p'] );
	}

	/** The footer statement for the receipt page, when it records the purchase. */
	public static function receipt_line(): string {
		return null === self::$receipt ? '' : 'f("Purchase",' . wp_json_encode( self::$receipt ) . ');';
	}

	// ---- The last resort: from this server -------------------------------------------------------

	private static function later_at( string $store, $order ): void {
		$args = array( $store, (int) $order->id );
		if ( ! wp_next_scheduled( self::LATER, $args ) ) {
			wp_schedule_single_event( time() + 30 * MINUTE_IN_SECONDS, self::LATER, $args );
		}
	}

	/** Thirty minutes on, a paid order the buyer's browser did not record. */
	public function later( $store, $id ): void {
		$store = (string) $store;
		if ( ! self::on( $store ) || ! Nahnu_Analytics_Connector::connected() || ! Nahnu_Analytics_Connector_Proxy::possible() || ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return;
		}
		if ( 'fluentcart' === $store ) {
			try {
				$order = class_exists( '\FluentCart\App\Models\Order' ) ? \FluentCart\App\Models\Order::query()->with( array( 'order_items', 'appliedCoupons' ) )->find( (int) $id ) : null;
			} catch ( \Throwable $e ) {
				$order = null;
			}
			$event = is_object( $order ) && 'paid' === (string) ( $order->payment_status ?? '' ) ? self::fluent_event( $order ) : null;
			$ip    = is_object( $order ) ? (string) ( $order->ip_address ?? '' ) : '';
		} else {
			$order = function_exists( 'edd_get_order' ) ? edd_get_order( (int) $id ) : null;
			$event = is_object( $order ) && function_exists( 'edd_get_complete_order_statuses' ) && in_array( (string) ( $order->status ?? '' ), (array) edd_get_complete_order_statuses(), true ) ? self::edd_event( $order ) : null;
			$ip    = is_object( $order ) ? (string) ( $order->ip ?? '' ) : '';
		}
		if ( null === $event || self::sent( $store, $order ) || self::by_staff( $store, $order ) ) {
			return;
		}
		if ( '' === $ip || false === filter_var( $ip, FILTER_VALIDATE_IP ) ) {
			return; // No buyer address (an order made by hand): nothing to join it to.
		}
		self::mark( $store, $order );
		if ( ! self::send( $event, array( 'ip' => $ip, 'user_agent' => 'Mozilla/5.0 (compatible; store order)' ) ) ) {
			self::unmark( $store, $order );
		}
	}

	// ---- Helpers ---------------------------------------------------------------------------------

	private static function send( array $event, array $who ): bool {
		return Nahnu_Analytics_Connector_Events::send(
			(string) $event['c'],
			array(
				'props'   => (array) ( $event['p'] ?? array() ),
				'revenue' => array( 'amount' => $event['m']['a'], 'currency' => $event['m']['c'] ),
			) + $who
		);
	}

	private static function sent( string $store, $order ): bool {
		if ( 'fluentcart' === $store ) {
			return method_exists( $order, 'getMeta' ) && (bool) $order->getMeta( self::SENT, false );
		}
		return function_exists( 'edd_get_order_meta' ) && (bool) edd_get_order_meta( (int) $order->id, self::SENT, true );
	}

	private static function mark( string $store, $order ): void {
		if ( 'fluentcart' === $store && method_exists( $order, 'updateMeta' ) ) {
			$order->updateMeta( self::SENT, 1 );
		} elseif ( 'edd' === $store && function_exists( 'edd_update_order_meta' ) ) {
			edd_update_order_meta( (int) $order->id, self::SENT, 1 );
		}
	}

	private static function unmark( string $store, $order ): void {
		if ( 'fluentcart' === $store && method_exists( $order, 'deleteMeta' ) ) {
			$order->deleteMeta( self::SENT );
		} elseif ( 'edd' === $store && function_exists( 'edd_delete_order_meta' ) ) {
			edd_delete_order_meta( (int) $order->id, self::SENT );
		}
	}

	/** Orders by the roles that are not counted (staff testing their own shop). */
	private static function by_staff( string $store, $order ): bool {
		$uid = 'fluentcart' === $store ? (int) ( $order->customer->user_id ?? 0 ) : (int) ( $order->user_id ?? 0 );
		if ( $uid <= 0 ) {
			return false;
		}
		$user = get_userdata( $uid );
		return $user && array_intersect( (array) $user->roles, Nahnu_Analytics_Connector::settings()['exclude'] );
	}

	/**
	 * The footer JS for these stores: add to cart and checkout started (the purchase line comes
	 * from receipt_line()). Each statement runs where `d` is the document and `f(name, options)`
	 * records an event.
	 *
	 * @return list<string>
	 */
	public static function browser_lines(): array {
		$lines = array();
		if ( self::on( 'fluentcart' ) ) {
			// FluentCart tells the cart drawer after any change (add, remove, quantity); an add is a
			// click on an add-to-cart button followed by that change.
			$lines[] = 'var fa=0;d.addEventListener("click",function(e){if(e.target&&e.target.closest&&e.target.closest("[data-fluent-cart-add-to-cart-button]"))fa=Date.now()},true);'
				. 'window.addEventListener("fluentCartNotifyCartDrawerItemChanged",function(){if(fa&&Date.now()-fa<10000){fa=0;f("Added to cart",{p:{store:"FluentCart"}})}});';
			if ( class_exists( '\FluentCart\Api\StoreSettings' ) ) {
				$settings = new \FluentCart\Api\StoreSettings();
				if ( method_exists( $settings, 'isCheckoutPage' ) && $settings->isCheckoutPage() && ! isset( $_GET['trx_hash'] ) && ! isset( $_GET['order_hash'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
					$lines[] = 'f("Checkout started",{p:{store:"FluentCart"}});';
				}
			}
		}
		if ( self::on( 'edd' ) ) {
			// Easy Digital Downloads: a jQuery event on <body> after an add to cart by AJAX.
			$lines[] = 'if(window.jQuery){var el=0;jQuery(d.body).on("edd_cart_item_added",function(){var n=Date.now();if(n-el>500){el=n;f("Added to cart",{p:{store:"Easy Digital Downloads"}})}})}';
			if ( function_exists( 'edd_is_checkout' ) && edd_is_checkout() && ! ( function_exists( 'edd_is_success_page' ) && edd_is_success_page() ) ) {
				$lines[] = 'f("Checkout started",{p:{store:"Easy Digital Downloads"}});';
			}
		}
		$purchase = self::receipt_line();
		if ( '' !== $purchase ) {
			$lines[] = $purchase;
		}
		return $lines;
	}
}
