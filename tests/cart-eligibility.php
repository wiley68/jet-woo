<?php
/** Run: php tests/cart-eligibility.php. Real Cart rendering/discovery with offline fixtures. */
require __DIR__ . '/basket-offers.php';
$cart_start = $checks;
$cart_scenarios = $scenarios;
define( 'JET_IMAGES_URI', '/synthetic/images' );
function esc_attr( $value ) { return htmlspecialchars( (string) $value, ENT_QUOTES, 'UTF-8' ); }
function esc_html( $value ) { return esc_attr( $value ); }
function esc_url( $value ) { return esc_attr( $value ); }
function cart_discover() { return offer_ajax( 'cart', false, 10, 0, array( 'jet_cart_discovery' => '1' ) ); }
function cart_render( $type ) {
	$GLOBALS['woocommerce'] = WC();
	$GLOBALS['basket_options']['jet_button_type'] = $type;
	$GLOBALS['basket_options']['jet_vnoska'] = 1;
	ob_start(); jet_credit_button_cart(); $html = ob_get_clean();
	$dom = new DOMDocument();
	$previous = libxml_use_internal_errors( true );
	$dom->loadHTML( '<?xml encoding="UTF-8">' . $html, LIBXML_NONET );
	libxml_clear_errors(); libxml_use_internal_errors( $previous );
	return array( $dom, new DOMXPath( $dom ) );
}
function cart_visible( $xpath, $channel ) {
	$nodes = $xpath->query( '//*[@data-jet-cart-channel="' . $channel . '"]' );
	basket_expect( 1 === $nodes->length, 'Missing/duplicated channel wrapper.' );
	return ! $nodes->item( 0 )->hasAttribute( 'hidden' );
}
offer_case( 'Cart buttons and popup can be rendered independently', function () {
	ob_start();
	jet_render_cart_buttons( array(), 1 );
	$buttons = ob_get_clean();
	ob_start();
	jet_render_cart_popup( 10 );
	$popup = ob_get_clean();
	basket_expect( false !== strpos( $buttons, 'data-jet-cart-schemes=' ) && 2 === preg_match_all( '/data-jet-cart-channel="jet(?:_card)?" hidden/', $buttons ), 'Button renderer lost its hidden preview.' );
	basket_expect( false === strpos( $buttons, 'id="jet-product-popup-container"' ) && false === strpos( $popup, 'id="btn_jet"' ), 'Shared renderers do not own separate UI fragments.' );
	basket_expect( 1 === substr_count( $popup, 'id="jet-product-popup-container"' ) && false !== strpos( $popup, 'value="10" selected' ), 'The popup lost its instance or initial term.' );
} );
foreach ( array( 'standard', 'wide' ) as $type ) {
	offer_case( "$type Cart HTML: independent previews, no tokens or state", function () use ( $type ) {
		$GLOBALS['basket_options']['jet_cart_show'] = 1; $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
		basket_owner_promos(); WC()->session = null;
		list( $dom, $xpath ) = cart_render( $type );
		$container = $dom->getElementById( 'jet-product-button-container' );
		$schemes = json_decode( $container->getAttribute( 'data-jet-cart-schemes' ), true );
		basket_valid( $schemes['jet'], '0.00', 10 ); basket_valid( $schemes['jet_card'], '0.00', 10 );
		basket_expect( cart_visible( $xpath, 'jet' ) && cart_visible( $xpath, 'jet_card' ), 'Valid channel hidden.' );
		basket_expect( '10' === $dom->getElementById( 'jet_vnoski_text' )->textContent && '100.00' === $dom->getElementById( 'jet_vnoska_card' )->textContent, 'Server preview was not rendered.' );
		basket_expect( 1 === $xpath->query( '//*[@id="jet-product-popup-container"]' )->length && 0 === WC()->cart->refreshes, 'SSR recreated totals or changed popup count.' );
		basket_expect( false === strpos( json_encode( $schemes ), 'jet_offer' ), 'Initial search minted a token.' );
		offer_clean();
	} );
	foreach ( array( 'jet', 'jet_card', 'neither' ) as $available ) {
		offer_case( "$type Cart HTML: only $available", function () use ( $type, $available ) {
			offer_reset( array( 83, 85 ) );
			$GLOBALS['basket_options']['jet_cart_show'] = 1;
			basket_promo( 83, 'jet' === $available ? '1.40' : ( 'jet_card' === $available ? '1.00' : '0.00' ) );
			list( $dom, $xpath ) = cart_render( $type );
			basket_expect( cart_visible( $xpath, 'jet' ) === ( 'jet' === $available ) && cart_visible( $xpath, 'jet_card' ) === ( 'jet_card' === $available ), 'One channel hid or enabled the other.' );
			offer_clean();
		} );
	}
}
offer_case( 'AJAX discovery refreshes once, finds different terms and issues no offer', function () {
	offer_reset( array( 83, 85 ) );
	$GLOBALS['basket_options']['jet_cart_show'] = 1; $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' ); WC()->session = null;
	$result = cart_discover();
	basket_expect( 'success' === $result['success'] && ! isset( $result['jet_offer'] ), 'Discovery issued an offer.' );
	basket_valid( $result['jet_schemes']['jet'], '1.40', 6 ); basket_valid( $result['jet_schemes']['jet_card'], '1.00', 3 );
	basket_expect( 1 === WC()->cart->refreshes, 'Totals were refreshed per candidate/channel.' );
	offer_clean();
} );
offer_case( '82 and a variation of 84 render both 0% schemes at 1499 EUR', function () {
	offer_reset( array( 82, 84 ), 1499 );
	$GLOBALS['offer_catalog'][8401] = $GLOBALS['offer_catalog'][84];
	$GLOBALS['offer_parents'][8401] = 84;
	WC()->cart->items[1]['variation_id'] = 8401;
	WC()->cart->items[1]['data'] = new WC_Product_Variation( 8401 );
	$GLOBALS['basket_options']['jet_cart_show'] = 1;
	$GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_owner_promos();
	basket_promo( 8401, '-1.00', '10' );
	list( $dom, $xpath ) = cart_render( 'standard' );
	$schemes = json_decode( $dom->getElementById( 'jet-product-button-container' )->getAttribute( 'data-jet-cart-schemes' ), true );
	foreach ( array( 'jet', 'jet_card' ) as $channel ) {
		basket_valid( $schemes[$channel], '0.00', 10 );
		basket_expect( cart_visible( $xpath, $channel ), 'Valid channel hidden in PHP markup.' );
		basket_expect( '1499.00' === $schemes[$channel]['calculation']['jet_priceall']
			&& '149.90' === $schemes[$channel]['calculation']['jet_vnoska'], 'Wrong scenario amounts.' );
	}
	basket_expect( WC()->cart->get_cart_hash() === $schemes['cart_hash'], 'Preview must identify the Cart used by the native WooCommerce fragment response.' );
	basket_expect( $schemes === cart_discover()['jet_schemes'], 'AJAX discovery disagreed with the server render.' );
	basket_expect( array( '82', '84' ) === array_values( array_unique( array_column( $GLOBALS['wpdb']->calls, 0 ) ) ), 'Cart looked up the variation instead of its parent.' );
	offer_clean();
} );
offer_case( 'Owner 82/83 and 83/standard discover independently', function () {
	foreach ( array( array( 82, 83 ), array( 83, 85 ) ) as $ids ) {
		offer_reset( $ids ); basket_owner_promos();
		$GLOBALS['basket_options']['jet_cart_show'] = 1; $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
		$result = cart_discover();
		basket_valid( $result['jet_schemes']['jet'], '1.40', 3 );
		basket_valid( $result['jet_schemes']['jet_card'], '1.00', 82 === $ids[0] ? 3 : 10 );
		offer_clean();
	}
} );
offer_case( '125 EUR rule and Card installment floor choose separate initial terms', function () {
	offer_reset( array( 85 ), 80 ); $GLOBALS['basket_options']['jet_cart_show'] = 1;
	$result = cart_discover();
	basket_valid( $result['jet_schemes']['jet'], '1.40', 9 ); basket_valid( $result['jet_schemes']['jet_card'], '1.00', 3 );
	foreach ( array( array( 124.99, 9 ), array( 125, 12 ) ) as $case ) {
		offer_reset( array( 85 ), $case[0] ); $GLOBALS['basket_options']['jet_cart_show'] = 1;
		$result = cart_discover(); basket_valid( $result['jet_schemes']['jet'], '1.40', $case[1] );
	}
	offer_clean();
} );
offer_case( 'Initial display preserves PHP rounding at half cents', function () {
	offer_reset( array( 85 ), 200.75 );
	$GLOBALS['basket_options']['jet_cart_show'] = 1; $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	$GLOBALS['basket_options']['jet_purcent'] = $GLOBALS['basket_options']['jet_purcent_card'] = 0;
	$result = cart_discover();
	basket_expect( '20.08' === $result['jet_schemes']['jet']['calculation']['jet_vnoska'] && '20.08' === $result['jet_schemes']['jet_card']['calculation']['jet_vnoska'], 'Initial preview changed existing rounding.' );
	list( $dom ) = cart_render( 'wide' );
	basket_expect( '20.08' === $dom->getElementById( 'jet_vnoska' )->textContent, 'SSR and AJAX preview rounding differ.' );
	offer_clean();
} );
offer_case( 'Discovery observes Cart changes without altering submission state', function () {
	$GLOBALS['basket_options']['jet_cart_show'] = 1; basket_owner_promos();
	$first = cart_discover();
	WC()->cart->items[1]['product_id'] = 83; WC()->cart->items[0]['quantity'] = 2;
	WC()->cart->items[0]['variation_id'] = 8201;
	WC()->cart->adjustments = array( 'shipping_total' => 5, 'shipping_tax' => 1, 'fees' => 2, 'discount_total' => 50, 'discount_tax' => 10, 'coupons' => array( 'synthetic' ) );
	WC()->cart->total = 948;
	$GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	$next = cart_discover();
	basket_expect( '1000.00' === $first['jet_priceall'] && '948.00' === $next['jet_priceall'], 'Discovery reused an old total.' );
	basket_expect( 1 === preg_match( '/^[a-f0-9]{64}$/D', $first['jet_schemes']['source'] ) && $first['jet_schemes']['source'] !== $next['jet_schemes']['source'], 'Preview identity did not reflect the authoritative source.' );
	basket_valid( $next['jet_schemes']['jet'], '1.40', 3 );
	basket_expect( 2 === WC()->cart->refreshes, 'Wrong refresh count.' );
	offer_clean();
} );
offer_case( 'Discovery activation, EUR, minimum, nonce and mode boundaries', function () {
	$GLOBALS['basket_options']['jet_cart_show'] = 1;
	$GLOBALS['basket_options']['jet_card_in'] = 0;
	$result = cart_discover(); basket_expect( null === $result['jet_schemes']['jet_card'] && $result['jet_schemes']['jet']['valid'], 'Card activation ignored.' );
	$GLOBALS['basket_options']['jet_cart_show'] = 0;
	$result = cart_discover(); basket_expect( null === $result['jet_schemes']['jet'] && null === $result['jet_schemes']['jet_card'], 'Cart activation ignored.' );
	$GLOBALS['basket_options']['jet_cart_show'] = 1;
	$GLOBALS['basket_options']['jet_minprice'] = 1001;
	$result = cart_discover(); basket_expect( 'no_scheme' === $result['jet_schemes']['jet']['reason'], 'Minimum ignored.' );
	$GLOBALS['basket_currency'] = 'BGN'; basket_expect( 'non_eur_currency' === cart_discover()['code'], 'EUR boundary ignored.' );
	$GLOBALS['basket_currency'] = 'EUR';
	basket_expect( 'bad_nonce' === offer_ajax( 'cart', false, 10, 0, array( 'jet_cart_discovery' => '1', 'security' => 'invalid' ) )['code'], 'Discovery nonce bypass.' );
	basket_expect( 'invalid_offer_context' === offer_ajax( 'cart', false, 10, 0, array( 'jet_cart_discovery' => 'other' ) )['code'], 'Unexpected discovery mode accepted.' );
	offer_clean();
} );
echo 'PASS Cart PHP: ' . ( $scenarios - $cart_scenarios ) . ' scenarios, ' . ( $checks - $cart_start ) . " assertions; real rendering/discovery, no offer/order/submission effects.\n";
