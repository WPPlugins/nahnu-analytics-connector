<?php
/**
 * The site's stats inside WordPress: Dashboard › Stats, with this site's dashboard,
 * drawn here by the connector itself (assets/view, the same dashboard as the agency's). Its numbers
 * come straight from Cloudflare: the agency turns the stats on for the site, the Worker answers with
 * what the dashboard starts with and a short-lived read token for this site only, and the browser
 * reads from the tracking domain. No frame and no page of the agency's site, so nothing there can
 * stop it showing. The Worker only answers this server, with the site's own secret (from the
 * connection code), so the stats are only seen by someone signed in here ("Open in a new tab" is a
 * full-screen page of this wp-admin, not a public address). The site's administrators can hide it
 * with the "Show the stats in WordPress" switch.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Stats {

	public const SLUG = 'nahnu-analytics-stats';

	public function boot(): void {
		add_action( 'admin_menu', array( $this, 'menu' ) );
		// The dashboard is an ES module.
		add_filter( 'wp_script_attributes', array( self::class, 'module' ) );
		// A new read token for the open page (the Worker's tokens last two hours).
		add_action( 'wp_ajax_nahnu_analytics_connector_view_token', array( $this, 'token' ) );
	}

	/**
	 * What the dashboard starts with, from the Worker (server to server): the site, a read token and
	 * where to read. Null when it cannot be had (then the page says so and links to the stats).
	 *
	 * @return array<string, mixed>|null
	 */
	public static function start( string $view ): ?array {
		$r    = wp_remote_get( $view . '/boot', self::ask() );
		$data = is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ? null : json_decode( (string) wp_remote_retrieve_body( $r ), true );
		return is_array( $data ) && is_string( $data['token'] ?? null ) && is_array( $data['site'] ?? null ) ? $data : null;
	}

	public function token(): void {
		check_ajax_referer( 'nahnu_analytics_connector_view' );
		if ( ! current_user_can( self::capability() ) || ! self::on() || '' === self::view() ) {
			wp_send_json_error( null, 403 );
		}
		$r    = wp_remote_get( self::view() . '/t', self::ask() );
		$data = is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ? null : json_decode( (string) wp_remote_retrieve_body( $r ), true );
		if ( ! is_array( $data ) || ! is_string( $data['token'] ?? null ) ) {
			// Turned off, or moved: the next page load asks for the current address.
			delete_transient( 'nahnu_analytics_connector_view_check' );
			wp_send_json_error( null, 410 );
		}
		wp_send_json( array( 'token' => $data['token'], 'exp' => (int) $data['exp'] ) );
	}

	/** A request to the Worker for this site's stats: with the site's own secret, which only this server has. */
	public static function ask(): array {
		return array(
			'timeout'     => 8,
			'redirection' => 0,
			'headers'     => array( 'X-Nq-Proxy' => Nahnu_Analytics_Connector::settings()['secret'] ),
		);
	}

	/** Who sees the stats page: administrators, unless a filter says otherwise (editors, say). */
	public static function capability(): string {
		/**
		 * Filters the capability needed to see the stats page in wp-admin.
		 *
		 * @param string $cap Default manage_options.
		 */
		return (string) apply_filters( 'nahnu_analytics_connector_stats_cap', 'manage_options' );
	}

	/** Whether the page is shown: connected, and not switched off on this site. */
	public static function on(): bool {
		return Nahnu_Analytics_Connector::connected() && Nahnu_Analytics_Connector::settings()['stats'];
	}

	public function menu(): void {
		// Only once the agency has turned the dashboard on for this site (checked from time to time).
		if ( ! self::on() ) {
			return;
		}
		self::recheck();
		if ( '' === self::view() ) {
			return;
		}
		$hook = add_dashboard_page(
			Nahnu_Analytics_Connector_Brand::name(),
			__( 'Stats', 'nahnu-analytics-connector' ),
			self::capability(),
			self::SLUG,
			array( $this, 'render' )
		);
		if ( $hook ) {
			add_action( 'load-' . $hook, array( $this, 'load' ) );
		}
	}

	/** This page's address in wp-admin. */
	public static function page_url(): string {
		return admin_url( 'index.php?page=' . self::SLUG );
	}

	/** @var array<string, mixed>|null What the dashboard starts with (null: it cannot be shown now). */
	private ?array $start = null;

	/**
	 * Before the page: what the dashboard starts with, and its styles and scripts. "Open in a new
	 * tab" is the same page full screen, drawn here before WordPress draws its menu.
	 */
	public function load(): void {
		if ( ! current_user_can( self::capability() ) ) {
			return;
		}
		$full = ! empty( $_GET['full'] ); // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- only chooses how the page is shown.
		$this->prepare( $full );
		if ( ! $full ) {
			add_action(
				'admin_enqueue_scripts',
				static function (): void {
					wp_enqueue_style( 'nahnu-analytics-connector-stats' );
					if ( wp_script_is( 'nahnu-analytics-connector-view', 'registered' ) ) {
						wp_enqueue_style( 'nahnu-analytics-connector-view' );
						wp_enqueue_script( 'nahnu-analytics-connector-view' );
					}
				}
			);
			return;
		}
		nocache_headers();
		header( 'X-Frame-Options: SAMEORIGIN' );
		$styles = array( 'nahnu-analytics-connector-stats' );
		if ( wp_script_is( 'nahnu-analytics-connector-view', 'registered' ) ) {
			$styles[] = 'nahnu-analytics-connector-view';
		}
		?>
<!doctype html>
<html <?php language_attributes(); ?>>
<head>
	<meta charset="<?php bloginfo( 'charset' ); ?>">
	<meta name="viewport" content="width=device-width,initial-scale=1">
	<meta name="robots" content="noindex,nofollow">
	<title><?php echo esc_html( Nahnu_Analytics_Connector_Brand::name() . ' · ' . get_bloginfo( 'name' ) ); ?></title>
	<?php wp_print_styles( $styles ); ?>
</head>
<body class="nac-stats-full">
		<?php
		$this->dashboard();
		if ( wp_script_is( 'nahnu-analytics-connector-view', 'registered' ) ) {
			wp_print_scripts( array( 'nahnu-analytics-connector-view' ) );
		}
		?>
</body>
</html>
		<?php
		exit;
	}

	/**
	 * Asks the Worker for what the dashboard starts with, and registers its styles and scripts.
	 */
	private function prepare( bool $full ): void {
		$url = plugin_dir_url( NAHNU_ANALYTICS_CONNECTOR_FILE ) . 'assets/';
		wp_register_style( 'nahnu-analytics-connector-stats', $url . 'stats.css', array(), NAHNU_ANALYTICS_CONNECTOR_VERSION );
		self::recheck();
		$view = self::view();
		if ( '' === $view ) {
			return;
		}
		$start = self::start( $view );
		if ( null === $start ) {
			// Perhaps an old address: ask for the current one, and try once more.
			self::recheck( true );
			$view  = self::view();
			$start = '' === $view ? null : self::start( $view );
		}
		$this->start = $start;
		if ( null === $start ) {
			return;
		}
		$page   = self::page_url();
		$accent = is_string( $start['accent'] ?? null ) && preg_match( '/^#[0-9A-Fa-f]{6}$/', $start['accent'] ) ? $start['accent'] : '';
		$boot   = array_merge(
			$start,
			array(
				// The token comes again through WordPress: the Worker's /t, asked by this server.
				'renew' => add_query_arg( array( 'action' => 'nahnu_analytics_connector_view_token', '_wpnonce' => wp_create_nonce( 'nahnu_analytics_connector_view' ) ), admin_url( 'admin-ajax.php' ) ),
				'open'  => $full ? '' : add_query_arg( 'full', '1', $page ),
				'back'  => $full ? $page : '',
			)
		);
		wp_register_style( 'nahnu-analytics-connector-view', $url . 'view/view.css', array(), NAHNU_ANALYTICS_CONNECTOR_VERSION );
		if ( $accent ) {
			wp_add_inline_style( 'nahnu-analytics-connector-view', ':root{--na-brand:' . $accent . ';--na-brand-on:' . self::on_color( $accent ) . '}' );
		}
		wp_register_script( 'nahnu-analytics-connector-view', $url . 'view/view.js', array(), NAHNU_ANALYTICS_CONNECTOR_VERSION, true );
		// Light, dark or the computer's setting, as chosen last time; and what the dashboard starts with.
		wp_add_inline_script(
			'nahnu-analytics-connector-view',
			"try{var t=localStorage.getItem('na-theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-na-theme',t)}catch(e){}"
			. 'window.NahnuView = ' . wp_json_encode( $boot, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';',
			'before'
		);
	}

	/**
	 * The dashboard's script tag is an ES module.
	 *
	 * @param array<string, mixed> $attributes
	 * @return array<string, mixed>
	 */
	public static function module( $attributes ): array {
		$attributes = (array) $attributes;
		if ( 'nahnu-analytics-connector-view-js' === ( $attributes['id'] ?? '' ) ) {
			$attributes['type'] = 'module';
		}
		return $attributes;
	}

	/** The dashboard address the agency made for this site, or ''. */
	public static function view(): string {
		$o = get_option( Nahnu_Analytics_Connector_Brand::OPTION );
		$v = is_array( $o ) && is_string( $o['view'] ?? null ) ? $o['view'] : '';
		return self::valid( $v ) ? $v : '';
	}

	/** An https address (or http on a local test install, where the edge is http too). */
	public static function valid( string $url ): bool {
		if ( preg_match( '#^https://[^\s<>"\']+$#i', $url ) ) {
			return true;
		}
		return str_starts_with( Nahnu_Analytics_Connector_Proxy::upstream(), 'http://' ) && (bool) preg_match( '#^http://[^\s<>"\']+$#i', $url );
	}

	/**
	 * Asks the edge again whether the agency changed the dashboard: at most every five minutes while
	 * there is none (it may have just been turned on), otherwise once an hour.
	 */
	public static function recheck( bool $now = false ): void {
		if ( $now ) {
			// The page cannot show: the agency may have moved it (a new address); ask straight away, once a minute at most.
			if ( ! get_transient( 'nahnu_analytics_connector_view_now' ) ) {
				set_transient( 'nahnu_analytics_connector_view_now', 1, MINUTE_IN_SECONDS );
				Nahnu_Analytics_Connector_Brand::refresh();
			}
			return;
		}
		$o   = get_option( Nahnu_Analytics_Connector_Brand::OPTION );
		$age = time() - (int) ( is_array( $o ) ? ( $o['at'] ?? 0 ) : 0 );
		// The transient also holds back retries while the edge cannot be reached.
		if ( get_transient( 'nahnu_analytics_connector_view_check' ) || $age < ( '' !== self::view() ? HOUR_IN_SECONDS : 5 * MINUTE_IN_SECONDS ) ) {
			return;
		}
		set_transient( 'nahnu_analytics_connector_view_check', 1, '' !== self::view() ? HOUR_IN_SECONDS : 5 * MINUTE_IN_SECONDS );
		Nahnu_Analytics_Connector_Brand::refresh();
	}

	/** White or dark text on the accent colour, whichever reads better (as the dashboard does). */
	private static function on_color( string $hex ): string {
		$c = array();
		foreach ( array( 1, 3, 5 ) as $i ) {
			$v   = hexdec( substr( $hex, $i, 2 ) ) / 255;
			$c[] = $v <= 0.03928 ? $v / 12.92 : ( ( $v + 0.055 ) / 1.055 ) ** 2.4;
		}
		$lum = 0.2126 * $c[0] + 0.7152 * $c[1] + 0.0722 * $c[2];
		return 1.05 / ( $lum + 0.05 ) >= ( $lum + 0.05 ) / ( 0.0089 + 0.05 ) ? '#ffffff' : '#0e1726';
	}

	public function render(): void {
		if ( ! current_user_can( self::capability() ) ) {
			wp_die( esc_html__( 'Sorry, you are not allowed to see this page.', 'nahnu-analytics-connector' ) );
		}
		?>
		<div class="wrap nac-stats-wrap">
			<h1 class="screen-reader-text"><?php echo esc_html( Nahnu_Analytics_Connector_Brand::name() ); ?></h1>
			<?php $this->dashboard(); ?>
		</div>
		<?php
	}

	/** The dashboard's place (its scripts draw it), or why it cannot be shown. */
	private function dashboard(): void {
		if ( '' === self::view() ) :
			?>
			<div class="nac-stats-msg">
				<p>
					<?php
					$agency = Nahnu_Analytics_Connector_Brand::get()['agency'];
					echo esc_html(
						'' !== $agency
							/* translators: %s: agency name */
							? sprintf( __( 'The stats for this site are not shown in WordPress yet. Ask %s to turn them on for this site (in the analytics app: the site\'s settings › Visibility & sharing).', 'nahnu-analytics-connector' ), $agency )
							: __( 'The stats for this site are not shown in WordPress yet. They are turned on in the analytics app: the site\'s settings › Visibility & sharing › Stats inside the client\'s WordPress.', 'nahnu-analytics-connector' )
					);
					?>
				</p>
			</div>
			<?php
			return;
		endif;
		if ( null === $this->start ) :
			?>
			<div class="nac-stats-msg is-warn">
				<p><?php esc_html_e( 'The stats could not be loaded just now. Reload the page in a moment.', 'nahnu-analytics-connector' ); ?></p>
			</div>
			<?php
			return;
		endif;
		?>
		<div id="nahnu-analytics-app" class="nac-stats-app"></div>
		<?php
	}
}
