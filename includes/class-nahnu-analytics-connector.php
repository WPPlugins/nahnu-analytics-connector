<?php
/**
 * The connector: settings, the snippet, and events from WooCommerce and form plugins.
 *
 * The connection code from the agency holds the script address, the site key and the name of the
 * script's function. Nothing secret: the same values are in the snippet every visitor downloads.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector {

	public const OPTION = 'nahnu_analytics_connector';
	public const SLUG   = 'nahnu-analytics-connector';

	private static ?Nahnu_Analytics_Connector $instance = null;

	public static function instance(): Nahnu_Analytics_Connector {
		return self::$instance ??= new self();
	}

	public function boot(): void {
		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue' ) );
		// Before the footer's scripts are printed (wp_footer, 20), when the page has been drawn.
		add_action( 'wp_footer', array( $this, 'enqueue_events' ), 5 );
		add_filter( 'wp_script_attributes', array( $this, 'script_attributes' ) );
		add_filter( 'wp_inline_script_attributes', array( $this, 'script_attributes' ) );
		// SureForms forms shown on this page, so a send is named after the form's title.
		add_action( 'srfm_localize_conditional_logic_data', array( $this, 'saw_sureform' ) );
		add_action( 'admin_menu', array( $this, 'menu' ) );
		add_action( 'admin_post_nahnu_analytics_connector_save', array( $this, 'handle_save' ) );
		add_action( 'admin_enqueue_scripts', array( $this, 'assets' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( NAHNU_ANALYTICS_CONNECTOR_FILE ), array( $this, 'action_links' ) );
		( new Nahnu_Analytics_Connector_Proxy() )->boot();
		( new Nahnu_Analytics_Connector_Brand() )->boot();
		$this->commerce = new Nahnu_Analytics_Connector_Commerce();
		$this->commerce->boot();
		( new Nahnu_Analytics_Connector_SureCart() )->boot();
		( new Nahnu_Analytics_Connector_Stores() )->boot();
		$this->givewp = new Nahnu_Analytics_Connector_GiveWP();
		$this->givewp->boot();
		$this->forms = new Nahnu_Analytics_Connector_Forms();
		$this->forms->boot();
		( new Nahnu_Analytics_Connector_Events() )->boot();
		( new Nahnu_Analytics_Connector_Stats() )->boot();
		( new Nahnu_Analytics_Connector_IndexNow() )->boot();
		( new Nahnu_Analytics_Connector_Llms() )->boot();
		( new Nahnu_Analytics_Connector_Audit() )->boot();
		( new Nahnu_Analytics_Connector_Consent() )->boot();
		( new Nahnu_Analytics_Connector_History() )->boot();
		( new Nahnu_Analytics_Connector_Short_Links() )->boot();
	}

	private ?Nahnu_Analytics_Connector_Commerce $commerce = null;

	private ?Nahnu_Analytics_Connector_GiveWP $givewp = null;

	// ---- Settings --------------------------------------------------------------------------

	/**
	 * @return array{script: string, key: string, fn: string, site: string, receive: string, secret: string, proxy: bool, exclude: list<string>, woo: bool, surecart: bool, forms: bool, wpgb: bool, notfound: bool, local: bool}
	 */
	public static function settings(): array {
		$s = get_option( self::OPTION, array() );
		$s = is_array( $s ) ? $s : array();
		return array(
			'script'   => (string) ( $s['script'] ?? '' ),
			'key'      => (string) ( $s['key'] ?? '' ),
			'fn'       => (string) ( $s['fn'] ?? 'nq' ),
			'site'     => (string) ( $s['site'] ?? '' ),
			'receive'  => (string) ( $s['receive'] ?? '' ),
			'secret'   => (string) ( $s['secret'] ?? '' ),
			'proxy'    => (bool) ( $s['proxy'] ?? false ),
			'exclude'  => array_values( array_map( 'strval', (array) ( $s['exclude'] ?? array( 'administrator', 'editor', 'shop_manager' ) ) ) ),
			'woo'      => (bool) ( $s['woo'] ?? true ),
			'surecart' => (bool) ( $s['surecart'] ?? true ),
			'fluentcart' => (bool) ( $s['fluentcart'] ?? true ),
			'edd'      => (bool) ( $s['edd'] ?? true ),
			// GiveWP: completed donations with their amount.
			'givewp'   => (bool) ( $s['givewp'] ?? true ),
			'forms'    => (bool) ( $s['forms'] ?? true ),
			// WP Grid Builder: filters, searches and sorts in its grids.
			'wpgb'     => (bool) ( $s['wpgb'] ?? true ),
			// Video players: plays of video and audio in Fluent Player, Presto Player, Bunny Stream, BricksExtras and the page's own <video> and <audio>.
			'media'    => (bool) ( $s['media'] ?? true ),
			'notfound' => (bool) ( $s['notfound'] ?? true ),
			'local'    => (bool) ( $s['local'] ?? false ),
			// Read the visitor's address from proxy headers (X-Forwarded-For…). On by default: most hosts have a proxy in front.
			'trust'    => (bool) ( $s['trust'] ?? true ),
			// Mark the stats necessary in the site's consent tool. Off: they wait for consent like any script.
			'consent'  => (bool) ( $s['consent'] ?? false ),
			// Show the stats in wp-admin (a "Stats" item under Dashboard) when the agency has turned them on.
			'stats'    => (bool) ( $s['stats'] ?? true ),
			// Tell Bing and other IndexNow engines when a page is published or updated.
			'indexnow' => (bool) ( $s['indexnow'] ?? false ), // Off until the site's admin turns it on.
			// Serve llms.txt and llms-full.txt when the agency makes them for this site.
			'llms'          => (bool) ( $s['llms'] ?? true ),
			// Serve ours even when another plugin answers /llms.txt too.
			'llms_takeover' => (bool) ( $s['llms_takeover'] ?? false ),
		);
	}

	/**
	 * The stores this connector can count, and whether each is installed and active on this site.
	 * Each store's events run only when it is.
	 *
	 * @return array{woo: bool, surecart: bool, fluentcart: bool, edd: bool, givewp: bool}
	 */
	public static function stores(): array {
		return array(
			'woo'        => class_exists( 'WooCommerce' ),
			'surecart'   => defined( 'SURECART_PLUGIN_FILE' ),
			'fluentcart' => Nahnu_Analytics_Connector_Stores::fluent_installed(),
			'edd'        => Nahnu_Analytics_Connector_Stores::edd_installed(),
			'givewp'     => Nahnu_Analytics_Connector_GiveWP::installed(),
		);
	}

	public static function connected(): bool {
		$s = self::settings();
		return '' !== $s['script'] && '' !== $s['key'];
	}

	/**
	 * The script address from a connection code or snippet: an https web address of a .js file, on
	 * a host name, with nothing in it that a web address may not have. '' when it is anything else.
	 */
	public static function clean_script_url( string $url ): string {
		$url = trim( $url );
		if ( ! preg_match( '#^https://[a-z0-9.-]+(:\d{1,5})?/[A-Za-z0-9/_.-]+\.js$#', $url ) ) {
			return '';
		}
		$clean = esc_url_raw( $url, array( 'https' ) );
		return $clean === $url && false !== wp_parse_url( $clean ) ? $clean : '';
	}

	/**
	 * Reads a connection code: base64url JSON {"v":1,"s":script url,"k":site key,"f":function,"n":site name},
	 * plus "r" (receive path) and "x" (this site's proxy secret) in newer codes, for the first-party option.
	 * A pasted tracking snippet (a script tag with src and data-k) works too, without the first-party option.
	 *
	 * @return array{script: string, key: string, fn: string, site: string, receive: string, secret: string}|null
	 */
	public static function parse_code( string $code ): ?array {
		$code = trim( $code );
		if ( ! str_contains( $code, '<' ) ) {
			$code = (string) preg_replace( '/\s+/', '', $code ); // Line breaks or spaces from copying.
		}
		if ( preg_match( '/src="(https:\/\/[^"]+)"[^>]*data-k="([A-Za-z0-9_-]{6,64})"/', $code, $m ) ) {
			$script = self::clean_script_url( html_entity_decode( $m[1], ENT_QUOTES, 'UTF-8' ) );
			if ( '' === $script ) {
				return null;
			}
			return array(
				'script' => $script,
				'key'    => $m[2],
				'fn'      => 'nq',
				'site'    => '',
				'receive' => '',
				'secret'  => '',
			);
		}
		// phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- reads the connection code the site owner pastes (URL-safe base64 JSON).
		$json = base64_decode( strtr( $code, '-_', '+/' ), true );
		$data = is_string( $json ) ? json_decode( $json, true ) : null;
		if ( ! is_array( $data ) || 1 !== (int) ( $data['v'] ?? 0 ) ) {
			return null;
		}
		$script = (string) ( $data['s'] ?? '' );
		$key    = (string) ( $data['k'] ?? '' );
		$fn     = (string) ( $data['f'] ?? 'nq' );
		$script = self::clean_script_url( $script );
		if ( '' === $script || ! preg_match( '/^[A-Za-z0-9_-]{6,64}$/', $key ) || ! preg_match( '/^[A-Za-z_$][A-Za-z0-9_$]{0,30}$/', $fn ) ) {
			return null;
		}
		$receive = (string) ( $data['r'] ?? '' );
		$secret  = (string) ( $data['x'] ?? '' );
		$proxy   = preg_match( '#^/[A-Za-z0-9/_.-]{1,80}$#', $receive ) && preg_match( '/^[a-f0-9]{40}$/', $secret );
		return array(
			'script'  => $script,
			'key'     => $key,
			'fn'      => $fn,
			'site'    => sanitize_text_field( (string) ( $data['n'] ?? '' ) ),
			'receive' => $proxy ? $receive : '',
			'secret'  => $proxy ? $secret : '',
		);
	}

	/**
	 * Saves the settings page. The page posts here (admin-post.php), not to options.php, so saving
	 * never depends on WordPress's settings API, and the result is always shown.
	 */
	public function handle_save(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to change these settings.', 'nahnu-analytics-connector' ), 403 );
		}
		check_admin_referer( 'nahnu_analytics_connector_save' );
		// phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- sanitized field by field in sanitize_input(), straight away.
		$input = self::sanitize_input( isset( $_POST['nac'] ) && is_array( $_POST['nac'] ) ? wp_unslash( $_POST['nac'] ) : array() );
		$now   = self::settings();
		[ $next, $notice ] = $this->apply( $input, $now );
		update_option( self::OPTION, $next, true );
		$this->after_save( $now, $next );
		// New agency or code: show their name straight away; and pick up the Stats page if it was just turned on.
		if ( self::connected() || $next['script'] !== $now['script'] ) {
			Nahnu_Analytics_Connector_Brand::refresh();
		}
		// llms.txt turned on or off here, or a new connection: the edge hears it now, not in hours.
		if ( self::connected() && ( $next['llms'] !== $now['llms'] || $next['llms_takeover'] !== $now['llms_takeover'] || $next['key'] !== $now['key'] ) ) {
			Nahnu_Analytics_Connector_Llms::sync();
		}
		set_transient( 'nahnu_analytics_connector_notice_' . get_current_user_id(), $notice, 60 );
		wp_safe_redirect( admin_url( 'options-general.php?page=' . self::SLUG ) );
		exit;
	}

	/**
	 * The settings form, sanitized field by field: the connection code (a code, or the tracking
	 * snippet with only its src and data-k kept), the roles to count, and on/off switches.
	 *
	 * @param array<string, mixed> $raw
	 * @return array<string, mixed>
	 */
	public static function sanitize_input( array $raw ): array {
		$input = array();
		foreach ( $raw as $name => $value ) {
			$name = sanitize_key( (string) $name );
			if ( 'code' === $name ) {
				$code           = is_string( $value ) ? $value : '';
				$input['code']  = str_contains( $code, '<' )
					? trim( wp_kses( $code, array( 'script' => array( 'src' => true, 'data-k' => true, 'defer' => true, 'async' => true ) ) ) )
					: sanitize_text_field( $code );
			} elseif ( 'track' === $name ) {
				$input['track'] = array_values( array_map( 'sanitize_key', array_filter( (array) $value, 'is_string' ) ) );
			} elseif ( is_scalar( $value ) ) {
				$input[ $name ] = sanitize_key( (string) $value );
			}
		}
		return $input;
	}

	/**
	 * Applies a submitted form to the current settings.
	 *
	 * @param array<string, mixed> $input
	 * @param array<string, mixed> $now
	 * @return array{0: array<string, mixed>, 1: array{type: string, text: string}}
	 */
	public function apply( array $input, array $now ): array {
		$next   = $now;
		$notice = array( 'type' => 'success', 'text' => __( 'Settings saved.', 'nahnu-analytics-connector' ) );
		$action = (string) ( $input['action'] ?? 'save' );

		if ( 'disconnect' === $action ) {
			foreach ( array( 'script', 'key', 'site', 'receive', 'secret' ) as $k ) {
				$next[ $k ] = '';
			}
			$next['proxy'] = false;
			return array( $next, array( 'type' => 'success', 'text' => __( 'Disconnected. This site no longer counts visits.', 'nahnu-analytics-connector' ) ) );
		}

		$code = trim( (string) ( $input['code'] ?? '' ) );
		if ( '' !== $code ) {
			$parsed = self::parse_code( $code );
			if ( null === $parsed ) {
				return array( $now, array( 'type' => 'error', 'text' => __( 'That is not a connection code. Copy it again from your agency: open the website in their dashboard, then Settings › Installation.', 'nahnu-analytics-connector' ) ) );
			}
			$next   = array_merge( $next, $parsed );
			$notice = array(
				'type' => 'success',
				/* translators: %s: website name */
				'text' => '' !== $parsed['site'] ? sprintf( __( 'Connected to %s. Visits are now counted.', 'nahnu-analytics-connector' ), $parsed['site'] ) : __( 'Connected. Visits are now counted.', 'nahnu-analytics-connector' ),
			);
		}

		if ( 'indexnow' === $action ) {
			// The IndexNow card on its own (before the site is connected).
			$next['indexnow'] = ! empty( $input['indexnow'] );
			return array( $next, $notice );
		}

		if ( 'options' === $action ) {
			// The form lists roles to count; we keep the ones not to count, so roles added later are counted.
			$roles           = array_keys( wp_roles()->roles );
			$track           = array_map( 'strval', (array) ( $input['track'] ?? array() ) );
			$next['exclude'] = array_values( array_diff( $roles, $track ) );
			$have = self::stores();
			foreach ( array( 'woo', 'surecart', 'fluentcart', 'edd', 'givewp', 'forms', 'wpgb', 'media', 'notfound', 'local', 'proxy', 'trust', 'stats', 'indexnow' ) as $flag ) {
				// A store that is not installed cannot be switched here: it keeps its setting for when it is.
				if ( ( isset( $have[ $flag ] ) && ! $have[ $flag ] ) || ( 'wpgb' === $flag && ! Nahnu_Analytics_Connector_Grids::installed() ) ) {
					continue;
				}
				$next[ $flag ] = ! empty( $input[ $flag ] );
			}
			// The consent switch shows only while a consent tool is active: a form without it leaves it as it is.
			if ( ! empty( $input['consent_shown'] ) ) {
				$next['consent'] = ! empty( $input['consent'] );
			}
			// The llms.txt card shows only when the agency makes one: a form without it leaves these as they are.
			if ( ! empty( $input['llms_shown'] ) ) {
				$next['llms']          = ! empty( $input['llms'] );
				$next['llms_takeover'] = ! empty( $input['llms_takeover'] );
			}
			if ( $next['proxy'] && ( '' === $next['receive'] || '' === $next['secret'] ) ) {
				$next['proxy'] = false;
				$notice        = array( 'type' => 'warning', 'text' => __( 'Saved, but "Serve from this site" needs a newer connection code. Ask your agency for this site\'s code again and paste it under Connection.', 'nahnu-analytics-connector' ) );
			}
		}
		return array( $next, $notice );
	}

	/**
	 * Keeps the first-party option's daily check in step with the settings (runs once they are saved).
	 *
	 * @param array<string, mixed> $before
	 * @param array<string, mixed> $after
	 */
	private function after_save( array $before, array $after ): void {
		$on = ! empty( $after['proxy'] ) && '' !== $after['script'] && '' !== $after['secret'];
		if ( ! $on ) {
			if ( ! empty( $before['proxy'] ) ) {
				Nahnu_Analytics_Connector_Proxy::unschedule();
				Nahnu_Analytics_Connector_Proxy::forget();
			}
			return;
		}
		Nahnu_Analytics_Connector_Proxy::check_rest();
		Nahnu_Analytics_Connector_Proxy::schedule();
	}

	public function menu(): void {
		add_options_page(
			Nahnu_Analytics_Connector_Brand::name(),
			Nahnu_Analytics_Connector_Brand::menu_label(),
			'manage_options',
			self::SLUG,
			array( $this, 'render_page' )
		);
	}

	/**
	 * @param list<string> $links
	 * @return list<string>
	 */
	public function action_links( array $links ): array {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=' . self::SLUG ) ) . '">' . esc_html__( 'Settings', 'nahnu-analytics-connector' ) . '</a>' );
		return $links;
	}

	/** Styles and the code preview, on this plugin's page only. */
	public function assets( string $hook ): void {
		if ( 'settings_page_' . self::SLUG !== $hook ) {
			return;
		}
		$s   = self::settings();
		$url = plugin_dir_url( NAHNU_ANALYTICS_CONNECTOR_FILE );
		wp_enqueue_style( 'nahnu-analytics-connector', $url . 'assets/admin.css', array(), NAHNU_ANALYTICS_CONNECTOR_VERSION );
		wp_enqueue_script( 'nahnu-analytics-connector', $url . 'assets/admin.js', array(), NAHNU_ANALYTICS_CONNECTOR_VERSION, true );
		wp_localize_script(
			'nahnu-analytics-connector',
			'NahnuConnector',
			array(
				'valid'   => __( 'Code for %s', 'nahnu-analytics-connector' ),
				'unnamed' => __( 'Valid connection code', 'nahnu-analytics-connector' ),
				'invalid' => __( 'This does not look like a connection code yet.', 'nahnu-analytics-connector' ),
				'where'   => rest_url( 'nahnu-analytics-connector/v1/where' ),
				// Where the browser asks the tracking domain for its place ticket (see the check).
				'ticket'  => Nahnu_Analytics_Connector_Proxy::possible() ? Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'] . '?where' : '',
				'nonce'   => wp_create_nonce( 'wp_rest' ),
			)
		);
	}

	public function render_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$notice = get_transient( 'nahnu_analytics_connector_notice_' . get_current_user_id() );
		delete_transient( 'nahnu_analytics_connector_notice_' . get_current_user_id() );
		$s     = self::settings();
		$check = null;
		if ( self::connected() && isset( $_GET['check'] ) && check_admin_referer( 'nahnu_analytics_connector_check' ) ) { // phpcs:ignore WordPress.Security.NonceVerification
			$r     = wp_remote_get( $s['script'], array( 'timeout' => 10 ) );
			$check = ! is_wp_error( $r ) && 200 === (int) wp_remote_retrieve_response_code( $r );
			if ( Nahnu_Analytics_Connector_Proxy::active() ) {
				Nahnu_Analytics_Connector_Proxy::check_rest();
			}
			Nahnu_Analytics_Connector_Brand::refresh();
			Nahnu_Analytics_Connector_Llms::check(); // And llms.txt: the newest file, and whether it reaches WordPress.
		}
		include __DIR__ . '/settings-page.php';
	}

	// ---- Front end -------------------------------------------------------------------------

	/** True when this page view should not be counted (logged-in staff, previews, feeds). */
	public static function skip(): bool {
		$skip = false;
		if ( ! self::connected() || is_admin() || is_feed() || is_preview() || is_customize_preview() || wp_doing_ajax() ) {
			$skip = true;
		} else {
			$user = wp_get_current_user();
			$skip = $user->exists() && array_intersect( (array) $user->roles, self::settings()['exclude'] );
		}
		/**
		 * Filters whether this request is left out of counting (no snippet, no events).
		 *
		 * @param bool $skip True to leave it out.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_skip', (bool) $skip );
	}

	/** The front end's script handles (the stub and the tracker, the short link click, the footer events). */
	public const HANDLE        = 'nahnu-analytics-connector-site';
	public const HANDLE_CLICK  = 'nahnu-analytics-connector-click';
	public const HANDLE_EVENTS = 'nahnu-analytics-connector-events';

	/** @var array<string, string> The tracker tag's data attributes on this page. */
	private array $tag_data = array();

	/**
	 * The tracking script, enqueued: from the stats service, or (Serve from this site) from this
	 * site's own address. Its settings go on the tag as data attributes; a stub before it queues
	 * calls made before it loads (from order and form events).
	 */
	public function enqueue(): void {
		if ( self::skip() ) {
			return;
		}
		$s   = self::settings();
		$src = $s['script'];
		$this->tag_data = array( 'data-k' => $s['key'] );
		if ( $s['local'] ) {
			$this->tag_data['data-l'] = '1';
		}
		if ( Nahnu_Analytics_Connector_Proxy::active() ) {
			// First-party: the script and the visits both use this site's own address.
			$urls                     = Nahnu_Analytics_Connector_Proxy::urls();
			$src                      = $urls['src'];
			$this->tag_data['data-e'] = esc_url_raw( $urls['send'] );
		}
		// The version is in the address already (?v= here, the stats service's own otherwise).
		wp_enqueue_script( self::HANDLE, esc_url_raw( $src ), array(), null, array( 'strategy' => 'defer', 'in_footer' => false ) ); // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion
		// window.NahnuAnalytics is the same function under a fixed name, for plugins that do not know
		// the chosen one, plus a DOM event.
		$name = esc_js( $s['fn'] );
		$stub = sprintf(
			"window.%1\$s=window.%1\$s||function(){(window.%1\$s.q=window.%1\$s.q||[]).push(arguments)};window.NahnuAnalytics={track:function(n,o){o=o||{};window.%1\$s(n,{p:o.props||o.p,m:o.revenue||o.m})},view:function(u){window.%1\$s('view',u?{u:u}:undefined)},identify:function(i,t){var p={};for(var k in (t||{}))p[k]=t[k];p.id=String(i);window.%1\$s('identify',{p:p})},flag:function(k){var f=window.%1\$s;return f&&f.flag?f.flag(k):null},ready:function(c){var f=window.%1\$s;f&&f.ready?f.ready(c):document.addEventListener('k:flags',c,{once:true})}};document.addEventListener('nahnu:track',function(e){var x=e.detail||{};if(x.name)window.NahnuAnalytics.track(x.name,x)})",
			$name
		);
		wp_add_inline_script( self::HANDLE, $stub, 'before' );
		// Nahnu Links: the short link click that brought this visit, as a page property. Right after
		// the tracker's tag (which is deferred, so it has not run yet).
		$click = Nahnu_Analytics_Connector_Short_Links::click_js();
		if ( '' !== $click ) {
			wp_register_script( self::HANDLE_CLICK, false, array( self::HANDLE ), NAHNU_ANALYTICS_CONNECTOR_VERSION, false );
			wp_enqueue_script( self::HANDLE_CLICK );
			wp_add_inline_script( self::HANDLE_CLICK, $click, 'before' );
		}
	}

	/**
	 * The tracker's data attributes, and the consent tools' markers on this plugin's tags.
	 *
	 * @param array<string, mixed> $attributes
	 * @return array<string, mixed>
	 */
	public function script_attributes( $attributes ): array {
		$attributes = (array) $attributes;
		$id         = (string) ( $attributes['id'] ?? '' );
		if ( ! str_starts_with( $id, 'nahnu-analytics-connector-' ) || is_admin() ) {
			return $attributes;
		}
		if ( self::HANDLE . '-js' === $id ) {
			$attributes += $this->tag_data;
		}
		return $attributes + Nahnu_Analytics_Connector_Consent::attribute_list();
	}

	/** @var array<int, string> SureForms forms rendered on this page: id → title. */
	private array $sureforms = array();

	private Nahnu_Analytics_Connector_Forms $forms;

	/** @param mixed $id */
	public function saw_sureform( $id ): void {
		$id = (int) $id;
		if ( $id > 0 && ! isset( $this->sureforms[ $id ] ) ) {
			$this->sureforms[ $id ] = self::form_title( $id );
		}
	}

	/** A form's title as its builder shows it (plain text, up to 80 characters), or ''. */
	public static function form_title( int $id ): string {
		$title = trim( html_entity_decode( wp_strip_all_tags( (string) get_the_title( $id ) ), ENT_QUOTES, 'UTF-8' ) );
		return mb_substr( $title, 0, 80 );
	}

	/**
	 * Plays of video and audio, as "Video play" and "Video finished" (or "Audio …"), with the title,
	 * where it plays from (YouTube, Vimeo, Bunny Stream, a file) and the page it is on. Each once per
	 * player and source on a page; finished at the end, or at 90% (a video rarely runs to its last
	 * second). Players that start by themselves without sound (background videos) and hidden
	 * previews are left out.
	 *
	 * The video players it knows:
	 *  - Vidstack <media-player> (BricksExtras' Media and Audio Player, Fluent Player): its play,
	 *    ended and time-update events reach the document in the capture phase (the element is the
	 *    first in the event's path: Vidstack's own event object does not give it as the target).
	 *  - Presto Player: <presto-player> sends playedMedia, pausedMedia and endedMedia (not bubbling,
	 *    so caught in the capture phase), with Plyr's player as their detail.
	 *  - Bunny Stream's player in an iframe (Nahnu Video for Bunny Stream, Bunny's own embed code):
	 *    asked for its play, timeupdate and ended events with the Player.js protocol.
	 *  - Plyr and the page's own <video> and <audio> (Nahnu Video's own player, the block editor's
	 *    video): their media events. One inside a <media-player> is that player's own and is skipped.
	 */
	public static function media_js(): string {
		return 'var mm=new WeakMap(),mt=function(e){var t=e.composedPath?e.composedPath()[0]:e.target,n=t&&t.tagName;if(n==="MEDIA-PLAYER")return t;if((n==="VIDEO"||n==="AUDIO")&&!(t.closest&&t.closest("media-player")))return t;return null},'
			. 'ms=function(t){var s=t.state&&t.state.source&&t.state.source.src;return String(typeof s==="string"?s:t.currentSrc||t.getAttribute("src")||"")},'
			. 'mo=function(t,last){var s=ms(t),o=mm.get(t);if(!o||o.s!==s){o={s:s};mm.set(t,o)}if(o.k===undefined){var bg=(t.muted||t.hasAttribute("muted"))&&(t.autoplay||t.hasAttribute("autoplay")||t.hasAttribute("autoPlay"));o.k=bg||t.getAttribute("aria-hidden")==="true"}return o},'
			// The title: the player's own, a wrapper's (data-title, Nahnu Video's options), a caption, the file name.
			. 'mn=function(t){var w=t.closest&&t.closest("[data-nahnu-player]");if(w){try{var j=JSON.parse(w.getAttribute("data-nahnu-player")||"{}");if(j.title)return String(j.title)}catch(x){}}'
			. 'var dt=t.closest&&t.closest("[data-title]");if(dt&&dt!==t)return dt.getAttribute("data-title");'
			. 'var g=t.closest&&t.closest(".nahnu-video-grid-item,.nahnu-video-playlist"),gc=g&&g.querySelector(".nahnu-video-caption,.nahnu-playlist-now-playing");return gc?gc.textContent:""},'
			. 'mf=function(t,o,what){var s=o.s,pv=(t.getAttribute("provider")||"").toLowerCase(),a=t.tagName==="AUDIO"||t.getAttribute("data-view-type")==="audio"||pv==="audio",'
			. 'p=pv==="youtube"||/youtu\.?be/.test(s)?"YouTube":pv==="vimeo"||/vimeo/.test(s)?"Vimeo":pv==="bunny"||/mediadelivery\.net|b-cdn\.net|bunnycdn/.test(s)||(t.closest&&t.closest("[data-nahnu-player]"))?"Bunny Stream":s?"File":"",'
			. 'c=t.closest&&t.closest("figure"),cap=c&&c.querySelector("figcaption"),'
			. 'ti=(t.getAttribute("data-title")||t.getAttribute("media-title")||t.getAttribute("title")||t.getAttribute("aria-label")||mn(t)||(cap?cap.textContent:"")||(p==="File"&&!/^blob:/.test(s)?decodeURIComponent(s.split("?")[0].split("/").pop()||""):"")).trim().slice(0,120),'
			. 'q={page:location.pathname.slice(0,200)};if(ti)q.title=ti;if(p)q.source=p;f((a?"Audio ":"Video ")+what,{p:q})},'
			. 'mp=function(e){var t=mt(e);if(!t)return;var o=mo(t);if(o.k||o.p)return;o.p=1;mf(t,o,"play")},'
			. 'me=function(e){var t=mt(e);if(!t)return;var o=mo(t);if(o.k||!o.p||o.f)return;'
			. 'if(e.type!=="ended"){var x=t.state||t,c=+x.currentTime,du=+x.duration;if(!(du>0&&isFinite(du)&&c/du>=0.9))return}o.f=1;mf(t,o,"finished")},'
			// Presto Player: its own events, on <presto-player>.
			. 'pe=function(e){var t=e.composedPath?e.composedPath()[0]:e.target;if(!t||t.tagName!=="PRESTO-PLAYER")return;var x=e.detail||{},o=mo(t);if(o.k)return;'
			. 'if(e.type==="playedMedia"){if(o.p||(x.muted&&t.hasAttribute("autoplay")))return;o.p=1;mf(t,o,"play");return}'
			. 'if(!o.p||o.f)return;if(e.type==="pausedMedia"){var c=+x.currentTime,du=+x.duration;if(!(du>0&&isFinite(du)&&c/du>=0.9))return}o.f=1;mf(t,o,"finished")},'
			// Bunny Stream in an iframe: Player.js messages.
			. 'bf=/^https:\/\/(player|iframe)\.mediadelivery\.net\/embed\/|^https:\/\/video\.bunnycdn\.com\/embed\//,'
			. 'bs=function(fr){if(!fr.contentWindow)return;["play","timeupdate","ended"].forEach(function(v){try{fr.contentWindow.postMessage(JSON.stringify({context:"player.js",version:"0.0.11",method:"addEventListener",value:v,listener:v}),"*")}catch(x){}})},'
			. 'bi=function(){return[].slice.call(d.querySelectorAll("iframe")).filter(function(fr){return bf.test(fr.src||"")})},'
			. 'bm=function(m){if(!/(^|\.)(mediadelivery\.net|bunnycdn\.com)$/.test((m.origin||"").replace(/^https:\/\//,"")))return;var v=m.data;if(typeof v==="string"){try{v=JSON.parse(v)}catch(x){return}}'
			. 'if(!v||v.context!=="player.js")return;var fr=bi().filter(function(x){return x.contentWindow===m.source})[0];if(!fr)return;if(v.event==="ready"){bs(fr);return}'
			. 'var o=mo(fr);if(o.k)return;if(v.event==="play"){if(o.p)return;o.p=1;mf(fr,o,"play");return}if(!o.p||o.f)return;'
			. 'if(v.event==="timeupdate"){var x2=v.value||{},c2=+x2.seconds,d2=+x2.duration;if(!(d2>0&&isFinite(d2)&&c2/d2>=0.9))return}else if(v.event!=="ended")return;o.f=1;mf(fr,o,"finished")};'
			. 'd.addEventListener("play",mp,true);d.addEventListener("ended",me,true);d.addEventListener("timeupdate",me,true);d.addEventListener("time-update",me,true);'
			. '["playedMedia","pausedMedia","endedMedia"].forEach(function(n){d.addEventListener(n,pe,true)});'
			. 'window.addEventListener("message",bm);bi().forEach(function(fr){bs(fr);fr.addEventListener("load",function(){bs(fr)})});'
			. 'd.addEventListener("load",function(e){var t=e.target;if(t&&t.tagName==="IFRAME"&&bf.test(t.src||""))bs(t)},true);';
	}

	/**
	 * The video players installed on this site that the "Video players" switch counts plays for.
	 *
	 * @return list<string>
	 */
	public static function video_players(): array {
		$found = array();
		if ( defined( 'FLUENT_PLAYER_VERSION' ) ) {
			$found[] = 'Fluent Player';
		}
		if ( defined( 'PRESTO_PLAYER_PLUGIN_URL' ) || defined( 'PRESTO_PLAYER_VERSION' ) ) {
			$found[] = 'Presto Player';
		}
		if ( defined( 'NAHNU_VIDEO_VERSION' ) ) {
			$found[] = 'Nahnu Video for Bunny Stream';
		}
		if ( defined( 'BRICKSEXTRAS_BASE' ) || defined( 'BRICKSEXTRAS_PATH' ) || class_exists( 'BricksExtras\\Plugin' ) ) {
			$found[] = 'BricksExtras';
		}
		return $found;
	}

	public function enqueue_events(): void {
		if ( self::skip() ) {
			return;
		}
		$s     = self::settings();
		$fn    = wp_json_encode( $s['fn'] );
		$lines = array();
		if ( $s['notfound'] && is_404() ) {
			// The missing address (path, and with its query), and the page that linked to it: a page of
			// this site as its path, another site as its host and path (empty when typed or bookmarked).
			$lines[] = 'var rf="";try{var ru=new URL(d.referrer);rf=ru.host===location.host?ru.pathname+ru.search:ru.host+ru.pathname}catch(e){}'
				. 'f("404 page",{p:{path:location.pathname.slice(0,200),url:(location.pathname+location.search).slice(0,200),from:rf.slice(0,200)}});';
		}
		if ( $s['forms'] ) {
			// Successful sends from the form plugins, as "Form: <title>" (class-nahnu-analytics-connector-forms.php).
			$lines[] = $this->forms->js( array_filter( $this->sureforms ) );
		}
		if ( $s['wpgb'] && Nahnu_Analytics_Connector_Grids::installed() ) {
			// WP Grid Builder: filters, searches and sorts (class-nahnu-analytics-connector-grids.php).
			$lines[] = Nahnu_Analytics_Connector_Grids::js();
		}
		if ( $s['media'] ) {
			$lines[] = self::media_js();
		}
		if ( $s['woo'] && function_exists( 'is_product' ) ) {
			$received = Nahnu_Analytics_Connector_Commerce::received_order_id();
			if ( is_checkout() && ! $received ) {
				$lines[] = 'f("Checkout started");';
			}
			// Add to cart: the classic jQuery event, and the block (Store API) event, which bubbles from <body>.
			// Block stores relay the jQuery event as the block event too, so one add within half a second counts once.
			$lines[] = 'var l=0,a=function(){var n=Date.now();if(n-l>500){l=n;f("Added to cart")}};d.addEventListener("wc-blocks_added_to_cart",a);if(window.jQuery){jQuery(d.body).on("added_to_cart",a);}';
			if ( $received && $this->commerce ) {
				$snippet = $this->commerce->received_snippet( $fn );
				if ( '' !== $snippet ) {
					$lines[] = $snippet;
				}
			}
		}
		if ( Nahnu_Analytics_Connector_SureCart::on() ) {
			$lines = array_merge( $lines, Nahnu_Analytics_Connector_SureCart::browser_lines() );
		}
		$lines = array_merge( $lines, Nahnu_Analytics_Connector_Stores::browser_lines() );
		if ( $this->givewp ) {
			$lines = array_merge( $lines, $this->givewp->browser_lines() );
		}
		/**
		 * Filters the JS statements printed in the footer. Each runs inside a function where `d` is the
		 * document and `f(name, options)` records an event; so a form plugin of your own can be added:
		 *   $lines[] = 'd.addEventListener("myforms:sent",function(e){f("Form: My Forms")});';
		 *
		 * @param list<string> $lines    JS statements.
		 * @param array        $settings The connector's settings.
		 */
		$lines = (array) apply_filters( 'nahnu_analytics_connector_inline_js', $lines, $s );
		if ( ! $lines ) {
			return;
		}
		wp_register_script( self::HANDLE_EVENTS, false, array(), NAHNU_ANALYTICS_CONNECTOR_VERSION, true );
		wp_enqueue_script( self::HANDLE_EVENTS );
		wp_add_inline_script( self::HANDLE_EVENTS, '(function(d){var f=function(){var g=window[' . $fn . '];if(g)g.apply(null,arguments)};' . implode( '', array_map( 'strval', $lines ) ) . '})(document);', 'before' );
	}
}
