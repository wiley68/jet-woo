<?php
/** Run: php tests/checkout-eligibility.php. Real availability/forms/Blocks wrappers, offline WC objects. */
namespace Automattic\WooCommerce\Blocks\Payments\Integrations {
	abstract class AbstractPaymentMethodType { protected $name, $settings; }
}
namespace {
function did_action( $name ) { return $GLOBALS['checkout_loaded'] ?? 1; }
require __DIR__ . '/cart-eligibility.php';
require dirname( __DIR__ ) . '/class-jet-payment-gateway-blocks.php';
require dirname( __DIR__ ) . '/class-jet-card-payment-gateway-blocks.php';
$checkout_checks = $checks;
$checkout_scenarios = $scenarios;
function checkout_gateway( $card ) { return $card ? new Jet_Card_Payment_Gateway() : new Jet_Payment_Gateway(); }
function checkout_form( $card ) {
	$GLOBALS['woocommerce'] = WC();
	ob_start(); checkout_gateway( $card )->payment_fields(); $html = ob_get_clean();
	$dom = new DOMDocument(); $previous = libxml_use_internal_errors( true );
	$dom->loadHTML( '<?xml encoding="UTF-8">' . $html, LIBXML_NONET );
	libxml_clear_errors(); libxml_use_internal_errors( $previous );
	return array( $dom, new DOMXPath( $dom ) );
}
offer_case( 'Each gateway retains its own found initial term and full form', function () {
	offer_reset( array( 83, 85 ) );
	$GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' );
	WC()->session = null;
	foreach ( array( false, true ) as $card ) {
		$term = $card ? 3 : 6; $prefix = $card ? 'jet_card_' : 'jet_'; $panel = $card ? 'jet_panel_card' : 'jet_panel';
		basket_expect( checkout_gateway( $card )->is_available(), 'Available channel was hidden.' );
		list( $dom, $xpath ) = checkout_form( $card );
		basket_expect( $dom->getElementById( $panel )->getAttribute( 'data-jet-initial-term' ) === (string) $term, 'Form initial term differs from availability.' );
		basket_expect( $xpath->query( '//*[@id="' . $prefix . 'vnoski"]/option[@selected]' )->item( 0 )->getAttribute( 'value' ) === (string) $term, 'Wrong selected term.' );
		basket_expect( 10 === $xpath->query( '//*[@id="' . $prefix . 'vnoski"]/option' )->length && $dom->getElementById( $prefix . 'parva' ), 'Financial controls were removed.' );
		basket_expect( '' === $dom->getElementById( $prefix . 'offer' )->getAttribute( 'value' ), 'Preview minted a signed offer.' );
		basket_expect( 1 === preg_match( '/^[a-f0-9]{64}$/D', $dom->getElementById( $panel )->getAttribute( 'data-jet-checkout-source' ) ), 'Missing source identity.' );
	}
	basket_expect( 0 === WC()->cart->refreshes, 'Availability or rendering recursively refreshed totals.' );
	offer_clean();
} );
foreach ( array( 'jet', 'jet_card', 'neither' ) as $available ) {
	offer_case( "Independent availability: $available", function () use ( $available ) {
		offer_reset( array( 83, 85 ) );
		basket_promo( 83, 'jet' === $available ? '1.40' : ( 'jet_card' === $available ? '1.00' : '0.00' ) );
		basket_expect( checkout_gateway( false )->is_available() === ( 'jet' === $available ), 'Wrong JET availability.' );
		basket_expect( checkout_gateway( true )->is_available() === ( 'jet_card' === $available ), 'Wrong Card availability.' );
		basket_expect( checkout_gateway( false )->is_available() === ( 'jet' === $available ), 'Card check changed JET availability.' );
		offer_clean();
	} );
}
offer_case( 'Valid configured term and 125 boundary', function () {
	foreach ( array( array( 124.99, 9 ), array( 125, 12 ), array( 1000, 12 ) ) as $case ) {
		offer_reset( array( 85 ), $case[0] );
		foreach ( array( false, true ) as $card ) {
			basket_valid( jet_checkout_initial_scheme( $card ), $card ? '1.00' : '1.40', $case[1] );
			basket_expect( checkout_gateway( $card )->is_available(), 'Valid initial scheme unavailable.' );
		}
	}
	offer_clean();
} );
offer_case( 'Low amount finds a separate Card fallback after its installment constraint', function () {
	offer_reset( array( 85 ), 80 );
	basket_valid( jet_checkout_initial_scheme( false ), '1.40', 9 );
	basket_valid( jet_checkout_initial_scheme( true ), '1.00', 3 );
	basket_expect( checkout_gateway( false )->is_available() && checkout_gateway( true )->is_available(), 'One installment constraint blocked both channels.' );
	offer_clean();
} );
offer_case( 'Enabled, Card flag, currency, minimum and maximum gates', function () {
	foreach ( array( false, true ) as $card ) {
		$gateway = checkout_gateway( $card ); $gateway->enabled = 'no'; basket_expect( ! $gateway->is_available(), 'Enabled gate ignored.' );
		$gateway->enabled = 'yes'; $gateway->max_amount = 999.99; basket_expect( ! $gateway->is_available(), 'Maximum ignored.' );
		$gateway->max_amount = 1000; basket_expect( $gateway->is_available(), 'Inclusive maximum rejected.' );
		$GLOBALS['basket_options']['jet_minprice'] = 1000.01; basket_expect( ! $gateway->is_available(), 'Administrative minimum ignored.' );
		$GLOBALS['basket_options']['jet_minprice'] = 75;
		$GLOBALS['basket_currency'] = 'BGN'; basket_expect( ! $gateway->is_available(), 'Effective currency ignored.' );
		$GLOBALS['basket_currency'] = 'EUR'; $GLOBALS['basket_options']['woocommerce_currency'] = 'USD'; basket_expect( ! $gateway->is_available(), 'Base currency ignored.' );
		$GLOBALS['basket_options']['woocommerce_currency'] = 'EUR';
	}
	$GLOBALS['basket_options']['jet_card_in'] = 0;
	basket_expect( checkout_gateway( false )->is_available() && ! checkout_gateway( true )->is_available(), 'Card flag affected JET.' );
	$GLOBALS['basket_options']['jet_status_in'] = 0;
	basket_expect( ! checkout_gateway( false )->is_available() && ! checkout_gateway( true )->is_available(), 'Master status ignored.' );
	offer_clean();
} );
offer_case( 'Missing, empty and early Cart context fail closed without totals recursion', function () {
	$cart = WC()->cart;
	WC()->cart = null;
	basket_expect( ! checkout_gateway( false )->is_available() && ! checkout_gateway( true )->is_available(), 'Missing Cart was available.' );
	WC()->cart = $cart; $cart->items = array();
	basket_expect( ! checkout_gateway( false )->is_available(), 'Empty source was available.' );
	offer_reset(); $GLOBALS['checkout_loaded'] = 0;
	basket_expect( checkout_gateway( false )->is_available(), 'Already valid early Cart was artificially restricted.' );
	WC()->cart->total = 0; basket_expect( ! checkout_gateway( false )->is_available(), 'Early incomplete Cart used a valid fallback.' );
	unset( $GLOBALS['checkout_loaded'] );
	basket_expect( 0 === WC()->cart->refreshes, 'Availability invoked calculate_totals.' );
	offer_clean();
} );
offer_case( 'No request cache hides changed promotions, defaults or Cart data', function () {
	offer_reset( array( 83, 85 ) ); $gateway = checkout_gateway( false );
	basket_expect( $gateway->is_available(), 'Initial standard basket failed.' );
	basket_promo( 83, '1.00' ); basket_expect( ! $gateway->is_available(), 'Changed filter was cached.' );
	$GLOBALS['wpdb']->rows = array(); $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_expect( jet_checkout_initial_scheme()['calculation']['jet_vnoski'] === 10, 'Changed preferred term was cached.' );
	WC()->cart->total = 74.99; basket_expect( ! $gateway->is_available(), 'Changed Cart was cached.' );
	offer_clean();
} );
offer_case( 'Shared Blocks availability is independent and read-only', function () {
	offer_reset( array( 83, 85 ) ); basket_promo( 83, '1.00' ); WC()->session = null;
	$jet = new Jet_Payment_Gateway_Blocks(); $jet->initialize();
	$card = new Jet_Card_Payment_Gateway_Blocks(); $card->initialize();
	basket_expect( ! $jet->is_active() && $card->is_active(), 'Blocks wrappers bypassed shared availability.' );
	$GLOBALS['wpdb']->rows = array(); basket_promo( 83, '1.40' );
	basket_expect( $jet->is_active() && ! $card->is_active(), 'Blocks retained stale availability.' );
	basket_expect( 0 === WC()->cart->refreshes, 'Blocks availability refreshed totals.' );
	offer_clean();
} );
offer_case( 'Found Classic term issues current HMAC and rejects exact invalid changes', function () {
	offer_reset( array( 83, 85 ) );
	$GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' );
	foreach ( array( false, true ) as $card ) {
		$scheme = jet_checkout_initial_scheme( $card );
		$quote = offer_ajax( 'checkout_classic', $card, $scheme['calculation']['jet_vnoski'] );
		basket_expect( 'success' === $quote['success'] && $quote['jet_offer'], 'Found initial term failed to issue an offer.' );
		$payload = offer_payload( $quote ); $gateway = checkout_gateway( $card ); $_POST = $payload;
		basket_expect( $gateway->validate_fields(), 'Valid signed initial scheme rejected.' );
		$prefix = $card ? 'jet_card_' : 'jet_'; $_POST[$prefix . 'vnoski_input'] = 10;
		basket_expect( ! $gateway->validate_fields(), 'Unsigned term change accepted.' );
		$invalid = offer_ajax( 'checkout_classic', $card, 10 );
		basket_expect( 'excluded' === $invalid['code'] && ! isset( $invalid['jet_offer'] ), 'Exact recalculation substituted another term.' );
	}
	offer_clean();
} );
echo 'PASS Checkout PHP: ' . ( $scenarios - $checkout_scenarios ) . ' scenarios, ' . ( $checks - $checkout_checks ) . " assertions; independent Classic/Blocks availability, form terms, HMAC and no initial side effects.\n";
}
