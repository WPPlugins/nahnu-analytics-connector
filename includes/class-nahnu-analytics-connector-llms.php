<?php
/**
 * llms.txt and llms-full.txt: a map of this website for AI assistants, written by the agency's
 * platform and served from here, at the site's own address.
 *
 * A few times a day (and soon after a page changes) the connector tells the agency's edge what the
 * site has: its public pages, posts, products and categories, with a short excerpt each, and which
 * agents fetched the files since last time. The edge answers with the current llms.txt, which is
 * kept here, so the files load at WordPress speed and still load if the edge cannot be reached.
 * llms-full.txt is put together here: the file's head, then the full text of the main pages.
 *
 * Only public, published pages are sent: never drafts, private or password-protected posts,
 * pages marked noindex, the cart, checkout or account pages, or anything about visitors.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Llms {

	public const OPTION = 'nahnu_analytics_connector_llms';
	public const HITS   = 'nahnu_analytics_connector_llms_hits';
	public const CRON   = 'nahnu_analytics_connector_llms_sync';
	private const SOON  = 'nahnu_analytics_connector_llms_soon';
	/** The settings page's "Update now" button (admin-post.php). */
	public const NOW    = 'nahnu_analytics_connector_llms_now';
	private const FULL  = 'nahnu_analytics_connector_llms_full';
	/** A request from this connector to see whether something else answers /llms.txt. */
	private const PROBE = 'X-Nahnu-Llms-Probe';
	/** A request from this connector to see whether /llms.txt reaches WordPress at all (a firewall, a CDN in front). */
	private const CHECK = 'X-Nahnu-Llms-Check';
	/** On every answer of ours: a copy kept by a CDN still says it is ours. */
	private const MARK = 'X-Nahnu-Llms';
	/** What was last asked of Nahnu Cache Connector for Bunny.net (the Shield and cache exceptions). */
	private const BUNNY = 'nahnu_analytics_connector_llms_bunny';

	/** Who fetched the files, by the name their software gives. */
	private const AGENTS = array(
		'ChatGPT (OpenAI)'   => '/ChatGPT-User|OAI-SearchBot/i',
		'GPTBot (OpenAI)'    => '/GPTBot/i',
		'Claude (Anthropic)' => '/Claude-User|Claude-SearchBot|ClaudeBot|Claude-Web|anthropic-ai/i',
		'Perplexity'         => '/Perplexity/i',
		'Google'             => '/Google-Extended|Google-CloudVertexBot|GoogleOther|Googlebot/i',
		'Bing and Copilot'   => '/bingbot|BingPreview|copilot/i',
		'Apple'              => '/Applebot/i',
		'Amazon'             => '/Amazonbot/i',
		'Meta AI'            => '/meta-externalagent|meta-externalfetcher|FacebookBot/i',
		'ByteDance'          => '/Bytespider/i',
		'Common Crawl'       => '/CCBot/i',
		'DuckDuckGo'         => '/DuckAssistBot|DuckDuckBot/i',
		'Mistral'            => '/MistralAI/i',
		'Cohere'             => '/cohere-ai|cohere-training/i',
		'You.com'            => '/YouBot/i',
		'AI2'                => '/AI2Bot/i',
		'Diffbot'            => '/Diffbot/i',
		'SEO tools'          => '/AhrefsBot|SemrushBot|Screaming Frog|MJ12bot|DotBot|rogerbot|SiteAuditBot|Seobility|serpstatbot|BLEXBot|SEOkicks|Sitebulb|Lumar|Botify/i',
		'Other bots and tools' => '/bot|crawl|spider|curl|wget|python|httpclient|okhttp|go-http|axios|node-fetch|undici|scrapy|java\/|libwww|fetch/i',
	);

	public function boot(): void {
		add_action( 'init', array( self::class, 'serve' ), 0 );
		add_action( 'init', array( self::class, 'schedule' ) );
		add_action( self::CRON, array( self::class, 'sync' ) );
		add_action( self::SOON, array( self::class, 'sync' ) );
		add_action( 'save_post', array( self::class, 'changed' ), 20, 2 );
		add_action( 'deleted_post', array( self::class, 'changed' ) );
		add_action( 'edited_term', array( self::class, 'changed' ) );
		add_action( 'load-settings_page_' . Nahnu_Analytics_Connector::SLUG, array( self::class, 'maybe_sync' ) );
		add_action( 'admin_post_' . self::NOW, array( self::class, 'handle_now' ) );
		// Nahnu Cache Connector for Bunny.net: Bunny Shield never blocks these two files, and Bunny
		// does not keep them (every fetch reaches WordPress, so it is counted and always current).
		add_filter( 'wpbc_shield_bypass_urls', array( self::class, 'bunny_paths' ) );
		add_filter( 'wpbc_cache_bypass_urls', array( self::class, 'bunny_paths' ) );
	}

	// ---- Bunny.net (Nahnu Cache Connector) -------------------------------------------------

	/** Nahnu Cache Connector for Bunny.net is active and connected to a pull zone. */
	public static function bunny(): bool {
		return (bool) apply_filters( 'wpbc_is_connected', false );
	}

	/** The files' paths, for the Bunny edge rules (while this site has an llms.txt from the agency). */
	public static function bunny_paths( $urls ): array {
		$urls = is_array( $urls ) ? $urls : array();
		if ( Nahnu_Analytics_Connector::settings()['llms'] && self::state()['on'] ) {
			$home   = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
			$urls[] = $home . '/llms.txt';
			$urls[] = $home . '/llms-full.txt';
		}
		return $urls;
	}

	/** Clears Bunny's copy of the two files (a stale one, or a firewall's redirect it kept). */
	private static function bunny_purge(): void {
		if ( self::bunny() ) {
			do_action( 'wpbc_purge_url', home_url( '/llms.txt' ) );
			do_action( 'wpbc_purge_url', home_url( '/llms-full.txt' ) );
		}
	}

	/** The exceptions changed (llms.txt turned on or off): Bunny's rules are redeployed within minutes. */
	private static function bunny_rules(): void {
		if ( ! self::bunny() ) {
			return;
		}
		$want = implode( ',', self::bunny_paths( array() ) );
		if ( (string) get_option( self::BUNNY, '' ) !== $want ) {
			do_action( 'wpbc_mark_rules_stale', 'Nahnu Analytics: llms.txt and llms-full.txt' );
			update_option( self::BUNNY, $want, false );
		}
	}

	// ---- State ------------------------------------------------------------------------------

	/**
	 * @return array{on: bool, live: array<string, mixed>|null, ih: string, at: int, other: string, error: string, blocked: string, waiting: string}
	 */
	public static function state(): array {
		$o = get_option( self::OPTION );
		$o = is_array( $o ) ? $o : array();
		return array(
			'on'    => ! empty( $o['on'] ),
			'live'  => is_array( $o['live'] ?? null ) && is_string( $o['live']['txt'] ?? null ) ? $o['live'] : null,
			'ih'    => (string) ( $o['ih'] ?? '' ),
			'at'    => (int) ( $o['at'] ?? 0 ),
			'other' => in_array( $o['other'] ?? '', array( 'file', 'plugin' ), true ) ? (string) $o['other'] : '',
			'error' => (string) ( $o['error'] ?? '' ),
			'blocked' => (string) ( $o['blocked'] ?? '' ),
			// Why there is no newer file: '', writing, approval, manual, pages, error, start or asked (from the edge).
			'waiting' => in_array( $o['waiting'] ?? '', array( 'writing', 'approval', 'manual', 'pages', 'error', 'start', 'asked' ), true ) ? (string) $o['waiting'] : '',
		);
	}

	/** @param array<string, mixed> $patch */
	private static function save( array $patch ): void {
		$o = get_option( self::OPTION );
		update_option( self::OPTION, array_merge( is_array( $o ) ? $o : array(), $patch ), false );
	}

	/** This site hides from search engines (Settings › Reading): no llms.txt either. */
	public static function hidden(): bool {
		return '0' === (string) get_option( 'blog_public', '1' );
	}

	/** Whether /llms.txt is ours to answer right now. */
	public static function serving(): bool {
		$s  = Nahnu_Analytics_Connector::settings();
		$st = self::state();
		if ( ! $s['llms'] || ! $st['on'] || null === $st['live'] || self::hidden() ) {
			return false;
		}
		// A real file is sent by the web server before WordPress runs; another plugin's only if not taken over.
		return '' === $st['other'] || ( 'plugin' === $st['other'] && $s['llms_takeover'] );
	}

	// ---- Serving ----------------------------------------------------------------------------

	public static function serve(): void {
		$file = self::requested();
		if ( '' === $file || ! empty( $_SERVER[ 'HTTP_' . strtoupper( str_replace( '-', '_', self::PROBE ) ) ] ) || ! self::serving() ) {
			return;
		}
		// This connector checking that the address reaches WordPress: yes, it does.
		if ( ! empty( $_SERVER[ 'HTTP_' . strtoupper( str_replace( '-', '_', self::CHECK ) ) ] ) ) {
			status_header( 204 );
			header( self::MARK . ': check' );
			header( 'Cache-Control: no-store' );
			exit;
		}
		$method = strtoupper( sanitize_text_field( wp_unslash( (string) ( $_SERVER['REQUEST_METHOD'] ?? 'GET' ) ) ) );
		if ( 'GET' !== $method && 'HEAD' !== $method ) {
			return;
		}
		$st   = self::state();
		$body = 'llms.txt' === $file ? (string) $st['live']['txt'] : self::full( $st['live'] );
		self::count( sanitize_text_field( wp_unslash( (string) ( $_SERVER['HTTP_USER_AGENT'] ?? '' ) ) ) );
		status_header( 200 );
		header( 'Content-Type: text/plain; charset=utf-8' );
		header( 'Cache-Control: public, max-age=3600' );
		header( 'X-Content-Type-Options: nosniff' );
		header( self::MARK . ': ' . preg_replace( '/[^a-f0-9]/', '', (string) ( $st['live']['v'] ?? '' ) ) );
		header( 'Last-Modified: ' . gmdate( 'D, d M Y H:i:s', (int) strtotime( (string) ( $st['live']['at'] ?? 'now' ) ) ) . ' GMT' );
		if ( 'HEAD' !== $method ) {
			echo $body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- plain text, served as text/plain.
		}
		exit;
	}

	/** "llms.txt", "llms-full.txt", or '' for any other address. */
	private static function requested(): string {
		$path = (string) wp_parse_url( sanitize_text_field( wp_unslash( (string) ( $_SERVER['REQUEST_URI'] ?? '' ) ) ), PHP_URL_PATH );
		$home = rtrim( (string) wp_parse_url( home_url( '/' ), PHP_URL_PATH ), '/' );
		foreach ( array( 'llms.txt', 'llms-full.txt' ) as $f ) {
			if ( $path === $home . '/' . $f ) {
				return $f;
			}
		}
		return '';
	}

	public static function agent( string $ua ): string {
		if ( '' === trim( $ua ) ) {
			return 'Other bots and tools';
		}
		foreach ( self::AGENTS as $name => $re ) {
			if ( preg_match( $re, $ua ) ) {
				return $name;
			}
		}
		return 'People (browsers)';
	}

	private static function count( string $ua ): void {
		$h   = get_option( self::HITS );
		$h   = is_array( $h ) ? $h : array();
		$day = gmdate( 'Y-m-d' );
		$who = self::agent( $ua );
		if ( count( $h ) > 120 ) {
			$h = array_slice( $h, -90, null, true ); // Never sent for months: keep it small.
		}
		$h[ $day ]         = is_array( $h[ $day ] ?? null ) ? $h[ $day ] : array();
		$h[ $day ][ $who ] = (int) ( $h[ $day ][ $who ] ?? 0 ) + 1;
		update_option( self::HITS, $h, false );
	}

	/**
	 * llms-full.txt: the head of llms.txt, then each main page's full text. Kept for a day, and
	 * made again when the file or one of its pages changes.
	 *
	 * @param array<string, mixed> $live
	 */
	public static function full( array $live ): string {
		$pages = array_values( array_filter( (array) ( $live['pages'] ?? array() ), 'is_array' ) );
		$ids   = array_values( array_filter( array_map( static fn( $p ) => (int) ( $p['i'] ?? 0 ), $pages ) ) );
		$stamp = '';
		if ( $ids ) {
			global $wpdb;
			$ids   = array_map( 'intval', $ids );
			$marks = implode( ', ', array_fill( 0, count( $ids ), '%d' ) );
			// phpcs:ignore WordPress.DB -- one %d placeholder for each id.
			$stamp = (string) $wpdb->get_var( $wpdb->prepare( "SELECT MAX(post_modified_gmt) FROM {$wpdb->posts} WHERE ID IN ($marks)", $ids ) );
		}
		$key    = md5( (string) ( $live['v'] ?? '' ) . '|' . $stamp );
		$cached = get_transient( self::FULL );
		if ( is_array( $cached ) && ( $cached['key'] ?? '' ) === $key ) {
			return (string) $cached['text'];
		}
		$out   = array( rtrim( (string) ( $live['head'] ?? '' ) ) );
		$total = strlen( $out[0] );
		foreach ( $pages as $p ) {
			$text = self::page_text( (int) ( $p['i'] ?? 0 ) );
			if ( '' === $text ) {
				continue;
			}
			$part   = '## ' . (string) ( $p['t'] ?? '' ) . "\n\nSource: " . (string) ( $p['u'] ?? '' ) . "\n\n" . $text;
			$total += strlen( $part );
			if ( $total > 1500000 ) {
				break;
			}
			$out[] = $part;
		}
		$text = implode( "\n\n", $out ) . "\n";
		set_transient( self::FULL, array( 'key' => $key, 'text' => $text ), DAY_IN_SECONDS );
		return $text;
	}

	/** A published, public page's content as Markdown (at most 20,000 characters). */
	public static function page_text( int $id ): string {
		$post = $id > 0 ? get_post( $id ) : null;
		if ( ! $post || 'publish' !== $post->post_status || '' !== $post->post_password || ! is_post_type_viewable( $post->post_type ) || self::noindex( $post->ID ) ) {
			return '';
		}
		$html = (string) $post->post_content;
		$html = has_blocks( $html ) ? do_blocks( $html ) : wpautop( $html );
		$html = strip_shortcodes( $html );
		$md   = self::markdown( $html );
		$pre  = array();
		if ( 'product' === $post->post_type && function_exists( 'wc_get_product' ) ) {
			$product = wc_get_product( $post->ID );
			if ( $product ) {
				$price = self::plain( wc_price( (float) $product->get_price() ) );
				if ( '' !== (string) $product->get_price() ) {
					$pre[] = 'Price: ' . $price;
				}
				$short = self::markdown( wpautop( (string) $product->get_short_description() ) );
				if ( '' !== $short ) {
					$pre[] = $short;
				}
			}
		}
		if ( '' === $md && '' !== $post->post_excerpt ) {
			$md = self::plain( $post->post_excerpt );
		}
		$text = trim( implode( "\n\n", array_filter( array_merge( $pre, array( $md ) ) ) ) );
		return mb_strlen( $text ) > 20000 ? mb_substr( $text, 0, 20000 ) . '…' : $text;
	}

	/** HTML to plain Markdown: headings, paragraphs, lists, links, bold and italic. */
	public static function markdown( string $html ): string {
		$html = (string) preg_replace( '#<(script|style|noscript|svg|form|iframe|template|button|select|nav)\b[^>]*>.*?</\1>#is', '', $html );
		$html = (string) preg_replace( '#<!--.*?-->#s', '', $html );
		$html = (string) preg_replace_callback( '#<h([1-6])\b[^>]*>(.*?)</h\1>#is', static fn( $m ) => "\n\n" . str_repeat( '#', min( 6, (int) $m[1] + 2 ) ) . ' ' . trim( wp_strip_all_tags( $m[2] ) ) . "\n\n", $html );
		$html = (string) preg_replace_callback(
			'#<a\b[^>]*href=(["\'])(.*?)\1[^>]*>(.*?)</a>#is',
			static function ( $m ) {
				$text = trim( wp_strip_all_tags( $m[3] ) );
				$url  = html_entity_decode( $m[2], ENT_QUOTES );
				return '' === $text ? '' : ( preg_match( '#^https?://#i', $url ) ? '[' . str_replace( array( '[', ']' ), array( '(', ')' ), $text ) . '](' . $url . ')' : $text );
			},
			$html
		);
		$html = (string) preg_replace( '#<(strong|b)\b[^>]*>(.*?)</\1>#is', '**$2**', $html );
		$html = (string) preg_replace( '#<(em|i)\b[^>]*>(.*?)</\1>#is', '*$2*', $html );
		$html = (string) preg_replace( '#<li\b[^>]*>#i', "\n- ", $html );
		$html = (string) preg_replace( '#<br\s*/?>#i', "\n", $html );
		$html = (string) preg_replace( '#</(p|div|ul|ol|table|tr|blockquote|section|article|figure|header|footer)>#i', "\n\n", $html );
		$html = (string) preg_replace( '#</t[dh]>#i', ' | ', $html );
		$text = html_entity_decode( wp_strip_all_tags( $html ), ENT_QUOTES | ENT_HTML5, 'UTF-8' );
		$text = (string) preg_replace( "/[ \t\x{00A0}]+/u", ' ', $text );
		$text = (string) preg_replace( "/ *\n */", "\n", $text );
		$text = (string) preg_replace( "/\n{3,}/", "\n\n", $text );
		return trim( $text );
	}

	private static function plain( string $html ): string {
		return trim( (string) preg_replace( '/\s+/u', ' ', html_entity_decode( wp_strip_all_tags( $html ), ENT_QUOTES | ENT_HTML5, 'UTF-8' ) ) );
	}

	// ---- What the site has ------------------------------------------------------------------

	private static function noindex( int $id ): bool {
		if ( '1' === (string) get_post_meta( $id, '_yoast_wpseo_meta-robots-noindex', true ) ) {
			return true;
		}
		$rank = get_post_meta( $id, 'rank_math_robots', true );
		if ( is_array( $rank ) && in_array( 'noindex', $rank, true ) ) {
			return true;
		}
		return 'yes' === (string) get_post_meta( $id, '_seopress_robots_index', true ) || '1' === (string) get_post_meta( $id, '_aioseo_noindex', true );
	}

	/** @return array<int, string> Page id => what the site itself says it is. */
	private static function roles(): array {
		$r   = array();
		$set = static function ( $id, string $role ) use ( &$r ): void {
			if ( (int) $id > 0 ) {
				$r[ (int) $id ] = $role;
			}
		};
		if ( 'page' === get_option( 'show_on_front' ) ) {
			$set( get_option( 'page_on_front' ), 'home' );
			$set( get_option( 'page_for_posts' ), 'blog' );
		}
		$set( get_option( 'wp_page_for_privacy_policy' ), 'privacy' );
		$set( get_option( 'woocommerce_shop_page_id' ), 'shop' );
		$set( get_option( 'woocommerce_terms_page_id' ), 'terms' );
		foreach ( array( 'woocommerce_cart_page_id', 'woocommerce_checkout_page_id', 'woocommerce_myaccount_page_id' ) as $o ) {
			$set( get_option( $o ), 'account' );
		}
		$edd = get_option( 'edd_settings' );
		if ( is_array( $edd ) ) {
			foreach ( array( 'purchase_page', 'success_page', 'failure_page', 'purchase_history_page', 'login_redirect_page' ) as $k ) {
				$set( $edd[ $k ] ?? 0, 'account' );
			}
		}
		return $r;
	}

	/**
	 * What the site has, for the edge to write the file from.
	 *
	 * @return array{site: array<string, string>, signals: array<string, mixed>, items: list<array<string, mixed>>}
	 */
	public static function inventory(): array {
		$roles = self::roles();
		$types = array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) );
		$items = array();
		$counts = array();
		$caps   = array( 'page' => 200, 'post' => 150, 'product' => 200, 'download' => 200 );
		$others = 0;
		foreach ( $types as $type ) {
			$counts[ $type ] = (int) ( wp_count_posts( $type )->publish ?? 0 );
			if ( ! $counts[ $type ] ) {
				continue;
			}
			if ( ! isset( $caps[ $type ] ) && ++$others > 8 ) {
				continue;
			}
			$args = array(
				'post_type'        => $type,
				'post_status'      => 'publish',
				'has_password'     => false,
				'posts_per_page'   => $caps[ $type ] ?? 60,
				'no_found_rows'    => true,
				'suppress_filters' => true,
				'orderby'          => 'modified',
				'order'            => 'DESC',
			);
			if ( 'page' === $type ) {
				$args['orderby'] = array( 'menu_order' => 'ASC', 'title' => 'ASC' );
			} elseif ( 'product' === $type || 'download' === $type ) {
				// Best sellers first, so a big store's list starts with what sells (and products not sold yet too).
				$sales              = 'product' === $type ? 'total_sales' : '_edd_download_sales';
				$args['meta_query'] = array( // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
					'relation' => 'OR',
					'sales'    => array( 'key' => $sales, 'type' => 'NUMERIC' ),
					'none'     => array( 'key' => $sales, 'compare' => 'NOT EXISTS' ),
				);
				$args['orderby']    = array( 'sales' => 'DESC', 'date' => 'DESC' );
			}
			foreach ( get_posts( $args ) as $post ) {
				$item = self::post_item( $post, $roles[ $post->ID ] ?? '' );
				if ( $item ) {
					$items[] = $item;
				}
			}
		}
		if ( 'page' !== get_option( 'show_on_front' ) ) {
			array_unshift( $items, array( 'u' => home_url( '/' ), 't' => (string) get_bloginfo( 'name' ), 'k' => 'page', 'r' => 'home', 'x' => self::plain( (string) get_bloginfo( 'description' ) ) ) );
		}
		foreach ( array( 'product_cat', 'download_category', 'category' ) as $tax ) {
			if ( ! taxonomy_exists( $tax ) ) {
				continue;
			}
			$terms = get_terms( array( 'taxonomy' => $tax, 'hide_empty' => true, 'number' => 40, 'orderby' => 'count', 'order' => 'DESC' ) );
			foreach ( is_array( $terms ) ? $terms : array() as $term ) {
				if ( 'uncategorized' === $term->slug ) {
					continue;
				}
				$link = get_term_link( $term );
				if ( is_wp_error( $link ) ) {
					continue;
				}
				$items[] = array_filter(
					array(
						'u' => $link,
						't' => self::plain( $term->name ),
						'k' => 'term:' . $tax,
						'x' => mb_substr( self::plain( $term->description ), 0, 400 ),
						'n' => (int) $term->count,
					)
				);
			}
		}
		$active = array_map( static fn( $p ) => dirname( (string) $p ), (array) get_option( 'active_plugins', array() ) );
		$currency = function_exists( 'get_woocommerce_currency' ) ? (string) get_woocommerce_currency() : ( function_exists( 'edd_get_currency' ) ? (string) edd_get_currency() : '' );
		return array(
			'site'    => array_filter(
				array(
					'name'     => self::plain( (string) get_bloginfo( 'name' ) ),
					'tagline'  => self::plain( (string) get_bloginfo( 'description' ) ),
					'url'      => home_url( '/' ),
					'lang'     => (string) get_bloginfo( 'language' ),
					'currency' => $currency,
				)
			),
			'signals' => array(
				'stores'  => Nahnu_Analytics_Connector::stores(),
				'counts'  => $counts,
				'plugins' => array_values( array_unique( array_filter( $active, static fn( $d ) => '.' !== $d ) ) ),
			),
			'items'   => $items,
		);
	}

	/**
	 * What the file is written from, as one short hash: the site's name and tagline, and each page's
	 * address, title, kind, words, role, price and categories. Not the order of the list, modified dates,
	 * counts or the plugin list: a sale, a stock update or a plugin update is not a changed website, so
	 * the edge does not rebuild (and ask for approval) every night for websites set to rebuild monthly.
	 *
	 * @param array{site?: array<string, string>, items?: list<array<string, mixed>>} $inv
	 */
	public static function fingerprint( array $inv ): string {
		$site  = $inv['site'] ?? array();
		$items = array();
		foreach ( $inv['items'] ?? array() as $it ) {
			$u = (string) ( $it['u'] ?? '' );
			if ( '' === $u ) {
				continue;
			}
			$items[ $u ] = array(
				(string) ( $it['t'] ?? '' ),
				(string) ( $it['k'] ?? '' ),
				(string) ( $it['x'] ?? '' ),
				(string) ( $it['r'] ?? '' ),
				(string) ( $it['p'] ?? '' ),
				array_values( (array) ( $it['c'] ?? array() ) ),
			);
		}
		ksort( $items, SORT_STRING );
		$head = array();
		foreach ( array( 'name', 'tagline', 'url', 'lang', 'currency' ) as $k ) {
			$head[ $k ] = (string) ( $site[ $k ] ?? '' );
		}
		return substr( md5( (string) wp_json_encode( array( $head, $items ) ) ), 0, 24 );
	}

	/** @return array<string, mixed>|null */
	private static function post_item( WP_Post $post, string $role ): ?array {
		if ( 'account' === $role || self::noindex( $post->ID ) ) {
			return null;
		}
		$url = get_permalink( $post );
		if ( ! $url ) {
			return null;
		}
		// The page's own words: its excerpt, or the start of its text (without what blocks and shortcodes would add).
		$text = '' !== $post->post_excerpt ? $post->post_excerpt : wp_trim_words( wp_strip_all_tags( excerpt_remove_blocks( strip_shortcodes( $post->post_content ) ) ), 70, '' );
		$item = array(
			'i' => $post->ID,
			'u' => $url,
			't' => self::plain( get_the_title( $post ) ),
			'k' => $post->post_type,
			'x' => mb_substr( self::plain( (string) $text ), 0, 500 ),
			'm' => substr( (string) $post->post_modified_gmt, 0, 10 ),
			'r' => $role,
		);
		if ( 'product' === $post->post_type && function_exists( 'wc_get_product' ) ) {
			$product = wc_get_product( $post->ID );
			if ( $product && '' !== (string) $product->get_price() ) {
				$item['p'] = self::plain( wc_price( (float) $product->get_price() ) );
			}
			$cats      = get_the_terms( $post, 'product_cat' );
			$item['c'] = is_array( $cats ) ? array_slice( array_map( static fn( $t ) => self::plain( $t->name ), $cats ), 0, 5 ) : array();
		} elseif ( 'download' === $post->post_type && function_exists( 'edd_get_download_price' ) ) {
			$price = edd_get_download_price( $post->ID );
			if ( '' !== (string) $price && function_exists( 'edd_currency_filter' ) && function_exists( 'edd_format_amount' ) ) {
				$item['p'] = self::plain( edd_currency_filter( edd_format_amount( $price ) ) );
			}
		} elseif ( 'post' === $post->post_type ) {
			$cats      = get_the_category( $post->ID );
			$item['c'] = array_slice( array_map( static fn( $t ) => self::plain( $t->name ), $cats ), 0, 5 );
		}
		if ( '' === $item['t'] ) {
			return null;
		}
		return array_filter( $item, static fn( $v ) => '' !== $v && array() !== $v );
	}

	/** Something else answers /llms.txt: a real file in the site's folder, or another plugin. */
	public static function other(): string {
		if ( ! function_exists( 'get_home_path' ) ) {
			require_once ABSPATH . 'wp-admin/includes/file.php';
		}
		// Only looked at, never written.
		if ( file_exists( trailingslashit( get_home_path() ) . 'llms.txt' ) ) {
			return 'file';
		}
		$r = wp_remote_get(
			home_url( '/llms.txt' ),
			array(
				'timeout'     => 5,
				'redirection' => 0,
				'sslverify'   => (bool) apply_filters( 'https_local_ssl_verify', true ), // Our own site (as WordPress checks itself).
				'headers'     => array( self::PROBE => '1' ),
			)
		);
		if ( is_wp_error( $r ) || 200 !== (int) wp_remote_retrieve_response_code( $r ) ) {
			return '';
		}
		// Our own answer, kept by a CDN in front of the site: not another plugin's.
		if ( '' !== (string) wp_remote_retrieve_header( $r, self::MARK ) ) {
			return '';
		}
		$body = ltrim( (string) wp_remote_retrieve_body( $r ) );
		$type = (string) wp_remote_retrieve_header( $r, 'content-type' );
		return '' !== $body && ! str_contains( strtolower( $type ), 'html' ) && ! preg_match( '/^<(!doctype|html)/i', $body ) ? 'plugin' : '';
	}

	/**
	 * Whether /llms.txt reaches WordPress from outside, as an AI agent asks for it: '' when it does
	 * (or when this cannot be told), otherwise what answers instead, such as "302 /RUNCLOUD-8G-WAF-BLOCKED"
	 * (a host's firewall) or "403" (a security plugin or a CDN rule).
	 */
	public static function blocked(): string {
		$r = wp_remote_get(
			add_query_arg( 'nahnu-check', (string) time(), home_url( '/llms.txt' ) ),
			array(
				'timeout'             => 8,
				'redirection'         => 0,
				'sslverify'           => (bool) apply_filters( 'https_local_ssl_verify', true ),
				'headers'             => array( self::CHECK => '1' ),
				'limit_response_size' => 60000,
			)
		);
		if ( is_wp_error( $r ) ) {
			return ''; // The site cannot reach itself (common on local machines): unknown, not blocked.
		}
		$code = (int) wp_remote_retrieve_response_code( $r );
		if ( '' !== (string) wp_remote_retrieve_header( $r, self::MARK ) ) {
			return '';
		}
		$fw = self::firewall_of( $r );
		if ( $code >= 300 && $code < 400 ) {
			$to   = (string) wp_remote_retrieve_header( $r, 'location' );
			$path = (string) wp_parse_url( $to, PHP_URL_PATH );
			$host = (string) wp_parse_url( $to, PHP_URL_HOST );
			$here = (string) wp_parse_url( home_url( '/' ), PHP_URL_HOST );
			// Only to the same address on another host name (www, https): not blocked, the check
			// cannot follow it from here. Anything else is not the file.
			if ( '' !== $host && $host !== $here && str_ends_with( $path, '/llms.txt' ) ) {
				return '';
			}
			return substr( $code . ' ' . ( '' !== $path ? $path : $to ) . ( '' !== $fw && 'runcloud-waf' !== $fw ? ' waf:' . $fw : '' ), 0, 120 );
		}
		return $code . ( '' !== $fw ? ' waf:' . $fw : '' );
	}

	/** @param array $r A response from wp_remote_*. */
	public static function firewall_of( $r ): string {
		$headers = wp_remote_retrieve_headers( $r );
		$headers = is_object( $headers ) && method_exists( $headers, 'getAll' ) ? $headers->getAll() : (array) $headers;
		return self::firewall( (int) wp_remote_retrieve_response_code( $r ), $headers, (string) wp_remote_retrieve_body( $r ), (string) wp_remote_retrieve_header( $r, 'location' ) );
	}

	/**
	 * Which firewall or CDN answered instead of WordPress, from its answer: '' when none can be told.
	 * The same names as the main plugin's: cloudflare, sucuri, wordfence, imunify360, siteground,
	 * runcloud-waf, modsecurity, aws-waf.
	 *
	 * @param array<string, mixed> $headers
	 */
	public static function firewall( int $code, array $headers, string $body = '', string $location = '' ): string {
		$h    = array_change_key_case( array_map( static fn( $v ) => strtolower( is_array( $v ) ? implode( ',', $v ) : (string) $v ), $headers ), CASE_LOWER );
		$has  = static fn( string $k ): bool => isset( $h[ $k ] ) && '' !== $h[ $k ];
		$body = strtolower( substr( $body, 0, 20000 ) );
		$srv  = $h['server'] ?? '';
		if ( preg_match( '#RUNCLOUD-[0-9]G#i', $location ) ) {
			return 'runcloud-waf';
		}
		// Only answers that carry a block page's own marker are named. A CDN in front (Bunny, a host's
		// edge) passes the server's own 403 on with its own headers, so those headers say nothing about
		// who refused.
		if ( $has( 'cf-mitigated' ) || ( str_contains( $srv, 'cloudflare' ) && $code >= 400 && ( str_contains( $body, 'cf-error-details' ) || str_contains( $body, 'attention required! | cloudflare' ) || str_contains( $body, 'challenge-platform' ) ) ) ) {
			return 'cloudflare';
		}
		if ( $has( 'x-sucuri-block' ) || ( $code >= 400 && str_contains( $body, 'sucuri website firewall' ) ) ) {
			return 'sucuri';
		}
		if ( $has( 'sg-captcha' ) || str_contains( $body, 'sgcaptcha' ) ) {
			return 'siteground';
		}
		if ( str_contains( $srv, 'imunify360' ) || ( $code >= 400 && str_contains( $body, 'imunify360' ) ) ) {
			return 'imunify360';
		}
		if ( $code >= 400 && ( str_contains( $body, 'wordfence' ) || str_contains( $body, 'wfwaf' ) ) ) {
			return 'wordfence';
		}
		if ( $has( 'x-amzn-waf-action' ) ) {
			return 'aws-waf';
		}
		if ( $code >= 400 && ( str_contains( $body, 'mod_security' ) || str_contains( $body, 'modsecurity' ) ) ) {
			return 'modsecurity';
		}
		return '';
	}

	/** What the site's admin and the agency are told about a block, in plain words. */
	public static function blocked_text( string $blocked, string $paths = '' ): string {
		$llms  = '' === $paths;
		$paths = $llms ? '/llms.txt and /llms-full.txt' : $paths;
		if ( $llms && preg_match( '/RUNCLOUD-[0-9]G|waf:runcloud-waf/', $blocked ) ) {
			return __( 'The server\'s firewall (RunCloud\'s 7G or 8G firewall, under the web app\'s NGINX Config) blocks /llms.txt before WordPress runs, so AI assistants get the home page instead. Allow the two files there, then click Check connection.', 'nahnu-analytics-connector' );
		}
		/* translators: %s: the addresses to allow, such as "/llms.txt and /llms-full.txt" */
		$fixes = array(
			'cloudflare'  => __( 'Cloudflare blocks it before WordPress runs. In Cloudflare: the domain › Security › WAF › Custom rules: add a rule for %s with the action Skip, and check that Security › Bots does not block AI assistants on every page.', 'nahnu-analytics-connector' ),
			/* translators: %s: the addresses to allow */
			'sucuri'      => __( 'The Sucuri firewall blocks it before WordPress runs. In Sucuri: Settings › Access Control › Allowlist URL Paths: add %s.', 'nahnu-analytics-connector' ),
			/* translators: %s: the addresses to allow */
			'wordfence'   => __( 'Wordfence blocks it. In Wordfence › Tools › Live Traffic, find the blocked request for %s and add it to the firewall allowlist.', 'nahnu-analytics-connector' ),
			/* translators: %s: the addresses to allow */
			'siteground'  => __( 'SiteGround\'s bot protection answers instead of WordPress. Ask SiteGround support to let AI assistants read %s on this site.', 'nahnu-analytics-connector' ),
			/* translators: %s: the addresses to allow */
			'imunify360'  => __( 'Imunify360 (the host\'s firewall) blocks it. Ask the host\'s support to allow %s for AI assistants.', 'nahnu-analytics-connector' ),
			/* translators: %s: the addresses to allow */
			'modsecurity' => __( 'A ModSecurity rule on the server blocks it. In cPanel, Security › ModSecurity can turn it off for this domain; otherwise ask the host\'s support to allow %s.', 'nahnu-analytics-connector' ),
		);
		if ( preg_match( '/waf:([a-z0-9-]+)/', $blocked, $m ) && isset( $fixes[ $m[1] ] ) ) {
			return sprintf( $fixes[ $m[1] ], $paths ) . ( $llms ? ' ' . __( 'Then click Check connection.', 'nahnu-analytics-connector' ) : '' );
		}
		/* translators: %s: what answers instead, such as "403" or "302 /blocked" */
		return sprintf( __( 'Something in front of WordPress answers /llms.txt instead of this plugin (%s): a firewall, a security plugin or a CDN rule. Allow /llms.txt and /llms-full.txt there, then click Check connection.', 'nahnu-analytics-connector' ), $blocked );
	}

	// ---- Talking to the edge ----------------------------------------------------------------

	public static function schedule(): void {
		if ( ! Nahnu_Analytics_Connector::connected() ) {
			return;
		}
		// Every hour (since 0.49.0, twice a day before): a site audit the agency asks for runs soon.
		if ( wp_next_scheduled( self::CRON ) && 'hourly' !== wp_get_schedule( self::CRON ) ) {
			wp_clear_scheduled_hook( self::CRON );
		}
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + 300, 'hourly', self::CRON );
		}
	}

	public static function unschedule(): void {
		wp_clear_scheduled_hook( self::CRON );
		wp_clear_scheduled_hook( self::SOON );
	}

	/** A page changed: tell the edge in ten minutes (several changes make one sync). */
	public static function changed( $post_id = 0, $post = null ): void {
		if ( $post instanceof WP_Post && ( 'publish' !== $post->post_status && 'trash' !== $post->post_status || wp_is_post_revision( $post ) || wp_is_post_autosave( $post ) ) ) {
			return;
		}
		if ( self::state()['on'] && ! wp_next_scheduled( self::SOON ) ) {
			wp_schedule_single_event( time() + 600, self::SOON );
		}
	}

	/** On the connector's settings page: in step within the hour. */
	public static function maybe_sync(): void {
		if ( current_user_can( 'manage_options' ) && time() - self::state()['at'] > HOUR_IN_SECONDS ) {
			self::sync();
		}
	}

	/** Check connection: Bunny's copies cleared first, so the check sees what a visitor will. */
	public static function check(): bool {
		self::bunny_purge();
		return self::sync( true );
	}

	/**
	 * "Update now" on the settings page: the site's pages go to the edge, which writes the file again
	 * (when its pages changed, or it is a few minutes old) and answers with it, or with why it cannot.
	 *
	 * @return array{type: string, text: string} What to tell the person who pressed it.
	 */
	public static function update_now(): array {
		self::bunny_purge();
		$before = (string) ( self::state()['live']['v'] ?? '' );
		if ( ! self::sync( true, true ) ) {
			$why = self::state()['error'];
			return array(
				'type' => 'error',
				/* translators: %s: the reason, such as "HTTP 503" */
				'text' => '' !== $why ? sprintf( __( 'llms.txt could not be updated right now (%s). Try again in a few minutes.', 'nahnu-analytics-connector' ), $why ) : __( 'llms.txt could not be updated right now. Try again in a few minutes.', 'nahnu-analytics-connector' ),
			);
		}
		$st  = self::state();
		$new = null !== $st['live'] && (string) ( $st['live']['v'] ?? '' ) !== $before;
		if ( ! $st['on'] ) {
			return array( 'type' => 'error', 'text' => __( 'llms.txt is not turned on for this website by the agency.', 'nahnu-analytics-connector' ) );
		}
		if ( $new ) {
			return array( 'type' => 'success', 'text' => __( 'llms.txt is updated: AI assistants get the new version from now on.', 'nahnu-analytics-connector' ) );
		}
		$text = self::waiting_text( $st['waiting'] );
		if ( '' !== $text ) {
			return array( 'type' => 'error' === $st['waiting'] ? 'error' : 'warning', 'text' => $text );
		}
		return array( 'type' => 'success', 'text' => __( 'llms.txt is up to date: nothing on the website changed since the last version.', 'nahnu-analytics-connector' ) );
	}

	/** Why the file is not (yet) newer, in a sentence; '' when nothing is waiting. */
	public static function waiting_text( string $waiting ): string {
		switch ( $waiting ) {
			case 'writing':
				return __( 'The new llms.txt is being written. It shows here within a few minutes; this page does not need to stay open.', 'nahnu-analytics-connector' );
			case 'approval':
				return __( 'A new llms.txt is written and waits for approval. AI assistants get it once it is approved.', 'nahnu-analytics-connector' );
			case 'manual':
				return __( 'llms.txt is written by hand for this website: it shows here once it is published.', 'nahnu-analytics-connector' );
			case 'pages':
				return __( 'The website\'s pages have not reached the stats service yet. Try again in a few minutes.', 'nahnu-analytics-connector' );
			case 'start':
				return __( 'llms.txt is not written yet: the agency writes the first version, then it stays up to date by itself.', 'nahnu-analytics-connector' );
			case 'asked':
				return __( 'llms.txt is not written yet: for this website it is written only when asked. Press Update now to write it.', 'nahnu-analytics-connector' );
			case 'error':
				return __( 'The last update of llms.txt did not work. The current file stays as it is; try again later, or ask the agency.', 'nahnu-analytics-connector' );
		}
		return '';
	}

	/** admin-post.php: "Update now", then back to the settings page with what happened. */
	public static function handle_now(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to change these settings.', 'nahnu-analytics-connector' ), 403 );
		}
		check_admin_referer( self::NOW );
		set_transient( 'nahnu_analytics_connector_notice_' . get_current_user_id(), self::update_now(), 60 );
		wp_safe_redirect( admin_url( 'options-general.php?page=' . Nahnu_Analytics_Connector::SLUG ) . '#nac-h-llms' );
		exit;
	}

	/**
	 * Sends what the site has (when it changed) and who read the files; keeps the file that comes back.
	 *
	 * @param bool $manual A person is waiting (Check connection, Update now).
	 * @param bool $now    "Update now": the pages go along, and the edge writes the file again.
	 */
	public static function sync( bool $manual = false, bool $now = false ): bool {
		$s = Nahnu_Analytics_Connector::settings();
		if ( ! Nahnu_Analytics_Connector::connected() || '' === $s['receive'] || '' === $s['secret'] ) {
			return false;
		}
		$st      = self::state();
		$other   = self::other();
		$blocked = self::serving() ? self::blocked() : '';
		self::save( array( 'blocked' => $blocked ) );
		$hits  = get_option( self::HITS );
		$hits  = is_array( $hits ) ? $hits : array();
		$inv   = null;
		$ih    = '';
		if ( $s['llms'] ) {
			$inv = self::inventory();
			$ih  = self::fingerprint( $inv );
		}
		self::save( array( 'other' => $other ) );
		$body = array(
			'k'       => $s['key'],
			'cv'      => NAHNU_ANALYTICS_CONNECTOR_VERSION,
			'have'    => (string) ( $st['live']['v'] ?? '' ),
			'ih'      => $ih,
			'other'   => $other,
			'serving' => self::serving() && '' === $blocked,
			'blocked' => $blocked,
			'client'  => (bool) $s['llms'],
			'hits'    => (object) $hits,
		);
		// The site's pages only when the edge does not have them yet (always for "Update now").
		if ( $inv && ( $now || $st['ih'] !== $ih ) ) {
			$body['inv'] = $inv;
		}
		if ( $now ) {
			$body['now'] = true;
		}
		// SEO from inside the site (crawlers, the audit): once a day, sent when it is new.
		$seo = Nahnu_Analytics_Connector_Audit::for_sync();
		if ( $seo && (string) ( $seo['at'] ?? '' ) !== (string) get_option( Nahnu_Analytics_Connector_Audit::SENT, '' ) ) {
			$body['seo'] = $seo;
		}
		$answer = self::post( $body, $now ? 45 : 20 );
		if ( is_array( $answer ) && ! empty( $answer['on'] ) && $inv && ! isset( $body['inv'] ) && ( $answer['ih'] ?? '' ) !== $ih ) {
			$body['inv']  = $inv; // The edge lost them (or never had them): once more, with them.
			$body['hits'] = (object) array();
			$answer       = self::post( $body );
		}
		if ( ! is_array( $answer ) ) {
			self::save( array( 'at' => time() - HOUR_IN_SECONDS + 10 * MINUTE_IN_SECONDS, 'error' => is_string( $answer ) ? $answer : '' ) );
			return false;
		}
		// Sent: the edge has these counts now. Fetches since this sync started are kept for the next one.
		$now = get_option( self::HITS );
		if ( is_array( $now ) ) {
			foreach ( $hits as $day => $agents ) {
				foreach ( (array) $agents as $who => $n ) {
					$now[ $day ][ $who ] = (int) ( $now[ $day ][ $who ] ?? 0 ) - (int) $n;
					if ( $now[ $day ][ $who ] <= 0 ) {
						unset( $now[ $day ][ $who ] );
					}
				}
				if ( empty( $now[ $day ] ) ) {
					unset( $now[ $day ] );
				}
			}
			update_option( self::HITS, $now, false );
		}
		if ( isset( $body['seo'] ) ) {
			update_option( Nahnu_Analytics_Connector_Audit::SENT, (string) $body['seo']['at'], false );
		}
		// The agency asked for a fresh audit.
		if ( ! empty( $answer['audit'] ) ) {
			Nahnu_Analytics_Connector_Audit::soon();
		}
		$patch = array(
			'on'    => ! empty( $answer['on'] ),
			'ih'    => (string) ( $answer['ih'] ?? '' ),
			'at'    => time(),
			'error' => '',
			'waiting' => (string) ( $answer['waiting'] ?? '' ),
		);
		if ( empty( $answer['on'] ) ) {
			$patch['live'] = null;
		} elseif ( is_array( $answer['live'] ?? null ) && is_string( $answer['live']['txt'] ?? null ) ) {
			$patch['live'] = array(
				'v'     => (string) ( $answer['live']['v'] ?? '' ),
				'at'    => (string) ( $answer['live']['at'] ?? '' ),
				'txt'   => (string) $answer['live']['txt'],
				'head'  => (string) ( $answer['live']['head'] ?? '' ),
				'pages' => array_values( array_filter( (array) ( $answer['live']['pages'] ?? array() ), 'is_array' ) ),
			);
			delete_transient( self::FULL );
			$changed = true;
		}
		self::save( $patch );
		// Bunny.net in front: its exceptions follow the switch, and a new version is not kept stale.
		self::bunny_rules();
		if ( ! empty( $changed ) ) {
			self::bunny_purge();
		}
		// Being written (an AI may take a minute): ask again shortly, sooner when someone asked for it.
		if ( ! empty( $answer['soon'] ) ) {
			$next = wp_next_scheduled( self::SOON );
			$when = time() + ( $now ? MINUTE_IN_SECONDS : 3 * MINUTE_IN_SECONDS );
			if ( $next && $next > $when ) {
				wp_unschedule_event( $next, self::SOON );
				$next = false;
			}
			if ( ! $next ) {
				wp_schedule_single_event( $when, self::SOON );
			}
		}
		return true;
	}

	/**
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>|string The answer, or why there is none.
	 */
	private static function post( array $body, int $timeout = 20 ): array|string {
		$s = Nahnu_Analytics_Connector::settings();
		$r = wp_remote_post(
			Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'] . '/l',
			array(
				'timeout'     => $timeout,
				'redirection' => 0,
				'headers'     => array(
					'Content-Type' => 'application/json',
					'X-Nq-Proxy'   => $s['secret'],
				),
				'body'        => (string) wp_json_encode( $body ),
			)
		);
		if ( is_wp_error( $r ) ) {
			return $r->get_error_message();
		}
		$data = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		if ( 200 !== (int) wp_remote_retrieve_response_code( $r ) || ! is_array( $data ) ) {
			return is_array( $data ) && is_string( $data['error'] ?? null ) ? $data['error'] : 'HTTP ' . (int) wp_remote_retrieve_response_code( $r );
		}
		return $data;
	}

	/** @return array{total: int, agents: array<string, int>} Fetches not yet sent to the edge. */
	public static function pending(): array {
		$h      = get_option( self::HITS );
		$agents = array();
		foreach ( is_array( $h ) ? $h : array() as $day ) {
			foreach ( (array) $day as $who => $n ) {
				$agents[ $who ] = (int) ( $agents[ $who ] ?? 0 ) + (int) $n;
			}
		}
		arsort( $agents );
		return array( 'total' => array_sum( $agents ), 'agents' => $agents );
	}
}
