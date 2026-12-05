<?php
/**
 * Plugin Name:       Nahnu Analytics Connector
 * Plugin URI:        https://www.nahnuanalytics.com/docs/nahnu-analytics-connector/
 * Description:       The client plugin for Nahnu Analytics (https://www.nahnuanalytics.com/): connects this site to the Nahnu Analytics plugin your agency runs. Adds the cookie-free tracking script (optionally served from this site, past ad blockers) and records shop orders, donations, form sends and 404 pages.
 * Version:           1.0.1
 * Requires at least: 6.4
 * Requires PHP:      8.0
 * Author:            Ja1me4
 * Author URI:        https://www.nahnuanalytics.com/
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       nahnu-analytics-connector
 *
 * @package NahnuAnalyticsConnector
 */

declare(strict_types=1);

defined( 'ABSPATH' ) || exit;

define( 'NAHNU_ANALYTICS_CONNECTOR_VERSION', '1.0.1' );
define( 'NAHNU_ANALYTICS_CONNECTOR_FILE', __FILE__ );

require_once __DIR__ . '/includes/class-nahnu-analytics-connector.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-proxy.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-brand.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-commerce.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-surecart.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-stores.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-givewp.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-forms.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-grids.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-events.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-stats.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-indexnow.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-llms.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-audit.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-consent.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-history.php';
require_once __DIR__ . '/includes/class-nahnu-analytics-connector-short-links.php';

register_deactivation_hook( __FILE__, array( 'Nahnu_Analytics_Connector_Proxy', 'unschedule' ) );
register_deactivation_hook( __FILE__, array( 'Nahnu_Analytics_Connector_Llms', 'unschedule' ) );

Nahnu_Analytics_Connector::instance()->boot();
