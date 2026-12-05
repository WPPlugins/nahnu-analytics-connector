<?php
/**
 * Removes the connector's settings and its scheduled tasks.
 *
 * @package NahnuAnalyticsConnector
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

require_once __DIR__ . '/includes/class-nahnu-analytics-connector.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-proxy.php';

Nahnu_Analytics_Connector_Proxy::unschedule();
Nahnu_Analytics_Connector_Proxy::forget();
delete_option( 'nahnu_analytics_connector' );
delete_option( 'nahnu_analytics_connector_names' );
delete_option( 'nahnu_analytics_connector_brand' );
delete_option( 'nahnu_analytics_connector_proxies' );
delete_option( 'nahnu_analytics_connector_indexnow_key' );
delete_option( 'nahnu_analytics_connector_indexnow_last' );
wp_clear_scheduled_hook( 'nahnu_analytics_connector_indexnow' );
delete_option( 'nahnu_analytics_connector_audit' );
delete_option( 'nahnu_analytics_connector_links' );
delete_option( 'nahnu_analytics_connector_proxy_bunny' );
delete_option( 'nahnu_analytics_connector_llms_bunny' );
delete_option( 'nahnu_analytics_connector_audit_sent' );
wp_clear_scheduled_hook( 'nahnu_analytics_connector_audit_run' );
wp_clear_scheduled_hook( 'nahnu_analytics_connector_links_check' );
