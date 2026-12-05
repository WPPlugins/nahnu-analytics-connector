<?php
/**
 * The agency card: who looks after this site's statistics and how to reach them (white label).
 *
 * @package NahnuAnalyticsConnector
 *
 * @var array{name: string, product: string, logo: string, agency: string, url: string, support: string, email: string, note: string} $brand
 */

defined( 'ABSPATH' ) || exit;

if ( '' === $brand['agency'] && '' === $brand['note'] && '' === $brand['support'] && '' === $brand['email'] ) {
	return;
}
?>
<section class="nac-card nac-agency" aria-labelledby="nac-h-agency">
	<h2 id="nac-h-agency"><?php echo '' !== $brand['agency'] ? esc_html( $brand['agency'] ) : esc_html__( 'Your agency', 'nahnu-analytics-connector' ); ?></h2>
	<?php if ( '' !== $brand['note'] ) : ?>
		<p><?php echo esc_html( $brand['note'] ); ?></p>
	<?php endif; ?>
	<ul class="nac-links">
		<?php if ( '' !== $brand['support'] ) : ?>
			<li><a href="<?php echo esc_url( $brand['support'] ); ?>" target="_blank" rel="noopener"><?php esc_html_e( 'Help', 'nahnu-analytics-connector' ); ?><span class="screen-reader-text"> <?php esc_html_e( '(opens in a new tab)', 'nahnu-analytics-connector' ); ?></span></a></li>
		<?php endif; ?>
		<?php if ( '' !== $brand['email'] ) : ?>
			<li><a href="mailto:<?php echo esc_attr( $brand['email'] ); ?>"><?php echo esc_html( $brand['email'] ); ?></a></li>
		<?php endif; ?>
		<?php if ( '' !== $brand['url'] ) : ?>
			<li><a href="<?php echo esc_url( $brand['url'] ); ?>" target="_blank" rel="noopener"><?php echo esc_html( (string) preg_replace( '#^https://(www\.)?#', '', rtrim( $brand['url'], '/' ) ) ); ?><span class="screen-reader-text"> <?php esc_html_e( '(opens in a new tab)', 'nahnu-analytics-connector' ); ?></span></a></li>
		<?php endif; ?>
	</ul>
</section>
