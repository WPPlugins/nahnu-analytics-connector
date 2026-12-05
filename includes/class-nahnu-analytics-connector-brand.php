<?php
/**
 * The agency's white label, read from its edge (GET <visit path>?about) and kept here: the name the
 * connector goes by in wp-admin and the Plugins list, the logo, and how to reach the agency.
 *
 * Checked at most twice a day from wp-admin, and straight away on the settings page or after
 * connecting. Nothing is sent: it is a plain GET of public information.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Brand {

	public const OPTION       = 'nahnu_analytics_connector_brand';
	public const DEFAULT_NAME = 'Nahnu Analytics Connector';
	private const STALE       = 12 * HOUR_IN_SECONDS;

	public function boot(): void {
		add_action( 'admin_init', array( self::class, 'maybe_refresh' ) );
		add_filter( 'all_plugins', array( self::class, 'plugins_list' ) );
	}

	/**
	 * @return array{name: string, product: string, logo: string, agency: string, url: string, support: string, email: string, note: string}
	 */
	public static function get(): array {
		$o = get_option( self::OPTION );
		$b = is_array( $o ) && is_array( $o['brand'] ?? null ) ? $o['brand'] : array();
		$s = static fn( string $k ): string => is_string( $b[ $k ] ?? null ) ? $b[ $k ] : '';
		return array(
			'name'    => $s( 'name' ),
			'product' => $s( 'product' ),
			'logo'    => self::https( $s( 'logo' ) ),
			'agency'  => $s( 'agency' ),
			'url'     => self::https( $s( 'url' ) ),
			'support' => self::https( $s( 'support' ) ),
			'email'   => is_email( $s( 'email' ) ) ? $s( 'email' ) : '',
			'note'    => $s( 'note' ),
		);
	}

	public static function on(): bool {
		return '' !== self::get()['name'];
	}

	/** What this plugin is called on this site. */
	public static function name(): string {
		$n = self::get()['name'];
		return '' !== $n ? $n : self::DEFAULT_NAME;
	}

	/** The settings menu label: the agency's name for it, or "Site stats". */
	public static function menu_label(): string {
		return self::on() ? self::name() : __( 'Site stats', 'nahnu-analytics-connector' );
	}

	public static function maybe_refresh(): void {
		if ( ! current_user_can( 'manage_options' ) || wp_doing_ajax() ) {
			return;
		}
		$o = get_option( self::OPTION );
		if ( is_array( $o ) && time() - (int) ( $o['at'] ?? 0 ) < self::STALE ) {
			return;
		}
		self::refresh();
	}

	/** Reads the white label from the agency's edge. Keeps the last good copy on failure. */
	public static function refresh(): bool {
		$s = Nahnu_Analytics_Connector::settings();
		$o = get_option( self::OPTION );
		$o = is_array( $o ) ? $o : array();
		if ( ! Nahnu_Analytics_Connector::connected() || '' === $s['receive'] ) {
			update_option( self::OPTION, array( 'brand' => $o['brand'] ?? array(), 'at' => time() ), false );
			return false;
		}
		// With the site key, the answer also says where this site's dashboard can be shown (the Stats page).
		// The site's own secret: the stats address is only told to this site's server (the key is public).
		$r    = wp_remote_get( Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'] . '?about&k=' . rawurlencode( $s['key'] ), array( 'timeout' => 5, 'redirection' => 0, 'headers' => array( 'X-Nq-Proxy' => $s['secret'] ) ) );
		$data = is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ? null : json_decode( (string) wp_remote_retrieve_body( $r ), true );
		if ( ! is_array( $data ) || ! is_array( $data['brand'] ?? null ) ) {
			// Try again in an hour, not on every page.
			update_option( self::OPTION, array( 'brand' => $o['brand'] ?? array(), 'view' => $o['view'] ?? '', 'at' => time() - self::STALE + HOUR_IN_SECONDS ), true );
			return false;
		}
		$brand = array();
		foreach ( array( 'name', 'product', 'logo', 'agency', 'url', 'support', 'email', 'note' ) as $k ) {
			if ( isset( $data['brand'][ $k ] ) && is_string( $data['brand'][ $k ] ) ) {
				$brand[ $k ] = 'note' === $k ? sanitize_textarea_field( mb_substr( $data['brand'][ $k ], 0, 300 ) ) : sanitize_text_field( mb_substr( $data['brand'][ $k ], 0, 200 ) );
			}
		}
		$view = is_string( $data['view'] ?? null ) && Nahnu_Analytics_Connector_Stats::valid( $data['view'] ) ? esc_url_raw( $data['view'] ) : '';
		update_option( self::OPTION, array( 'brand' => $brand, 'view' => $view, 'at' => time() ), true );
		return true;
	}

	/**
	 * The agency's name and details in the Plugins list.
	 *
	 * @param array<string, array<string, string>> $plugins
	 * @return array<string, array<string, string>>
	 */
	public static function plugins_list( array $plugins ): array {
		$file = plugin_basename( NAHNU_ANALYTICS_CONNECTOR_FILE );
		if ( ! self::on() || ! isset( $plugins[ $file ] ) ) {
			return $plugins;
		}
		$b = self::get();
		$plugins[ $file ]['Name']        = self::name();
		$plugins[ $file ]['Title']       = self::name();
		$plugins[ $file ]['Description'] = '' !== $b['agency']
			/* translators: %s: agency name */
			? sprintf( __( 'Cookie-free site statistics from %s. Counts visits, WooCommerce orders, form sends and missing pages, with no personal data.', 'nahnu-analytics-connector' ), $b['agency'] )
			: __( 'Cookie-free site statistics. Counts visits, WooCommerce orders, form sends and missing pages, with no personal data.', 'nahnu-analytics-connector' );
		if ( '' !== $b['agency'] ) {
			$plugins[ $file ]['Author']     = $b['agency'];
			$plugins[ $file ]['AuthorName'] = $b['agency'];
			$plugins[ $file ]['AuthorURI']  = $b['url'];
			$plugins[ $file ]['PluginURI']  = '' !== $b['support'] ? $b['support'] : $b['url'];
		}
		return $plugins;
	}

	private static function https( string $url ): string {
		return preg_match( '#^https://[^\s<>"\']+$#i', $url ) ? $url : '';
	}
}
