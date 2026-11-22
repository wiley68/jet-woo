<?php
/** Offline Cart Blocks PHP/Store API contract and browser fixture. */
ob_start();
require __DIR__ . '/cart-eligibility.php';
$classic_output = ob_get_clean();

interface JetTestCartIntegration {
	public function get_name();
	public function initialize();
	public function get_script_handles();
	public function get_editor_script_handles();
	public function get_script_data();
}
class JetTestCartSchema { const IDENTIFIER = 'cart'; }
class JetTestTokenSession {}
class_alias( JetTestCartIntegration::class, 'Automattic\WooCommerce\Blocks\Integrations\IntegrationInterface' );
class_alias( JetTestCartSchema::class, 'Automattic\WooCommerce\StoreApi\Schemas\V1\CartSchema' );
class_alias( JetTestTokenSession::class, 'Automattic\WooCommerce\StoreApi\SessionHandler' );

define( 'JET_PLUGIN_DIR', dirname( __DIR__ ) );
define( 'JET_JS_URI', '/synthetic/js/' );
function woocommerce_store_api_register_endpoint_data( $args ) { $GLOBALS['cart_extension'] = $args; }
function register_block_type( $name, $args ) { $GLOBALS['cart_block_type'] = array( $name, $args ); }
function wp_register_script( $handle, $src, $deps, $version, $footer ) { $GLOBALS['cart_scripts'][ $handle ] = func_get_args(); }
function wp_script_is( $handle, $status ) { return isset( $GLOBALS['cart_scripts'][ $handle ] ); }
function admin_url( $path ) { return '/offline'; }
function did_action( $name ) { return $GLOBALS['cart_actions'][ $name ] ?? 0; }
require JET_INCLUDES_DIR . '/jet-cart-blocks.php';

function blocks_owner_cart() {
	basket_reset();
	offer_reset( array( 82, 84 ), 1499 );
	$GLOBALS['cart_actions'] = array( 'woocommerce_after_calculate_totals' => 1 );
	$GLOBALS['basket_options']['jet_cart_show'] = 1;
	$GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	$GLOBALS['basket_options']['jet_vnoska'] = 1;
	$GLOBALS['offer_catalog'][8401] = $GLOBALS['offer_catalog'][84];
	$GLOBALS['offer_parents'][8401] = 84;
	WC()->cart->items[1]['variation_id'] = 8401;
	WC()->cart->items[1]['data'] = new WC_Product_Variation( 8401 );
	basket_owner_promos();
	basket_promo( 8401, '-1.00', '10' );
}

if ( '--fixture' === ( $argv[1] ?? null ) ) {
	blocks_owner_cart();
	$settings = ( new Jet_Cart_Blocks() )->get_script_data();
	ob_start();
	jet_cart_blocks_render_popup();
	$popup = ob_get_clean();
	echo wp_json_encode( array(
		'settings' => $settings, 'popup' => $popup,
		'extension' => jet_cart_blocks_store_data(), 'preview' => cart_discover()['jet_schemes'],
	) );
	exit;
}

$start_checks = $checks;
$start_scenarios = $scenarios;
offer_case( 'Cart-only integration registers forced child and acyclic, versioned assets', function () {
	blocks_owner_cart();
	$integration = new Jet_Cart_Blocks();
	$integration->initialize();
	$settings = $integration->get_script_data();
	list( $name, $args ) = $GLOBALS['cart_block_type'];
	$handle = $integration->get_script_handles()[0];
	list( , $src, $deps, $version, $footer ) = $GLOBALS['cart_scripts'][ $handle ];
	basket_expect( $name === 'jetcredit/cart-financing' && $settings['metadata']['name'] === $name
		&& $args['parent'] === array( 'woocommerce/cart-totals-block' ) && true === $args['attributes']['lock']['default']['remove'], 'Cart Totals forced metadata is incomplete.' );
	basket_expect( $deps === array( 'jet_cart_js', 'wc-blocks-checkout', 'wc-blocks-data-store', 'wc-settings', 'wp-element', 'wp-data', 'wp-blocks' )
		&& $footer && $version === filemtime( JET_PLUGIN_DIR . '/js/jetcredit_cart_blocks.js' ), 'Asset dependencies or version changed.' );
	basket_expect( false === strpos( wp_json_encode( $settings ), 'nonce' ) && ! empty( $settings['config']['available'] ), 'Public settings include an AJAX nonce or disable EUR.' );
	basket_expect( 2 === preg_match_all( '/data-jet-cart-channel="jet(?:_card)?" hidden/', $settings['buttons'] )
		&& false === strpos( $settings['buttons'], 'jet_alert_overlay' ), 'Buttons duplicate overlay or are not hidden before discovery.' );
	$GLOBALS['basket_options']['jet_button_type'] = 'wide';
	$GLOBALS['basket_options']['jet_card_in'] = 0;
	$wide = $integration->get_script_data()['buttons'];
	basket_expect( false !== strpos( $wide, 'jet_wide_button' ) && false === strpos( $wide, 'btn_jet_card' ), 'Wide/Card settings ignored.' );
	ob_start(); jet_cart_blocks_render_popup(); $popup = ob_get_clean();
	basket_expect( 1 === substr_count( $popup, 'id="jet-product-popup-container"' ) && 1 === substr_count( $popup, 'id="jet_alert_overlay"' ), 'Shared popup/overlay missing or duplicated.' );
	$GLOBALS['cart_actions']['woocommerce_after_cart_totals'] = 1;
	ob_start(); jet_cart_blocks_render_popup(); $mixed = ob_get_clean();
	basket_expect( '' === $mixed, 'Mixed Cart rendering emits a second popup.' );
	offer_clean();
} );

offer_case( 'Store API fingerprint shares the authoritative Cart snapshot and exports one field', function () {
	blocks_owner_cart();
	$extension = $GLOBALS['cart_extension'];
	basket_expect( 'cart' === $extension['endpoint'] && 'jetcredit' === $extension['namespace']
		&& array( 'source' ) === array_keys( $extension['schema_callback']() ), 'Wrong endpoint or extension schema.' );
	$GLOBALS['cart_actions']['woocommerce_after_calculate_totals'] = 0;
	basket_expect( array() === $extension['data_callback'](), 'Fingerprint was advertised before WooCommerce totals.' );
	$GLOBALS['cart_actions']['woocommerce_after_calculate_totals'] = 1;
	$data = $extension['data_callback']();
	basket_expect( array( 'source' ) === array_keys( $data ) && 0 === WC()->cart->refreshes, 'Store callback disclosed data or recalculated totals.' );
	$preview = cart_discover()['jet_schemes'];
	basket_expect( $data['source'] === $preview['source'], 'Store API and discovery identified different snapshots.' );
	foreach ( array( 'jet', 'jet_card' ) as $channel ) {
		basket_valid( $preview[ $channel ], '0.00', 10 );
		basket_expect( '149.90' === $preview[ $channel ]['calculation']['jet_vnoska'], 'Wrong zero-percent installment.' );
	}
	basket_expect( array( '82', '84' ) === array_values( array_unique( array_column( $GLOBALS['wpdb']->calls, 0 ) ) ), 'Basket looked up the variation instead of parent 84.' );
	foreach ( array( 'variation_id' => 8402, 'quantity' => 2, 'product_id' => 83 ) as $field => $value ) {
		$original = WC()->cart->items[1][ $field ];
		WC()->cart->items[1][ $field ] = $value;
		basket_expect( $data !== jet_cart_blocks_store_data(), "Same total with a different $field retained its fingerprint." );
		WC()->cart->items[1][ $field ] = $original;
	}
	foreach ( array( 'coupons' => array( 'offline' ), 'shipping_total' => 20, 'fees' => 10 ) as $field => $value ) {
		WC()->cart->adjustments = array( $field => $value );
		basket_expect( $data !== jet_cart_blocks_store_data(), "$field did not change the fingerprint." );
	}
	offer_clean();
} );

offer_case( 'Unavailable Cart contexts publish no financial source', function () {
	blocks_owner_cart();
	WC()->session = new JetTestTokenSession();
	basket_expect( array() === jet_cart_blocks_store_data(), 'Cart-Token context accepted for cookie-session AJAX.' );
	WC()->session = new JetBasketOfferSession();
	$GLOBALS['basket_currency'] = 'USD';
	basket_expect( array() === jet_cart_blocks_store_data(), 'Non-EUR fingerprint exposed.' );
	$GLOBALS['basket_currency'] = 'EUR';
	WC()->cart->total = 74.99;
	basket_expect( array() === jet_cart_blocks_store_data(), 'Below-minimum Cart advertised a source.' );
	WC()->cart->total = 75.0;
	basket_expect( isset( jet_cart_blocks_store_data()['source'] ), 'Inclusive minimum rejected.' );
	$GLOBALS['basket_options']['jet_cart_show'] = 0;
	basket_expect( array() === jet_cart_blocks_store_data(), 'Cart settings ignored.' );
	$GLOBALS['basket_options']['jet_cart_show'] = 1;
	WC()->cart->items = array();
	basket_expect( array() === jet_cart_blocks_store_data(), 'Empty Cart advertised a source.' );
	offer_clean();
} );

offer_case( 'Guarded exact calculation signs the confirmed source and rejects old sources at quote and submission', function () {
	blocks_owner_cart();
	$source = jet_cart_blocks_store_data()['source'];
	$result = offer_ajax( 'cart', false, 10, 0, array( 'jet_expected_source' => $source ) );
	basket_expect( 'success' === $result['success'] && ! empty( $result['jet_offer'] )
		&& '1499.00' === $result['jet_priceall'] && '149.90' === $result['jet_vnoska'], 'Current exact source was rejected.' );
	$legacy = offer_ajax( 'cart' );
	$legacy_payload = offer_decoded( $legacy['jet_offer'] );
	$blocks_payload = offer_decoded( $result['jet_offer'] );
	unset( $legacy_payload['issued'], $legacy_payload['expires'], $blocks_payload['issued'], $blocks_payload['expires'] );
	basket_expect( $legacy_payload === $blocks_payload, 'Guard changed the HMAC V1 payload.' );
	$submission = offer_payload( $result );
	unset( $submission['jet_expected_source'] );
	jet_validate_submission_financing( $submission, 'cart' );
	WC()->cart->adjustments['fees'] = 20;
	$_POST = $submission;
	basket_expect( 'unsuccess' === offer_json( 'jet_send_card' )['success'], 'Signed offer was sent after source changed.' );
	foreach ( array( $source, array( $source ), '' ) as $stale ) {
		$refusal = offer_ajax( 'cart', false, 10, 0, array( 'jet_expected_source' => $stale ) );
		basket_expect( 'stale_cart_source' === $refusal['code'] && empty( $refusal['jet_offer'] ), 'Stale or malformed source issued an offer.' );
	}
	offer_clean();
} );

offer_case( 'Different promo rates reject an explicit term while discovery picks separate permitted terms', function () {
	blocks_owner_cart();
	offer_reset( array( 82, 83 ), 1499 );
	basket_owner_promos();
	$source = jet_cart_blocks_store_data()['source'];
	$schemes = cart_discover()['jet_schemes'];
	basket_expect( $schemes['source'] === $source, 'Discovery discarded a legitimate mixed basket source.' );
	basket_valid( $schemes['jet'], '1.40', 3 );
	basket_valid( $schemes['jet_card'], '1.00', 3 );
	$denied = offer_ajax( 'cart', false, 10, 0, array( 'jet_expected_source' => $source ) );
	basket_expect( 'different_rates' === $denied['code'] && empty( $denied['jet_offer'] ), 'Explicit invalid term silently fell back.' );
	offer_reset( array( 83, 85 ), 1499 );
	basket_promo( '*', '-1.00', '10' );
	basket_promo( 83, '1.00', '3' );
	$schemes = cart_discover()['jet_schemes'];
	basket_valid( $schemes['jet'], '1.40', 6 );
	basket_valid( $schemes['jet_card'], '1.00', 3 );
	offer_clean();
} );

printf( "PASS Cart Blocks PHP: %d assertions across %d scenarios.\n", $checks - $start_checks, $scenarios - $start_scenarios );
