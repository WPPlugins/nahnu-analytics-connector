<?php
/**
 * For developers: track events from PHP on this site, and hooks to shape what the connector does.
 *
 *   nahnu_analytics_track( 'Lead won', array( 'props' => array( 'plan' => 'pro' ), 'revenue' => array( 'amount' => 49, 'currency' => 'USD' ) ) );
 *   do_action( 'nahnu_analytics_track', 'Lead won', array( … ) );   // the same, without checking the function exists
 *
 * An event sent from PHP joins the current visitor's visit (their address and browser are taken
 * from the request), or the ones given in 'ip' and 'user_agent' when sent later (a webhook, a cron).
 * While a consent tool on the site asks visitors first (and "Count visitors before they choose" is
 * off), nothing is sent from PHP: the server cannot see what the visitor chose. Track from the
 * browser instead, where the consent tool decides.
 *
 * Filters:
 *   nahnu_analytics_connector_event        ( array $body, string $name, array $args ) → the event as sent; return false to drop it.
 *   nahnu_analytics_connector_inline_js    ( array $lines, array $settings )           → the footer snippet's JS statements (form plugins, WooCommerce…); add your own.
 *   nahnu_analytics_connector_skip         ( bool $skip )                               → whether this request is left out of counting.
 *   nahnu_analytics_connector_purchase     ( array $event, WC_Order $order )            → the Purchase event for an order (props, revenue).
 *   nahnu_analytics_connector_surecart_purchase ( array $event, $checkout )          → the same for a SureCart checkout; return null to skip it.
 *   nahnu_analytics_connector_surecart_test ( bool $count )                             → count SureCart test-mode purchases too (default false).
 *   nahnu_analytics_connector_givewp_donation ( array $event, $donation )               → the Donation event for a GiveWP donation; return null to skip it.
 *   nahnu_analytics_connector_givewp_test  ( bool $count )                               → count GiveWP test-mode donations too (default false).
 * Actions:
 *   nahnu_analytics_connector_event_sent   ( string $name, array $body, bool $accepted )
 *
 * In the browser: window.NahnuAnalytics.track( 'Name', { props: {…}, revenue: { amount, currency } } ),
 * window.NahnuAnalytics.view( url ), window.NahnuAnalytics.identify( id, { name, email } ) when someone signs in,
 * or document.dispatchEvent( new CustomEvent( 'nahnu:track', { detail: { name, props, revenue } } ) ).
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Events {

	public function boot(): void {
		add_action( 'nahnu_analytics_track', array( $this, 'on_track' ), 10, 2 );
	}

	/** @param mixed $args */
	public function on_track( $name, $args = array() ): void {
		self::send( (string) $name, is_array( $args ) ? $args : array() );
	}

	/**
	 * Sends one custom event for this site. Returns whether the platform accepted it.
	 *
	 * @param array<string, mixed> $args props, revenue {amount, currency}, url, ip, user_agent.
	 */
	public static function send( string $name, array $args = array() ): bool {
		$s    = Nahnu_Analytics_Connector::settings();
		$name = trim( $name );
		if ( '' === $name || mb_strlen( $name ) > 120 || ! Nahnu_Analytics_Connector::connected() || ! Nahnu_Analytics_Connector_Proxy::possible() ) {
			return false;
		}
		// A consent tool asks visitors first: this server cannot see their choice, so it sends nothing.
		if ( ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return false;
		}
		$props = array();
		foreach ( (array) ( $args['props'] ?? array() ) as $k => $v ) {
			if ( is_string( $k ) && preg_match( '/^[A-Za-z0-9_.-]{1,60}$/', $k ) && is_scalar( $v ) ) {
				$props[ $k ] = mb_substr( is_bool( $v ) ? ( $v ? 'true' : 'false' ) : (string) $v, 0, 200 );
			}
		}
		$url = (string) ( $args['url'] ?? '' );
		if ( '' === $url ) {
			$url = ! is_admin() && isset( $_SERVER['REQUEST_URI'] ) ? home_url( sanitize_text_field( wp_unslash( (string) $_SERVER['REQUEST_URI'] ) ) ) : home_url( '/' );
		}
		$body = array(
			'k' => $s['key'],
			'n' => 'c',
			'u' => $url,
			'r' => '',
			'w' => 0,
			'c' => $name,
		);
		if ( $props ) {
			$body['p'] = $props;
		}
		$rev = $args['revenue'] ?? null;
		if ( is_array( $rev ) && is_numeric( $rev['amount'] ?? null ) && preg_match( '/^[A-Za-z]{3}$/', (string) ( $rev['currency'] ?? '' ) ) ) {
			$body['m'] = array( 'a' => round( (float) $rev['amount'], 2 ), 'c' => strtoupper( (string) $rev['currency'] ) );
		}
		/**
		 * Filters an event before it is sent. Return false to drop it.
		 *
		 * @param array  $body The event as sent (k, n, u, c, p, m).
		 * @param string $name The event name.
		 * @param array  $args What the caller passed.
		 */
		$body = apply_filters( 'nahnu_analytics_connector_event', $body, $name, $args );
		if ( ! is_array( $body ) ) {
			return false;
		}
		$ip = (string) ( $args['ip'] ?? '' );
		if ( '' === $ip ) {
			$ip = Nahnu_Analytics_Connector_Proxy::client_ip();
		}
		$ua = (string) ( $args['user_agent'] ?? '' );
		if ( '' === $ua && isset( $_SERVER['HTTP_USER_AGENT'] ) ) {
			$ua = sanitize_text_field( wp_unslash( (string) $_SERVER['HTTP_USER_AGENT'] ) );
		}
		$headers = array( 'Content-Type' => 'text/plain', 'X-Nq-Proxy' => $s['secret'] );
		if ( '' !== $ip && false !== filter_var( $ip, FILTER_VALIDATE_IP ) ) {
			$headers['X-Nq-Ip'] = $ip;
		}
		$res = wp_remote_post(
			Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'],
			array(
				'body'        => (string) wp_json_encode( $body ),
				'headers'     => $headers,
				'user-agent'  => '' !== $ua ? substr( $ua, 0, 512 ) : 'Mozilla/5.0',
				'timeout'     => 5,
				'redirection' => 0,
			)
		);
		$ok = ! is_wp_error( $res ) && in_array( (int) wp_remote_retrieve_response_code( $res ), array( 202, 204 ), true );
		/**
		 * Fires after an event was sent to the platform.
		 *
		 * @param string $name     The event name.
		 * @param array  $body     The event as sent.
		 * @param bool   $accepted Whether the platform took it.
		 */
		do_action( 'nahnu_analytics_connector_event_sent', $name, $body, $ok );
		return $ok;
	}
}

if ( ! function_exists( 'nahnu_analytics_track' ) ) {
	/**
	 * Records a custom event for this site from PHP. See Nahnu_Analytics_Connector_Events.
	 *
	 * @param array<string, mixed> $args props, revenue {amount, currency}, url, ip, user_agent.
	 */
	function nahnu_analytics_track( string $name, array $args = array() ): bool {
		return Nahnu_Analytics_Connector_Events::send( $name, $args );
	}
}
