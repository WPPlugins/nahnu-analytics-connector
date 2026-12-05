<?php
/**
 * Settings › Site stats (or the agency's own name for it).
 *
 * @package NahnuAnalyticsConnector
 *
 * @var array<string, mixed>                      $s
 * @var bool|null                                 $check
 * @var array{type: string, text: string}|false   $notice
 */

defined( 'ABSPATH' ) || exit;

$connected = Nahnu_Analytics_Connector::connected();
$brand     = Nahnu_Analytics_Connector_Brand::get();
$branded   = Nahnu_Analytics_Connector_Brand::on();
$title     = $branded ? Nahnu_Analytics_Connector_Brand::name() : __( 'Site stats', 'nahnu-analytics-connector' );
$roles     = wp_roles()->get_names();
$host      = $connected ? (string) wp_parse_url( (string) $s['script'], PHP_URL_HOST ) : '';
$action    = esc_url( admin_url( 'admin-post.php' ) );
$proxy_on  = Nahnu_Analytics_Connector_Proxy::active();
$agency    = '' !== $brand['agency'] ? $brand['agency'] : __( 'your agency', 'nahnu-analytics-connector' );
$switch    = static function ( string $name, bool $on, string $label, string $text, bool $disabled = false ): void {
	$id = 'nac-sw-' . $name;
	?>
	<div class="nac-row<?php echo $disabled ? ' is-disabled' : ''; ?>">
		<div class="nac-row-text">
			<label for="<?php echo esc_attr( $id ); ?>"><?php echo esc_html( $label ); ?></label>
			<p id="<?php echo esc_attr( $id ); ?>-d"><?php echo esc_html( $text ); ?></p>
		</div>
		<span class="nac-switch">
			<input type="checkbox" role="switch" id="<?php echo esc_attr( $id ); ?>" name="nac[<?php echo esc_attr( $name ); ?>]" value="1" aria-describedby="<?php echo esc_attr( $id ); ?>-d" <?php checked( $on ); ?> <?php disabled( $disabled ); ?>>
			<span class="nac-switch-track" aria-hidden="true"></span>
		</span>
	</div>
	<?php
};
$mark = static function () use ( $brand ): void {
	if ( '' !== $brand['logo'] ) {
		echo '<img class="nac-logo" src="' . esc_url( $brand['logo'] ) . '" alt="" width="44" height="44">';
		return;
	}
	echo '<span class="nac-logo nac-logo-default" aria-hidden="true"><svg viewBox="0 0 28 28" width="26" height="26"><circle cx="11" cy="14" r="7.5" fill="currentColor"/><circle cx="17" cy="14" r="7.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg></span>';
};
?>
<div class="wrap nac">
	<h1 class="screen-reader-text"><?php echo esc_html( $title ); ?></h1>
	<header class="nac-hero">
		<?php $mark(); ?>
		<div class="nac-hero-text">
			<p class="nac-hero-title"><?php echo esc_html( $title ); ?></p>
			<p class="nac-hero-sub">
				<?php
				echo $branded && '' !== $brand['agency']
					/* translators: %s: agency name */
					? esc_html( sprintf( __( 'Cookie-free statistics for this website, from %s.', 'nahnu-analytics-connector' ), $brand['agency'] ) )
					: esc_html__( 'Cookie-free statistics for this website.', 'nahnu-analytics-connector' );
				?>
			</p>
		</div>
		<span class="nac-status <?php echo $connected ? 'is-on' : 'is-off'; ?>">
			<span class="nac-dot" aria-hidden="true"></span>
			<?php echo $connected ? esc_html__( 'Counting visits', 'nahnu-analytics-connector' ) : esc_html__( 'Not connected', 'nahnu-analytics-connector' ); ?>
		</span>
	</header>

	<?php if ( is_array( $notice ) ) : ?>
		<div class="nac-notice is-<?php echo esc_attr( $notice['type'] ); ?>" role="<?php echo 'error' === $notice['type'] ? 'alert' : 'status'; ?>"><?php echo esc_html( $notice['text'] ); ?></div>
	<?php endif; ?>
	<?php if ( true === $check ) : ?>
		<div class="nac-notice is-success" role="status"><?php echo $proxy_on ? esc_html__( 'The stats service answered, and visits can reach this site\'s own address. All good.', 'nahnu-analytics-connector' ) : esc_html__( 'The stats service answered. All good.', 'nahnu-analytics-connector' ); ?></div>
	<?php elseif ( false === $check ) : ?>
		<?php /* translators: %s: agency name */ ?>
		<div class="nac-notice is-error" role="alert"><?php echo esc_html( sprintf( __( 'The stats service did not answer. Ask %s to check it.', 'nahnu-analytics-connector' ), $agency ) ); ?></div>
	<?php endif; ?>

	<?php if ( ! $connected ) : ?>
		<div class="nac-layout">
			<div class="nac-main">
				<form class="nac-card nac-connect" method="post" action="<?php echo $action; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above. ?>">
					<input type="hidden" name="action" value="nahnu_analytics_connector_save">
					<input type="hidden" name="nac[action]" value="connect">
					<?php wp_nonce_field( 'nahnu_analytics_connector_save' ); ?>
					<h2><?php esc_html_e( 'Connect this website', 'nahnu-analytics-connector' ); ?></h2>
					<?php /* translators: %s: agency name */ ?>
					<p class="nac-muted"><?php echo esc_html( sprintf( __( 'Paste the connection code from %s. It takes a few seconds and changes nothing else on the site.', 'nahnu-analytics-connector' ), $agency ) ); ?></p>
					<label class="nac-label" for="nac-code"><?php esc_html_e( 'Connection code', 'nahnu-analytics-connector' ); ?></label>
					<textarea id="nac-code" name="nac[code]" rows="4" class="nac-code" spellcheck="false" autocomplete="off" placeholder="eyJ2Ijox…" required aria-describedby="nac-code-check"></textarea>
					<p id="nac-code-check" class="nac-hint" aria-live="polite"><?php esc_html_e( 'The tracking snippet works too.', 'nahnu-analytics-connector' ); ?></p>
					<button type="submit" class="button button-primary button-hero"><?php esc_html_e( 'Connect', 'nahnu-analytics-connector' ); ?></button>
					<details class="nac-details">
						<summary><?php esc_html_e( 'Where is the code?', 'nahnu-analytics-connector' ); ?></summary>
						<p class="nac-muted"><?php esc_html_e( 'In the agency\'s dashboard: open this website, then Settings › Installation, and copy the connection code. Your agency can also email it to you.', 'nahnu-analytics-connector' ); ?></p>
					</details>
				</form>
				<?php /* IndexNow works without a connection. */ ?>
				<form class="nac-standalone" method="post" action="<?php echo $action; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above. ?>">
					<input type="hidden" name="action" value="nahnu_analytics_connector_save">
					<input type="hidden" name="nac[action]" value="indexnow">
					<?php /* The nonce without wp_nonce_field()'s id, which the connect form above already uses. */ ?>
					<input type="hidden" name="_wpnonce" value="<?php echo esc_attr( wp_create_nonce( 'nahnu_analytics_connector_save' ) ); ?>">
					<?php wp_referer_field(); ?>
					<?php include __DIR__ . '/settings-indexnow.php'; ?>
					<p class="nac-save"><button type="submit" class="button button-primary"><?php esc_html_e( 'Save', 'nahnu-analytics-connector' ); ?></button></p>
				</form>
			</div>
			<?php if ( $branded ) : ?>
				<aside class="nac-side"><?php include __DIR__ . '/settings-agency.php'; ?></aside>
			<?php endif; ?>
		</div>
	<?php else : ?>
		<div class="nac-layout">
			<form class="nac-main" method="post" action="<?php echo $action; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above. ?>">
				<input type="hidden" name="action" value="nahnu_analytics_connector_save">
				<input type="hidden" name="nac[action]" value="options">
				<?php wp_nonce_field( 'nahnu_analytics_connector_save' ); ?>

				<section class="nac-card" aria-labelledby="nac-h-route">
					<div class="nac-card-head">
						<h2 id="nac-h-route"><?php esc_html_e( 'How visits are sent', 'nahnu-analytics-connector' ); ?></h2>
						<span class="nac-tag<?php echo $proxy_on ? ' is-good' : ''; ?>"><?php echo $proxy_on ? esc_html__( 'Through this site', 'nahnu-analytics-connector' ) : esc_html__( 'Directly', 'nahnu-analytics-connector' ); ?></span>
					</div>
					<?php
					$switch(
						'proxy',
						(bool) $s['proxy'],
						__( 'Serve from this site', 'nahnu-analytics-connector' ),
						__( 'The tracking script included in this plugin loads from this site, and visits go through this site, which passes them on with the visitor\'s IP address and browser (to count unique visitors; never stored). Ad blockers see only this site, so far fewer visits are missed. Each visit is one small request on this server.', 'nahnu-analytics-connector' ),
						! Nahnu_Analytics_Connector_Proxy::possible() && ! $s['proxy']
					);
					?>
					<?php if ( ! Nahnu_Analytics_Connector_Proxy::possible() ) : ?>
						<?php /* translators: %s: agency name */ ?>
						<p class="nac-hint"><?php echo esc_html( sprintf( __( 'Needs a newer connection code: ask %s for this site\'s code again and paste it on the right.', 'nahnu-analytics-connector' ), $agency ) ); ?></p>
					<?php elseif ( $proxy_on ) : ?>
						<?php $urls = Nahnu_Analytics_Connector_Proxy::urls(); ?>
						<dl class="nac-facts">
							<div><dt><?php esc_html_e( 'Script', 'nahnu-analytics-connector' ); ?></dt>
							<dd><code><?php echo esc_html( (string) wp_parse_url( $urls['src'], PHP_URL_PATH ) ); ?></code>
								<span class="nac-muted"><?php esc_html_e( 'included in this plugin, served by WordPress', 'nahnu-analytics-connector' ); ?></span></dd></div>
							<div><dt><?php esc_html_e( 'Visits', 'nahnu-analytics-connector' ); ?></dt>
							<dd><code><?php echo esc_html( (string) wp_parse_url( $urls['send'], PHP_URL_PATH ) . ( (string) wp_parse_url( $urls['send'], PHP_URL_QUERY ) !== '' ? '?' . wp_parse_url( $urls['send'], PHP_URL_QUERY ) : '' ) ); ?></code>
							<?php if ( 'closed' === get_option( 'nahnu_analytics_connector_rest' ) ) : ?>
								<span class="nac-hint nac-rest-closed"><?php esc_html_e( 'This site\'s REST API is closed to visitors (a security setting), so visits go to this plain address instead.', 'nahnu-analytics-connector' ); ?></span>
							<?php endif; ?></dd></div>
						</dl>
					<?php endif; ?>
				</section>

				<?php $nac_tools = Nahnu_Analytics_Connector_Consent::tools(); ?>
				<?php if ( $nac_tools ) : ?>
				<section class="nac-card" aria-labelledby="nac-h-consent">
					<h2 id="nac-h-consent"><?php esc_html_e( 'Consent', 'nahnu-analytics-connector' ); ?></h2>
					<input type="hidden" name="nac[consent_shown]" value="1">
					<div class="nac-rows">
						<?php
						$switch(
							'consent',
							(bool) $s['consent'],
							__( 'Count visitors before they choose', 'nahnu-analytics-connector' ),
							/* translators: %s: consent tools, such as "Cookiebot, CookieYes" */
							sprintf( __( 'Off: the stats wait for each visitor to agree in %s, like any other script, and nothing is sent from this server about a visitor (shop orders are then counted in the buyer\'s browser only, after they agree). On: the stats are marked necessary there and count every visitor. The stats use no cookies and keep no IP addresses, but whether they may run without consent depends on the laws that apply to this website: check before turning this on.', 'nahnu-analytics-connector' ), implode( ', ', $nac_tools ) )
						);
						?>
					</div>
				</section>
				<?php endif; ?>

				<section class="nac-card" aria-labelledby="nac-h-events">
					<h2 id="nac-h-events"><?php esc_html_e( 'What to count', 'nahnu-analytics-connector' ); ?></h2>
					<p class="nac-muted"><?php esc_html_e( 'Page views, visit length, scroll depth, outbound links and downloads are always counted.', 'nahnu-analytics-connector' ); ?></p>
					<div class="nac-rows">
						<?php
						// Shops: shown only when the plugin is active here (its saved choice is kept while it is not).
						$have  = Nahnu_Analytics_Connector::stores();
						$store = static function ( string $key, string $label, string $text ) use ( $switch, $s, $have ): void {
							if ( $have[ $key ] ) {
								$switch( $key, (bool) $s[ $key ], $label, $text );
							}
						};
						$store( 'woo', __( 'WooCommerce', 'nahnu-analytics-connector' ), __( 'Orders with their total (recorded from this server when paid, so the block checkout, later payments and blocked trackers all count), add to cart and checkout started.', 'nahnu-analytics-connector' ) );
						$store( 'surecart', __( 'SureCart', 'nahnu-analytics-connector' ), __( 'Purchases with their total (recorded from this server when SureCart confirms the checkout; test-mode purchases are left out), add to cart and checkout started.', 'nahnu-analytics-connector' ) );
						$store( 'fluentcart', __( 'FluentCart', 'nahnu-analytics-connector' ), __( 'Paid orders with their total (subscription renewals and test-mode orders are left out), add to cart and checkout started.', 'nahnu-analytics-connector' ) );
						$store( 'edd', __( 'Easy Digital Downloads', 'nahnu-analytics-connector' ), __( 'Completed orders with their total (test-mode orders are left out), add to cart and checkout started.', 'nahnu-analytics-connector' ) );
						$store( 'givewp', __( 'GiveWP', 'nahnu-analytics-connector' ), __( 'Completed donations as "Donation", with the amount as revenue and the form\'s name (recurring renewals and test-mode donations are left out; no donor details are sent).', 'nahnu-analytics-connector' ) );
						$forms = Nahnu_Analytics_Connector_Forms::installed();
						$switch(
							'forms',
							(bool) $s['forms'],
							__( 'Form sends', 'nahnu-analytics-connector' ),
							__( 'Contact Form 7, WPForms, Gravity Forms, Elementor, Fluent Forms, SureForms, Formidable, Ninja Forms, Forminator and MetForm, named after each form.', 'nahnu-analytics-connector' )
								. ' ' . ( $forms
									/* translators: %s: form plugins */
									? sprintf( __( 'On this site: %s.', 'nahnu-analytics-connector' ), implode( ', ', $forms ) )
									: __( 'None of them is installed on this site yet.', 'nahnu-analytics-connector' ) )
						);
						if ( Nahnu_Analytics_Connector_Grids::installed() ) {
							$switch(
								'wpgb',
								(bool) $s['wpgb'],
								__( 'WP Grid Builder', 'nahnu-analytics-connector' ),
								__( 'How visitors filter, search and sort your grids: each filter with what was picked, searches, sort choices, filters cleared, and filters that found nothing.', 'nahnu-analytics-connector' )
							);
						}
						$players = Nahnu_Analytics_Connector::video_players();
						$switch(
							'media',
							(bool) $s['media'],
							__( 'Video players', 'nahnu-analytics-connector' ),
							__( 'Plays in Fluent Player, Presto Player, Nahnu Video for Bunny Stream (and Bunny\'s own embeds), BricksExtras and the site\'s own video and audio: a play, and watched or listened to the end, with the title and where it plays from. Background videos and hover previews are left out.', 'nahnu-analytics-connector' )
							. ' ' . ( $players
								/* translators: %s: video player plugins, such as "Presto Player, Fluent Player" */
								? sprintf( __( 'On this site: %s.', 'nahnu-analytics-connector' ), implode( ', ', $players ) )
								: __( 'Only the site\'s own video and audio on this site for now.', 'nahnu-analytics-connector' ) )
						);
						$switch( 'notfound', (bool) $s['notfound'], __( 'Page not found', 'nahnu-analytics-connector' ), __( 'Views of 404 pages, with the missing address.', 'nahnu-analytics-connector' ) );
						?>
					</div>
				</section>

				<?php include __DIR__ . '/settings-indexnow.php'; ?>

				<?php
				$llms = Nahnu_Analytics_Connector_Llms::state();
				if ( $llms['on'] ) :
					$llms_url = home_url( '/llms.txt' );
					$pending  = Nahnu_Analytics_Connector_Llms::pending();
					?>
				<section class="nac-card" aria-labelledby="nac-h-llms">
					<h2 id="nac-h-llms"><?php esc_html_e( 'AI assistants', 'nahnu-analytics-connector' ); ?></h2>
					<input type="hidden" name="nac[llms_shown]" value="1">
					<div class="nac-rows">
						<?php
						$switch(
							'llms',
							(bool) $s['llms'],
							__( 'Serve llms.txt for AI assistants', 'nahnu-analytics-connector' ),
							/* translators: %s: agency name */
							sprintf( __( 'A short map of this website for AI assistants such as ChatGPT, Claude and Perplexity, at /llms.txt and /llms-full.txt, kept up to date by %s from your public pages. Nothing private is sent.', 'nahnu-analytics-connector' ), $agency )
						);
						if ( 'plugin' === $llms['other'] ) {
							$switch(
								'llms_takeover',
								(bool) $s['llms_takeover'],
								__( 'Serve this one instead of the other plugin\'s', 'nahnu-analytics-connector' ),
								__( 'Another plugin (an SEO plugin, often) also makes an llms.txt for this site. Turn this on to serve this one instead; the other plugin\'s setting can then be turned off.', 'nahnu-analytics-connector' ),
								! $s['llms']
							);
						}
						?>
					</div>
					<?php if ( $s['llms'] && '' !== $llms['blocked'] && 'file' !== $llms['other'] ) : ?>
						<p class="nac-hint is-bad" role="alert"><?php echo esc_html( Nahnu_Analytics_Connector_Llms::blocked_text( $llms['blocked'] ) ); ?></p>
					<?php endif; ?>
					<?php if ( $s['llms'] && Nahnu_Analytics_Connector_Llms::bunny() ) : ?>
						<p class="nac-hint"><?php esc_html_e( 'Bunny.net (Nahnu Cache Connector): Shield lets these two files through and the CDN does not keep them, so every AI agent gets the current file and is counted.', 'nahnu-analytics-connector' ); ?></p>
					<?php endif; ?>
					<?php if ( 'file' === $llms['other'] ) : ?>
						<p class="nac-hint is-bad"><?php esc_html_e( 'A file named llms.txt is in the website\'s main folder, and the web server sends it before WordPress runs. Rename or remove that file to serve this one.', 'nahnu-analytics-connector' ); ?></p>
					<?php elseif ( Nahnu_Analytics_Connector_Llms::hidden() ) : ?>
						<p class="nac-hint is-bad"><?php esc_html_e( 'Not served while Settings › Reading asks search engines not to index this site.', 'nahnu-analytics-connector' ); ?></p>
					<?php elseif ( $s['llms'] && Nahnu_Analytics_Connector_Llms::serving() ) : ?>
						<p class="nac-hint">
							<?php
							/* translators: %s: time ago */
							echo esc_html( sprintf( __( 'Updated %s ago.', 'nahnu-analytics-connector' ), human_time_diff( (int) strtotime( (string) $llms['live']['at'] ) ) ) );
							?>
							<a href="<?php echo esc_url( $llms_url ); ?>" target="_blank" rel="noopener"><?php esc_html_e( 'View llms.txt', 'nahnu-analytics-connector' ); ?></a>
							·
							<a href="<?php echo esc_url( home_url( '/llms-full.txt' ) ); ?>" target="_blank" rel="noopener"><?php esc_html_e( 'llms-full.txt', 'nahnu-analytics-connector' ); ?></a>
							<?php
							if ( $pending['total'] ) {
								/* translators: %d: number of times the files were fetched */
								echo ' · ' . esc_html( sprintf( _n( 'Fetched %d time since the last update.', 'Fetched %d times since the last update.', $pending['total'], 'nahnu-analytics-connector' ), $pending['total'] ) );
							}
							?>
						</p>
					<?php elseif ( $s['llms'] && null === $llms['live'] ) : ?>
						<p class="nac-hint"><?php echo esc_html( '' !== Nahnu_Analytics_Connector_Llms::waiting_text( $llms['waiting'] ) ? Nahnu_Analytics_Connector_Llms::waiting_text( $llms['waiting'] ) : __( 'Being written: it shows here within a few minutes.', 'nahnu-analytics-connector' ) ); ?></p>
					<?php endif; ?>
					<?php if ( $s['llms'] && 'file' !== $llms['other'] && ! Nahnu_Analytics_Connector_Llms::hidden() ) : ?>
						<?php if ( null !== $llms['live'] && in_array( $llms['waiting'], array( 'approval', 'error' ), true ) ) : ?>
							<p class="nac-hint"><?php echo esc_html( Nahnu_Analytics_Connector_Llms::waiting_text( $llms['waiting'] ) ); ?></p>
						<?php endif; ?>
						<p class="nac-llms-now">
							<a class="button" id="nac-llms-now" href="<?php echo esc_url( wp_nonce_url( admin_url( 'admin-post.php?action=' . Nahnu_Analytics_Connector_Llms::NOW ), Nahnu_Analytics_Connector_Llms::NOW ) ); ?>"><?php esc_html_e( 'Update now', 'nahnu-analytics-connector' ); ?></a>
							<span class="nac-hint"><?php esc_html_e( 'Sends this website\'s pages and gets a fresh llms.txt straight away, instead of at the next scheduled update.', 'nahnu-analytics-connector' ); ?></span>
						</p>
					<?php endif; ?>
					<?php
					// AI crawlers kept out (robots.txt or the firewall), from the daily check.
					$nac_crawl = (array) ( Nahnu_Analytics_Connector_Audit::last()['crawl'] ?? array() );
					$nac_shut  = array();
					foreach ( (array) ( $nac_crawl['bots'] ?? array() ) as $nac_bot ) {
						if ( empty( $nac_bot['home'] ) || ! empty( $nac_bot['blocked'] ) ) {
							$nac_shut[] = (string) $nac_bot['bot'];
						}
					}
					?>
					<?php if ( $nac_shut ) : ?>
						<p class="nac-hint is-bad" role="status">
							<?php
							/* translators: %s: crawler names, such as "ClaudeBot, GPTBot" */
							echo esc_html( sprintf( __( 'Kept out of this website: %s. AI assistants and search engines can only cite pages their crawlers may read. Check robots.txt and the firewall or bot protection in front of the site (Cloudflare\'s AI crawler setting, Sucuri, Wordfence, the host\'s bot protection, or RunCloud\'s 7G/8G user-agent list under the web app\'s NGINX Config).', 'nahnu-analytics-connector' ), implode( ', ', $nac_shut ) ) );
							foreach ( (array) ( $nac_crawl['bots'] ?? array() ) as $nac_bot ) {
								if ( preg_match( '/waf:([a-z0-9-]+)/', (string) ( $nac_bot['blocked'] ?? '' ), $nac_m ) ) {
									echo ' ' . esc_html( Nahnu_Analytics_Connector_Llms::blocked_text( (string) $nac_bot['blocked'], __( 'AI crawlers', 'nahnu-analytics-connector' ) ) );
									break;
								}
							}
							?>
						</p>
					<?php endif; ?>
				</section>
				<?php endif; ?>

				<section class="nac-card" aria-labelledby="nac-h-stats">
					<h2 id="nac-h-stats"><?php esc_html_e( 'Stats in WordPress', 'nahnu-analytics-connector' ); ?></h2>
					<div class="nac-rows">
						<?php
						$view = Nahnu_Analytics_Connector_Stats::view();
						$switch(
							'stats',
							(bool) $s['stats'],
							__( 'Show the stats in WordPress', 'nahnu-analytics-connector' ),
							'' !== $view
								? __( 'A Stats item under Dashboard, for administrators, with this site\'s dashboard.', 'nahnu-analytics-connector' )
								: __( 'A Stats item under Dashboard, for administrators. It shows once the stats are turned on for this site in the analytics app: the site\'s settings › Visibility & sharing › Stats inside the client\'s WordPress (or once for every website).', 'nahnu-analytics-connector' )
						);
						?>
					</div>
				</section>

				<section class="nac-card" aria-labelledby="nac-h-roles">
					<h2 id="nac-h-roles"><?php esc_html_e( 'Signed-in visitors', 'nahnu-analytics-connector' ); ?></h2>
					<p class="nac-muted"><?php esc_html_e( 'Count visits by signed-in people with these roles. Visitors who are not signed in are always counted.', 'nahnu-analytics-connector' ); ?></p>
					<fieldset class="nac-chips">
						<legend class="screen-reader-text"><?php esc_html_e( 'Roles to count', 'nahnu-analytics-connector' ); ?></legend>
						<?php foreach ( $roles as $role => $name ) : ?>
							<label class="nac-chip">
								<input type="checkbox" name="nac[track][]" value="<?php echo esc_attr( $role ); ?>" <?php checked( ! in_array( $role, (array) $s['exclude'], true ) ); ?>>
								<span><?php echo esc_html( translate_user_role( $name ) ); ?></span>
							</label>
						<?php endforeach; ?>
					</fieldset>
					<p class="nac-hint"><?php esc_html_e( 'Someone with several roles is left out if any of them is unticked. Roles added later by other plugins are counted until you untick them.', 'nahnu-analytics-connector' ); ?></p>
				</section>

				<section class="nac-card" aria-labelledby="nac-h-visitor">
					<h2 id="nac-h-visitor"><?php esc_html_e( 'Visitor location', 'nahnu-analytics-connector' ); ?></h2>
					<?php [ $nac_ip, $nac_from ] = Nahnu_Analytics_Connector_Proxy::client_ip_with_source(); ?>
					<dl class="nac-facts">
						<div><dt><?php esc_html_e( 'Your address, as this site sees it', 'nahnu-analytics-connector' ); ?></dt>
						<dd><code><?php echo esc_html( '' !== $nac_ip ? $nac_ip : '—' ); ?></code> <span class="nac-muted"><?php echo esc_html( $nac_from ); ?></span></dd></div>
						<?php $nac_learned = Nahnu_Analytics_Connector_Proxy::learned(); ?>
						<div><dt><?php esc_html_e( 'Proxies trusted', 'nahnu-analytics-connector' ); ?></dt>
						<dd><?php echo $nac_learned ? esc_html( implode( ', ', $nac_learned ) ) : esc_html__( 'Cloudflare and private networks', 'nahnu-analytics-connector' ); ?></dd></div>
					</dl>
					<p class="nac-hint"><?php esc_html_e( 'This should be your own internet address (or your VPN\'s). If it is your server\'s, your host\'s or Cloudflare\'s, every visitor looks like one person in that place: turn on Trust proxy headers.', 'nahnu-analytics-connector' ); ?></p>
					<div class="nac-where">
						<button type="button" class="button" id="nac-where-btn"><?php esc_html_e( 'Check my location', 'nahnu-analytics-connector' ); ?></button>
						<span class="nac-hint" id="nac-where-note"><?php esc_html_e( 'Sends a test visit the way real visits go (nothing is recorded) and shows what each source says about you, and whether this browser is counted. Open this page on your phone to check it too.', 'nahnu-analytics-connector' ); ?></span>
						<div id="nac-where-out" aria-live="polite"></div>
					</div>
					<div class="nac-rows">
						<?php $switch( 'trust', (bool) $s['trust'], __( 'Trust proxy headers', 'nahnu-analytics-connector' ), __( 'When this site is behind a CDN or proxy (Cloudflare, Sucuri, your host\'s load balancer), read the visitor\'s address from X-Forwarded-For and similar headers. Cloudflare\'s own addresses are never taken for a visitor\'s.', 'nahnu-analytics-connector' ) ); ?>
						<?php $switch( 'local', (bool) $s['local'], __( 'Count local and staging visits', 'nahnu-analytics-connector' ), __( 'Also count visits on localhost and staging addresses. Turn off once the site is live.', 'nahnu-analytics-connector' ) ); ?>
					</div>
				</section>

				<div class="nac-savebar">
					<button type="submit" class="button button-primary button-large"><?php esc_html_e( 'Save changes', 'nahnu-analytics-connector' ); ?></button>
				</div>
			</form>

			<aside class="nac-side">
				<section class="nac-card" aria-labelledby="nac-h-connection">
					<h2 id="nac-h-connection"><?php esc_html_e( 'Connection', 'nahnu-analytics-connector' ); ?></h2>
					<dl class="nac-facts is-stacked">
						<?php if ( '' !== (string) $s['site'] ) : ?>
							<div><dt><?php esc_html_e( 'Website', 'nahnu-analytics-connector' ); ?></dt><dd><?php echo esc_html( (string) $s['site'] ); ?></dd></div>
						<?php endif; ?>
						<div><dt><?php esc_html_e( 'Stats service', 'nahnu-analytics-connector' ); ?></dt><dd><code><?php echo esc_html( $host ); ?></code></dd></div>
						<div><dt><?php esc_html_e( 'Visits go', 'nahnu-analytics-connector' ); ?></dt><dd><?php echo $proxy_on ? esc_html__( 'through this site', 'nahnu-analytics-connector' ) : esc_html__( 'straight to the stats service', 'nahnu-analytics-connector' ); ?></dd></div>
					</dl>
					<a class="button nac-block" href="<?php echo esc_url( wp_nonce_url( admin_url( 'options-general.php?page=' . Nahnu_Analytics_Connector::SLUG . '&check=1' ), 'nahnu_analytics_connector_check' ) ); ?>"><?php esc_html_e( 'Check connection', 'nahnu-analytics-connector' ); ?></a>
					<details class="nac-details">
						<summary><?php esc_html_e( 'Paste a new connection code', 'nahnu-analytics-connector' ); ?></summary>
						<form method="post" action="<?php echo $action; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above. ?>">
							<input type="hidden" name="action" value="nahnu_analytics_connector_save">
							<input type="hidden" name="nac[action]" value="connect">
							<?php wp_nonce_field( 'nahnu_analytics_connector_save' ); ?>
							<label class="screen-reader-text" for="nac-code"><?php esc_html_e( 'Connection code', 'nahnu-analytics-connector' ); ?></label>
							<textarea id="nac-code" name="nac[code]" rows="3" class="nac-code" spellcheck="false" autocomplete="off" aria-describedby="nac-code-check" required></textarea>
							<p id="nac-code-check" class="nac-hint" aria-live="polite"><?php esc_html_e( 'Your other settings stay as they are.', 'nahnu-analytics-connector' ); ?></p>
							<button type="submit" class="button"><?php esc_html_e( 'Use this code', 'nahnu-analytics-connector' ); ?></button>
						</form>
					</details>
				</section>

				<?php
				$nac_old = Nahnu_Analytics_Connector_History::found();
				$nac_run = Nahnu_Analytics_Connector_History::view( Nahnu_Analytics_Connector_History::state() );
				?>
				<?php if ( $nac_old ) : ?>
				<section class="nac-card nac-history" id="nac-history" aria-labelledby="nac-h-history" data-url="<?php echo esc_url( admin_url( 'admin-ajax.php' ) ); ?>" data-nonce="<?php echo esc_attr( wp_create_nonce( Nahnu_Analytics_Connector_History::ACTION ) ); ?>" data-state="<?php echo esc_attr( $nac_run['state'] ); ?>">
					<h2 id="nac-h-history"><?php esc_html_e( 'Stats from before', 'nahnu-analytics-connector' ); ?></h2>
					<p class="nac-hint"><?php esc_html_e( 'Stats another plugin kept on this website. Bring them in, and the charts go back further than the day this website was connected. Only the days before its own stats begin are used, and nothing of the other plugin is changed.', 'nahnu-analytics-connector' ); ?></p>
					<?php if ( ! Nahnu_Analytics_Connector_History::ready() ) : ?>
						<p class="nac-hint is-bad"><?php esc_html_e( 'To bring them in, paste this website\'s connection code again (below, under Connection).', 'nahnu-analytics-connector' ); ?></p>
					<?php endif; ?>
					<ul class="nac-history-list">
						<?php foreach ( $nac_old as $nac_src ) : ?>
							<li>
								<strong><?php echo esc_html( $nac_src['name'] ); ?></strong>
								<span class="nac-hint"><?php echo esc_html( $nac_src['note'] ); ?></span>
								<?php if ( '' !== $nac_src['problem'] ) : ?>
									<span class="nac-hint is-bad"><?php echo esc_html( $nac_src['problem'] ); ?></span>
								<?php elseif ( Nahnu_Analytics_Connector_History::ready() ) : ?>
									<button type="button" class="button nac-history-start" data-source="<?php echo esc_attr( $nac_src['id'] ); ?>">
										<?php
										/* translators: %s: plugin name */
										echo esc_html( sprintf( __( 'Bring in %s', 'nahnu-analytics-connector' ), $nac_src['name'] ) );
										?>
									</button>
								<?php endif; ?>
							</li>
						<?php endforeach; ?>
					</ul>
					<div class="nac-history-run"<?php echo 'none' === $nac_run['state'] ? ' hidden' : ''; ?>>
						<progress class="nac-history-bar" max="100" value="<?php echo esc_attr( (string) ( $nac_run['progress'] ?? 0 ) ); ?>" aria-labelledby="nac-history-text"></progress>
						<p class="nac-hint" id="nac-history-text" role="status" aria-live="polite"><?php echo esc_html( (string) ( $nac_run['text'] ?? '' ) ); ?></p>
						<p class="nac-hint is-bad nac-history-error" role="alert"<?php echo empty( $nac_run['error'] ) ? ' hidden' : ''; ?>><?php echo esc_html( (string) ( $nac_run['error'] ?? '' ) ); ?></p>
						<p class="nac-history-actions">
							<button type="button" class="button nac-history-go"<?php echo in_array( $nac_run['state'], array( 'running', 'error' ), true ) ? '' : ' hidden'; ?>><?php esc_html_e( 'Continue', 'nahnu-analytics-connector' ); ?></button>
							<button type="button" class="button-link nac-history-stop"<?php echo 'done' === $nac_run['state'] ? ' hidden' : ''; ?>><?php esc_html_e( 'Stop', 'nahnu-analytics-connector' ); ?></button>
						</p>
					</div>
				</section>
				<?php endif; ?>

				<?php $nac_nl = Nahnu_Analytics_Connector_Short_Links::view(); ?>
				<?php if ( $nac_nl['plugin'] || $nac_nl['ok'] ) : ?>
				<section class="nac-card" aria-labelledby="nac-h-links">
					<h2 id="nac-h-links"><?php esc_html_e( 'Short links', 'nahnu-analytics-connector' ); ?></h2>
					<?php if ( $nac_nl['ok'] ) : ?>
						<p class="nac-hint is-ok">
							<?php
							echo esc_html(
								'agency' === $nac_nl['from']
									? __( 'Connected to Nahnu Links by your agency. Visits from short links are joined to their clicks.', 'nahnu-analytics-connector' )
									: __( 'Connected to Nahnu Links. Visits from short links are joined to their clicks.', 'nahnu-analytics-connector' )
							);
							?>
						</p>
						<dl class="nac-facts is-stacked">
							<div><dt><?php esc_html_e( 'Short links', 'nahnu-analytics-connector' ); ?></dt><dd><?php echo esc_html( number_format_i18n( $nac_nl['links'] ) ); ?></dd></div>
							<div><dt><?php esc_html_e( 'Visits from short links', 'nahnu-analytics-connector' ); ?></dt><dd><?php echo esc_html( number_format_i18n( $nac_nl['visits'] ) ); ?></dd></div>
						</dl>
					<?php elseif ( ! $nac_nl['ready'] ) : ?>
						<p class="nac-hint"><?php esc_html_e( 'Nahnu Links is on this website but not connected to its short link service yet. Once it is, its short links show in the stats by themselves.', 'nahnu-analytics-connector' ); ?></p>
					<?php endif; ?>
					<?php if ( '' !== $nac_nl['error'] ) : ?>
						<p class="nac-hint is-bad"><?php echo esc_html( $nac_nl['error'] ); ?></p>
					<?php endif; ?>
				</section>
				<?php endif; ?>

				<?php include __DIR__ . '/settings-agency.php'; ?>

				<form class="nac-disconnect" method="post" action="<?php echo $action; // phpcs:ignore WordPress.Security.EscapeOutput -- escaped above. ?>" onsubmit="return confirm('<?php echo esc_js( __( 'Stop counting visits on this site?', 'nahnu-analytics-connector' ) ); ?>')">
					<input type="hidden" name="action" value="nahnu_analytics_connector_save">
					<input type="hidden" name="nac[action]" value="disconnect">
					<?php wp_nonce_field( 'nahnu_analytics_connector_save' ); ?>
					<button type="submit" class="button-link nac-danger"><?php esc_html_e( 'Disconnect this site', 'nahnu-analytics-connector' ); ?></button>
				</form>
			</aside>
		</div>
	<?php endif; ?>
</div>
