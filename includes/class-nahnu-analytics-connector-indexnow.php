<?php
/**
 * IndexNow: when a public page is published or updated, tell Bing (and the other engines that
 * share IndexNow: Yandex, Seznam, Naver…) so they crawl it soon instead of whenever they next come
 * by. Google does not take part; it reads the sitemap.
 *
 * IndexNow checks that the site owns its key at /<key>.txt on the site: WordPress answers that
 * address itself (no file is written), while this is on. It works on its own: no Nahnu Analytics
 * connection is needed. Nothing is sent from sites that ask search engines not to index them
 * (Settings › Reading), or from local and test addresses.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_IndexNow {

	public const KEY_OPTION  = 'nahnu_analytics_connector_indexnow_key';
	public const LAST_OPTION = 'nahnu_analytics_connector_indexnow_last';
	public const HOOK        = 'nahnu_analytics_connector_indexnow';
	public const ENDPOINT    = 'https://api.indexnow.org/indexnow';

	/** @var list<string> Pages to send when this request ends. */
	private array $queue = array();

	public function boot(): void {
		// The key file, before WordPress looks for a post at that address.
		add_action( 'init', array( $this, 'serve_key' ), 0 );
		add_action( 'transition_post_status', array( $this, 'changed' ), 10, 3 );
		add_action( 'shutdown', array( $this, 'flush' ) );
		add_action( self::HOOK, array( $this, 'send' ) );
	}

	public static function on(): bool {
		$s = Nahnu_Analytics_Connector::settings();
		return ! empty( $s['indexnow'] );
	}

	/** The site's IndexNow key (32 hex characters), made the first time it is needed. */
	public static function key(): string {
		$k = (string) get_option( self::KEY_OPTION, '' );
		if ( ! preg_match( '/^[a-f0-9]{32}$/', $k ) ) {
			$k = bin2hex( random_bytes( 16 ) );
			update_option( self::KEY_OPTION, $k, false );
		}
		return $k;
	}

	public static function key_url(): string {
		return home_url( '/' . self::key() . '.txt' );
	}

	/** Whether a request path is the key file ("/blog/<key>.txt" when WordPress lives in /blog). */
	public static function is_key_path( string $request_path, string $home_path, string $key ): bool {
		$base = rtrim( $home_path, '/' );
		return $request_path === $base . '/' . $key . '.txt';
	}

	public function serve_key(): void {
		if ( ! self::on() ) {
			return;
		}
		$path = (string) wp_parse_url( sanitize_text_field( wp_unslash( (string) ( $_SERVER['REQUEST_URI'] ?? '' ) ) ), PHP_URL_PATH );
		$key  = (string) get_option( self::KEY_OPTION, '' );
		if ( '' === $key || ! self::is_key_path( $path, (string) wp_parse_url( home_url(), PHP_URL_PATH ), $key ) ) {
			return;
		}
		status_header( 200 );
		header( 'Content-Type: text/plain; charset=utf-8' );
		header( 'Cache-Control: public, max-age=86400' );
		echo esc_html( $key );
		exit;
	}

	/**
	 * Whether a page should be sent: published, of a public type, not password protected, and on a
	 * site that lets search engines in.
	 */
	public static function wanted( string $new_status, string $type, bool $viewable, string $password, bool $public_site ): bool {
		return 'publish' === $new_status && $viewable && '' === $password && $public_site && ! in_array( $type, array( 'revision', 'nav_menu_item', 'customize_changeset', 'wp_template', 'wp_template_part', 'wp_global_styles', 'wp_navigation' ), true );
	}

	/** Local and test addresses are never sent. */
	public static function public_host( string $host ): bool {
		$host = strtolower( $host );
		return '' !== $host && 'localhost' !== $host && ! preg_match( '/\.(local|test|localhost|invalid|example)$/', $host ) && ! filter_var( $host, FILTER_VALIDATE_IP );
	}

	/**
	 * @param string   $new_status
	 * @param string   $old_status
	 * @param \WP_Post $post
	 */
	public function changed( $new_status, $old_status, $post ): void {
		if ( ! self::on() || ! is_object( $post ) || wp_is_post_revision( $post ) || wp_is_post_autosave( $post ) ) {
			return;
		}
		if ( ! self::wanted( (string) $new_status, (string) $post->post_type, is_post_type_viewable( (string) $post->post_type ), (string) $post->post_password, '0' !== (string) get_option( 'blog_public', '1' ) ) ) {
			return;
		}
		$url = get_permalink( $post );
		if ( is_string( $url ) && '' !== $url && ! in_array( $url, $this->queue, true ) ) {
			$this->queue[] = $url;
		}
	}

	/** Pages changed in this request go out in one batch, after the page has been answered. */
	public function flush(): void {
		if ( ! $this->queue ) {
			return;
		}
		$urls        = array_slice( $this->queue, 0, 100 );
		$this->queue = array();
		if ( ! wp_next_scheduled( self::HOOK, array( $urls ) ) ) {
			wp_schedule_single_event( time(), self::HOOK, array( $urls ) );
		}
	}

	/**
	 * @param list<string> $urls
	 * @return array{at: int, count: int, code: int, error: string}
	 */
	public function send( $urls ): array {
		$urls = array_values( array_filter( (array) $urls, 'is_string' ) );
		$host = (string) wp_parse_url( home_url(), PHP_URL_HOST );
		if ( ! $urls || ! self::on() ) {
			return array( 'at' => time(), 'count' => 0, 'code' => 0, 'error' => '' );
		}
		/**
		 * Whether this site's address may be sent to IndexNow (local and test addresses are not).
		 *
		 * @param bool   $public
		 * @param string $host
		 */
		if ( ! apply_filters( 'nahnu_analytics_connector_indexnow_public', self::public_host( $host ), $host ) ) {
			$last = array( 'at' => time(), 'count' => 0, 'code' => 0, 'error' => __( 'Not sent: this site has a local or test address.', 'nahnu-analytics-connector' ) );
			update_option( self::LAST_OPTION, $last, false );
			return $last;
		}
		self::key();
		/**
		 * The IndexNow address pages are sent to.
		 *
		 * @param string $endpoint
		 */
		$endpoint = (string) apply_filters( 'nahnu_analytics_connector_indexnow_endpoint', self::ENDPOINT );
		$res      = wp_remote_post(
			$endpoint,
			array(
				'timeout' => 10,
				'headers' => array( 'Content-Type' => 'application/json; charset=utf-8' ),
				'body'    => (string) wp_json_encode(
					array(
						'host'        => $host,
						'key'         => self::key(),
						'keyLocation' => self::key_url(),
						'urlList'     => $urls,
					)
				),
			)
		);
		$code  = is_wp_error( $res ) ? 0 : (int) wp_remote_retrieve_response_code( $res );
		$error = is_wp_error( $res ) ? $res->get_error_message() : ( $code >= 300 ? self::explain( $code ) : '' );
		$last  = array( 'at' => time(), 'count' => count( $urls ), 'code' => $code, 'error' => $error );
		update_option( self::LAST_OPTION, $last, false );
		return $last;
	}

	/** IndexNow's answers in words. */
	public static function explain( int $code ): string {
		switch ( $code ) {
			case 400:
				return __( 'IndexNow did not accept the request.', 'nahnu-analytics-connector' );
			case 403:
				return __( 'IndexNow could not read this site’s key file. A security plugin or cache may be blocking it.', 'nahnu-analytics-connector' );
			case 422:
				return __( 'The pages do not belong to this site’s address.', 'nahnu-analytics-connector' );
			case 429:
				return __( 'Too many pages sent in a short time; later changes are sent as usual.', 'nahnu-analytics-connector' );
		}
		/* translators: %d: HTTP status */
		return sprintf( __( 'IndexNow answered %d.', 'nahnu-analytics-connector' ), $code );
	}

	/** @return array{at: int, count: int, code: int, error: string}|null */
	public static function last(): ?array {
		$l = get_option( self::LAST_OPTION );
		return is_array( $l ) ? $l : null;
	}
}
