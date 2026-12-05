<?php
/**
 * SureCart: the same shop events as WooCommerce, so the shop goals and the "Shop checkout" funnel
 * set themselves up on the platform: "Added to cart", "Checkout started" and "Purchase" with its total.
 *
 * - Added to cart and Checkout started come from the buyer's browser, from the events SureCart's own
 *   scripts send (scAddedToCart, scCheckoutInitiated).
 * - Purchase is recorded from this server when SureCart confirms the checkout (its confirm request is
 *   made by the buyer's browser, so the event joins their visit), once per checkout. With an older
 *   connection code that cannot send from the server, the browser records it (scCheckoutCompleted).
 * - Test-mode purchases are left out, so test money is not counted as revenue. The filter
 *   nahnu_analytics_connector_surecart_test (bool) counts them too.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_SureCart {

	/** Currencies SureCart keeps in whole units (all others are in cents). */
	public const ZERO_DECIMAL = array( 'bif', 'byr', 'clp', 'djf', 'gnf', 'isk', 'jpy', 'kmf', 'krw', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xag', 'xau', 'xba', 'xbb', 'xbc', 'xbd', 'xdr', 'xof', 'xpd', 'xpf', 'xpt', 'xts' );

	/** Statuses of a checkout that is paid, or placed and being paid (bank transfer and the like). */
	public const COUNTED = array( 'paid', 'processing' );

	public function boot(): void {
		// Early (5): a sale is recorded before other plugins' handlers of the same moment (CRM and consent plugins) run, so one of them failing cannot lose it.
		add_action( 'surecart/checkout_confirmed', array( $this, 'confirmed' ), 5, 1 );
	}

	/** Whether SureCart is installed and its events are wanted. */
	public static function on(): bool {
		return defined( 'SURECART_PLUGIN_FILE' ) && Nahnu_Analytics_Connector::settings()['surecart'];
	}

	/** Whether test-mode purchases are counted. */
	private static function count_tests(): bool {
		/**
		 * Filters whether SureCart purchases made in test mode are counted.
		 *
		 * @param bool $count Default false.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_surecart_test', false );
	}

	/**
	 * A field of a SureCart model or of plain data (arrays and objects both happen).
	 *
	 * @param mixed $from
	 * @return mixed
	 */
	private static function get( $from, string $key ) {
		if ( is_array( $from ) ) {
			return $from[ $key ] ?? null;
		}
		if ( is_object( $from ) ) {
			return $from->{$key} ?? null;
		}
		return null;
	}

	/** An amount in SureCart's smallest unit, in the currency's units. */
	public static function amount( $minor, string $currency ): float {
		$n = is_numeric( $minor ) ? (float) $minor : 0.0;
		return round( in_array( strtolower( $currency ), self::ZERO_DECIMAL, true ) ? $n : $n / 100, 2 );
	}

	/**
	 * The "Purchase" event for a checkout, or null when it is not one to count.
	 *
	 * @param mixed $checkout A SureCart\Models\Checkout (or its data).
	 * @return array{c: string, m: array{a: float, c: string}, p: array<string, string>}|null
	 */
	public static function event( $checkout ): ?array {
		$status = (string) self::get( $checkout, 'status' );
		if ( ! in_array( $status, self::COUNTED, true ) ) {
			return null;
		}
		if ( false === self::get( $checkout, 'live_mode' ) && ! self::count_tests() ) {
			return null;
		}
		$currency = strtolower( (string) self::get( $checkout, 'currency' ) );
		if ( ! preg_match( '/^[a-z]{3}$/', $currency ) ) {
			return null;
		}
		$items = 0;
		$lines = self::get( self::get( $checkout, 'line_items' ), 'data' );
		foreach ( is_array( $lines ) ? $lines : array() as $line ) {
			$items += max( 1, (int) self::get( $line, 'quantity' ) );
		}
		$event = array(
			'c' => 'Purchase',
			'm' => array( 'a' => self::amount( self::get( $checkout, 'total_amount' ), $currency ), 'c' => strtoupper( $currency ) ),
			'p' => array( 'items' => (string) $items ),
		);
		$code = self::get( self::get( self::get( $checkout, 'discount' ), 'promotion' ), 'code' );
		if ( is_string( $code ) && '' !== $code ) {
			$event['p']['coupon'] = substr( $code, 0, 60 );
		}
		/**
		 * Filters the Purchase event for a SureCart checkout: c (name), m (revenue: a amount, c currency), p (properties).
		 *
		 * @param array $event    The event.
		 * @param mixed $checkout The SureCart checkout.
		 */
		$event = apply_filters( 'nahnu_analytics_connector_surecart_purchase', $event, $checkout );
		return is_array( $event ) ? $event : null;
	}

	/** Records a confirmed checkout from this server, once. */
	public function confirmed( $checkout ): void {
		if ( ! self::on() || ! Nahnu_Analytics_Connector::connected() || ! Nahnu_Analytics_Connector_Proxy::possible() ) {
			return;
		}
		if ( ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return; // Consent is asked first: the buyer's browser records it (see browser_lines()).
		}
		$id = (string) self::get( $checkout, 'id' );
		if ( '' === $id ) {
			return;
		}
		// Staff buying on their own shop (by the excluded roles) are not counted, as on the front end.
		$user = wp_get_current_user();
		if ( $user->exists() && array_intersect( (array) $user->roles, Nahnu_Analytics_Connector::settings()['exclude'] ) ) {
			return;
		}
		$event = self::event( $checkout );
		if ( null === $event ) {
			return;
		}
		// SureCart confirms again when the thank-you page is opened again: count each checkout once.
		$mark = 'nahnu_analytics_connector_sc_' . md5( $id );
		if ( get_transient( $mark ) ) {
			return;
		}
		set_transient( $mark, 1, 30 * DAY_IN_SECONDS );
		$sent = Nahnu_Analytics_Connector_Events::send(
			(string) $event['c'],
			array(
				'props'   => (array) ( $event['p'] ?? array() ),
				'revenue' => array( 'amount' => $event['m']['a'], 'currency' => $event['m']['c'] ),
				'url'     => self::page_url(),
			)
		);
		if ( ! $sent ) {
			delete_transient( $mark ); // Not taken: a later confirm of the same checkout may try again.
		}
	}

	/** The page the buyer checked out on (the confirm request's referrer, on this site), else the home page. */
	private static function page_url(): string {
		$ref = wp_get_raw_referer();
		if ( is_string( $ref ) && '' !== $ref && wp_parse_url( $ref, PHP_URL_HOST ) === wp_parse_url( home_url(), PHP_URL_HOST ) ) {
			return esc_url_raw( $ref );
		}
		return home_url( '/' );
	}

	/**
	 * The footer JS for SureCart pages: add to cart, checkout started, and the purchase from the
	 * browser when this server cannot send it (or must not: a consent tool asks visitors first). Each statement runs where `d` is the document and
	 * `f(name, options)` records an event.
	 *
	 * @return list<string>
	 */
	public static function browser_lines(): array {
		$lines = array(
			// SureCart sends one event per line that grew; one add within half a second counts once.
			'var sl=0;d.addEventListener("scAddedToCart",function(){var n=Date.now();if(n-sl>500){sl=n;f("Added to cart")}});',
			'd.addEventListener("scCheckoutInitiated",function(){f("Checkout started")});',
		);
		if ( ! Nahnu_Analytics_Connector_Proxy::possible() || ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			// SureCart sends scCheckoutCompleted once per checkout per browser.
			$lines[] = 'd.addEventListener("scCheckoutCompleted",function(e){var c=e.detail||{},u=String(c.currency||"").toLowerCase(),a=Number(c.total_amount)||0,n=0;'
				. 'if(!/^[a-z]{3}$/.test(u)' . ( self::count_tests() ? '' : '||c.live_mode===false' ) . '||["paid","processing"].indexOf(c.status)<0)return;'
				. '((c.line_items&&c.line_items.data)||[]).forEach(function(l){n+=Math.max(1,l.quantity|0)});'
				. 'f("Purchase",{m:{a:' . wp_json_encode( self::ZERO_DECIMAL ) . '.indexOf(u)<0?Math.round(a)/100:a,c:u.toUpperCase()},p:{items:String(n)}})});';
		}
		return $lines;
	}
}
