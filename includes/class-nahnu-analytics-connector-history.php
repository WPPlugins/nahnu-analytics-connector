<?php
/**
 * Stats from before: a website that counted its visits with another stats plugin (WP Statistics,
 * Koko Analytics, Burst Statistics, Independent Analytics, AnalyticsWP) or with Jetpack Stats can
 * bring that history in, so its charts go back further than the day it was connected. Offered only
 * while one of those plugins is installed (turned on or off) and its stats are there.
 *
 * The connector reads the other plugin's stats a few days at a time (history/), turns them into
 * daily totals (visitors, pages, sources, countries, devices, events…) and sends them to the
 * website's stats, signed with its secret. Only days before the website's own stats begin are used
 * there; sending the same days again replaces them. The settings page runs it step by step, so a
 * long history never runs into the server's time limit, and it can be stopped and picked up again.
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'ABSPATH' ) || exit;

require_once __DIR__ . '/history/class-nahnu-analytics-connector-history-tables.php';
require_once __DIR__ . '/history/class-nahnu-analytics-connector-history-sources.php';

final class Nahnu_Analytics_Connector_History {

	public const OPTION = 'nahnu_analytics_connector_history';
	public const ACTION = 'nahnu_analytics_connector_history';

	/** Seconds of work per step (each step is one request from the settings page). */
	private const BUDGET = 15;

	/** Rows and visitors held before they are sent (a few MB of memory). */
	private const WEIGHT = 60000;

	public function boot(): void {
		add_action( 'wp_ajax_' . self::ACTION, array( $this, 'ajax' ) );
	}

	/** @return array<string, Nahnu_Analytics_Connector_History_Source> */
	public static function sources(): array {
		$out = array();
		foreach ( array(
			new Nahnu_Analytics_Connector_History_WP_Statistics(),
			new Nahnu_Analytics_Connector_History_Koko(),
			new Nahnu_Analytics_Connector_History_Burst(),
			new Nahnu_Analytics_Connector_History_Independent(),
			new Nahnu_Analytics_Connector_History_AnalyticsWP(),
			new Nahnu_Analytics_Connector_History_Jetpack(),
		) as $s ) {
			$out[ $s->id() ] = $s;
		}
		return $out;
	}

	/**
	 * The stats from before on this website, for the settings page.
	 *
	 * @return list<array{id: string, name: string, note: string, problem: string}>
	 */
	public static function found(): array {
		$out = array();
		foreach ( self::sources() as $s ) {
			try {
				if ( $s->installed() && $s->found() ) {
					$out[] = array( 'id' => $s->id(), 'name' => $s->name(), 'note' => $s->note(), 'problem' => $s->problem() );
				}
			} catch ( Throwable $e ) {
				continue; // A plugin's tables we cannot read are left out.
			}
		}
		return $out;
	}

	/** Whether stats can be sent (connected with the website's secret). */
	public static function ready(): bool {
		$s = Nahnu_Analytics_Connector::settings();
		return Nahnu_Analytics_Connector::connected() && '' !== $s['receive'] && '' !== $s['secret'];
	}

	/** @return array<string, mixed> The import running or last run (empty when none). */
	public static function state(): array {
		$s = get_option( self::OPTION );
		return is_array( $s ) ? $s : array();
	}

	/** The share done (0–100). */
	public static function progress( array $st ): int {
		if ( empty( $st['from'] ) || empty( $st['to'] ) ) {
			return 0;
		}
		if ( ! empty( $st['done'] ) ) {
			return 100;
		}
		$all  = max( 1, ( strtotime( $st['to'] ) - strtotime( $st['from'] ) ) / 86400 + 1 );
		$done = max( 0, ( strtotime( $st['next'] ) - strtotime( $st['from'] ) ) / 86400 );
		return (int) min( 99, floor( 100 * $done / $all ) );
	}

	/**
	 * Starts bringing in one plugin's stats: from its first day to the day before the website's own
	 * stats begin (those days stay as they are).
	 *
	 * @return array<string, mixed> The new state.
	 */
	public static function start( string $id ): array {
		$src = self::sources()[ $id ] ?? null;
		if ( ! $src || ! $src->installed() || ! $src->found() ) {
			throw new RuntimeException( __( 'Those stats are not on this website.', 'nahnu-analytics-connector' ) );
		}
		if ( '' !== $src->problem() ) {
			throw new RuntimeException( $src->problem() );
		}
		if ( ! self::ready() ) {
			throw new RuntimeException( __( 'Connect this website with its connection code first.', 'nahnu-analytics-connector' ) );
		}
		$span = $src->span();
		if ( ! $span ) {
			throw new RuntimeException( __( 'There are no stats to bring in.', 'nahnu-analytics-connector' ) );
		}
		$info = self::send( array( 'info' => true ) );
		$own  = (string) ( $info['firstOwnDay'] ?? '' );
		$to   = $span[1];
		if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $own ) && $own <= $to ) {
			$to = gmdate( 'Y-m-d', (int) strtotime( $own . ' -1 day' ) );
		}
		$st = array(
			'source'  => $src->id(),
			'name'    => $src->name(),
			'from'    => $span[0],
			'to'      => $to,
			'next'    => $span[0],
			'own'     => $own,
			'days'    => 0,
			'visits'  => 0,
			'rows'    => 0,
			'places'  => true,
			'done'    => $span[0] > $to,
			'error'   => '',
			'started' => gmdate( 'c' ),
		);
		update_option( self::OPTION, $st, false );
		return $st;
	}

	/**
	 * Reads and sends the next days, for up to BUDGET seconds.
	 *
	 * @return array<string, mixed> The state after it.
	 */
	public static function step( ?float $budget = null ): array {
		$st  = self::state();
		$src = self::sources()[ (string) ( $st['source'] ?? '' ) ] ?? null;
		if ( ! $src || ! empty( $st['done'] ) ) {
			return $st;
		}
		$until = microtime( true ) + ( $budget ?? self::BUDGET );
		wp_raise_memory_limit( 'admin' );
		try {
			do {
				$from = (string) $st['next'];
				$last = min( (string) $st['to'], gmdate( 'Y-m-d', (int) strtotime( $from . ' +' . ( $src->days() - 1 ) . ' days' ) ) );
				$t    = new Nahnu_Analytics_Connector_History_Tables();
				if ( $src->raw() ) {
					// Every visit: a day at a time, sent once it holds enough (or the days run out).
					for ( $to = $from; ; $to = gmdate( 'Y-m-d', (int) strtotime( $to . ' +1 day' ) ) ) {
						$src->read( $t, $to, $to );
						if ( $to >= $last || $t->weight() > self::WEIGHT || microtime( true ) > $until ) {
							break;
						}
					}
				} else {
					$to = $last;
					$src->read( $t, $from, $to );
				}
				$res = self::send( array( 'from' => $from, 'to' => $to, 'files' => $t->csv() ) );
				$st['rows']   += (int) ( $res['rows'] ?? 0 );
				$st['visits'] += $t->visits;
				$st['days']   += count( array_filter( $t->days(), static fn( $d ) => $d >= $from && $d <= $to ) );
				$st['places']  = $st['places'] && false !== ( $res['places'] ?? true );
				$st['next']    = gmdate( 'Y-m-d', (int) strtotime( $to . ' +1 day' ) );
				$st['done']    = $st['next'] > $st['to'];
				$st['error']   = '';
				update_option( self::OPTION, $st, false );
			} while ( ! $st['done'] && microtime( true ) < $until );
		} catch ( Throwable $e ) {
			$st['error'] = $e->getMessage();
			update_option( self::OPTION, $st, false );
		}
		return $st;
	}

	/** Stops (what was sent stays; starting again begins from the first day). */
	public static function stop(): void {
		delete_option( self::OPTION );
	}

	/**
	 * Sends to the website's stats.
	 *
	 * @param array<string, mixed> $body
	 * @return array<string, mixed>
	 */
	private static function send( array $body ): array {
		$s = Nahnu_Analytics_Connector::settings();
		$r = wp_remote_post(
			Nahnu_Analytics_Connector_Proxy::upstream() . $s['receive'] . '/h',
			array(
				'timeout'     => 30,
				'redirection' => 0,
				'headers'     => array(
					'Content-Type' => 'application/json',
					'X-Nq-Proxy'   => $s['secret'],
				),
				'body'        => (string) wp_json_encode( array( 'k' => $s['key'] ) + $body ),
			)
		);
		if ( is_wp_error( $r ) ) {
			throw new RuntimeException( $r->get_error_message() );
		}
		$data = json_decode( (string) wp_remote_retrieve_body( $r ), true );
		$code = (int) wp_remote_retrieve_response_code( $r );
		if ( 200 !== $code || ! is_array( $data ) ) {
			$why = is_array( $data ) && is_string( $data['error'] ?? null ) ? $data['error'] : 'HTTP ' . $code;
			/* translators: %s: the reason */
			throw new RuntimeException( 403 === $code ? __( 'The stats did not accept this website: paste its connection code again (Site settings › Connect).', 'nahnu-analytics-connector' ) : sprintf( __( 'Could not send the stats: %s', 'nahnu-analytics-connector' ), $why ) );
		}
		return $data;
	}

	/** The settings page's button: start, a step, or stop. */
	public function ajax(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_send_json_error( array( 'message' => __( 'You are not allowed to do this.', 'nahnu-analytics-connector' ) ), 403 );
		}
		check_ajax_referer( self::ACTION );
		$do = sanitize_key( (string) ( $_POST['do'] ?? '' ) );
		try {
			if ( 'start' === $do ) {
				self::start( sanitize_key( (string) ( $_POST['source'] ?? '' ) ) );
				$st = self::step();
			} elseif ( 'step' === $do ) {
				$st = self::step();
			} elseif ( 'stop' === $do ) {
				self::stop();
				$st = array();
			} else {
				$st = self::state();
			}
		} catch ( Throwable $e ) {
			wp_send_json_error( array( 'message' => $e->getMessage() ), 400 );
		}
		wp_send_json_success( self::view( $st ) );
	}

	/**
	 * What the settings page shows of an import.
	 *
	 * @return array<string, mixed>
	 */
	public static function view( array $st ): array {
		if ( ! $st ) {
			return array( 'state' => 'none' );
		}
		$done = ! empty( $st['done'] );
		if ( $done && $st['from'] > $st['to'] ) {
			/* translators: %s: a date */
			$text = sprintf( __( 'Nothing to bring in: this website\'s own stats begin on %s, before the first day of those.', 'nahnu-analytics-connector' ), self::date( (string) $st['own'] ) );
		} elseif ( $done ) {
			$n = (int) $st['days'];
			/* translators: 1: plugin name, 2: number of days, 3: first date, 4: last date */
			$text = sprintf( _n( '%1$s: %2$s day brought in, from %3$s to %4$s.', '%1$s: %2$s days brought in, from %3$s to %4$s.', $n, 'nahnu-analytics-connector' ), $st['name'], number_format_i18n( $n ), self::date( (string) $st['from'] ), self::date( (string) $st['to'] ) );
			if ( '' !== (string) $st['own'] ) {
				/* translators: %s: a date */
				$text .= ' ' . sprintf( __( 'From %s on, the website\'s own stats are used.', 'nahnu-analytics-connector' ), self::date( (string) $st['own'] ) );
			}
		} else {
			/* translators: 1: plugin name, 2: a date */
			$text = sprintf( __( '%1$s: bringing in the days up to %2$s…', 'nahnu-analytics-connector' ), $st['name'], self::date( (string) $st['next'] ) );
		}
		return array(
			'state'    => '' !== (string) $st['error'] ? 'error' : ( $done ? 'done' : 'running' ),
			'source'   => (string) $st['source'],
			'progress' => self::progress( $st ),
			'text'     => $text,
			'error'    => (string) $st['error'],
		);
	}

	private static function date( string $day ): string {
		$ts = strtotime( $day );
		return false === $ts ? $day : wp_date( (string) get_option( 'date_format', 'F j, Y' ), $ts, new DateTimeZone( 'UTC' ) );
	}
}
