<?php
/**
 * SEO from inside the website: whether search engines and AI crawlers may read it (robots.txt, the
 * firewall, noindex), and a site audit of its pages read straight from WordPress, with no crawler
 * to pay for. The results go to the agency with the llms.txt sync; the agency can ask for a fresh
 * audit, which runs within a few minutes.
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_Audit {

	public const OPTION = 'nahnu_analytics_connector_audit';
	public const RUN    = 'nahnu_analytics_connector_audit_run';
	public const SENT   = 'nahnu_analytics_connector_audit_sent';

	/** Crawlers that matter: who they are, and whose. */
	public const BOTS = array(
		'GPTBot'            => 'OpenAI (training)',
		'OAI-SearchBot'     => 'ChatGPT search',
		'ChatGPT-User'      => 'ChatGPT, for a user',
		'ClaudeBot'         => 'Anthropic (Claude)',
		'Claude-SearchBot'  => 'Claude search',
		'PerplexityBot'     => 'Perplexity',
		'Google-Extended'   => 'Google AI (Gemini)',
		'Googlebot'         => 'Google Search',
		'Bingbot'           => 'Bing and Copilot',
		'Applebot-Extended' => 'Apple Intelligence',
		'CCBot'             => 'Common Crawl',
	);

	/** Full user agents, for the firewall test. */
	private const UA = array(
		'GPTBot'           => 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot',
		'OAI-SearchBot'    => 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
		'ClaudeBot'        => 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
		'PerplexityBot'    => 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
		'Googlebot'        => 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
		'Bingbot'          => 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
	);

	private const MAX_PAGES = 400;

	public function boot(): void {
		add_action( self::RUN, array( self::class, 'run_and_sync' ) );
	}

	/** @return array<string, mixed> The last results (crawl and audit), or an empty list. */
	public static function last(): array {
		$v = get_option( self::OPTION );
		return is_array( $v ) ? $v : array();
	}

	/** Asked for by the agency: run in a minute (a cron, so the sync answer is quick). */
	public static function soon(): void {
		if ( ! wp_next_scheduled( self::RUN ) ) {
			wp_schedule_single_event( time() + 60, self::RUN );
		}
	}

	public static function run_and_sync(): void {
		self::run();
		Nahnu_Analytics_Connector_Llms::sync();
	}

	/** Runs both checks and keeps them. @return array<string, mixed> */
	public static function run(): array {
		$out = array(
			'at'    => gmdate( 'c' ),
			'crawl' => self::crawl(),
			'audit' => self::audit(),
		);
		update_option( self::OPTION, $out, false );
		return $out;
	}

	/** What the sync sends: once a day by itself, or when the agency asked. @return array<string, mixed>|null */
	public static function for_sync(): ?array {
		$last = self::last();
		if ( ! $last || time() - (int) strtotime( (string) ( $last['at'] ?? '' ) ) > DAY_IN_SECONDS ) {
			$last = self::run();
		}
		return $last;
	}

	// ---- Who may read the site --------------------------------------------------------------

	/** @return array<string, mixed> */
	public static function crawl(): array {
		$robots   = self::fetch( home_url( '/robots.txt' ) );
		$text     = $robots && 200 === $robots['code'] ? (string) $robots['body'] : '';
		$public   = '0' !== (string) get_option( 'blog_public', '1' );
		$home     = self::fetch( home_url( '/' ) );
		$base     = $home ? $home['code'] : 0;
		$tag      = $home ? strtolower( (string) $home['robots'] ) : '';
		$bots     = array();
		foreach ( self::BOTS as $bot => $who ) {
			$rules = self::robots_rules( $text, $bot );
			$row   = array(
				'bot'    => $bot,
				'who'    => $who,
				'home'   => self::allowed( $rules, '/' ),
				'llms'   => self::allowed( $rules, '/llms.txt' ),
				'status' => 0,
			);
			if ( isset( self::UA[ $bot ] ) && $base ) {
				$r             = self::fetch( home_url( '/' ), self::UA[ $bot ] );
				$row['status'] = $r ? $r['code'] : 0;
				$is_blocked     = $r && ( $r['code'] >= 400 || ( $r['code'] >= 300 && $r['code'] < 400 && $base < 300 ) );
				$fw             = $is_blocked && class_exists( 'Nahnu_Analytics_Connector_Llms' ) ? Nahnu_Analytics_Connector_Llms::firewall( $r['code'], $r['headers'], $r['body'], $r['location'] ) : '';
				$row['blocked'] = $is_blocked ? substr( implode( ' ', array_filter( array( (string) $r['code'], (string) wp_parse_url( (string) $r['location'], PHP_URL_PATH ), '' !== $fw && 'runcloud-waf' !== $fw ? 'waf:' . $fw : '' ) ) ), 0, 80 ) : '';
			}
			$bots[] = $row;
		}
		return array(
			'robots'   => $robots ? $robots['code'] : 0,
			'public'   => $public,
			'noindex'  => str_contains( $tag, 'noindex' ),
			'sitemap'  => (bool) preg_match( '/^\s*sitemap\s*:/im', $text ) || (bool) get_option( 'blog_public' ),
			'bots'     => $bots,
			'homeCode' => $base,
		);
	}

	/** @return array{code: int, headers: array<string, mixed>, body: string, location: string, robots: string}|null */
	private static function fetch( string $url, string $ua = '' ): ?array {
		$r = wp_remote_get(
			add_query_arg( 'nahnu-check', (string) time(), $url ),
			array(
				'timeout'     => 8,
				'redirection' => 0,
				'sslverify'   => (bool) apply_filters( 'https_local_ssl_verify', true ), // This website's own pages, as WordPress checks itself.
				'user-agent'  => '' !== $ua ? $ua : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
				'limit_response_size' => 300000,
			)
		);
		if ( is_wp_error( $r ) ) {
			return null; // The site cannot reach itself (common on local machines): unknown.
		}
		$headers = wp_remote_retrieve_headers( $r );
		return array(
			'code'     => (int) wp_remote_retrieve_response_code( $r ),
			'headers'  => is_object( $headers ) && method_exists( $headers, 'getAll' ) ? $headers->getAll() : (array) $headers,
			'body'     => (string) wp_remote_retrieve_body( $r ),
			'location' => (string) wp_remote_retrieve_header( $r, 'location' ),
			'robots'   => (string) wp_remote_retrieve_header( $r, 'x-robots-tag' ),
		);
	}

	/**
	 * The robots.txt rules for one crawler: its own group, or the * group when it has none.
	 *
	 * @return list<array{allow: bool, path: string}>
	 */
	public static function robots_rules( string $text, string $bot ): array {
		$groups = array();
		$agents = array();
		$rules  = array();
		$last   = '';
		foreach ( preg_split( '/\r\n|\r|\n/', $text ) as $line ) {
			$line = trim( (string) preg_replace( '/#.*$/', '', $line ) );
			if ( ! preg_match( '/^([A-Za-z-]+)\s*:\s*(.*)$/', $line, $m ) ) {
				continue;
			}
			$k = strtolower( $m[1] );
			$v = trim( $m[2] );
			if ( 'user-agent' === $k ) {
				if ( 'rule' === $last ) {
					$groups[] = array( $agents, $rules );
					$agents   = array();
					$rules    = array();
				}
				$agents[] = strtolower( $v );
				$last     = 'agent';
			} elseif ( 'allow' === $k || 'disallow' === $k ) {
				if ( 'disallow' === $k && '' === $v ) {
					$last = 'rule';
					continue; // "Disallow:" with nothing allows everything.
				}
				$rules[] = array( 'allow' => 'allow' === $k, 'path' => $v );
				$last    = 'rule';
			}
		}
		if ( $agents ) {
			$groups[] = array( $agents, $rules );
		}
		$own = array();
		$any = array();
		$b   = strtolower( $bot );
		foreach ( $groups as [ $names, $list ] ) {
			if ( in_array( $b, $names, true ) ) {
				$own = array_merge( $own, $list );
			} elseif ( in_array( '*', $names, true ) ) {
				$any = array_merge( $any, $list );
			}
		}
		$found = false;
		foreach ( $groups as [ $names ] ) {
			$found = $found || in_array( $b, $names, true );
		}
		return $found ? $own : $any;
	}

	/** Whether a path may be read under these rules: the longest match wins, Allow on a tie. */
	public static function allowed( array $rules, string $path ): bool {
		$best = -1;
		$ok   = true;
		foreach ( $rules as $r ) {
			$p  = (string) $r['path'];
			$re = '#^' . str_replace( array( '\*', '\$' ), array( '.*', '$' ), preg_quote( $p, '#' ) ) . '#';
			if ( preg_match( $re, $path ) ) {
				$len = strlen( $p );
				if ( $len > $best || ( $len === $best && $r['allow'] ) ) {
					$best = $len;
					$ok   = (bool) $r['allow'];
				}
			}
		}
		return $ok;
	}

	// ---- The site audit ---------------------------------------------------------------------

	/** @return array<string, mixed> */
	public static function audit(): array {
		$types = array_values( array_diff( get_post_types( array( 'public' => true ) ), array( 'attachment' ) ) );
		$posts = get_posts(
			array(
				'post_type'        => $types,
				'post_status'      => 'publish',
				// Password-protected pages are private: they are never checked or sent.
				'has_password'     => false,
				'posts_per_page'   => self::MAX_PAGES,
				'orderby'          => 'modified',
				'order'            => 'DESC',
				'suppress_filters' => true,
				'no_found_rows'    => true,
			)
		);
		$home   = (string) wp_parse_url( home_url( '/' ), PHP_URL_HOST );
		$issues = array();
		$titles = array();
		$descs  = array();
		$checks = 0;
		$pages  = 0;
		$add    = static function ( string $code, WP_Post $p, string $detail = '' ) use ( &$issues ): void {
			if ( count( $issues ) < 600 ) {
				$issues[] = array(
					'c' => $code,
					'u' => (string) get_permalink( $p ),
					't' => wp_strip_all_tags( get_the_title( $p ) ),
					'd' => substr( $detail, 0, 200 ),
				);
			}
		};
		foreach ( $posts as $p ) {
			if ( ! $p instanceof WP_Post || '' !== $p->post_password ) {
				continue;
			}
			$pages++;
			$html    = (string) $p->post_content;
			$noindex = self::noindex( $p->ID );
			if ( $noindex ) {
				$add( 'noindex', $p );
				continue; // Hidden on purpose: the rest does not matter for search.
			}
			$title = self::seo_title( $p );
			$len   = mb_strlen( $title );
			$checks += 6;
			if ( '' === $title ) {
				$add( 'title-missing', $p );
			} elseif ( $len > 65 ) {
				$add( 'title-long', $p, (string) $len );
			} elseif ( $len < 15 ) {
				$add( 'title-short', $p, (string) $len );
			}
			$titles[ strtolower( $title ) ][] = $p;
			$desc = self::description( $p );
			if ( '' === $desc ) {
				$add( 'desc-missing', $p );
			} else {
				$descs[ strtolower( $desc ) ][] = $p;
				if ( mb_strlen( $desc ) > 165 ) {
					$add( 'desc-long', $p, (string) mb_strlen( $desc ) );
				}
			}
			$canon = self::canonical( $p );
			if ( '' !== $canon && untrailingslashit( $canon ) !== untrailingslashit( (string) get_permalink( $p ) ) ) {
				$add( 'canonical-elsewhere', $p, $canon );
			}
			$h1 = preg_match_all( '/<h1[\s>]/i', $html );
			if ( $h1 > 0 ) {
				$add( 'h1-extra', $p, (string) $h1 );
			}
			// Words that visitors read (blocks and shortcodes out).
			$words = str_word_count( wp_strip_all_tags( strip_shortcodes( $html ) ) );
			if ( $words < 250 && ! in_array( $p->post_type, array( 'product' ), true ) && (int) get_option( 'page_on_front' ) !== $p->ID ) {
				$add( 'thin', $p, (string) $words );
			}
			if ( preg_match_all( '/<img\b[^>]*>/i', $html, $imgs ) ) {
				$missing = 0;
				foreach ( $imgs[0] as $tag ) {
					if ( ! preg_match( '/\balt\s*=\s*("[^"]+"|\'[^\']+\')/i', $tag ) ) {
						$missing++;
					}
				}
				if ( $missing ) {
					$add( 'img-alt', $p, (string) $missing );
				}
			}
			// Links to this site's own pages that lead nowhere.
			if ( preg_match_all( '/<a\b[^>]*href\s*=\s*["\']([^"\'#]+)["\']/i', $html, $links ) ) {
				$broken = array();
				foreach ( array_unique( $links[1] ) as $href ) {
					$u = wp_parse_url( $href );
					$h = (string) ( $u['host'] ?? $home );
					$path = (string) ( $u['path'] ?? '' );
					if ( $h !== $home || '' === $path || '/' === $path || preg_match( '/\.(jpe?g|png|gif|webp|svg|pdf|zip|mp4|mp3|docx?|xlsx?)$/i', $path ) || str_starts_with( $path, '/wp-' ) ) {
						continue;
					}
					if ( 0 === url_to_postid( home_url( $path ) ) && ! self::is_archive_path( $path ) ) {
						$broken[] = $path;
					}
				}
				if ( $broken ) {
					$add( 'link-broken', $p, implode( ' ', array_slice( $broken, 0, 5 ) ) );
				}
			}
		}
		foreach ( array( 'title-duplicate' => $titles, 'desc-duplicate' => $descs ) as $code => $seen ) {
			foreach ( $seen as $key => $list ) {
				if ( '' !== $key && count( $list ) > 1 ) {
					foreach ( array_slice( $list, 0, 5 ) as $p ) {
						$add( $code, $p, (string) count( $list ) );
					}
				}
			}
		}
		// The site as a whole.
		$site = array(
			'seoPlugin' => self::seo_plugin(),
			'schema'    => '' !== self::seo_plugin() || self::theme_has_schema(),
			'https'     => str_starts_with( home_url( '/' ), 'https://' ),
			'public'    => '0' !== (string) get_option( 'blog_public', '1' ),
			'permalinks'=> '' !== (string) get_option( 'permalink_structure' ),
		);
		$weights = array( 'title-missing' => 3, 'desc-missing' => 1, 'title-long' => 0.5, 'title-short' => 0.5, 'desc-long' => 0.3, 'canonical-elsewhere' => 2, 'h1-extra' => 0.5, 'thin' => 1, 'img-alt' => 0.5, 'link-broken' => 2, 'title-duplicate' => 1, 'desc-duplicate' => 0.5, 'noindex' => 0 );
		$lost = 0.0;
		foreach ( $issues as $i ) {
			$lost += (float) ( $weights[ $i['c'] ] ?? 0.5 );
		}
		$score = $pages ? max( 0, (int) round( 100 - 100 * $lost / max( 1, $pages * 6 ) ) ) : 0;
		foreach ( array( 'https', 'public', 'permalinks' ) as $k ) {
			if ( ! $site[ $k ] ) {
				$score = max( 0, $score - 15 );
			}
		}
		return array(
			'pages'  => $pages,
			'checks' => $checks,
			'score'  => $score,
			'site'   => $site,
			'issues' => $issues,
		);
	}

	private static function is_archive_path( string $path ): bool {
		$base = trim( $path, '/' );
		if ( '' === $base ) {
			return true;
		}
		foreach ( get_taxonomies( array( 'public' => true ), 'objects' ) as $tax ) {
			$slug = is_array( $tax->rewrite ) ? (string) ( $tax->rewrite['slug'] ?? $tax->name ) : $tax->name;
			if ( str_starts_with( $base, trim( $slug, '/' ) . '/' ) ) {
				return true;
			}
		}
		foreach ( get_post_types( array( 'public' => true ), 'objects' ) as $type ) {
			$slug = is_array( $type->rewrite ) ? (string) ( $type->rewrite['slug'] ?? '' ) : '';
			if ( $type->has_archive && ( $base === $slug || $base === ( is_string( $type->has_archive ) ? $type->has_archive : $type->name ) ) ) {
				return true;
			}
		}
		return (bool) preg_match( '#^(page/\d+|category/|tag/|author/|search/|feed|shop|cart|checkout|my-account|\d{4}(/\d{2})?)#', $base );
	}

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

	/** The title search engines see: the SEO plugin's, else the page title with the site name. */
	private static function seo_title( WP_Post $p ): string {
		foreach ( array( '_yoast_wpseo_title', 'rank_math_title', '_seopress_titles_title', '_aioseo_title' ) as $k ) {
			$v = trim( (string) get_post_meta( $p->ID, $k, true ) );
			if ( '' !== $v ) {
				// Plugin variables (%%title%%, %title%, #post_title) stand for the page title.
				return trim( (string) preg_replace( '/(%%?[a-z_]+%%?|#[a-z_]+)/i', wp_strip_all_tags( get_the_title( $p ) ), $v ) );
			}
		}
		$t = wp_strip_all_tags( get_the_title( $p ) );
		return '' === $t ? '' : $t . ' – ' . get_bloginfo( 'name' );
	}

	private static function description( WP_Post $p ): string {
		foreach ( array( '_yoast_wpseo_metadesc', 'rank_math_description', '_seopress_titles_desc', '_aioseo_description' ) as $k ) {
			$v = trim( (string) get_post_meta( $p->ID, $k, true ) );
			if ( '' !== $v ) {
				return $v;
			}
		}
		// Without an SEO plugin's description, search engines get whatever they pick: counted as missing,
		// unless the page has a hand-written excerpt that an SEO plugin would use.
		return '' !== self::seo_plugin() ? trim( (string) $p->post_excerpt ) : '';
	}

	private static function canonical( WP_Post $p ): string {
		foreach ( array( '_yoast_wpseo_canonical', 'rank_math_canonical_url', '_seopress_robots_canonical', '_aioseo_canonical_url' ) as $k ) {
			$v = trim( (string) get_post_meta( $p->ID, $k, true ) );
			if ( '' !== $v ) {
				return $v;
			}
		}
		return '';
	}

	private static function seo_plugin(): string {
		if ( defined( 'WPSEO_VERSION' ) ) {
			return 'Yoast SEO';
		}
		if ( defined( 'RANK_MATH_VERSION' ) ) {
			return 'Rank Math';
		}
		if ( defined( 'SEOPRESS_VERSION' ) ) {
			return 'SEOPress';
		}
		if ( defined( 'AIOSEO_VERSION' ) ) {
			return 'All in One SEO';
		}
		if ( defined( 'THE_SEO_FRAMEWORK_VERSION' ) ) {
			return 'The SEO Framework';
		}
		return '';
	}

	private static function theme_has_schema(): bool {
		return function_exists( 'wc_get_product' ) || class_exists( 'Schema_WP' ) || defined( 'SCHEMA_AND_STRUCTURED_DATA_FOR_WP_VERSION' );
	}
}
