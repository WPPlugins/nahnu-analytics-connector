<?php
/**
 * Consent tools. By default the tracking script waits for the website's consent tool like any
 * other script. A site owner who has checked that the cookie-free stats may run without consent
 * where they are (Settings › Site stats › "Count visitors before they choose") can have them marked
 * necessary in the consent tool on this website, each in that tool's own way:
 *
 * - Must-Have Cookie: the tracking domain through its mhcookie/essential_hosts filter (its service
 *   worker and script guard block requests by host).
 * - Cookiebot: data-cookieconsent="ignore" on the script tags (what its own ignore list adds).
 * - CookieYes: data-cookieyes="cookieyes-necessary" on the script tags.
 * - iubenda: the _iub_cs_skip class on the script tags (its parser skips them).
 * - Termly: data-categories="essential" on the script tags, and, when the site uses Termly's custom
 *   blocking map, the tracking domain added to its essential domains (front end only).
 *
 * While the stats wait for consent, nothing is sent for a visitor from this server either (shop
 * orders, events sent from PHP): a purchase is then recorded by the buyer's browser only, where the
 * consent tool decides whether the tracking script runs. See server_events().
 *
 * Nothing is changed in a consent tool's own settings, and nothing is marked unless the site owner
 * turns it on. A filter can decide instead:
 *   add_filter( 'nahnu_analytics_connector_consent_essential', '__return_false' );
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Consent {

	public function boot(): void {
		// Must-Have Cookie: hosts marked essential are never blocked, and its scanner leaves them out.
		add_filter( 'mhcookie/essential_hosts', array( self::class, 'essential_hosts' ) );
		// Termly: its blocking map is built from its own options (no filter of its own); on the front
		// end the tracking domain is added to it as essential, when the site uses that map. Its
		// settings screen is left alone.
		if ( ! is_admin() ) {
			// (option_* runs when the option is saved, default_option_* when the site never saved one.)
			foreach ( array( 'option_', 'default_option_' ) as $p ) {
				add_filter( $p . 'termly_custom_blocking_map', array( self::class, 'termly_map' ) );
			}
		}
	}

	/** Whether to mark the stats necessary: the site owner's choice (off by default), or a filter's. */
	public static function essential(): bool {
		/**
		 * Filters whether the stats are marked necessary in the website's consent tool.
		 *
		 * @param bool $essential The site owner's choice under Settings › Site stats (off by default).
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_consent_essential', (bool) Nahnu_Analytics_Connector::settings()['consent'] );
	}

	/**
	 * Whether this server may send events about a visitor itself (a shop order when it is paid, an
	 * event tracked from PHP). Not while a consent tool on this website asks visitors first: the
	 * server cannot see what a visitor chose, so those are left to the tracking script in the
	 * visitor's browser, which the consent tool holds back until they agree.
	 */
	public static function server_events(): bool {
		return ! self::tools() || self::essential();
	}

	/**
	 * The consent tools' own markers for "necessary, never block", for the snippet's tags.
	 *
	 * @return string Attributes, each with a leading space ('' when consent is asked first).
	 */
	public static function attributes(): string {
		$out = '';
		foreach ( self::attribute_list() as $k => $v ) {
			$out .= ' ' . $k . '="' . esc_attr( $v ) . '"';
		}
		return $out;
	}

	/**
	 * The same markers, for WordPress's script tag functions.
	 *
	 * @return array<string, string> Attribute => value (none when consent is asked first).
	 */
	public static function attribute_list(): array {
		return self::essential() ? array( 'data-cookieconsent' => 'ignore', 'data-cookieyes' => 'cookieyes-necessary', 'data-categories' => 'essential', 'class' => '_iub_cs_skip' ) : array();
	}

	/**
	 * Termly's map, with the tracking domain added to its essential domains (comma separated).
	 *
	 * @param mixed $map category => comma-separated domains.
	 * @return mixed
	 */
	public static function termly_map( $map ) {
		if ( ! self::essential() || 'on' !== get_option( 'termly_display_custom_map' ) ) {
			return $map;
		}
		$map  = is_array( $map ) ? $map : array();
		$have = array_filter( array_map( 'trim', explode( ',', (string) ( $map['essential'] ?? '' ) ) ) );
		$add  = array_filter( self::hosts(), static fn( $h ) => ! filter_var( $h, FILTER_VALIDATE_IP ) );
		$map['essential'] = implode( ',', array_values( array_unique( array_merge( $have, $add ) ) ) );
		return $map;
	}

	/**
	 * The consent tools active on this website that the stats are declared necessary to.
	 *
	 * @return list<string> Their names.
	 */
	public static function tools(): array {
		$found = array(
			'Must-Have Cookie' => self::must_have_cookie(),
			'Cookiebot'        => defined( 'CYBOT_COOKIEBOT_PLUGIN_DIR' ) || class_exists( 'cybot\\cookiebot\\lib\\Cookiebot_WP', false ),
			'CookieYes'        => defined( 'CLI_VERSION' ) && defined( 'CKY_APP_URL' ),
			'iubenda'          => class_exists( 'iubenda', false ),
			'Termly'           => defined( 'TERMLY_VERSION' ),
		);
		return array_keys( array_filter( $found ) );
	}

	/** Whether Must-Have Cookie is active on this website. */
	public static function must_have_cookie(): bool {
		return defined( 'MH_COOKIE_VERSION' ) || class_exists( 'MH_Cookie_Helper', false );
	}

	/**
	 * The hosts the stats come from: the tracking domain (and where visits are passed on, when a
	 * filter points elsewhere).
	 *
	 * @return list<string>
	 */
	public static function hosts(): array {
		if ( ! Nahnu_Analytics_Connector::connected() ) {
			return array();
		}
		$s     = Nahnu_Analytics_Connector::settings();
		$hosts = array();
		foreach ( array( $s['script'], Nahnu_Analytics_Connector_Proxy::upstream() ) as $url ) {
			$h = strtolower( (string) wp_parse_url( (string) $url, PHP_URL_HOST ) );
			if ( '' !== $h && ( preg_match( '/^[a-z0-9.-]+\.[a-z]{2,}$/', $h ) || filter_var( $h, FILTER_VALIDATE_IP ) ) ) {
				$hosts[] = $h;
			}
		}
		return array_values( array_unique( $hosts ) );
	}

	/**
	 * @param mixed $hosts The consent tool's essential hosts (this website's own).
	 * @return mixed
	 */
	public static function essential_hosts( $hosts ) {
		if ( ! is_array( $hosts ) || ! self::essential() ) {
			return $hosts;
		}
		return array_values( array_unique( array_merge( $hosts, self::hosts() ) ) );
	}
}
