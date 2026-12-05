<?php
/**
 * The "Search engines" card (IndexNow), in the settings form; also shown before the site is
 * connected, since it does not need a connection.
 *
 * @package NahnuAnalyticsConnector
 *
 * @var array<string, mixed> $s
 * @var callable             $switch
 */

defined( 'ABSPATH' ) || exit;
?>
<section class="nac-card" aria-labelledby="nac-h-indexnow">
	<h2 id="nac-h-indexnow"><?php esc_html_e( 'Search engines', 'nahnu-analytics-connector' ); ?></h2>
	<div class="nac-rows">
		<?php
		$switch(
			'indexnow',
			(bool) $s['indexnow'],
			__( 'Tell Bing about new and updated pages', 'nahnu-analytics-connector' ),
			'0' === (string) get_option( 'blog_public', '1' )
				? __( 'Uses IndexNow, shared by Bing, Yandex and others. Nothing is sent while Settings › Reading asks search engines not to index this site.', 'nahnu-analytics-connector' )
				: __( 'Uses IndexNow, shared by Bing, Yandex and others, so changes show up in search sooner. Google reads your sitemap instead.', 'nahnu-analytics-connector' )
		);
		?>
	</div>
	<?php $last = Nahnu_Analytics_Connector_IndexNow::last(); ?>
	<?php if ( $last && $s['indexnow'] ) : ?>
		<p class="nac-hint">
			<?php
			echo '' !== $last['error']
				? esc_html( $last['error'] )
				/* translators: 1: number of pages, 2: time ago */
				: esc_html( sprintf( _n( '%1$d page sent %2$s ago.', '%1$d pages sent %2$s ago.', (int) $last['count'], 'nahnu-analytics-connector' ), (int) $last['count'], human_time_diff( (int) $last['at'] ) ) );
			?>
		</p>
	<?php endif; ?>
</section>
