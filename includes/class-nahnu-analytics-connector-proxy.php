<?php
/**
 * First-party option: the script and the visits go through this site's own address.
 *
 * - The script is the copy that ships with this plugin (assets/site.js), served by a REST route with
 *   a random name, with the site's values from the connection code filled in. Nothing is downloaded.
 * - Visits go to a REST route with a random name on this site. It answers the browser at once and
 *   then forwards the visit to the agency's edge, with the visitor's address (and country, when the
 *   site is behind Cloudflare) in headers signed with this site's secret from the connection code.
 *   The edge uses them only for counting unique visitors and the country; it stores neither.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Proxy {

	public const CRON      = 'nahnu_analytics_connector_daily';
	private const MAX_BODY = 4096;

	public function boot(): void {
		add_action( 'rest_api_init', array( $this, 'routes' ) );
		// A website whose REST API is closed to visitors (a security plugin): this plugin's own two
		// addresses stay open (they check the site key themselves), and visits can go to a plain
		// address on the site instead (see send_url()).
		add_filter( 'rest_authentication_errors', array( self::class, 'open_own_routes' ), PHP_INT_MAX );
		add_action( 'init', array( $this, 'plain_send' ), 0 );
		add_action( self::CRON, array( self::class, 'daily' ) );
		add_action( 'http_api_curl', array( self::class, 'resolve' ), 10, 3 );
		// After reactivation the daily check has to be put back (checked in wp-admin, not on every page).
		add_action(
			'admin_init',
			static function (): void {
				if ( self::active() ) {
					self::schedule();
				}
			}
		);
		// Signed-in people really come through this site's proxy: remember its address.
		add_action( 'init', array( self::class, 'learn_proxy' ), 1 );
		// Bunny Shield (Nahnu Cache Connector for Bunny.net) lets visits through to this site's own
		// visit address: it only lets signed-in people through /wp-json/ itself.
		add_filter( 'wpbc_shield_bypass_urls', array( self::class, 'bunny_paths' ) );
		add_action( 'admin_init', array( self::class, 'bunny_rules' ) );
	}

	/**
	 * Reaches the agency's tracking domain even while this server's DNS does not know it yet: the
	 * address comes from Cloudflare's DNS-over-HTTPS service at 1.1.1.1 (reached by IP), and the
	 * request stays HTTPS to the tracking domain with the usual certificate check.
	 *
	 * @param \CurlHandle|resource $handle
	 * @param array<string, mixed> $args
	 */
	public static function resolve( $handle, $args, $url ): void {
		$s    = Nahnu_Analytics_Connector::settings();
		$host = strtolower( (string) wp_parse_url( (string) $url, PHP_URL_HOST ) );
		if ( '' === $host || ! defined( 'CURLOPT_RESOLVE' ) || $host !== strtolower( (string) wp_parse_url( $s['script'], PHP_URL_HOST ) ) ) {
			return;
		}
		$sys = get_transient( 'nahnu_analytics_connector_sys_' . md5( $host ) );
		if ( false === $sys ) {
			$sys = false !== gethostbynamel( $host ) ? '1' : '0';
			set_transient( 'nahnu_analytics_connector_sys_' . md5( $host ), $sys, MINUTE_IN_SECONDS );
		}
		if ( '1' === $sys ) {
			return;
		}
		$ips = get_transient( 'nahnu_analytics_connector_doh_' . md5( $host ) );
		if ( ! is_array( $ips ) ) {
			$r    = wp_remote_get( 'https://1.1.1.1/dns-query?type=A&name=' . rawurlencode( $host ), array( 'timeout' => 5, 'headers' => array( 'Accept' => 'application/dns-json' ) ) );
			$data = is_wp_error( $r ) ? null : json_decode( (string) wp_remote_retrieve_body( $r ), true );
			$ips  = array();
			foreach ( (array) ( $data['Answer'] ?? array() ) as $a ) {
				if ( 1 === (int) ( $a['type'] ?? 0 ) && filter_var( (string) ( $a['data'] ?? '' ), FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 ) ) {
					$ips[] = (string) $a['data'];
				}
			}
			if ( $ips ) {
				set_transient( 'nahnu_analytics_connector_doh_' . md5( $host ), $ips, 5 * MINUTE_IN_SECONDS );
			}
		}
		if ( $ips ) {
			$port = (int) ( wp_parse_url( (string) $url, PHP_URL_PORT ) ?: 443 );
			curl_setopt( $handle, CURLOPT_RESOLVE, array( $host . ':' . $port . ':' . $ips[0] ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
	}

	/** On, and the connection code carries what forwarding needs. */
	public static function active(): bool {
		$s = Nahnu_Analytics_Connector::settings();
		return Nahnu_Analytics_Connector::connected() && $s['proxy'] && self::possible();
	}

	/** The connection code is new enough for the first-party option. */
	public static function possible(): bool {
		$s = Nahnu_Analytics_Connector::settings();
		return '' !== $s['receive'] && '' !== $s['secret'];
	}

	/**
	 * Random names, made once per site and kept: no words for ad blockers to match.
	 *
	 * @return array{dir: string, file: string, ns: string, send: string}
	 */
	public static function names(): array {
		$names = get_option( 'nahnu_analytics_connector_names' );
		if ( ! is_array( $names ) || 4 !== count( array_intersect_key( $names, array_flip( array( 'dir', 'file', 'ns', 'send' ) ) ) ) ) {
			$r     = static function ( int $n ): string {
				$chars = 'bcdfghjkmnpqrstvwxz23456789';
				$out   = '';
				for ( $i = 0; $i < $n; $i++ ) {
					$out .= $chars[ random_int( 0, strlen( $chars ) - 1 ) ];
				}
				return $out;
			};
			$names = array(
				'dir'  => $r( 8 ),
				'file' => $r( 6 ),
				'ns'   => $r( 5 ) . '/v1',
				'send' => $r( 5 ),
			);
			update_option( 'nahnu_analytics_connector_names', $names, true );
		}
		return $names;
	}

	/** The agency's edge: the script's own origin, unless a filter points elsewhere (testing, private networks). */
	public static function upstream(): string {
		$s      = Nahnu_Analytics_Connector::settings();
		$origin = (string) preg_replace( '#^(https://[^/]+).*$#', '$1', $s['script'] );
		/**
		 * Filters where forwarded visits and the script come from.
		 *
		 * @param string $origin Origin of the tracking domain, such as https://cdn.example.net.
		 */
		return rtrim( (string) apply_filters( 'nahnu_analytics_connector_upstream', $origin ), '/' );
	}

	/**
	 * The tracking script, as this site serves it: the copy that ships with this plugin
	 * (assets/site.js, built from the same source as the stats service's own), with the three values
	 * from the connection code filled in. Nothing is downloaded: the script is never fetched from
	 * anywhere, and no file is written.
	 */
	public static function script(): string {
		$s    = Nahnu_Analytics_Connector::settings();
		$host = strtolower( (string) wp_parse_url( $s['script'], PHP_URL_HOST ) );
		$port = (int) wp_parse_url( $s['script'], PHP_URL_PORT );
		if ( $port ) {
			$host .= ':' . $port;
		}
		// The values were checked when the code was pasted; checked again, as they go into a script.
		if ( ! preg_match( '#^/[A-Za-z0-9/_.-]{1,80}$#', $s['receive'] ) || ! preg_match( '/^[A-Za-z_$][A-Za-z0-9_$]{0,30}$/', $s['fn'] ) || ! preg_match( '/^[a-z0-9.-]+(:\d{1,5})?$/', $host ) ) {
			return '';
		}
		$template = (string) file_get_contents( plugin_dir_path( NAHNU_ANALYTICS_CONNECTOR_FILE ) . 'assets/site.js' ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- this plugin's own file.
		return strtr( $template, array( '__R__' => $s['receive'], '__F__' => $s['fn'], '__H__' => $host ) );
	}

	/** Changes whenever the script would: a new plugin version or a new connection code. */
	public static function script_version(): string {
		$s = Nahnu_Analytics_Connector::settings();
		return substr( md5( NAHNU_ANALYTICS_CONNECTOR_VERSION . '|' . $s['script'] . '|' . $s['receive'] . '|' . $s['fn'] ), 0, 8 );
	}

	/** Once a day: checks that visitors' browsers can reach this site's visit address. */
	public static function daily(): void {
		self::check_rest();
	}

	public static function schedule(): void {
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + DAY_IN_SECONDS, 'daily', self::CRON );
		}
	}

	public static function unschedule(): void {
		wp_clear_scheduled_hook( self::CRON );
	}

	/** Forgets what the first-party option kept (on uninstall or when it is turned off). */
	public static function forget(): void {
		delete_option( self::REST_STATE );
	}

	private const REST_STATE = 'nahnu_analytics_connector_rest';

	/** The REST address visits are sent to. */
	public static function rest_send_url(): string {
		$n = self::names();
		return rest_url( $n['ns'] . '/' . $n['send'] );
	}

	/** The plain address (no REST API): the home page with this site's own random parameter. */
	public static function plain_send_url(): string {
		return add_query_arg( self::names()['send'], '1', home_url( '/' ) );
	}

	/** Where visits go: the REST address, or the plain one when this site's REST API turned visits away. */
	public static function send_url(): string {
		return 'closed' === get_option( self::REST_STATE ) ? self::plain_send_url() : self::rest_send_url();
	}

	/** Visits sent to the plain address: passed on like the REST route does. */
	public function plain_send(): void {
		if ( 'post' !== sanitize_key( wp_unslash( (string) ( $_SERVER['REQUEST_METHOD'] ?? '' ) ) ) || ! self::active() || ! isset( $_GET[ self::names()['send'] ] ) ) { // phpcs:ignore WordPress.Security.NonceVerification -- a public endpoint, checked by site key.
			return;
		}
		// The visit's JSON, read raw (at most MAX_BODY bytes) and checked field by field in clean_body().
		$body = (string) file_get_contents( 'php://input', false, null, 0, self::MAX_BODY + 1 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		$this->forward_body( $body );
	}

	/**
	 * A REST API closed to visitors: this plugin's own routes stay open. They take only this site's
	 * own visits (checked by its key), so nothing else is opened.
	 *
	 * @param mixed $result The authentication result so far (an error when another plugin refused).
	 * @return mixed
	 */
	public static function open_own_routes( $result ) {
		if ( ! is_wp_error( $result ) || ! self::active() ) {
			return $result;
		}
		$route = (string) ( $GLOBALS['wp']->query_vars['rest_route'] ?? '' );
		if ( '' === $route && isset( $_SERVER['REQUEST_URI'] ) ) {
			$path   = (string) wp_parse_url( esc_url_raw( wp_unslash( (string) $_SERVER['REQUEST_URI'] ) ), PHP_URL_PATH );
			$prefix = '/' . trim( rest_get_url_prefix(), '/' ) . '/';
			$at     = strpos( $path, $prefix );
			$route  = false === $at ? '' : '/' . substr( $path, $at + strlen( $prefix ) );
		}
		$n = self::names();
		return in_array( untrailingslashit( $route ), array( '/' . $n['ns'] . '/' . $n['send'], '/' . $n['ns'] . '/' . $n['file'] ), true ) ? null : $result;
	}

	/**
	 * Sends a setup check to this site's own REST address, as a visitor's browser would: when the
	 * REST API turns it away (401, 403, 404: a security plugin, or the REST API turned off), visits
	 * go to the plain address from then on. Runs once a day and with Check connection.
	 *
	 * @return string 'open', 'closed', or '' when the check could not run.
	 */
	public static function check_rest(): string {
		if ( ! self::active() ) {
			return '';
		}
		$s   = Nahnu_Analytics_Connector::settings();
		$res = wp_remote_post(
			self::rest_send_url(),
			array(
				'timeout'     => 10,
				'redirection' => 0,
				'body'        => (string) wp_json_encode( array( 'k' => $s['key'], 'n' => 'p', 'u' => home_url( '/' ) ) ),
				'headers'     => array( 'Content-Type' => 'text/plain' ),
				'user-agent'  => 'Mozilla/5.0 (compatible; site check)',
			)
		);
		if ( is_wp_error( $res ) ) {
			return '';
		}
		$code  = (int) wp_remote_retrieve_response_code( $res );
		$state = $code >= 200 && $code < 300 ? 'open' : ( in_array( $code, array( 401, 403, 404 ), true ) ? 'closed' : '' );
		if ( '' !== $state && get_option( self::REST_STATE ) !== $state ) {
			update_option( self::REST_STATE, $state, true );
		}
		return $state;
	}

	/**
	 * Where the page loads the script from, and where it sends visits.
	 *
	 * @return array{src: string, send: string}
	 */
	public static function urls(): array {
		$n   = self::names();
		$src = add_query_arg( 'v', self::script_version(), rest_url( $n['ns'] . '/' . $n['file'] ) );
		return array(
			'src'  => $src,
			'send' => self::send_url(),
		);
	}

	/**
	 * The visit route's path, for Bunny Shield's exceptions (while the first-party option is on).
	 *
	 * @param mixed $urls
	 */
	public static function bunny_paths( $urls ): array {
		$urls = (array) $urls;
		if ( self::active() ) {
			$rest   = '/' . trim( (string) wp_parse_url( rest_url( self::names()['ns'] ), PHP_URL_PATH ), '/' );
			$urls[] = $rest . '/*';
		}
		return array_values( array_unique( $urls ) );
	}

	/** The exceptions changed (first-party turned on or off): Bunny redeploys its rules within minutes. */
	public static function bunny_rules(): void {
		if ( ! apply_filters( 'wpbc_is_connected', false ) ) {
			return;
		}
		$want = implode( ',', self::bunny_paths( array() ) );
		if ( (string) get_option( 'nahnu_analytics_connector_proxy_bunny', '' ) !== $want ) {
			do_action( 'wpbc_mark_rules_stale', 'Nahnu Analytics Connector: the first-party visit address' );
			update_option( 'nahnu_analytics_connector_proxy_bunny', $want, false );
		}
	}

	public function routes(): void {
		register_rest_route(
			'nahnu-analytics-connector/v1',
			'/where',
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'where' ),
				'permission_callback' => static fn(): bool => current_user_can( 'manage_options' ),
			)
		);
		if ( ! self::active() ) {
			return;
		}
		$n = self::names();
		register_rest_route(
			$n['ns'],
			'/' . $n['send'],
			array(
				'methods'             => 'POST',
				'callback'            => array( $this, 'forward' ),
				'permission_callback' => '__return_true',
			)
		);
		register_rest_route(
			$n['ns'],
			'/' . $n['file'],
			array(
				'methods'             => 'GET',
				'callback'            => array( $this, 'serve_script' ),
				'permission_callback' => '__return_true',
			)
		);
	}

	/** The tracking script (this plugin's own copy, see script()). */
	public function serve_script(): void {
		$js = self::script();
		if ( '' === $js ) {
			status_header( 404 );
			exit;
		}
		status_header( 200 );
		header( 'Content-Type: application/javascript; charset=utf-8' );
		// The address changes with the script (?v=), so browsers and caches may keep it a day.
		header( 'Cache-Control: public, max-age=86400' );
		header( 'X-Content-Type-Options: nosniff' );
		echo $js; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- this plugin's own script file, with values checked in script().
		exit;
	}

	/**
	 * Headers for the edge: this site's secret, the visitor's address and, when Cloudflare is in front
	 * of the site, the country, region and city it saw.
	 *
	 * @return array<string, string>
	 */
	public static function edge_headers(): array {
		$ip = self::client_ip();
		// Location headers count when Cloudflare is in front of the site (directly or behind the
		// host's own proxy, which keeps Cloudflare's headers).
		$cf = self::via_cloudflare() || ( self::trust_headers() && ! empty( $_SERVER['HTTP_CF_CONNECTING_IP'] ) );
		// Two Cloudflare layers: the inner one saw the outer one, so its country and city describe a
		// Cloudflare machine. Send none; the edge places the visitor from the address instead.
		$cf_ip = isset( $_SERVER['HTTP_CF_CONNECTING_IP'] ) ? trim( sanitize_text_field( wp_unslash( (string) $_SERVER['HTTP_CF_CONNECTING_IP'] ) ) ) : '';
		if ( '' !== $cf_ip && self::in_ranges( $cf_ip, self::CLOUDFLARE ) ) {
			$cf = false;
		}
		$cc = $cf && isset( $_SERVER['HTTP_CF_IPCOUNTRY'] ) ? strtoupper( substr( sanitize_text_field( wp_unslash( (string) $_SERVER['HTTP_CF_IPCOUNTRY'] ) ), 0, 2 ) ) : '';
		// Cloudflare's "Add visitor location headers" (cf-region, cf-ipcity), or the request header rule
		// the main plugin adds when Cloudflare refuses that (x-nq-region, x-nq-city).
		$rg = $cf ? self::header( 'HTTP_CF_REGION', 'HTTP_X_NQ_REGION' ) : '';
		$ct = $cf ? self::header( 'HTTP_CF_IPCITY', 'HTTP_X_NQ_CITY' ) : '';
		$s       = Nahnu_Analytics_Connector::settings();
		$headers = array(
			'Content-Type' => 'text/plain',
			'X-Nq-Proxy'   => $s['secret'],
			'X-Nq-Ip'      => $ip,
		);
		// The browser's own brand list and languages, for the platform's bot checks (a user agent
		// swapped in by a script lists another version than the browser's brand list).
		foreach ( array( 'Sec-CH-UA' => 'HTTP_SEC_CH_UA', 'Accept-Language' => 'HTTP_ACCEPT_LANGUAGE' ) as $name => $key ) {
			if ( ! empty( $_SERVER[ $key ] ) ) {
				$headers[ $name ] = substr( sanitize_text_field( wp_unslash( (string) $_SERVER[ $key ] ) ), 0, 300 );
			}
		}
		if ( preg_match( '/^[A-Z]{2}$/', $cc ) ) {
			$headers['X-Nq-Cc'] = $cc;
			if ( '' !== $rg ) {
				$headers['X-Nq-Rg'] = rawurlencode( $rg );
				if ( '' !== $ct ) {
					$headers['X-Nq-Ct'] = rawurlencode( $ct );
				}
			}
		}
		return $headers;
	}

	/**
	 * Location check (settings page): sends a test visit the way real visits go and returns what
	 * every source says about the person checking. Nothing is recorded.
	 */
	public function where( WP_REST_Request $request ): WP_REST_Response {
		$s    = Nahnu_Analytics_Connector::settings();
		[ $ip, $from ] = self::client_ip_with_source();
		$seen = array(
			'remote'  => sanitize_text_field( wp_unslash( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) ) ),
			'ip'      => $ip,
			'from'    => $from,
			'trust'   => (bool) $s['trust'],
			'headers' => array_filter(
				array(
					'CF-Connecting-IP' => self::header( 'HTTP_CF_CONNECTING_IP' ),
					'CF-IPCountry'     => self::header( 'HTTP_CF_IPCOUNTRY' ),
					'cf-region'        => self::header( 'HTTP_CF_REGION', 'HTTP_X_NQ_REGION' ),
					'cf-ipcity'        => self::header( 'HTTP_CF_IPCITY', 'HTTP_X_NQ_CITY' ),
					'X-Forwarded-For'  => self::header( 'HTTP_X_FORWARDED_FOR' ),
					'X-Real-IP'        => self::header( 'HTTP_X_REAL_IP' ),
					'True-Client-IP'   => self::header( 'HTTP_TRUE_CLIENT_IP' ),
				)
			),
		);
		// Signed in with a role this site does not count: the tracker is not even added for you.
		$user               = wp_get_current_user();
		$seen['skipRoles'] = $user->exists() ? array_values( array_intersect( (array) $user->roles, $s['exclude'] ) ) : array();
		if ( '' === $s['receive'] || '' === $s['secret'] ) {
			return new WP_REST_Response( array( 'site' => $seen, 'error' => __( 'This connection code is too old for the check. Ask your agency for the site\'s code again.', 'nahnu-analytics-connector' ) ) );
		}
		$res  = wp_remote_post(
			self::upstream() . $s['receive'],
			array(
				'body'        => (string) wp_json_encode(
					array(
						'k' => $s['key'],
						'n' => 'p',
						'v' => 1,
						'u' => home_url( '/' ),
						// The browser's window width and what the tracker would see of it, for the bot rules.
						'w' => min( 10000, (int) $request->get_param( 'w' ) ) > 0 ? min( 10000, (int) $request->get_param( 'w' ) ) : 1280,
						'b' => max( 0, min( 255, (int) $request->get_param( 'b' ) ) ),
						'z' => substr( sanitize_text_field( (string) $request->get_param( 'z' ) ), 0, 64 ),
						// The place ticket the browser fetched from the tracking domain, if it could.
						'g' => preg_match( '/^[A-Za-z0-9_-]{1,600}\.[A-Za-z0-9_-]{20,40}$/', (string) $request->get_param( 'g' ) ) ? (string) $request->get_param( 'g' ) : '',
					)
				),
				'headers'     => self::edge_headers(),
				'user-agent'  => isset( $_SERVER['HTTP_USER_AGENT'] ) ? substr( sanitize_text_field( wp_unslash( (string) $_SERVER['HTTP_USER_AGENT'] ) ), 0, 512 ) : 'Mozilla/5.0',
				'timeout'     => 10,
				'redirection' => 0,
			)
		);
		$edge = is_wp_error( $res ) ? null : json_decode( (string) wp_remote_retrieve_body( $res ), true );
		if ( ! is_array( $edge ) ) {
			$why = is_wp_error( $res ) ? $res->get_error_message() : sprintf( 'HTTP %d', (int) wp_remote_retrieve_response_code( $res ) );
			/* translators: %s: error */
			return new WP_REST_Response( array( 'site' => $seen, 'error' => sprintf( __( 'The tracking domain did not answer the check (%s). The agency may need to update the platform.', 'nahnu-analytics-connector' ), $why ) ) );
		}
		return new WP_REST_Response( array( 'site' => $seen, 'edge' => $edge ) );
	}

	/** Answers the browser straight away, then passes the visit on to the edge. */
	public function forward( WP_REST_Request $request ): void {
		$this->forward_body( (string) $request->get_body() );
	}

	/**
	 * A visit from the tracking script, checked and rebuilt field by field: only this site's own
	 * visits (its site key), only the known kinds, page and referrer addresses as web addresses, and
	 * every other value as short plain text (no HTML) or a number. Null when the body is not a visit.
	 *
	 * @return array<string, mixed>|null
	 */
	public static function clean_body( string $body ): ?array {
		if ( '' === $body || strlen( $body ) > self::MAX_BODY ) {
			return null;
		}
		$data = json_decode( $body, true );
		if ( ! is_array( $data )
			|| ( $data['k'] ?? null ) !== Nahnu_Analytics_Connector::settings()['key']
			|| ! in_array( $data['n'] ?? null, array( 'v', 'x', 'o', 'f', 's', 'c', 'p', 'e', 'w', 'b', 'y', 'r', 'k', 'z', 'h', 'q', 'u' ), true )
			|| ! is_string( $data['u'] ?? null ) ) {
			return null;
		}
		// The page and the page that linked to it: web addresses only, checked on their own.
		$urls = array();
		foreach ( array( 'u', 'r' ) as $url ) {
			if ( isset( $data[ $url ] ) && is_string( $data[ $url ] ) ) {
				$urls[ $url ] = '' === $data[ $url ] ? '' : mb_substr( sanitize_url( $data[ $url ], array( 'http', 'https' ) ), 0, 2000 );
			}
			unset( $data[ $url ] );
		}
		$clean = self::clean_value( $data, 0 );
		if ( ! is_array( $clean ) ) {
			return null;
		}
		$clean = $urls + $clean;
		return '' !== ( $clean['u'] ?? '' ) ? $clean : null;
	}

	/**
	 * One value of a visit: plain text (valid UTF-8, HTML tags and control characters taken out, at
	 * most 2,000 characters), a number or true/false, or a list or map of those (names of letters,
	 * digits, _ . -; four levels).
	 *
	 * @param mixed $value
	 * @return mixed Null when the value is left out.
	 */
	private static function clean_value( $value, int $depth ) {
		if ( is_string( $value ) ) {
			$value = wp_strip_all_tags( wp_check_invalid_utf8( $value, true ) );
			return mb_substr( (string) preg_replace( '/[\x00-\x1F\x7F]/u', '', $value ), 0, 2000 );
		}
		if ( is_int( $value ) || is_float( $value ) ) {
			return is_finite( (float) $value ) ? $value : null;
		}
		if ( is_bool( $value ) ) {
			return $value;
		}
		if ( ! is_array( $value ) || $depth >= 4 ) {
			return null;
		}
		$out  = array();
		// A list (keys 0, 1, 2…) or a map. (array_is_list() needs PHP 8.1; this plugin runs on 8.0.)
		$list = array() === $value || array_keys( $value ) === range( 0, count( $value ) - 1 );
		foreach ( $value as $k => $v ) {
			if ( ! $list && ! preg_match( '/^[A-Za-z0-9_.-]{1,64}$/', (string) $k ) ) {
				continue;
			}
			$v = self::clean_value( $v, $depth + 1 );
			if ( null === $v ) {
				continue;
			}
			if ( $list ) {
				$out[] = $v;
			} else {
				$out[ (string) $k ] = $v;
			}
		}
		return $out;
	}

	/** Passes a visit on (from the REST route, or the plain address when the REST API is closed). */
	public function forward_body( string $body ): void {
		$data = self::clean_body( $body );
		$ok   = null !== $data;
		$body = $ok ? (string) wp_json_encode( $data ) : '';
		$ua      = isset( $_SERVER['HTTP_USER_AGENT'] ) ? substr( sanitize_text_field( wp_unslash( (string) $_SERVER['HTTP_USER_AGENT'] ) ), 0, 512 ) : '';
		$s       = Nahnu_Analytics_Connector::settings();
		// A page view is answered with the add-on's address when the site has extra features on. The
		// address is kept for ten minutes, so page views are only held up while it is looked up.
		$addon = get_transient( 'nahnu_analytics_connector_addon' );
		if ( $ok && 'v' === ( $data['n'] ?? '' ) && false === $addon ) {
			$res  = wp_remote_post(
				self::upstream() . $s['receive'],
				array(
					'body'        => $body,
					'headers'     => self::edge_headers(),
					'user-agent'  => $ua,
					'timeout'     => 3,
					'redirection' => 0,
				)
			);
			$back = is_wp_error( $res ) ? '' : trim( (string) wp_remote_retrieve_body( $res ) );
			$back = self::addon_url( $back );
			if ( ! is_wp_error( $res ) ) {
				set_transient( 'nahnu_analytics_connector_addon', $back, 10 * MINUTE_IN_SECONDS );
			}
			status_header( 202 );
			header( 'Content-Type: text/plain; charset=utf-8' );
			header( 'Cache-Control: no-store' );
			echo esc_url_raw( $back ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- a checked address, as plain text.
			exit;
		}
		if ( $ok && 'v' === ( $data['n'] ?? '' ) && '' !== $addon ) {
			// Known address: answer with it now, forward after (below).
			status_header( 202 );
			header( 'Content-Type: text/plain; charset=utf-8' );
			header( 'Cache-Control: no-store' );
			echo esc_url_raw( (string) $addon ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- a checked address, as plain text.
			$this->forward_after( $body, $ua );
		}
		status_header( $ok ? 202 : 400 );
		header( 'Content-Type: text/plain; charset=utf-8' );
		header( 'Cache-Control: no-store' );
		if ( ! $ok ) {
			exit;
		}
		$this->forward_after( $body, $ua );
	}

	/** Lets the browser go, then passes the visit on to the edge. */
	private function forward_after( string $body, string $ua ): void {
		$s       = Nahnu_Analytics_Connector::settings();
		$headers = self::edge_headers();
		if ( function_exists( 'fastcgi_finish_request' ) ) {
			fastcgi_finish_request(); // The visitor's browser is done; the forward happens after.
		}
		$res = wp_remote_post(
			self::upstream() . $s['receive'],
			array(
				'body'        => $body,
				'headers'     => $headers,
				'user-agent'  => $ua,
				'timeout'     => 3,
				'redirection' => 0,
			)
		);
		exit;
	}

	/** The add-on's address from the edge, or '' (http only when the edge itself is http, on a test install). */
	public static function addon_url( string $back ): string {
		$scheme = str_starts_with( self::upstream(), 'http://' ) ? 'https?' : 'https';
		return preg_match( '#^' . $scheme . '://[A-Za-z0-9.:-]+/[A-Za-z0-9/._-]+\?a=[a-z]{1,10}$#', $back ) ? $back : '';
	}

	/**
	 * The visitor's address. Behind Cloudflare or a load balancer, REMOTE_ADDR is the proxy's, so the
	 * usual forwarding headers come first. Used only to count unique visitors; never stored.
	 */
	/** Cloudflare's published edge ranges (https://www.cloudflare.com/ips/). */
	private const CLOUDFLARE = array(
		'173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
		'190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
		'104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
		'2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
	);

	/** Private and local ranges: a load balancer or reverse proxy in front of this server. */
	private const PRIVATE = array( '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '100.64.0.0/10', 'fc00::/7', '::1/128' );

	public static function in_ranges( string $ip, array $ranges ): bool {
		$bin = filter_var( $ip, FILTER_VALIDATE_IP ) ? inet_pton( $ip ) : false;
		if ( false === $bin ) {
			return false;
		}
		foreach ( $ranges as $range ) {
			[ $net, $bits ] = explode( '/', $range ) + array( 1 => '' );
			$nbin           = filter_var( $net, FILTER_VALIDATE_IP ) ? inet_pton( $net ) : false;
			if ( false === $nbin || strlen( $nbin ) !== strlen( $bin ) ) {
				continue;
			}
			$bits  = '' === $bits ? strlen( $bin ) * 8 : (int) $bits;
			$bytes = intdiv( $bits, 8 );
			if ( substr( $bin, 0, $bytes ) !== substr( $nbin, 0, $bytes ) ) {
				continue;
			}
			$rest = $bits % 8;
			if ( 0 === $rest || ( ( ord( $bin[ $bytes ] ) ^ ord( $nbin[ $bytes ] ) ) & ( 0xff << ( 8 - $rest ) ) & 0xff ) === 0 ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Is this request coming through Cloudflare (or a private proxy in front of the server)?
	 * Only then are Cloudflare's headers and X-Forwarded-For believed: anyone can send them straight
	 * to a server that is not behind Cloudflare.
	 */
	/** The first of these request headers that is set, trimmed to 80 characters. */
	private static function header( string ...$keys ): string {
		foreach ( $keys as $k ) {
			if ( ! empty( $_SERVER[ $k ] ) ) {
				return substr( sanitize_text_field( wp_unslash( (string) $_SERVER[ $k ] ) ), 0, 80 );
			}
		}
		return '';
	}

	public static function via_cloudflare(): bool {
		$remote = sanitize_text_field( wp_unslash( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) ) );
		$trusted = self::in_ranges( $remote, self::CLOUDFLARE ) || self::in_ranges( $remote, self::PRIVATE );
		/**
		 * Filters whether REMOTE_ADDR is Cloudflare or a private proxy in front of this server.
		 *
		 * @param bool   $trusted
		 * @param string $remote  REMOTE_ADDR.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_is_proxy', $trusted, $remote );
	}

	/**
	 * The visitor's address, read the way open-source analytics tools do: the forwarding headers that hosts, CDNs and
	 * load balancers add (CF-Connecting-IP, True-Client-IP, X-Real-IP, X-Forwarded-For, Forwarded),
	 * first public address wins, then REMOTE_ADDR.
	 *
	 * Many hosts put their own proxy (with a public address) in front of PHP, so REMOTE_ADDR alone is
	 * often the host's machine, not the visitor: every visitor then looked like one person in the
	 * host's country. A forged header only changes how that one visit is counted.
	 */
	public static function client_ip(): string {
		return self::client_ip_with_source()[0];
	}

	/** @return array{0: string, 1: string} address, and the header it came from. */
	public static function client_ip_with_source(): array {
		$remote = sanitize_text_field( wp_unslash( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) ) );
		$ip     = filter_var( $remote, FILTER_VALIDATE_IP ) ? $remote : '';
		$from   = 'REMOTE_ADDR';
		// Through Cloudflare (or a private load balancer) the headers come from the proxy, so they are
		// read even with the setting off.
		if ( self::trust_headers() || self::via_cloudflare() ) {
			$found = self::forwarded_ip();
			if ( null !== $found ) {
				[ $ip, $from ] = $found;
			}
		}
		/**
		 * Filters the visitor address sent to the edge for counting unique visitors.
		 *
		 * @param string $ip
		 */
		return array( (string) apply_filters( 'nahnu_analytics_connector_client_ip', $ip ), $from );
	}

	/**
	 * Whether forwarding headers are read: the "Trust proxy headers" setting, on by default, the way
	 * other open-source analytics tools read them. Off: only from a proxy this site has seen (Cloudflare, a private
	 * network, or the host's own proxy learned from signed-in visits).
	 */
	private static function trust_headers(): bool {
		$remote = sanitize_text_field( wp_unslash( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) ) );
		$on     = class_exists( 'Nahnu_Analytics_Connector' ) ? Nahnu_Analytics_Connector::settings()['trust'] : true;
		$on     = $on || self::via_cloudflare() || self::in_ranges( $remote, self::learned() );
		/**
		 * Filters whether forwarding headers (CF-Connecting-IP, X-Forwarded-For…) are read.
		 *
		 * @param bool   $trusted
		 * @param string $remote  REMOTE_ADDR.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_trust_proxy', $on, $remote );
	}

	/**
	 * The forwarded visitor address, in the order open-source analytics tools read it: CF-Connecting-IP,
	 * True-Client-IP, X-Real-IP, X-Forwarded-For (the first entry is the visitor), Forwarded.
	 * Private addresses and Cloudflare's own are skipped.
	 *
	 * @return array{0: string, 1: string}|null
	 */
	private static function forwarded_ip(): ?array {
		$names = array(
			'HTTP_CF_CONNECTING_IP' => 'CF-Connecting-IP',
			'HTTP_TRUE_CLIENT_IP'   => 'True-Client-IP',
			'HTTP_X_REAL_IP'        => 'X-Real-IP',
			'HTTP_X_FORWARDED_FOR'  => 'X-Forwarded-For',
			'HTTP_X_CLIENT_IP'      => 'X-Client-IP',
			'HTTP_FORWARDED'        => 'Forwarded',
		);
		foreach ( $names as $key => $label ) {
			if ( empty( $_SERVER[ $key ] ) ) {
				continue;
			}
			$raw = sanitize_text_field( wp_unslash( (string) $_SERVER[ $key ] ) );
			foreach ( explode( ',', $raw ) as $part ) {
				$part = trim( $part );
				if ( 'HTTP_FORWARDED' === $key ) {
					if ( ! preg_match( '/for="?\[?([0-9a-fA-F:.]+)/i', $part, $m ) ) {
						continue;
					}
					$part = $m[1];
				}
				$part = self::strip_port( $part );
				if ( self::is_public( $part ) ) {
					return array( $part, $label );
				}
			}
		}
		return null;
	}

	/** @return list<string> The host's own proxies, as networks (learned from signed-in visits). */
	public static function learned(): array {
		$v = get_option( 'nahnu_analytics_connector_proxies' );
		return is_array( $v ) ? array_values( array_filter( $v, 'is_string' ) ) : array();
	}

	/**
	 * A signed-in person's request came through this site's real path, so a public REMOTE_ADDR that
	 * arrives with forwarding headers is the host's proxy. Its network (/24, or /48 for IPv6) is
	 * remembered, up to 16 of them.
	 */
	public static function learn_proxy(): void {
		if ( ! is_user_logged_in() || ! current_user_can( 'edit_posts' ) ) {
			return;
		}
		$remote = sanitize_text_field( wp_unslash( (string) ( $_SERVER['REMOTE_ADDR'] ?? '' ) ) );
		if ( ! self::is_public( $remote ) || ( empty( $_SERVER['HTTP_X_FORWARDED_FOR'] ) && empty( $_SERVER['HTTP_X_REAL_IP'] ) && empty( $_SERVER['HTTP_CF_CONNECTING_IP'] ) && empty( $_SERVER['HTTP_TRUE_CLIENT_IP'] ) && empty( $_SERVER['HTTP_FORWARDED'] ) ) ) {
			return;
		}
		$net = self::network( $remote );
		$all = self::learned();
		if ( '' === $net || in_array( $net, $all, true ) ) {
			return;
		}
		array_unshift( $all, $net );
		update_option( 'nahnu_analytics_connector_proxies', array_slice( $all, 0, 16 ), true );
	}

	public static function network( string $ip ): string {
		$bin = filter_var( $ip, FILTER_VALIDATE_IP ) ? inet_pton( $ip ) : false;
		if ( false === $bin ) {
			return '';
		}
		if ( 4 === strlen( $bin ) ) {
			return inet_ntop( substr( $bin, 0, 3 ) . "\0" ) . '/24';
		}
		return inet_ntop( substr( $bin, 0, 6 ) . str_repeat( "\0", 10 ) ) . '/48';
	}

	/** "1.2.3.4:5678" → "1.2.3.4"; "[2001:db8::1]:443" → "2001:db8::1". */
	private static function strip_port( string $v ): string {
		if ( preg_match( '/^\[([0-9a-fA-F:.]+)\](?::\d+)?$/', $v, $m ) ) {
			return $m[1];
		}
		if ( preg_match( '/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/', $v, $m ) ) {
			return $m[1];
		}
		return $v;
	}

	private static function is_public( string $ip ): bool {
		// Cloudflare's own addresses are a proxy hop (a site behind two Cloudflare layers), never the visitor.
		return false !== filter_var( $ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE )
			&& ! self::in_ranges( $ip, self::PRIVATE )
			&& ! self::in_ranges( $ip, self::CLOUDFLARE );
	}
}
