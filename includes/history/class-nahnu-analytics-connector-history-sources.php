<?php
/**
 * Where a website's stats from before can come from: the stats plugins that keep them in its own
 * database (found by their tables, so also after the plugin is turned off), and Jetpack, whose stats
 * are on WordPress.com. Each reads a few days at a time into the daily totals of the imported_*
 * tables (Nahnu_Analytics_Connector_History_Tables). Only reads: nothing of theirs is changed.
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'ABSPATH' ) || exit;

abstract class Nahnu_Analytics_Connector_History_Source {

	abstract public function id(): string;

	/** The plugin's name. */
	abstract public function name(): string;

	/** What is brought in (and what is not), in a sentence or two. */
	abstract public function note(): string;

	/** Whether its stats are in this website. */
	abstract public function found(): bool;

	/** @return array{0: string, 1: string}|null The first and last day it has (the website's calendar). */
	abstract public function span(): ?array;

	/** Reads the days from $from to $to (YYYY-MM-DD, the website's calendar). */
	abstract public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void;

	/** @return list<string> Its plugins' folders and names (the start of the name), free and Pro. */
	abstract protected function plugins(): array;

	/**
	 * Whether one of its plugins is installed on this website (turned on or off). Only then is it
	 * offered: stats a removed plugin left behind are not.
	 */
	public function installed(): bool {
		static $all = null;
		if ( null === $all ) {
			if ( ! function_exists( 'get_plugins' ) ) {
				require_once ABSPATH . 'wp-admin/includes/plugin.php';
			}
			$all = array();
			foreach ( (array) get_plugins() as $file => $data ) {
				$all[] = array( strtolower( dirname( (string) $file ) ), strtolower( (string) ( $data['Name'] ?? '' ) ) );
			}
		}
		foreach ( $this->plugins() as $want ) {
			$want = strtolower( $want );
			foreach ( $all as [ $dir, $name ] ) {
				if ( $dir === $want || ( '' !== $name && ( $name === $want || str_starts_with( $name, $want . ' ' ) ) ) ) {
					return true;
				}
			}
		}
		return false;
	}

	/** Why it cannot be read as it is ('' when it can). */
	public function problem(): string {
		return '';
	}

	/** At most this many days are sent in one go. */
	public function days(): int {
		return 31;
	}

	/**
	 * Whether it keeps every visit (read one day at a time, so a busy website's days never fill the
	 * server's memory) rather than daily totals (read a month at a time).
	 */
	public function raw(): bool {
		return true;
	}

	// ---- Helpers ------------------------------------------------------------------------------

	protected static function table( string $name ): string {
		global $wpdb;
		return $wpdb->prefix . $name;
	}

	protected static function has_table( string $table ): bool {
		global $wpdb;
		static $known = array();
		if ( ! isset( $known[ $table ] ) ) {
			$known[ $table ] = $table === $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		}
		return $known[ $table ];
	}

	/** @return list<string> A table's columns. */
	protected static function columns( string $table ): array {
		global $wpdb;
		static $known = array();
		if ( ! isset( $known[ $table ] ) ) {
			$known[ $table ] = self::has_table( $table ) ? array_map( 'strval', (array) $wpdb->get_col( $wpdb->prepare( 'SHOW COLUMNS FROM %i', $table ) ) ) : array(); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		}
		return $known[ $table ];
	}

	protected static function has_rows( string $table ): bool {
		global $wpdb;
		return self::has_table( $table ) && null !== $wpdb->get_var( $wpdb->prepare( 'SELECT 1 FROM %i LIMIT 1', $table ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	}

	/** The start of a day on the website's calendar, as a Unix time. */
	protected static function start_of( string $day ): int {
		return ( new DateTimeImmutable( $day . ' 00:00:00', wp_timezone() ) )->getTimestamp();
	}

	/** @return array{0: string, 1: string} The days as UTC 'Y-m-d H:i:s' from (inclusive) and to (exclusive). */
	protected static function utc_range( string $from, string $to ): array {
		$end = ( new DateTimeImmutable( $to . ' 00:00:00', wp_timezone() ) )->modify( '+1 day' )->getTimestamp();
		return array( gmdate( 'Y-m-d H:i:s', self::start_of( $from ) ), gmdate( 'Y-m-d H:i:s', $end ) );
	}

	/** @return array{0: int, 1: int} The days as Unix times, from (inclusive) and to (exclusive). */
	protected static function unix_range( string $from, string $to ): array {
		return array( self::start_of( $from ), ( new DateTimeImmutable( $to . ' 00:00:00', wp_timezone() ) )->modify( '+1 day' )->getTimestamp() );
	}

	/** The website's day of a Unix time. */
	protected static function day_of( int $ts ): string {
		return wp_date( 'Y-m-d', $ts, wp_timezone() );
	}

	/** The website's day of a UTC 'Y-m-d H:i:s'. */
	protected static function day_of_utc( string $utc ): string {
		$ts = strtotime( $utc . ' UTC' );
		return false === $ts ? '' : self::day_of( $ts );
	}

	/** The website's day of a Unix time span's ends, as [first, last] (null when there are none). */
	protected static function span_unix( $min, $max ): ?array {
		return $min && $max ? array( self::day_of( (int) $min ), self::day_of( (int) $max ) ) : null;
	}

	protected static function span_utc( $min, $max ): ?array {
		return $min && $max ? array( self::day_of_utc( (string) $min ), self::day_of_utc( (string) $max ) ) : null;
	}

	/**
	 * Whole numbers for an IN ( … ) list, each one once (a single 0 when there are none).
	 *
	 * @return list<int>
	 */
	protected static function ids( array $ids ): array {
		$ids = array_values( array_unique( array_map( 'intval', $ids ) ) );
		return $ids ? $ids : array( 0 );
	}

	/** The %d placeholders for an IN ( … ) list: one for each id. */
	protected static function marks( array $ids ): string {
		return implode( ', ', array_fill( 0, count( $ids ), '%d' ) );
	}
}

/**
 * WP Statistics (version 14 and newer, the free plugin): a row per visitor and day with the pages
 * they saw, where they came from and on what; views per page and day; events (link clicks, file
 * downloads). Days it summed up and cleared (its "purge old data") keep visitors and views.
 */
final class Nahnu_Analytics_Connector_History_WP_Statistics extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'wp-statistics', 'WP Statistics' );
	}

	public function id(): string {
		return 'wp-statistics';
	}

	public function name(): string {
		return 'WP Statistics';
	}

	public function note(): string {
		return __( 'The free plugin\'s stats: visitors, views, bounces and time on site, pages, entry and exit pages, referrers, countries, devices, browsers, operating systems, link clicks and file downloads. Reports that only its premium add-ons keep are not brought in yet.', 'nahnu-analytics-connector' );
	}

	private function t( string $n ): string {
		return self::table( 'statistics_' . $n );
	}

	public function found(): bool {
		return self::has_rows( $this->t( 'visitor' ) ) || self::has_rows( $this->t( 'summary_totals' ) ) || self::has_rows( $this->t( 'pages' ) );
	}

	public function problem(): string {
		return self::has_table( $this->t( 'visitor' ) ) && ! in_array( 'first_view', self::columns( $this->t( 'visitor' ) ), true ) ? __( 'Update WP Statistics to version 14 or newer first (its stats are kept differently before).', 'nahnu-analytics-connector' ) : '';
	}

	public function span(): ?array {
		global $wpdb;
		$min = array();
		$max = array();
		foreach ( array( 'visitor' => 'last_counter', 'summary_totals' => 'date', 'pages' => 'date' ) as $n => $col ) {
			if ( self::has_table( $this->t( $n ) ) ) {
				$r = $wpdb->get_row( $wpdb->prepare( 'SELECT MIN(%i) AS a, MAX(%i) AS b FROM %i', $col, $col, $this->t( $n ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
				if ( $r && $r->a ) {
					$min[] = substr( (string) $r->a, 0, 10 );
					$max[] = substr( (string) $r->b, 0, 10 );
				}
			}
		}
		return $min ? array( min( $min ), max( $max ) ) : null;
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		global $wpdb;
		// phpcs:disable WordPress.DB
		$with = array();
		if ( self::has_table( $this->t( 'visitor' ) ) ) {
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT ID, last_counter, referred, agent, platform, device, location, hits, ip, first_page, last_page, first_view, last_view FROM %i WHERE last_counter >= %s AND last_counter <= %s', $this->t( 'visitor' ), $from, $to ), ARRAY_A );
			$uris = $this->uris( array_merge( array_column( $rows, 'first_page' ), array_column( $rows, 'last_page' ) ) );
			foreach ( $rows as $r ) {
				$day          = substr( (string) $r['last_counter'], 0, 10 );
				$with[ $day ] = true;
				$a            = $r['first_view'] ? strtotime( (string) $r['first_view'] ) : false;
				$b            = $r['last_view'] ? strtotime( (string) $r['last_view'] ) : false;
				$t->visit(
					array(
						'day'       => $day,
						'visitor'   => '' !== (string) $r['ip'] ? (string) $r['ip'] : 'v' . $r['ID'],
						'pageviews' => max( 1, (int) $r['hits'] ),
						'entry'     => $uris[ (int) $r['first_page'] ] ?? '',
						'exit'      => $uris[ (int) $r['last_page'] ] ?? ( $uris[ (int) $r['first_page'] ] ?? '' ),
						'duration'  => $a && $b && $b >= $a ? min( $b - $a, 86400 ) : 0,
						'ref'       => (string) $r['referred'],
						'country'   => (string) $r['location'],
						'device'    => (string) $r['device'],
						'browser'   => Nahnu_Analytics_Connector_History_Tables::browser_name( (string) $r['agent'] ),
						'os'        => Nahnu_Analytics_Connector_History_Tables::os_name( (string) $r['platform'] ),
					)
				);
			}
		}
		// Days it summed up and cleared: visitors and views only.
		if ( self::has_table( $this->t( 'summary_totals' ) ) ) {
			foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT date, visitors, views FROM %i WHERE date >= %s AND date <= %s', $this->t( 'summary_totals' ), $from, $to ), ARRAY_A ) as $r ) {
				$day = substr( (string) $r['date'], 0, 10 );
				if ( ! isset( $with[ $day ] ) ) {
					$t->total( 'imported_visitors', $day, array(), array( 'visitors' => (int) $r['visitors'], 'pageviews' => (int) $r['views'] ) );
				}
			}
		}
		// Views per page and day; visitors from who saw which page (when it kept that).
		if ( self::has_table( $this->t( 'pages' ) ) ) {
			$seen = array();
			if ( self::has_table( $this->t( 'visitor_relationships' ) ) ) {
				$end = ( new DateTimeImmutable( $to ) )->modify( '+1 day' )->format( 'Y-m-d' );
				foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT date, page_id, visitor_id FROM %i WHERE date >= %s AND date < %s', $this->t( 'visitor_relationships' ), $from, $end ), ARRAY_A ) as $r ) {
					$seen[ substr( (string) $r['date'], 0, 10 ) ][ (int) $r['page_id'] ][ (int) $r['visitor_id'] ] = true;
				}
			}
			foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT page_id, uri, date, count FROM %i WHERE date >= %s AND date <= %s', $this->t( 'pages' ), $from, $to ), ARRAY_A ) as $r ) {
				$day   = substr( (string) $r['date'], 0, 10 );
				$views = (int) $r['count'];
				$who   = isset( $seen[ $day ][ (int) $r['page_id'] ] ) ? min( $views, count( $seen[ $day ][ (int) $r['page_id'] ] ) ) : $views;
				$t->total( 'imported_pages', $day, array( '', (string) $r['uri'] ), array( 'visitors' => $who, 'visits' => $who, 'pageviews' => $views ) );
			}
		}
		// Link clicks and file downloads (and events of its own).
		if ( self::has_table( $this->t( 'events' ) ) ) {
			$end = ( new DateTimeImmutable( $to ) )->modify( '+1 day' )->format( 'Y-m-d' );
			$evs = $wpdb->get_results( $wpdb->prepare( 'SELECT date, page_id, visitor_id, event_name, event_data FROM %i WHERE date >= %s AND date < %s', $this->t( 'events' ), $from, $end ), ARRAY_A );
			$uris = $this->uris( array_column( $evs, 'page_id' ) );
			foreach ( $evs as $e ) {
				$data = json_decode( (string) $e['event_data'], true );
				$url  = is_array( $data ) ? (string) ( $data['target_url'] ?? $data['url'] ?? '' ) : '';
				$name = (string) $e['event_name'];
				$name = 'click' === $name ? 'Outbound Link: Click' : ( 'file_download' === $name ? 'File Download' : ucfirst( str_replace( '_', ' ', $name ) ) );
				$t->event( substr( (string) $e['date'], 0, 10 ), $name, $uris[ (int) $e['page_id'] ] ?? '', $url, 'v' . (int) $e['visitor_id'] );
			}
		}
		// phpcs:enable
	}

	/** @return array<int, string> page_id => its address. */
	private function uris( array $ids ): array {
		global $wpdb;
		$ids = array_filter( array_map( 'intval', $ids ) );
		if ( ! $ids || ! self::has_table( $this->t( 'pages' ) ) ) {
			return array();
		}
		$out = array();
		$ids = self::ids( $ids );
		$sql = 'SELECT page_id, MIN(uri) AS uri FROM %i WHERE page_id IN (' . self::marks( $ids ) . ') GROUP BY page_id';
		foreach ( $wpdb->get_results( $wpdb->prepare( $sql, array_merge( array( $this->t( 'pages' ) ), $ids ) ), ARRAY_A ) as $r ) { // phpcs:ignore WordPress.DB
			$out[ (int) $r['page_id'] ] = (string) $r['uri'];
		}
		return $out;
	}
}

/**
 * Koko Analytics (the free plugin): visitors and views per day, per page and per referrer. It keeps
 * no visits, bounces, time, countries or devices.
 */
final class Nahnu_Analytics_Connector_History_Koko extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'koko-analytics', 'koko-analytics-pro', 'Koko Analytics' );
	}

	public function id(): string {
		return 'koko';
	}

	public function name(): string {
		return 'Koko Analytics';
	}

	public function note(): string {
		return __( 'The free plugin\'s stats: visitors and views per day, per page and per referrer (it keeps no bounces, time on site, countries or devices). Koko Analytics Pro\'s extra reports (events, campaigns) are not brought in yet.', 'nahnu-analytics-connector' );
	}

	private function t( string $n ): string {
		return self::table( 'koko_analytics_' . $n );
	}

	public function found(): bool {
		return self::has_rows( $this->t( 'site_stats' ) );
	}

	public function raw(): bool {
		return false;
	}

	public function span(): ?array {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT MIN(date) AS a, MAX(date) AS b FROM %i', $this->t( 'site_stats' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return $r && $r->a ? array( substr( (string) $r->a, 0, 10 ), substr( (string) $r->b, 0, 10 ) ) : null;
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		global $wpdb;
		// phpcs:disable WordPress.DB
		foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT date, visitors, pageviews FROM %i WHERE date >= %s AND date <= %s', $this->t( 'site_stats' ), $from, $to ), ARRAY_A ) as $r ) {
			$t->total( 'imported_visitors', (string) $r['date'], array(), array( 'visitors' => (int) $r['visitors'], 'pageviews' => (int) $r['pageviews'] ) );
		}
		$posts = $this->t( 'post_stats' );
		if ( self::has_table( $posts ) ) {
			$by_path = in_array( 'path_id', self::columns( $posts ), true ) && self::has_table( $this->t( 'paths' ) );
			$rows    = $by_path
				? $wpdb->get_results( $wpdb->prepare( 'SELECT s.date, p.path, s.visitors, s.pageviews FROM %i s JOIN %i p ON p.id = s.path_id WHERE s.date >= %s AND s.date <= %s', $posts, $this->t( 'paths' ), $from, $to ), ARRAY_A )
				: $wpdb->get_results( $wpdb->prepare( 'SELECT date, id AS post_id, visitors, pageviews FROM %i WHERE date >= %s AND date <= %s', $posts, $from, $to ), ARRAY_A );
			foreach ( $rows as $r ) {
				$path = $by_path ? (string) $r['path'] : ( (int) $r['post_id'] > 0 ? (string) wp_make_link_relative( (string) get_permalink( (int) $r['post_id'] ) ) : '/' );
				$t->total( 'imported_pages', (string) $r['date'], array( '', $path ), array( 'visitors' => (int) $r['visitors'], 'pageviews' => (int) $r['pageviews'] ) );
			}
		}
		// Referrers: labels and hits since 2.x, URLs with visitors and views before.
		if ( self::has_table( $this->t( 'referrer_labels' ) ) && self::has_table( $this->t( 'referrer_stats' ) ) ) {
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT s.date, l.value AS ref, s.unique_hits AS visitors, s.hits AS pageviews FROM %i s JOIN %i l ON l.id = s.id WHERE s.date >= %s AND s.date <= %s', $this->t( 'referrer_stats' ), $this->t( 'referrer_labels' ), $from, $to ), ARRAY_A );
		} elseif ( self::has_table( $this->t( 'referrer_urls' ) ) && self::has_table( $this->t( 'referrer_stats' ) ) ) {
			$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT s.date, u.url AS ref, s.visitors, s.pageviews FROM %i s JOIN %i u ON u.id = s.id WHERE s.date >= %s AND s.date <= %s', $this->t( 'referrer_stats' ), $this->t( 'referrer_urls' ), $from, $to ), ARRAY_A );
		} else {
			$rows = array();
		}
		foreach ( $rows as $r ) {
			$t->total( 'imported_sources', (string) $r['date'], array( (string) $r['ref'] ), array( 'visitors' => (int) $r['visitors'], 'pageviews' => (int) $r['pageviews'] ) );
		}
		// phpcs:enable
	}
}

/**
 * Burst Statistics, free and Pro: every page view with its visit, visitor, time on page and
 * campaign tags; each visit's referrer, bounce, country, device, browser and operating system;
 * goals reached; with Pro also its campaigns and sales (revenue). Both ways Burst has kept them:
 * visitor and device on each page view (Burst 3.1 and before, Pro 3.1) or on the visit (since).
 * Months it archived (moved out of the database) are not there.
 */
final class Nahnu_Analytics_Connector_History_Burst extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'burst-statistics', 'burst-pro', 'Burst Statistics', 'Burst Pro' );
	}

	public function id(): string {
		return 'burst';
	}

	public function name(): string {
		return 'Burst Statistics';
	}

	public function note(): string {
		$note = __( 'Free and Pro: visitors, visits, views, bounces, time on site, pages, entry and exit pages, referrers, campaigns (UTM tags), countries, devices, browsers, operating systems and goals; with Pro also its sales, as purchases with their revenue.', 'nahnu-analytics-connector' );
		return $this->archived() ? $note . ' ' . __( 'Months Burst archived are not in the database: restore them in Burst first to bring them in too.', 'nahnu-analytics-connector' ) : $note;
	}

	private function t( string $n ): string {
		return self::table( 'burst_' . $n );
	}

	private function archived(): bool {
		global $wpdb;
		return self::has_table( $this->t( 'archived_months' ) ) && null !== $wpdb->get_var( $wpdb->prepare( 'SELECT 1 FROM %i LIMIT 1', $this->t( 'archived_months' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	}

	public function found(): bool {
		return self::has_rows( $this->t( 'statistics' ) );
	}

	/** The visitor column of a page view: uid_id (since 3.2), uid (before). */
	private function who(): string {
		$cols = self::columns( $this->t( 'statistics' ) );
		return in_array( 'uid_id', $cols, true ) ? 'uid_id' : ( in_array( 'uid', $cols, true ) ? 'uid' : '' );
	}

	public function problem(): string {
		return '' === $this->who() || ! in_array( 'time', self::columns( $this->t( 'statistics' ) ), true ) ? __( 'Update Burst Statistics to its latest version first (its stats are kept differently before).', 'nahnu-analytics-connector' ) : '';
	}

	public function span(): ?array {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT MIN(time) AS a, MAX(time) AS b FROM %i', $this->t( 'statistics' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return $r ? self::span_unix( $r->a, $r->b ) : null;
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		global $wpdb;
		// phpcs:disable WordPress.DB
		[ $a, $b ] = self::unix_range( $from, $to );
		$who       = $this->who();
		$st        = self::columns( $this->t( 'statistics' ) );
		$ss        = self::has_table( $this->t( 'sessions' ) ) && in_array( 'session_id', $st, true ) ? self::columns( $this->t( 'sessions' ) ) : array();
		$by_visit  = in_array( 'session_id', $st, true );
		// Every table and column name goes through %i, every value through %d: the query text is
		// made of the fixed pieces below only.
		$cols      = array( 's.ID', 's.%i AS who', 's.page_url', 's.time', 's.time_on_page', 's.parameters', $by_visit ? 's.session_id' : '0 AS session_id' );
		$col_args  = array( $who );
		$join      = array();
		$join_args = array();
		if ( $ss ) {
			$join[]      = 'LEFT JOIN %i ss ON ss.ID = s.session_id';
			$join_args[] = $this->t( 'sessions' );
		}
		// Where each thing is kept: on the visit (since 3.2) or on the page view (before).
		$on = static fn( string $c ): string => in_array( $c, $ss, true ) ? 'ss' : ( in_array( $c, $st, true ) ? 's' : '' );
		if ( in_array( 'referrer', $ss, true ) ) {
			$cols[] = 'ss.referrer';
		}
		if ( '' !== $on( 'bounce' ) ) {
			$cols[] = 'ss' === $on( 'bounce' ) ? 'ss.bounce AS bounce' : 's.bounce AS bounce';
		}
		$lookups = array(
			'browser'  => array( 'browsers', 'x_browser.name AS browser', 'LEFT JOIN %i x_browser ON x_browser.ID = ss.browser_id', 'LEFT JOIN %i x_browser ON x_browser.ID = s.browser_id' ),
			'platform' => array( 'platforms', 'x_platform.name AS platform', 'LEFT JOIN %i x_platform ON x_platform.ID = ss.platform_id', 'LEFT JOIN %i x_platform ON x_platform.ID = s.platform_id' ),
			'device'   => array( 'devices', 'x_device.name AS device', 'LEFT JOIN %i x_device ON x_device.ID = ss.device_id', 'LEFT JOIN %i x_device ON x_device.ID = s.device_id' ),
		);
		foreach ( $lookups as $k => $l ) {
			if ( '' !== $on( $k . '_id' ) && self::has_table( $this->t( $l[0] ) ) ) {
				$cols[]      = $l[1];
				$join[]      = 'ss' === $on( $k . '_id' ) ? $l[2] : $l[3];
				$join_args[] = $this->t( $l[0] );
			}
		}
		if ( in_array( 'city_code', $ss, true ) && self::has_table( $this->t( 'locations' ) ) ) {
			$cols[]      = 'loc.country_code AS country';
			$join[]      = 'LEFT JOIN %i loc ON loc.city_code = ss.city_code';
			$join_args[] = $this->t( 'locations' );
		}
		$sql    = 'SELECT ' . implode( ', ', $cols ) . ' FROM %i s ' . implode( ' ', $join ) . ' WHERE s.time >= %d AND s.time < %d ORDER BY ' . ( $by_visit ? 's.session_id, ' : '' ) . 's.time, s.ID';
		$rows   = $wpdb->get_results( $wpdb->prepare( $sql, array_merge( $col_args, array( $this->t( 'statistics' ) ), $join_args, array( $a, $b ) ) ), ARRAY_A );
		$tags   = $this->campaigns( array_column( $rows, 'ID' ) );
		$visits = array();
		foreach ( $rows as $r ) {
			$visits[ (int) $r['session_id'] > 0 ? 's' . $r['session_id'] : 'h' . $r['ID'] ][] = $r;
		}
		foreach ( $visits as $hits ) {
			$first = $hits[0];
			$utm   = array();
			foreach ( $hits as $h ) {
				$utm = $tags[ (int) $h['ID'] ] ?? array();
				if ( $utm ) {
					break; // Pro's campaign table: the visit's first page view that has one.
				}
			}
			$t->visit(
				array(
					'day'      => self::day_of( (int) $first['time'] ),
					'visitor'  => 'u' . $first['who'],
					'pages'    => array_column( $hits, 'page_url' ),
					'duration' => (int) round( array_sum( array_map( 'intval', array_column( $hits, 'time_on_page' ) ) ) / 1000 ),
					'ref'      => (string) ( $first['referrer'] ?? '' ),
					'utm'      => $utm ? $utm : Nahnu_Analytics_Connector_History_Tables::utm( (string) ( $first['parameters'] ?? '' ) ),
					'country'  => (string) ( $first['country'] ?? '' ),
					'device'   => (string) ( $first['device'] ?? '' ),
					'browser'  => Nahnu_Analytics_Connector_History_Tables::browser_name( (string) ( $first['browser'] ?? '' ) ),
					'os'       => Nahnu_Analytics_Connector_History_Tables::os_name( (string) ( $first['platform'] ?? '' ) ),
				)
			);
		}
		// Goals reached.
		if ( self::has_table( $this->t( 'goal_statistics' ) ) && self::has_table( $this->t( 'goals' ) ) ) {
			foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT g.title, s.page_url, s.time, s.%i AS who FROM %i gs JOIN %i s ON s.ID = gs.statistic_id JOIN %i g ON g.ID = gs.goal_id WHERE s.time >= %d AND s.time < %d', $who, $this->t( 'goal_statistics' ), $this->t( 'statistics' ), $this->t( 'goals' ), $a, $b ), ARRAY_A ) as $g ) {
				$t->event( self::day_of( (int) $g['time'] ), (string) $g['title'], (string) $g['page_url'], '', 'u' . $g['who'] );
			}
		}
		// Pro: sales, in the store's currency (Burst keeps each with the rate to it).
		if ( self::has_table( $this->t( 'orders' ) ) && in_array( 'total', self::columns( $this->t( 'orders' ) ), true ) ) {
			$sql = in_array( 'conversion_rate', self::columns( $this->t( 'orders' ) ), true )
				? 'SELECT o.total, o.conversion_rate, s.page_url, s.time, s.%i AS who FROM %i o JOIN %i s ON s.ID = o.statistic_id WHERE s.time >= %d AND s.time < %d'
				: 'SELECT o.total, 1 AS conversion_rate, s.page_url, s.time, s.%i AS who FROM %i o JOIN %i s ON s.ID = o.statistic_id WHERE s.time >= %d AND s.time < %d';
			foreach ( $wpdb->get_results( $wpdb->prepare( $sql, $who, $this->t( 'orders' ), $this->t( 'statistics' ), $a, $b ), ARRAY_A ) as $o ) {
				$fx = (float) $o['conversion_rate'] > 0 ? (float) $o['conversion_rate'] : 1.0;
				$t->sale( self::day_of( (int) $o['time'] ), round( (float) $o['total'] / $fx, 2 ), (string) $o['page_url'], 'u' . $o['who'] );
			}
		}
		// phpcs:enable
	}

	/** @return array<int, array<int, string>> Page view ID => its UTM tags, from Pro's campaign table. */
	private function campaigns( array $ids ): array {
		global $wpdb;
		if ( ! $ids || ! self::has_table( $this->t( 'campaigns' ) ) ) {
			return array();
		}
		$out = array();
		foreach ( array_chunk( $ids, 1000 ) as $chunk ) {
			$chunk = self::ids( $chunk );
			$sql   = 'SELECT statistic_id, source, medium, campaign, content, term FROM %i WHERE statistic_id IN (' . self::marks( $chunk ) . ')';
			// phpcs:ignore WordPress.DB
			foreach ( $wpdb->get_results( $wpdb->prepare( $sql, array_merge( array( $this->t( 'campaigns' ) ), $chunk ) ), ARRAY_A ) as $c ) {
				$out[ (int) $c['statistic_id'] ] = array( (string) $c['source'], (string) $c['medium'], (string) $c['campaign'], (string) $c['content'], (string) $c['term'] );
			}
		}
		return $out;
	}
}

/**
 * Independent Analytics (free and Pro): every visit with its views, referrer, campaign, country and
 * device; with Pro also the link clicks, form submissions and orders it counts.
 */
final class Nahnu_Analytics_Connector_History_Independent extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'independent-analytics', 'independent-analytics-pro', 'Independent Analytics' );
	}

	public function id(): string {
		return 'independent-analytics';
	}

	public function name(): string {
		return 'Independent Analytics';
	}

	public function note(): string {
		return __( 'Free and Pro: visitors, visits, views, bounces, time on site, pages, entry and exit pages, referrers, campaigns (UTM tags), countries, devices, browsers and operating systems; with Pro also link clicks, form submissions and sales (as purchases with their revenue, less refunds).', 'nahnu-analytics-connector' );
	}

	private function t( string $n ): string {
		return self::table( 'independent_analytics_' . $n );
	}

	public function found(): bool {
		return self::has_rows( $this->t( 'sessions' ) ) && self::has_table( $this->t( 'views' ) ) && self::has_table( $this->t( 'resources' ) );
	}

	public function problem(): string {
		return ! in_array( 'created_at', self::columns( $this->t( 'sessions' ) ), true ) || ! in_array( 'session_id', self::columns( $this->t( 'views' ) ), true ) ? __( 'Update Independent Analytics to its latest version first (its stats are kept differently before).', 'nahnu-analytics-connector' ) : '';
	}

	public function span(): ?array {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT MIN(created_at) AS a, MAX(created_at) AS b FROM %i', $this->t( 'sessions' ) ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return $r ? self::span_utc( $r->a, $r->b ) : null;
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		global $wpdb;
		// phpcs:disable WordPress.DB
		[ $a, $b ] = self::utc_range( $from, $to );
		$sc        = self::columns( $this->t( 'sessions' ) );
		// Every table name goes through %i, every value through a placeholder: the query text is made
		// of the fixed pieces below only.
		$cols      = array( 's.session_id', 's.visitor_id', 's.created_at', 's.campaign_id' );
		$join      = array();
		$join_args = array();
		if ( in_array( 'ended_at', $sc, true ) ) {
			$cols[] = 's.ended_at';
		}
		if ( in_array( 'referrer_id', $sc, true ) && self::has_table( $this->t( 'referrers' ) ) ) {
			$cols[]      = 'r.domain AS ref';
			$join[]      = 'LEFT JOIN %i r ON r.id = s.referrer_id';
			$join_args[] = $this->t( 'referrers' );
		}
		if ( in_array( 'country_id', $sc, true ) && self::has_table( $this->t( 'countries' ) ) ) {
			$cols[]      = 'c.country_code AS country';
			$join[]      = 'LEFT JOIN %i c ON c.country_id = s.country_id';
			$join_args[] = $this->t( 'countries' );
		}
		$lookups = array(
			'type'    => array( 'device_types', 'd_type.device_type AS d_type', 'LEFT JOIN %i d_type ON d_type.device_type_id = s.device_type_id' ),
			'os'      => array( 'device_oss', 'd_os.device_os AS d_os', 'LEFT JOIN %i d_os ON d_os.device_os_id = s.device_os_id' ),
			'browser' => array( 'device_browsers', 'd_browser.device_browser AS d_browser', 'LEFT JOIN %i d_browser ON d_browser.device_browser_id = s.device_browser_id' ),
		);
		foreach ( $lookups as $k => $l ) {
			if ( in_array( 'device_' . $k . '_id', $sc, true ) && self::has_table( $this->t( $l[0] ) ) ) {
				$cols[]      = $l[1];
				$join[]      = $l[2];
				$join_args[] = $this->t( $l[0] );
			}
		}
		$sql      = 'SELECT ' . implode( ', ', $cols ) . ' FROM %i s ' . implode( ' ', $join ) . ' WHERE s.created_at >= %s AND s.created_at < %s';
		$sessions = $wpdb->get_results( $wpdb->prepare( $sql, array_merge( array( $this->t( 'sessions' ) ), $join_args, array( $a, $b ) ) ), ARRAY_A );
		$utm      = $this->campaigns( array_filter( array_map( 'intval', array_column( $sessions, 'campaign_id' ) ) ) );
		$views    = array();
		foreach ( array_chunk( array_column( $sessions, 'session_id' ), 500 ) as $ids ) {
			$ids = self::ids( $ids );
			$sql = 'SELECT v.session_id, v.viewed_at, res.cached_url FROM %i v JOIN %i res ON res.id = v.resource_id WHERE v.session_id IN (' . self::marks( $ids ) . ') ORDER BY v.session_id, v.viewed_at, v.id';
			foreach ( $wpdb->get_results( $wpdb->prepare( $sql, array_merge( array( $this->t( 'views' ), $this->t( 'resources' ) ), $ids ) ), ARRAY_A ) as $v ) {
				$views[ (int) $v['session_id'] ][] = $v;
			}
		}
		foreach ( $sessions as $s ) {
			$list  = $views[ (int) $s['session_id'] ] ?? array();
			$start = strtotime( $s['created_at'] . ' UTC' );
			$end   = ! empty( $s['ended_at'] ) ? strtotime( $s['ended_at'] . ' UTC' ) : ( $list ? strtotime( $list[ count( $list ) - 1 ]['viewed_at'] . ' UTC' ) : $start );
			$t->visit(
				array(
					'day'      => self::day_of( (int) $start ),
					'visitor'  => 'v' . $s['visitor_id'],
					'pages'    => array_column( $list, 'cached_url' ),
					'duration' => $start && $end && $end >= $start ? min( $end - $start, 86400 ) : 0,
					'ref'      => (string) ( $s['ref'] ?? '' ),
					'utm'      => $utm[ (int) $s['campaign_id'] ] ?? array(),
					'country'  => (string) ( $s['country'] ?? '' ),
					'device'   => (string) ( $s['d_type'] ?? '' ),
					'browser'  => Nahnu_Analytics_Connector_History_Tables::browser_name( (string) ( $s['d_browser'] ?? '' ) ),
					'os'       => Nahnu_Analytics_Connector_History_Tables::os_name( (string) ( $s['d_os'] ?? '' ) ),
				)
			);
		}
		// Pro: link clicks (named by the link rule that counted them) and form submissions.
		if ( self::has_table( $this->t( 'clicks' ) ) && self::has_table( $this->t( 'clicked_links' ) ) && self::has_table( $this->t( 'link_rules' ) ) ) {
			$target = self::has_table( $this->t( 'links' ) ) && in_array( 'link_id', self::columns( $this->t( 'clicked_links' ) ), true ) && self::has_table( $this->t( 'click_targets' ) );
			$sql    = $target
				? 'SELECT c.created_at, lr.name, res.cached_url, s.visitor_id, ct.target FROM %i c JOIN %i cl ON cl.click_id = c.click_id JOIN %i lr ON lr.link_rule_id = cl.link_rule_id LEFT JOIN %i l ON l.id = cl.link_id LEFT JOIN %i ct ON ct.click_target_id = l.click_target_id LEFT JOIN %i v ON v.id = c.view_id LEFT JOIN %i res ON res.id = v.resource_id LEFT JOIN %i s ON s.session_id = v.session_id WHERE c.created_at >= %s AND c.created_at < %s'
				: 'SELECT c.created_at, lr.name, res.cached_url, s.visitor_id FROM %i c JOIN %i cl ON cl.click_id = c.click_id JOIN %i lr ON lr.link_rule_id = cl.link_rule_id LEFT JOIN %i v ON v.id = c.view_id LEFT JOIN %i res ON res.id = v.resource_id LEFT JOIN %i s ON s.session_id = v.session_id WHERE c.created_at >= %s AND c.created_at < %s';
			$tables = array_merge(
				array( $this->t( 'clicks' ), $this->t( 'clicked_links' ), $this->t( 'link_rules' ) ),
				$target ? array( $this->t( 'links' ), $this->t( 'click_targets' ) ) : array(),
				array( $this->t( 'views' ), $this->t( 'resources' ), $this->t( 'sessions' ) )
			);
			foreach ( $wpdb->get_results( $wpdb->prepare( $sql, array_merge( $tables, array( $a, $b ) ) ), ARRAY_A ) as $c ) {
				$t->event( self::day_of_utc( (string) $c['created_at'] ), (string) $c['name'], (string) $c['cached_url'], (string) ( $c['target'] ?? '' ), 'v' . $c['visitor_id'] );
			}
		}
		if ( self::has_table( $this->t( 'form_submissions' ) ) ) {
			foreach ( $wpdb->get_results( $wpdb->prepare( 'SELECT f.created_at, res.cached_url, s.visitor_id FROM %i f LEFT JOIN %i v ON v.id = f.view_id LEFT JOIN %i res ON res.id = v.resource_id LEFT JOIN %i s ON s.session_id = f.session_id WHERE f.created_at >= %s AND f.created_at < %s', $this->t( 'form_submissions' ), $this->t( 'views' ), $this->t( 'resources' ), $this->t( 'sessions' ), $a, $b ), ARRAY_A ) as $f ) {
				$t->event( self::day_of_utc( (string) $f['created_at'] ), 'Form: Submission', (string) $f['cached_url'], '', 'v' . $f['visitor_id'] );
			}
		}
		// Pro: orders (WooCommerce, SureCart, Easy Digital Downloads…), in cents, less refunds; only those it counts.
		$oc = self::columns( $this->t( 'orders' ) );
		if ( in_array( 'total', $oc, true ) && in_array( 'created_at', $oc, true ) ) {
			$sql = 'SELECT o.total, ' . ( in_array( 'total_refunded', $oc, true ) ? 'o.total_refunded' : '0 AS total_refunded' )
				. ', o.created_at, res.cached_url, s.visitor_id FROM %i o LEFT JOIN %i v ON v.id = o.view_id LEFT JOIN %i res ON res.id = v.resource_id LEFT JOIN %i s ON s.session_id = v.session_id WHERE o.created_at >= %s AND o.created_at < %s'
				. ( in_array( 'is_included_in_analytics', $oc, true ) ? ' AND o.is_included_in_analytics = 1' : '' );
			foreach ( $wpdb->get_results( $wpdb->prepare( $sql, $this->t( 'orders' ), $this->t( 'views' ), $this->t( 'resources' ), $this->t( 'sessions' ), $a, $b ), ARRAY_A ) as $o ) {
				$t->sale( self::day_of_utc( (string) $o['created_at'] ), round( ( (int) $o['total'] - (int) $o['total_refunded'] ) / 100, 2 ), (string) $o['cached_url'], 'v' . $o['visitor_id'] );
			}
		}
		// phpcs:enable
	}

	/** @return array<int, array<int, string>> campaign_id => its UTM tags (source, medium, campaign, content, term). */
	private function campaigns( array $ids ): array {
		global $wpdb;
		if ( ! $ids || ! self::has_table( $this->t( 'campaigns' ) ) ) {
			return array();
		}
		$cc   = self::columns( $this->t( 'campaigns' ) );
		$cols      = array( 'c.campaign_id' );
		$join      = array();
		$join_args = array();
		// Since 2.x each UTM value is kept in a table of its own; before, on the campaign.
		$lookups = array(
			'source'   => array( 'c.utm_source', 'u_source.utm_source AS utm_source', 'LEFT JOIN %i u_source ON u_source.id = c.utm_source_id' ),
			'medium'   => array( 'c.utm_medium', 'u_medium.utm_medium AS utm_medium', 'LEFT JOIN %i u_medium ON u_medium.id = c.utm_medium_id' ),
			'campaign' => array( 'c.utm_campaign', 'u_campaign.utm_campaign AS utm_campaign', 'LEFT JOIN %i u_campaign ON u_campaign.id = c.utm_campaign_id' ),
		);
		foreach ( $lookups as $k => $l ) {
			if ( in_array( 'utm_' . $k, $cc, true ) ) {
				$cols[] = $l[0];
			} elseif ( in_array( 'utm_' . $k . '_id', $cc, true ) && self::has_table( $this->t( 'utm_' . $k . 's' ) ) ) {
				$cols[]      = $l[1];
				$join[]      = $l[2];
				$join_args[] = $this->t( 'utm_' . $k . 's' );
			}
		}
		if ( in_array( 'utm_content', $cc, true ) ) {
			$cols[] = 'c.utm_content';
		}
		if ( in_array( 'utm_term', $cc, true ) ) {
			$cols[] = 'c.utm_term';
		}
		$out = array();
		$ids = self::ids( $ids );
		$sql = 'SELECT ' . implode( ', ', $cols ) . ' FROM %i c ' . implode( ' ', $join ) . ' WHERE c.campaign_id IN (' . self::marks( $ids ) . ')';
		// phpcs:ignore WordPress.DB
		foreach ( $wpdb->get_results( $wpdb->prepare( $sql, array_merge( array( $this->t( 'campaigns' ) ), $join_args, $ids ) ), ARRAY_A ) as $r ) {
			$out[ (int) $r['campaign_id'] ] = array( (string) ( $r['utm_source'] ?? '' ), (string) ( $r['utm_medium'] ?? '' ), (string) ( $r['utm_campaign'] ?? '' ), (string) ( $r['utm_content'] ?? '' ), (string) ( $r['utm_term'] ?? '' ) );
		}
		return $out;
	}
}

/**
 * AnalyticsWP: every page view and conversion, with the visitor, referrer, campaign and device. It
 * keeps no countries. Visits are its page views from one visitor with less than 30 minutes between.
 */
final class Nahnu_Analytics_Connector_History_AnalyticsWP extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'analyticswp', 'AnalyticsWP' );
	}

	public function id(): string {
		return 'analyticswp';
	}

	public function name(): string {
		return 'AnalyticsWP';
	}

	public function note(): string {
		return __( 'Visitors, visits, views, bounces, time on site, pages, entry and exit pages, referrers, campaigns (UTM tags), devices, browsers, operating systems and conversions (it keeps no countries).', 'nahnu-analytics-connector' );
	}

	private function t(): string {
		return self::table( 'analytics_wp_events' );
	}

	public function found(): bool {
		return self::has_rows( $this->t() );
	}

	public function span(): ?array {
		global $wpdb;
		$r = $wpdb->get_row( $wpdb->prepare( 'SELECT MIN(timestamp) AS a, MAX(timestamp) AS b FROM %i', $this->t() ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		return $r ? self::span_utc( $r->a, $r->b ) : null;
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		global $wpdb;
		[ $a, $b ] = self::utc_range( $from, $to );
		// phpcs:ignore WordPress.DB
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT unique_session_id AS who, event_type, conversion_type, referrer, page_url, device_type, user_agent, utm_source, utm_medium, utm_campaign, utm_content, utm_term, timestamp FROM %i WHERE timestamp >= %s AND timestamp < %s ORDER BY unique_session_id, timestamp, id', $this->t(), $a, $b ), ARRAY_A );
		$visit = null;
		$flush = static function () use ( &$visit, $t ): void {
			if ( $visit && $visit['pages'] ) {
				$visit['duration'] = $visit['last'] - $visit['first'];
				unset( $visit['first'], $visit['last'] );
				$t->visit( $visit );
			}
			$visit = null;
		};
		foreach ( $rows as $r ) {
			$ts  = (int) strtotime( $r['timestamp'] . ' UTC' );
			$who = 'a' . $r['who'];
			if ( 'pageview' !== $r['event_type'] ) {
				$name = '' !== (string) $r['conversion_type'] ? (string) $r['conversion_type'] : (string) $r['event_type'];
				$t->event( self::day_of( $ts ), ucfirst( str_replace( '_', ' ', $name ) ), (string) $r['page_url'], '', $who );
				continue;
			}
			if ( ! $visit || $visit['visitor'] !== $who || $ts - $visit['last'] >= 1800 ) {
				$flush();
				$ua    = (string) $r['user_agent'];
				$visit = array(
					'day'     => self::day_of( $ts ),
					'visitor' => $who,
					'pages'   => array(),
					'first'   => $ts,
					'last'    => $ts,
					'ref'     => (string) $r['referrer'],
					'utm'     => array( (string) $r['utm_source'], (string) $r['utm_medium'], (string) $r['utm_campaign'], (string) $r['utm_content'], (string) $r['utm_term'] ),
					'device'  => '' !== (string) $r['device_type'] ? (string) $r['device_type'] : Nahnu_Analytics_Connector_History_Tables::device_of( $ua ),
					'browser' => Nahnu_Analytics_Connector_History_Tables::browser_of( $ua ),
					'os'      => Nahnu_Analytics_Connector_History_Tables::os_of( $ua ),
				);
			}
			$visit['pages'][] = (string) $r['page_url'];
			$visit['last']    = $ts;
		}
		$flush();
	}
}

/**
 * Jetpack Stats, kept on WordPress.com and read through Jetpack's own connection: views and
 * visitors per day; views per page, referrer and country; outbound link clicks. WordPress.com counts
 * no visitors per page, referrer or country, so those show views as visitors.
 */
final class Nahnu_Analytics_Connector_History_Jetpack extends Nahnu_Analytics_Connector_History_Source {

	protected function plugins(): array {
		return array( 'jetpack', 'Jetpack' );
	}

	public function id(): string {
		return 'jetpack';
	}

	public function name(): string {
		return 'Jetpack Stats';
	}

	public function note(): string {
		return __( 'From WordPress.com, through Jetpack\'s connection: visitors and views per day, views per page, referrer and country, and outbound link clicks. WordPress.com counts no visitors per page, referrer or country, so those show views as visitors; it keeps no bounces, time on site or devices.', 'nahnu-analytics-connector' );
	}

	public function found(): bool {
		if ( null !== apply_filters( 'nahnu_analytics_connector_history_jetpack', null, 'visits', array() ) ) {
			return true; // Answers given by a filter (tests, or a site that reads its stats elsewhere).
		}
		if ( ! class_exists( '\Automattic\Jetpack\Stats\WPCOM_Stats' ) ) {
			return false;
		}
		if ( class_exists( '\Automattic\Jetpack\Connection\Manager' ) ) {
			$m = new \Automattic\Jetpack\Connection\Manager();
			return method_exists( $m, 'is_connected' ) ? (bool) $m->is_connected() : true;
		}
		return true;
	}

	public function days(): int {
		return 30;
	}

	public function raw(): bool {
		return false;
	}

	/**
	 * Asks WordPress.com (through Jetpack) for one report.
	 *
	 * @return array<string, mixed>
	 */
	private function ask( string $what, array $args ): array {
		/**
		 * Answers to give instead of asking WordPress.com (null asks it).
		 *
		 * @param array|null $answer The report, as WordPress.com answers it.
		 * @param string     $what   visits, top-posts, referrers, country-views or clicks.
		 * @param array      $args   Its query.
		 */
		$given = apply_filters( 'nahnu_analytics_connector_history_jetpack', null, $what, $args );
		if ( null !== $given ) {
			return (array) $given;
		}
		if ( ! class_exists( '\Automattic\Jetpack\Stats\WPCOM_Stats' ) ) {
			return array();
		}
		$api = new \Automattic\Jetpack\Stats\WPCOM_Stats();
		$map = array( 'visits' => 'get_visits', 'top-posts' => 'get_top_posts', 'referrers' => 'get_referrers', 'country-views' => 'get_views_by_country', 'clicks' => 'get_clicks' );
		$out = method_exists( $api, $map[ $what ] ?? '' ) ? $api->{$map[ $what ]}( $args ) : array();
		if ( is_wp_error( $out ) ) {
			throw new RuntimeException( $out->get_error_message() );
		}
		return is_array( $out ) ? $out : array();
	}

	public function span(): ?array {
		$months = $this->ask( 'visits', array( 'unit' => 'month', 'quantity' => 120, 'stat_fields' => 'views' ) );
		$first  = '';
		$last   = '';
		foreach ( (array) ( $months['data'] ?? array() ) as $row ) {
			if ( is_array( $row ) && (int) ( $row[1] ?? 0 ) > 0 ) {
				$first = '' === $first ? substr( (string) $row[0], 0, 7 ) . '-01' : $first;
				$last  = substr( (string) $row[0], 0, 7 );
			}
		}
		if ( '' === $first ) {
			return null;
		}
		// To the end of the last month with views (today, in the current month).
		$today = wp_date( 'Y-m-d', time(), wp_timezone() );
		$end   = gmdate( 'Y-m-t', (int) strtotime( $last . '-01' ) );
		return array( $first, min( $end, $today ) );
	}

	public function read( Nahnu_Analytics_Connector_History_Tables $t, string $from, string $to ): void {
		$num  = (int) ( ( strtotime( $to ) - strtotime( $from ) ) / 86400 ) + 1;
		$in   = static fn( $d ): bool => is_string( $d ) && $d >= $from && $d <= $to;
		$days = $this->ask( 'visits', array( 'unit' => 'day', 'quantity' => $num, 'date' => $to, 'stat_fields' => 'views,visitors' ) );
		$f    = array_flip( (array) ( $days['fields'] ?? array( 'period', 'views', 'visitors' ) ) );
		foreach ( (array) ( $days['data'] ?? array() ) as $row ) {
			$d = (string) ( $row[ $f['period'] ?? 0 ] ?? '' );
			if ( $in( $d ) && ( (int) ( $row[ $f['views'] ?? 1 ] ?? 0 ) || (int) ( $row[ $f['visitors'] ?? 2 ] ?? 0 ) ) ) {
				$t->total( 'imported_visitors', $d, array(), array( 'visitors' => (int) ( $row[ $f['visitors'] ?? 2 ] ?? 0 ), 'pageviews' => (int) ( $row[ $f['views'] ?? 1 ] ?? 0 ) ) );
			}
		}
		$q = array( 'period' => 'day', 'date' => $to, 'num' => $num, 'max' => 100 );
		foreach ( (array) ( $this->ask( 'top-posts', $q )['days'] ?? array() ) as $d => $x ) {
			foreach ( $in( $d ) ? (array) ( $x['postviews'] ?? array() ) : array() as $p ) {
				$views = (int) ( $p['views'] ?? 0 );
				if ( $views > 0 && ! empty( $p['href'] ) ) {
					$t->total( 'imported_pages', $d, array( '', (string) $p['href'] ), array( 'visitors' => $views, 'pageviews' => $views ) );
				}
			}
		}
		foreach ( (array) ( $this->ask( 'referrers', $q )['days'] ?? array() ) as $d => $x ) {
			foreach ( $in( $d ) ? (array) ( $x['groups'] ?? array() ) : array() as $g ) {
				// A group (Search Engines, a site) has its own address, or results that each have one.
				$list = ! empty( $g['results'] ) && is_array( $g['results'] ) ? $g['results'] : array( $g );
				foreach ( $list as $r ) {
					$views = (int) ( $r['views'] ?? $g['total'] ?? 0 );
					$url   = (string) ( $r['url'] ?? $g['url'] ?? '' );
					if ( $views > 0 && '' !== $url ) {
						$t->total( 'imported_sources', $d, array( $url ), array( 'visitors' => $views, 'pageviews' => $views ) );
					}
				}
			}
		}
		foreach ( (array) ( $this->ask( 'country-views', $q )['days'] ?? array() ) as $d => $x ) {
			foreach ( $in( $d ) ? (array) ( $x['views'] ?? array() ) : array() as $c ) {
				$views = (int) ( $c['views'] ?? 0 );
				if ( $views > 0 && preg_match( '/^[A-Z]{2}$/', (string) ( $c['country_code'] ?? '' ) ) ) {
					$t->total( 'imported_locations', $d, array( (string) $c['country_code'], '', '' ), array( 'visitors' => $views, 'pageviews' => $views ) );
				}
			}
		}
		foreach ( (array) ( $this->ask( 'clicks', $q )['days'] ?? array() ) as $d => $x ) {
			foreach ( $in( $d ) ? (array) ( $x['clicks'] ?? array() ) : array() as $c ) {
				$list = ! empty( $c['children'] ) && is_array( $c['children'] ) ? $c['children'] : array( $c );
				foreach ( $list as $k ) {
					if ( (int) ( $k['views'] ?? 0 ) > 0 && ! empty( $k['url'] ) ) {
						$t->event( $d, 'Outbound Link: Click', '', (string) $k['url'], '', (int) $k['views'] );
					}
				}
			}
		}
	}
}
