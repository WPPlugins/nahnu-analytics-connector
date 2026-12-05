<?php
/**
 * GiveWP: each completed donation as a "Donation" event, with its amount as revenue and the
 * form's title and whether it is recurring as properties (never the donor's name, email or
 * address). Only while GiveWP is installed and its switch is on.
 *
 * A donation is counted once:
 * - when GiveWP completes it on a request from the donor (its address is the donation's), from
 *   this server with that request: it joins the donor's visit;
 * - otherwise (a payment provider's webhook, a payment marked later) when the donor opens the
 *   donation confirmation, from their browser;
 * - and if they never do, from this server 30 minutes later with the donation's address.
 * While a consent tool on the site asks visitors first (and "Count visitors before they choose" is
 * off), only the confirmation records a donation (the consent tool decides whether the tracking
 * script runs there); this server sends nothing about the donor.
 * Test-mode donations are left out (filter nahnu_analytics_connector_givewp_test), as are donations
 * by the roles that are not counted, and recurring renewals (no visit to count them in; the first
 * payment of a recurring donation is counted, with recurring "yes").
 *
 * Filters: nahnu_analytics_connector_givewp_donation ( array $event, Donation $donation ) → return null to skip.
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

final class Nahnu_Analytics_Connector_GiveWP {

	public const NAME  = 'Donation';
	public const SENT  = '_nahnu_analytics_sent';
	public const LATER = 'nahnu_analytics_connector_givewp_later';

	/** A donation to print on the confirmation in this request (the donor's browser records it). */
	private static ?array $receipt = null;

	public function boot(): void {
		// Fires once per donation, for every form type, when GiveWP completes it. Early (5): before other plugins' handlers (see SureCart).
		add_action( 'give_complete_donation', array( $this, 'completed' ), 5, 1 );
		// Donation confirmation of the older forms (the [give_receipt] shortcode). The newer forms come back to a page with ?givewp-receipt-id= (see browser_lines()).
		add_action( 'give_payment_receipt_after_table', array( $this, 'legacy_receipt' ), 20, 1 );
		add_action( self::LATER, array( $this, 'later' ), 10, 1 );
	}

	/** Whether GiveWP 3 or later is installed and active (its donation model is what is read). */
	public static function installed(): bool {
		return defined( 'GIVE_VERSION' ) && class_exists( '\Give\Donations\Models\Donation' ) && function_exists( 'give' );
	}

	public static function on(): bool {
		return self::installed() && Nahnu_Analytics_Connector::settings()['givewp'];
	}

	private static function count_tests(): bool {
		/**
		 * Filters whether GiveWP donations made in test mode are counted.
		 *
		 * @param bool $count Default false.
		 */
		return (bool) apply_filters( 'nahnu_analytics_connector_givewp_test', false );
	}

	/** @return object|null A Give\Donations\Models\Donation. */
	private static function find( int $id ) {
		if ( $id <= 0 ) {
			return null;
		}
		try {
			$donation = \Give\Donations\Models\Donation::find( $id );
		} catch ( \Throwable $e ) {
			return null;
		}
		return is_object( $donation ) ? $donation : null;
	}

	/** @param object $donation */
	private static function complete( $donation ): bool {
		try {
			return is_object( $donation->status ?? null ) && (bool) $donation->status->isComplete();
		} catch ( \Throwable $e ) {
			return false;
		}
	}

	// ---- The Donation event -----------------------------------------------------------------------

	/**
	 * The Donation event, or null when it is not one to count.
	 *
	 * @param object $donation Give\Donations\Models\Donation.
	 * @return array{c: string, m: array{a: float, c: string}, p: array<string, string>}|null
	 */
	public static function event( $donation ): ?array {
		if ( ! is_object( $donation ) ) {
			return null;
		}
		try {
			$type = $donation->type ?? null;
			if ( is_object( $type ) && $type->isRenewal() ) {
				return null;
			}
			$mode = $donation->mode ?? null;
			if ( is_object( $mode ) && $mode->isTest() && ! self::count_tests() ) {
				return null;
			}
			$money = $donation->amount ?? null;
			if ( ! is_object( $money ) ) {
				return null;
			}
			$currency = strtoupper( (string) $money->getCurrency()->getCode() );
			$amount   = round( (float) $money->formatToDecimal(), 2 );
			$recurring = is_object( $type ) && $type->isSubscription();
		} catch ( \Throwable $e ) {
			return null;
		}
		if ( ! preg_match( '/^[A-Z]{3}$/', $currency ) ) {
			return null;
		}
		$event = array(
			'c' => self::NAME,
			'm' => array( 'a' => $amount, 'c' => $currency ),
			'p' => array(
				'form'      => substr( wp_strip_all_tags( (string) ( $donation->formTitle ?? '' ) ), 0, 60 ),
				'recurring' => $recurring ? 'yes' : 'no',
			),
		);
		if ( '' === $event['p']['form'] ) {
			unset( $event['p']['form'] );
		}
		/**
		 * Filters the Donation event for a GiveWP donation: c (name), m (revenue: a amount, c currency),
		 * p (properties). Return null to leave the donation out.
		 *
		 * @param array  $event    The event.
		 * @param object $donation The GiveWP donation.
		 */
		$event = apply_filters( 'nahnu_analytics_connector_givewp_donation', $event, $donation );
		return is_array( $event ) ? $event : null;
	}

	// ---- Completed -------------------------------------------------------------------------------

	/** @param int|string $id */
	public function completed( $id ): void {
		if ( ! self::on() || ! Nahnu_Analytics_Connector::connected() ) {
			return;
		}
		$donation = self::find( (int) $id );
		$event    = $donation ? self::event( $donation ) : null;
		if ( null === $event || self::sent( $donation ) || self::by_staff( $donation ) ) {
			return;
		}
		if ( ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return; // Consent is asked first: the confirmation records it, in the donor's browser.
		}
		$ip   = (string) ( $donation->donorIp ?? '' );
		$here = Nahnu_Analytics_Connector_Proxy::client_ip();
		if ( '' !== $ip && $ip === $here && Nahnu_Analytics_Connector_Proxy::possible() && ! Nahnu_Analytics_Connector::skip() ) {
			self::mark( $donation );
			if ( ! self::send( $event, array() ) ) {
				self::unmark( $donation );
				self::later_at( $donation );
			}
			return;
		}
		self::later_at( $donation );
	}

	// ---- Confirmation (the donor's browser) ------------------------------------------------------

	/** @param object $payment Give_Payment (older forms' confirmation). */
	public function legacy_receipt( $payment ): void {
		if ( ! self::on() || ! is_object( $payment ) ) {
			return;
		}
		$this->receipt( self::find( (int) ( $payment->ID ?? 0 ) ) );
	}

	/** The newer forms: the page the donor comes back to carries ?givewp-receipt-id=<the donation's key>. */
	private function v3_receipt(): void {
		$key = isset( $_GET['givewp-receipt-id'] ) ? sanitize_text_field( wp_unslash( (string) $_GET['givewp-receipt-id'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read only: the donation's own key, as GiveWP shows it.
		if ( '' === $key || ! preg_match( '/^[A-Za-z0-9]{8,64}$/', $key ) ) {
			return;
		}
		try {
			$donation = give()->donations->getByReceiptId( $key );
		} catch ( \Throwable $e ) {
			$donation = null;
		}
		$this->receipt( is_object( $donation ) ? $donation : null );
	}

	/** @param object|null $donation */
	private function receipt( $donation ): void {
		if ( ! $donation || null !== self::$receipt || ! self::complete( $donation ) || Nahnu_Analytics_Connector::skip() ) {
			return;
		}
		$event = self::event( $donation );
		if ( null === $event || self::sent( $donation ) || self::by_staff( $donation ) ) {
			return;
		}
		self::mark( $donation );
		self::$receipt = array( 'm' => $event['m'], 'p' => $event['p'] );
	}

	// ---- The last resort: from this server -------------------------------------------------------

	/** @param object $donation */
	private static function later_at( $donation ): void {
		$args = array( (int) $donation->id );
		if ( ! wp_next_scheduled( self::LATER, $args ) ) {
			wp_schedule_single_event( time() + 30 * MINUTE_IN_SECONDS, self::LATER, $args );
		}
	}

	/** Thirty minutes on, a completed donation the donor's browser did not record. */
	public function later( $id ): void {
		if ( ! self::on() || ! Nahnu_Analytics_Connector::connected() || ! Nahnu_Analytics_Connector_Proxy::possible() || ! Nahnu_Analytics_Connector_Consent::server_events() ) {
			return;
		}
		$donation = self::find( (int) $id );
		$event    = $donation && self::complete( $donation ) ? self::event( $donation ) : null;
		if ( null === $event || self::sent( $donation ) || self::by_staff( $donation ) ) {
			return;
		}
		$ip = (string) ( $donation->donorIp ?? '' );
		if ( '' === $ip || false === filter_var( $ip, FILTER_VALIDATE_IP ) ) {
			return; // No donor address (a donation added by hand): nothing to join it to.
		}
		self::mark( $donation );
		if ( ! self::send( $event, array( 'ip' => $ip, 'user_agent' => 'Mozilla/5.0 (compatible; donation)' ) ) ) {
			self::unmark( $donation );
		}
	}

	// ---- Helpers ---------------------------------------------------------------------------------

	private static function send( array $event, array $who ): bool {
		return Nahnu_Analytics_Connector_Events::send(
			(string) $event['c'],
			array(
				'props'   => (array) ( $event['p'] ?? array() ),
				'revenue' => array( 'amount' => $event['m']['a'], 'currency' => $event['m']['c'] ),
			) + $who
		);
	}

	/** @param object $donation */
	private static function sent( $donation ): bool {
		return function_exists( 'give_get_meta' ) && (bool) give_get_meta( (int) $donation->id, self::SENT, true, false, 'donation' );
	}

	/** @param object $donation */
	private static function mark( $donation ): void {
		if ( function_exists( 'give_update_meta' ) ) {
			give_update_meta( (int) $donation->id, self::SENT, 1, '', 'donation' );
		}
	}

	/** @param object $donation */
	private static function unmark( $donation ): void {
		if ( function_exists( 'give_delete_meta' ) ) {
			give_delete_meta( (int) $donation->id, self::SENT, '', 'donation' );
		}
	}

	/**
	 * Donations by the roles that are not counted (staff testing their own forms).
	 *
	 * @param object $donation
	 */
	private static function by_staff( $donation ): bool {
		try {
			$uid = (int) ( $donation->donor->userId ?? 0 );
		} catch ( \Throwable $e ) {
			$uid = 0;
		}
		if ( $uid <= 0 ) {
			return false;
		}
		$user = get_userdata( $uid );
		return $user && array_intersect( (array) $user->roles, Nahnu_Analytics_Connector::settings()['exclude'] );
	}

	/**
	 * The footer JS: the donation, when this page is its confirmation and the donor's browser
	 * records it. Runs where `d` is the document and `f(name, options)` records an event.
	 *
	 * @return list<string>
	 */
	public function browser_lines(): array {
		if ( ! self::on() ) {
			return array();
		}
		$this->v3_receipt();
		return null === self::$receipt ? array() : array( 'f(' . wp_json_encode( self::NAME ) . ',' . wp_json_encode( self::$receipt ) . ');' );
	}
}
