<?php
/**
 * Nahnu Links: short links on this website, counted natively.
 *
 * When the Nahnu Links client plugin is on this website, it has the address of the agency's short
 * link service and a key for this website (read through its own nlc_site filter, so nothing here
 * depends on it being installed). This sends them to the stats service, which reads the website's
 * links and clicks from there hourly and joins them to visits by click ID. Sent again when the
 * client plugin gets a new key (nlc_site_ready) and checked once a day in wp-admin.
 *
 * On each page, right after the stats script, a line hands the tab's click ID (kept by Nahnu Links'
 * bridge) to the script as a page property, so the visit is joined to its click. Once the stats
 * service has taken the connection, the client plugin's interim "Short link visit" event stops
 * (nlc_analytics_native).
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Short_Links {

	public const OPTION = 'nahnu_analytics_connector_links';

	/** The background check (WP-Cron), so no wp-admin page waits for it. */
	public const HOOK = 'nahnu_analytics_connector_links_check';

	/** How often the connection is checked again. */
	private const RECHECK = DAY_IN_SECONDS;

	public function boot(): void {
		add_filter( 'nlc_analytics_native', array( $this, 'native' ) );
		add_action( 'nlc_site_ready', array( $this, 'ready' ) );
		add_action( 'admin_init', array( $this, 'daily' ) );
		add_action( self::HOOK, array( $this, 'check' ) );
	}

	/**
	 * What was last sent and what the stats service answered.
	 *
	 * @return array{hash: string, at: int, native: bool, ok: bool, error: string, status: array<string, mixed>}
	 */
	public static function state(): array {
		$v = get_option( self::OPTION, array() );
		$v = is_array( $v ) ? $v : array();
		return array(
			'hash'   => (string) ( $v['hash'] ?? '' ),
			'at'     => (int) ( $v['at'] ?? 0 ),
			'native' => (bool) ( $v['native'] ?? false ),
			'ok'     => (bool) ( $v['ok'] ?? false ),
			'error'  => (string) ( $v['error'] ?? '' ),
			'status' => is_array( $v['status'] ?? null ) ? $v['status'] : array(),
		);
	}

	/**
	 * The Nahnu Links client plugin's details for this website, or null without it.
	 *
	 * @return array<string, mixed>|null
	 */
	public static function site(): ?array {
		$nl = apply_filters( 'nlc_site', null ); // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- the Nahnu Links client plugin's own filter.
		return is_array( $nl ) ? $nl : null;
	}

	/**
	 * The edge address and key from the client plugin, or null until it has them.
	 *
	 * @param array<string, mixed>|null $nl
	 * @return array{base: string, key: string}|null
	 */
	private static function api( ?array $nl ): ?array {
		$api = is_array( $nl['api'] ?? null ) ? $nl['api'] : null;
		$base = is_string( $api['base'] ?? null ) ? $api['base'] : '';
		$key  = is_string( $api['key'] ?? null ) ? $api['key'] : '';
		if ( ! str_starts_with( $base, 'https://' ) || ! preg_match( '/^nlsk_[0-9A-Za-z]{20,64}$/', $key ) ) {
			return null;
		}
		return array(
			'base' => untrailingslashit( $base ),
			'key'  => $key,
		);
	}

	/**
	 * Whether the stats service reads the clicks itself: then the interim event stops.
	 *
	 * @param mixed $value
	 * @return mixed
	 */
	public function native( $value ) {
		$st = self::state();
		return $st['native'] && $st['ok'] && ! empty( $st['status']['connected'] ) ? true : $value;
	}

	/**
	 * The client plugin got (or renewed) its key: send it now.
	 *
	 * @param mixed $nl
	 */
	public function ready( $nl = null ): void {
		self::sync( is_array( $nl ) ? $nl : self::site(), true );
	}

	/** Once a day, from wp-admin: queues the check in the background. */
	public function daily(): void {
		if ( wp_doing_ajax() || ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$st = self::state();
		if ( time() - $st['at'] < self::RECHECK || wp_next_scheduled( self::HOOK ) ) {
			return;
		}
		wp_schedule_single_event( time(), self::HOOK );
	}

	/** The background check: sends when the key changed, or says the client plugin is gone. */
	public function check(): void {
		self::sync( self::site(), false );
	}

	/**
	 * Sends the connection when it changed (or `force`); removes the website's own connection when
	 * the client plugin no longer has one.
	 *
	 * @param array<string, mixed>|null $nl
	 * @return array{hash: string, at: int, native: bool, ok: bool, error: string, status: array<string, mixed>}
	 */
	public static function sync( ?array $nl, bool $force ): array {
		$st  = self::state();
		$s   = Nahnu_Analytics_Connector::settings();
		$api = self::api( $nl );
		$hash = $api ? hash( 'sha256', $api['base'] . '|' . $api['key'] ) : '';
		if ( '' === $s['secret'] || '' === $s['receive'] || ! Nahnu_Analytics_Connector::connected() ) {
			$st['at']    = time();
			$st['ok']    = false;
			$st['error'] = $api ? __( 'To pass short links on, paste this website\'s connection code again (under Connection).', 'nahnu-analytics-connector' ) : '';
			update_option( self::OPTION, $st, false );
			return $st;
		}
		if ( ! $api ) {
			// Nothing to send: the client plugin is not here, or has no key yet. A connection it sent before
			// goes; otherwise only asked whether the agency set one (then the click line is printed).
			$st = self::post( '' !== $st['hash'] ? array( 'remove' => true ) : array(), $st );
			$st['hash'] = '';
			$st['at']   = time();
			update_option( self::OPTION, $st, false );
			return $st;
		}
		if ( ! $force && $hash === $st['hash'] && $st['ok'] ) {
			$st['at'] = time();
			update_option( self::OPTION, $st, false );
			return $st;
		}
		$st         = self::post( $api, $st );
		$st['hash'] = $st['ok'] ? $hash : '';
		$st['at']   = time();
		update_option( self::OPTION, $st, false );
		return $st;
	}

	/**
	 * Posts to the stats service's /n route, signed with this website's proxy secret.
	 *
	 * @param array<string, mixed> $body
	 * @param array{hash: string, at: int, native: bool, ok: bool, error: string, status: array<string, mixed>} $st
	 * @return array{hash: string, at: int, native: bool, ok: bool, error: string, status: array<string, mixed>}
	 */
	private static function post( array $body, array $st ): array {
		$s = Nahnu_Analytics_Connector::settings();
		$r = wp_remote_post(
			Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'] . '/n',
			array(
				'timeout'     => 20,
				'redirection' => 0,
				'headers'     => array(
					'Content-Type' => 'application/json',
					'X-Nq-Proxy'   => $s['secret'],
				),
				'body'        => (string) wp_json_encode( array( 'k' => $s['key'] ) + $body ),
			)
		);
		if ( is_wp_error( $r ) ) {
			$st['ok']    = false;
			$st['error'] = $r->get_error_message();
			return $st;
		}
		$code = (int) wp_remote_retrieve_response_code( $r );
		$data = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		$data = is_array( $data ) ? $data : array();
		// An older stats service has no such route: the interim event carries on.
		$st['native'] = true === ( $data['native'] ?? null );
		$st['ok']     = 200 === $code && true === ( $data['ok'] ?? null );
		$st['status'] = is_array( $data['status'] ?? null ) ? $data['status'] : $st['status'];
		// The agency connected this website itself: that connection is used, nothing to fix here.
		if ( 409 === $code && 'agency' === ( $st['status']['from'] ?? '' ) ) {
			$st['ok'] = true;
		}
		if ( $st['ok'] ) {
			$st['error'] = '';
		} elseif ( 403 === $code ) {
			$st['error'] = __( 'The stats service did not accept this website: paste its connection code again.', 'nahnu-analytics-connector' );
		} elseif ( 404 === $code ) {
			$st['error'] = __( 'The stats service does not read short links yet. Ask your agency to update it.', 'nahnu-analytics-connector' );
		} else {
			$st['error'] = is_string( $data['error'] ?? null ) ? $data['error'] : 'HTTP ' . $code;
		}
		return $st;
	}

	/**
	 * For right after the stats script (deferred, so it has not run yet): hands the tab's click ID
	 * (Nahnu Links' bridge keeps it) to the script as the page property nlc. Only where Nahnu Links is
	 * on the website, or the stats service has a connection for it; '' otherwise.
	 */
	public static function click_js(): string {
		$nl = self::site();
		$st = self::state();
		if ( ! ( $nl && false !== ( $nl['bridge'] ?? true ) ) && empty( $st['status']['connected'] ) ) {
			return '';
		}
		return '(function(s,c){try{c=window.NahnuLinks&&NahnuLinks.click&&NahnuLinks.click()||sessionStorage.getItem("nl_click")||sessionStorage.getItem("nl_click_new")}catch(e){}s=document.querySelector("script[data-k][src]");if(s&&c&&/^[0-9A-Za-z]{16}$/.test(c))s.setAttribute("data-p-nlc",c)})()';
	}

	/**
	 * For the settings page.
	 *
	 * @return array{plugin: bool, ready: bool, ok: bool, native: bool, error: string, from: string, links: int, clicks: int, visits: int, at: int}
	 */
	public static function view(): array {
		$nl = self::site();
		$st = self::state();
		$x  = $st['status'];
		return array(
			'plugin' => null !== $nl,
			'ready'  => null !== self::api( $nl ),
			'ok'     => ! empty( $x['connected'] ),
			'native' => $st['native'],
			'error'  => '' !== $st['error'] ? $st['error'] : (string) ( $x['error'] ?? '' ),
			'from'   => (string) ( $x['from'] ?? '' ),
			'links'  => (int) ( $x['links'] ?? 0 ),
			'clicks' => (int) ( $x['clicks'] ?? 0 ),
			'visits' => (int) ( $x['visits'] ?? 0 ),
			'at'     => $st['at'],
		);
	}
}
