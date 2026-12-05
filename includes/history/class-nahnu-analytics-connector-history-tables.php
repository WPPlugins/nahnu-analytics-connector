<?php
/**
 * Daily totals for the imported_* CSV tables (one per report: visitors, sources, pages, entry and
 * exit pages, locations, devices, browsers, operating systems and events), built from what another
 * stats plugin kept: whole visits (each with its pages, source and device), or totals it already
 * summed per day, and sales. One instance holds a few days at a time. Revenue goes in an extra
 * column of the visitors and events tables (the format has none; the stats read it when there).
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_History_Tables {

	/** Column order of each table, as the format defines them. */
	public const COLUMNS = array(
		'imported_visitors'          => array( 'date', 'visitors', 'pageviews', 'bounces', 'visits', 'visit_duration', 'revenue' ),
		'imported_sources'           => array( 'date', 'source', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'pageviews', 'visitors', 'visits', 'visit_duration', 'bounces' ),
		'imported_pages'             => array( 'date', 'hostname', 'page', 'visits', 'visitors', 'pageviews', 'total_scroll_depth', 'total_scroll_depth_visits', 'total_time_on_page', 'total_time_on_page_visits' ),
		'imported_entry_pages'       => array( 'date', 'entry_page', 'visitors', 'entrances', 'visit_duration', 'bounces', 'pageviews' ),
		'imported_exit_pages'        => array( 'date', 'exit_page', 'visitors', 'visit_duration', 'exits', 'bounces', 'pageviews' ),
		'imported_custom_events'     => array( 'date', 'name', 'link_url', 'path', 'visitors', 'events', 'revenue' ),
		'imported_locations'         => array( 'date', 'country', 'region', 'city', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews' ),
		'imported_devices'           => array( 'date', 'device', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews' ),
		'imported_browsers'          => array( 'date', 'browser', 'browser_version', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews' ),
		'imported_operating_systems' => array( 'date', 'operating_system', 'operating_system_version', 'visitors', 'visits', 'visit_duration', 'bounces', 'pageviews' ),
	);

	/** Each table's key columns (after the date). */
	private const KEYS = array(
		'imported_visitors'          => array(),
		'imported_sources'           => array( 'source', 'referrer', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term' ),
		'imported_pages'             => array( 'hostname', 'page' ),
		'imported_entry_pages'       => array( 'entry_page' ),
		'imported_exit_pages'        => array( 'exit_page' ),
		'imported_locations'         => array( 'country', 'region', 'city' ),
		'imported_devices'           => array( 'device' ),
		'imported_browsers'          => array( 'browser', 'browser_version' ),
		'imported_operating_systems' => array( 'operating_system', 'operating_system_version' ),
	);

	/** @var array<string, array<string, array<string, mixed>>> table => key => totals (and visitor ids). */
	private array $rows = array();

	/** @var array<string, array{visitors: array<string, true>, events: int, revenue: float}> */
	private array $events = array();

	/** @var array<string, true> Days with anything in them. */
	private array $days = array();

	/** Visits added (whole visits; totals added as such are not counted). */
	public int $visits = 0;

	/**
	 * One visit: its day, who, its pages in order (paths), and where it came from.
	 *
	 * @param array{day: string, visitor: string, pages?: list<string>, pageviews?: int, entry?: string, exit?: string, duration?: int, ref?: string, utm?: array<int, string>, country?: string, device?: string, browser?: string, os?: string} $v
	 */
	public function visit( array $v ): void {
		$day = (string) $v['day'];
		if ( ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $day ) ) {
			return;
		}
		$who   = (string) $v['visitor'];
		$pages = array_values( array_filter( array_map( array( self::class, 'path' ), (array) ( $v['pages'] ?? array() ) ), 'strlen' ) );
		$views = max( count( $pages ), (int) ( $v['pageviews'] ?? 0 ), 1 );
		$entry = isset( $v['entry'] ) ? self::path( (string) $v['entry'] ) : ( $pages[0] ?? '' );
		$exit  = isset( $v['exit'] ) ? self::path( (string) $v['exit'] ) : ( $pages ? $pages[ count( $pages ) - 1 ] : $entry );
		$m     = array(
			'visits'    => 1,
			'pageviews' => $views,
			'bounces'   => $views <= 1 ? 1 : 0,
			'duration'  => max( 0, (int) ( $v['duration'] ?? 0 ) ),
		);
		++$this->visits;
		$ref = self::host( (string) ( $v['ref'] ?? '' ) );
		$utm = array_map( static fn( $x ) => substr( trim( (string) $x ), 0, 200 ), array_pad( array_values( (array) ( $v['utm'] ?? array() ) ), 5, '' ) );
		$this->bump( 'imported_visitors', $day, array(), $who, $m );
		$this->bump( 'imported_sources', $day, array( $ref, $ref, $utm[0], $utm[1], $utm[2], $utm[3], $utm[4] ), $who, $m );
		$country = strtoupper( (string) ( $v['country'] ?? '' ) );
		if ( preg_match( '/^[A-Z]{2}$/', $country ) ) {
			$this->bump( 'imported_locations', $day, array( $country, '', '' ), $who, $m );
		}
		$this->bump( 'imported_devices', $day, array( self::device( (string) ( $v['device'] ?? '' ) ) ), $who, $m );
		$this->bump( 'imported_browsers', $day, array( (string) ( $v['browser'] ?? '' ) ?: 'Other', '' ), $who, $m );
		$this->bump( 'imported_operating_systems', $day, array( (string) ( $v['os'] ?? '' ) ?: 'Other', '' ), $who, $m );
		if ( '' !== $entry ) {
			$this->bump( 'imported_entry_pages', $day, array( $entry ), $who, $m );
			$this->bump( 'imported_exit_pages', $day, array( $exit ), $who, $m );
		}
		$seen = array();
		foreach ( $pages as $p ) {
			$this->bump( 'imported_pages', $day, array( '', $p ), $who, array( 'visits' => isset( $seen[ $p ] ) ? 0 : 1, 'pageviews' => 1, 'bounces' => 0, 'duration' => 0 ) );
			$seen[ $p ] = true;
		}
	}

	/**
	 * Totals a plugin summed itself (no visits behind them): a whole day, or one row of a report.
	 *
	 * @param string             $table imported_* table.
	 * @param array<int, string> $key   The table's key columns, in order.
	 * @param array{visitors?: int, visits?: int, pageviews?: int, bounces?: int, duration?: int} $m
	 */
	public function total( string $table, string $day, array $key, array $m ): void {
		if ( ! isset( self::KEYS[ $table ] ) || ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $day ) ) {
			return;
		}
		if ( 'imported_pages' === $table ) {
			$key = array( '', self::path( (string) ( $key[1] ?? $key[0] ?? '' ) ) );
			if ( '' === $key[1] ) {
				return;
			}
		}
		if ( 'imported_sources' === $table ) {
			$h   = self::host( (string) ( $key[0] ?? '' ) );
			$key = array_pad( array( $h, $h ), 7, '' );
		}
		$visitors = max( 0, (int) ( $m['visitors'] ?? 0 ) );
		$this->days[ $day ] = true;
		$row = &$this->rows[ $table ][ $this->id( $day, $key ) ];
		$row ??= array( 'day' => $day, 'key' => array_values( $key ), 'who' => array(), 'n' => 0, 'visits' => 0, 'pageviews' => 0, 'bounces' => 0, 'duration' => 0 );
		$row['n']         += $visitors;
		$row['visits']    += max( 0, (int) ( $m['visits'] ?? $visitors ) );
		$row['pageviews'] += max( 0, (int) ( $m['pageviews'] ?? 0 ) );
		$row['bounces']   += max( 0, (int) ( $m['bounces'] ?? 0 ) );
		$row['duration']  += max( 0, (int) ( $m['duration'] ?? 0 ) );
	}

	/**
	 * An event: a link clicked, a file downloaded, a form sent, or one of the site's own.
	 *
	 * @param string $name 'Outbound Link: Click', 'File Download', 'Form: Submission' or any name.
	 */
	public function event( string $day, string $name, string $path, string $link, string $visitor, int $count = 1, float $revenue = 0.0 ): void {
		$name = substr( trim( $name ), 0, 120 );
		if ( '' === $name || ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $day ) ) {
			return;
		}
		$this->days[ $day ] = true;
		$k = (string) wp_json_encode( array( $day, $name, substr( $link, 0, 500 ), self::path( $path ) ) );
		$e = &$this->events[ $k ];
		$e ??= array( 'visitors' => array(), 'events' => 0, 'revenue' => 0.0 );
		$e['visitors'][ '' !== $visitor ? $visitor : 'n' . count( $e['visitors'] ) ] = true;
		$e['events']  += max( 1, $count );
		$e['revenue'] += max( 0.0, $revenue );
	}

	/**
	 * A sale: a "Purchase" event with its revenue (in the store's currency), counted in the day's
	 * revenue too.
	 */
	public function sale( string $day, float $amount, string $path, string $visitor ): void {
		if ( $amount <= 0 || ! preg_match( '/^\d{4}-\d{2}-\d{2}$/', $day ) ) {
			return;
		}
		$this->event( $day, 'Purchase', $path, '', $visitor, 1, $amount );
		$row = &$this->rows['imported_visitors'][ $this->id( $day, array() ) ];
		$row ??= array( 'day' => $day, 'key' => array(), 'who' => array(), 'n' => 0, 'visits' => 0, 'pageviews' => 0, 'bounces' => 0, 'duration' => 0 );
		$row['revenue'] = ( $row['revenue'] ?? 0.0 ) + $amount;
	}

	/** How much is held (rows and the visitors behind them): sent before it grows too big. */
	public function weight(): int {
		$n = count( $this->events );
		foreach ( $this->rows as $rows ) {
			foreach ( $rows as $r ) {
				$n += 1 + count( $r['who'] );
			}
		}
		return $n;
	}

	/** @return list<string> The days with anything in them, in order. */
	public function days(): array {
		$d = array_keys( $this->days );
		sort( $d );
		return $d;
	}

	/**
	 * Every table as CSV (a header row only when it has nothing, so its days are cleared).
	 *
	 * @return array<string, string> table => CSV.
	 */
	public function csv(): array {
		$out = array();
		foreach ( self::COLUMNS as $table => $cols ) {
			$lines = array( implode( ',', $cols ) );
			if ( 'imported_custom_events' === $table ) {
				foreach ( $this->events as $k => $e ) {
					$x       = json_decode( $k, true );
					$lines[] = self::line( array( $x[0], $x[1], $x[2], $x[3], count( $e['visitors'] ), $e['events'], self::money( $e['revenue'] ) ) );
				}
			} else {
				foreach ( $this->rows[ $table ] ?? array() as $r ) {
					$n       = $r['n'] + count( $r['who'] );
					$lines[] = self::line( $this->ordered( $table, $r, $n ) );
				}
			}
			$out[ $table ] = implode( "\n", $lines ) . "\n";
		}
		return $out;
	}

	/** @param array<string, mixed> $r */
	private function ordered( string $table, array $r, int $visitors ): array {
		$d = $r['day'];
		$k = $r['key'];
		switch ( $table ) {
			case 'imported_visitors':
				return array( $d, $visitors, $r['pageviews'], $r['bounces'], $r['visits'], $r['duration'], self::money( (float) ( $r['revenue'] ?? 0 ) ) );
			case 'imported_sources':
				return array( $d, ...$k, $r['pageviews'], $visitors, $r['visits'], $r['duration'], $r['bounces'] );
			case 'imported_pages':
				return array( $d, $k[0], $k[1], $r['visits'], $visitors, $r['pageviews'], 0, 0, 0, 0 );
			case 'imported_entry_pages':
				return array( $d, $k[0], $visitors, $r['visits'], $r['duration'], $r['bounces'], $r['pageviews'] );
			case 'imported_exit_pages':
				return array( $d, $k[0], $visitors, $r['duration'], $r['visits'], $r['bounces'], $r['pageviews'] );
			default:
				return array( $d, ...$k, $visitors, $r['visits'], $r['duration'], $r['bounces'], $r['pageviews'] );
		}
	}

	/** @param array{visits: int, pageviews: int, bounces: int, duration: int} $m */
	private function bump( string $table, string $day, array $key, string $who, array $m ): void {
		$this->days[ $day ] = true;
		$row = &$this->rows[ $table ][ $this->id( $day, $key ) ];
		$row ??= array( 'day' => $day, 'key' => array_values( $key ), 'who' => array(), 'n' => 0, 'visits' => 0, 'pageviews' => 0, 'bounces' => 0, 'duration' => 0 );
		$row['who'][ $who ] = true;
		$row['visits']     += $m['visits'];
		$row['pageviews']  += $m['pageviews'];
		$row['bounces']    += $m['bounces'];
		$row['duration']   += $m['duration'];
	}

	private function id( string $day, array $key ): string {
		return $day . "\x1f" . implode( "\x1f", $key );
	}

	/** An amount as the CSV has it ('' for none). */
	private static function money( float $v ): string {
		return $v > 0 ? number_format( $v, 2, '.', '' ) : '';
	}

	/** @param array<int, string|int> $cells */
	private static function line( array $cells ): string {
		return implode(
			',',
			array_map(
				static function ( $v ): string {
					$t = (string) $v;
					return preg_match( '/[",\r\n]/', $t ) ? '"' . str_replace( '"', '""', $t ) . '"' : $t;
				},
				$cells
			)
		);
	}

	/** A page's path from an address or a path ("https://x.com/a/?b=1" → "/a/"). */
	public static function path( string $url ): string {
		$url = trim( $url );
		if ( '' === $url ) {
			return '';
		}
		$p = str_starts_with( $url, '/' ) ? (string) strtok( $url, '?#' ) : (string) wp_parse_url( $url, PHP_URL_PATH );
		if ( '' === $p && preg_match( '#^https?://#i', $url ) ) {
			$p = '/';
		}
		return '' === $p ? '' : substr( '/' . ltrim( $p, '/' ), 0, 300 );
	}

	/** A referrer's host, without www. ('' for none, or this website itself). */
	public static function host( string $ref ): string {
		$ref = strtolower( trim( $ref ) );
		if ( '' === $ref ) {
			return '';
		}
		$h = str_contains( $ref, '://' ) ? (string) wp_parse_url( $ref, PHP_URL_HOST ) : (string) strtok( $ref, '/?#' );
		$h = (string) preg_replace( '/^www\./', '', $h );
		$own = (string) preg_replace( '/^www\./', '', strtolower( (string) wp_parse_url( home_url(), PHP_URL_HOST ) ) );
		return preg_match( '/^[a-z0-9.-]+\.[a-z]{2,}$/', $h ) && $h !== $own ? $h : '';
	}

	/** Desktop, Mobile or Tablet (the names the reports use), else Unknown. */
	public static function device( string $d ): string {
		$d = strtolower( trim( $d ) );
		if ( in_array( $d, array( 'desktop', 'laptop', 'pc', 'computer' ), true ) ) {
			return 'Desktop';
		}
		if ( in_array( $d, array( 'tablet', 'ipad' ), true ) ) {
			return 'Tablet';
		}
		if ( in_array( $d, array( 'mobile', 'smartphone', 'phablet', 'phone', 'feature phone' ), true ) ) {
			return 'Mobile';
		}
		return 'Unknown';
	}

	/** The browser a user agent names. */
	public static function browser_of( string $ua ): string {
		if ( preg_match( '/edg(?:a|ios|e)?\//i', $ua ) ) {
			return 'Edge';
		}
		if ( preg_match( '/opr\/|opera/i', $ua ) ) {
			return 'Opera';
		}
		if ( preg_match( '/samsungbrowser/i', $ua ) ) {
			return 'Samsung Internet';
		}
		if ( preg_match( '/firefox|fxios/i', $ua ) ) {
			return 'Firefox';
		}
		if ( preg_match( '/chrome|crios|chromium/i', $ua ) ) {
			return 'Chrome';
		}
		if ( preg_match( '/safari/i', $ua ) ) {
			return 'Safari';
		}
		return '';
	}

	/** The operating system a user agent names. */
	public static function os_of( string $ua ): string {
		foreach ( array(
			'/windows/i'           => 'Windows',
			'/iphone|ipad|ipod/i'  => 'iOS',
			'/android/i'           => 'Android',
			'/mac os x|macintosh/i' => 'Mac',
			'/cros/i'              => 'Chrome OS',
			'/linux/i'             => 'GNU/Linux',
		) as $re => $name ) {
			if ( preg_match( $re, $ua ) ) {
				return $name;
			}
		}
		return '';
	}

	/** The device a user agent suggests. */
	public static function device_of( string $ua ): string {
		if ( preg_match( '/ipad|tablet/i', $ua ) || ( preg_match( '/android/i', $ua ) && ! preg_match( '/mobile/i', $ua ) ) ) {
			return 'Tablet';
		}
		return preg_match( '/mobi|iphone|ipod|android/i', $ua ) ? 'Mobile' : ( '' === $ua ? 'Unknown' : 'Desktop' );
	}

	/** The OS names the reports use, from the names other plugins use ("Mac OS", "OS X"…). */
	public static function os_name( string $os ): string {
		$o = strtolower( trim( $os ) );
		if ( '' === $o ) {
			return '';
		}
		if ( str_starts_with( $o, 'windows' ) ) {
			return 'Windows';
		}
		if ( str_contains( $o, 'mac' ) || 'os x' === $o ) {
			return 'Mac';
		}
		if ( 'ios' === $o || 'ipados' === $o ) {
			return 'iOS';
		}
		if ( str_starts_with( $o, 'android' ) ) {
			return 'Android';
		}
		if ( str_contains( $o, 'chrome os' ) || 'chromeos' === $o ) {
			return 'Chrome OS';
		}
		if ( in_array( $o, array( 'linux', 'gnu/linux', 'ubuntu', 'debian', 'fedora' ), true ) ) {
			return 'GNU/Linux';
		}
		return ucfirst( $os );
	}

	/** The browser names the reports use ("Chrome Mobile" → Chrome, "Mobile Safari" → Safari…). */
	public static function browser_name( string $b ): string {
		$x = strtolower( trim( $b ) );
		foreach ( array(
			'edge'     => 'Edge',
			'opera'    => 'Opera',
			'samsung'  => 'Samsung Internet',
			'firefox'  => 'Firefox',
			'chrom'    => 'Chrome',
			'safari'   => 'Safari',
			'brave'    => 'Brave',
			'vivaldi'  => 'Vivaldi',
			'yandex'   => 'Yandex Browser',
			'uc brow'  => 'UC Browser',
			'duckduck' => 'DuckDuckGo Privacy Browser',
		) as $k => $name ) {
			if ( str_contains( $x, $k ) ) {
				return $name;
			}
		}
		return '' === $x ? '' : ucfirst( $b );
	}

	/** UTM tags from a query string ("?utm_source=x&…"). @return array<int, string> */
	public static function utm( string $query ): array {
		$q = array();
		parse_str( ltrim( (string) ( str_contains( $query, '?' ) ? substr( $query, strpos( $query, '?' ) + 1 ) : $query ), '?' ), $q );
		$g = static fn( string $k ): string => is_string( $q[ $k ] ?? null ) ? $q[ $k ] : '';
		return array( $g( 'utm_source' ), $g( 'utm_medium' ), $g( 'utm_campaign' ), $g( 'utm_content' ), $g( 'utm_term' ) );
	}
}
