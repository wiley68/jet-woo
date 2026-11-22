<?php
/** Run: php tests/basket-eligibility.php. Pure eligibility, no runtime side effects. */
function WC() { basket_forbidden(); }
function wp_salt( ...$args ) { basket_forbidden(); }
function wp_create_nonce( ...$args ) { basket_forbidden(); }
function wp_send_json( ...$args ) { basket_forbidden(); }
function wp_mail( ...$args ) { basket_forbidden(); }
function update_option( ...$args ) { basket_forbidden(); }
function delete_option( ...$args ) { basket_forbidden(); }
function wp_schedule_single_event( ...$args ) { basket_forbidden(); }
function wc_create_order( ...$args ) { basket_forbidden(); }
class WC_Order {
	public function __construct() { basket_forbidden(); }
}

require __DIR__ . '/basket-bootstrap.php';

basket_case( 'Single product without a filter and unchanged bank formula', function () {
	$source = basket_source( array( 85 ) );
	$result = jet_check_basket_scheme( $source, 'jet', 12 );
	basket_valid( $result, '1.40', 12 );
	basket_expect( $result['calculation'] === jet_financial_calculation( 1000, 0, 12, 1.4 ), 'Calculator contract changed.' );
	basket_expect( '97.33' === number_format( $result['calculation']['jet_vnoska'], 2, '.', '' ) && 1168.0 === $result['calculation']['jet_obshto'], 'Bank rounding/formula changed.' );
	basket_valid( jet_check_basket_scheme( $source, 'jet_card', 12 ), '1.00', 12 );
} );
basket_case( 'One promotional product and two zero-rate owner products', function () {
	basket_owner_promos();
	foreach ( array( 'jet', 'jet_card' ) as $channel ) {
		basket_valid( jet_check_basket_scheme( basket_source( array( 82 ) ), $channel, 10 ), '0.00', 10 );
		$result = jet_check_basket_scheme( basket_source( array( 82, 84 ) ), $channel, 10 );
		basket_valid( $result, '0.00', 10 );
		basket_expect( 0.0 === $result['calculation']['jet_glp'] && 0.0 === $result['calculation']['jet_gpr'] && 1000.0 === $result['calculation']['jet_obshto'], 'Zero-interest results changed.' );
	}
} );
basket_case( 'Different promotions: owner 82/83 and 84/83', function () {
	basket_owner_promos();
	foreach ( array( array( 82, 83 ), array( 84, 83 ) ) as $ids ) {
		foreach ( array( 'jet', 'jet_card' ) as $channel ) { basket_invalid( jet_check_basket_scheme( basket_source( $ids ), $channel, 10 ), 'different_rates' ); }
	}
} );
basket_case( 'Equal promotional and standard rates, including 1.4/1.40', function () {
	basket_promo( 82, '1.40', '10' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 82, 85 ) ), 'jet', 10 ), '1.40', 10 );
	$GLOBALS['basket_options']['jet_purcent'] = '1.40';
	basket_valid( jet_check_basket_scheme( basket_source( array( 82, 85 ) ), 'jet', '10' ), '1.40', 10 );
} );
basket_case( 'Different rates stay invalid even with identical rounded installments', function () {
	basket_promo( 82, '0.00', '3' ); basket_promo( 83, '0.01', '3' );
	$zero = jet_financial_calculation( 75.02, 0, 3, 0 );
	$other = jet_financial_calculation( 75.02, 0, 3, 0.01 );
	basket_expect( number_format( $zero['jet_vnoska'], 2, '.', '' ) === number_format( $other['jet_vnoska'], 2, '.', '' ), 'Fixture must have equal displayed installments.' );
	basket_invalid( jet_check_basket_scheme( basket_source( array( 82, 83 ), 75.02 ), 'jet', 3 ), 'different_rates' );
} );
basket_case( 'Independent owner 83/standard eligibility', function () {
	basket_owner_promos();
	$source = basket_source( array( 83, 85 ) );
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 10 ), 'different_rates' );
	basket_valid( jet_check_basket_scheme( $source, 'jet_card', 10 ), '1.00', 10 );
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 10 ), 'different_rates' );
} );
basket_case( 'Zero promotion versus standard is not uniform', function () {
	basket_owner_promos();
	foreach ( array( 'jet', 'jet_card' ) as $channel ) { basket_invalid( jet_check_basket_scheme( basket_source( array( 82, 85 ) ), $channel, 10 ), 'different_rates' ); }
} );
basket_case( 'Exclusion affects only its term and has precedence over a mismatch', function () {
	basket_promo( 82, '0.00' ); basket_promo( 83, '1.00' ); basket_promo( 84, '-1.00', '10' );
	foreach ( array( 'jet', 'jet_card' ) as $channel ) { basket_invalid( jet_check_basket_scheme( basket_source( array( 82, 83, 84 ) ), $channel, 10 ), 'excluded' ); }
	basket_invalid( jet_check_basket_scheme( basket_source( array( 84 ) ), 'jet', 10 ), 'excluded' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 84 ) ), 'jet', 12 ), '1.40', 12 );
} );
basket_case( 'Specific overrides global; first applicable ID wins', function () {
	basket_promo( '*', '-1.00', '10', array( 'id' => 1 ) );
	basket_promo( 82, '1.00', '10', array( 'id' => 50 ) );
	basket_promo( 82, '0.00', '10', array( 'id' => 20 ) );
	basket_valid( jet_check_basket_scheme( basket_source( array( 82 ) ), 'jet', 10 ), '0.00', 10 );
	basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ) ), 'jet', 10 ), 'excluded' );
} );
basket_case( 'Specific exclusion does not fall back to a valid global row', function () {
	basket_promo( '*', '0.00' ); basket_promo( 82, '-1.00', '10' );
	basket_invalid( jet_check_basket_scheme( basket_source( array( 82 ) ), 'jet', 10 ), 'excluded' );
} );
basket_case( 'Global rate applies separately to every unmatched product', function () {
	basket_promo( '*', '0.00', '10' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 82, 84, 85 ) ), 'jet_card', 10 ), '0.00', 10 );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 0 ) === array( '82', '84', '85' ), 'Global lookup bypassed individual IDs.' );
} );
basket_case( 'Inclusive start/end and inactive dates', function () {
	foreach ( array( 'jet_product_start', 'jet_product_end' ) as $field ) {
		$GLOBALS['wpdb']->rows = array();
		basket_promo( 82, '0.00', '10', array( $field => $GLOBALS['wpdb']->today ) );
		basket_valid( jet_check_basket_scheme( basket_source( array( 82 ) ), 'jet', 10 ), '0.00', 10 );
	}
	foreach ( array( array( 'jet_product_start' => '2026-06-16 00:00:00' ), array( 'jet_product_end' => '2026-06-14 23:59:59' ) ) as $dates ) {
		$GLOBALS['wpdb']->rows = array();
		basket_promo( '*', '1.00', '10' ); basket_promo( 82, '0.00', '10', $dates );
		basket_valid( jet_check_basket_scheme( basket_source( array( 82 ) ), 'jet', 10 ), '1.00', 10 );
	}
} );
basket_case( 'Promotion threshold uses the entire remaining principal', function () {
	basket_promo( 82, '0.00', '10', array( 'jet_product_price' => '900.00' ) );
	$source = basket_source( array( 82, 85 ) );
	foreach ( array( 99.99, 100 ) as $down ) { basket_invalid( jet_check_basket_scheme( $source, 'jet', 10, $down ), 'different_rates' ); }
	$result = jet_check_basket_scheme( $source, 'jet', 10, 100.01 );
	basket_valid( $result, '1.40', 10 );
	basket_expect( '899.99' === number_format( $result['calculation']['jet_total_credit_price'], 2, '.', '' ), 'Wrong principal.' );
} );
basket_case( 'Quantity does not replace or multiply product lookups', function () {
	basket_owner_promos();
	$source = basket_source( array( 82, 84 ), 1000, 3 );
	basket_valid( jet_check_basket_scheme( $source, 'jet', 10 ), '0.00', 10 );
	basket_expect( count( $GLOBALS['wpdb']->calls ) === 2 && 1000.0 === $GLOBALS['wpdb']->calls[0][2], 'Quantity changed the source amount or lookup count.' );
} );
basket_case( 'Repeated products and variations use parent IDs', function () {
	basket_owner_promos(); basket_promo( 8201, '-1.00', '10' );
	$source = jet_financial_source( 1000, array( jet_financial_line( 82, 8201, 2, 250 ), jet_financial_line( 82, 8202, 1, 500 ) ) );
	$before = $source;
	basket_valid( jet_check_basket_scheme( $source, 'jet', 10 ), '0.00', 10 );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 0 ) === array( '82', '82' ) && $source === $before, 'Parent IDs or source rows changed.' );
} );
basket_case( 'Composite keys cannot override different individual rates', function () {
	basket_owner_promos(); basket_promo( '82_83', '0.00', '10' );
	basket_invalid( jet_check_basket_scheme( basket_source( array( 82, 83 ) ), 'jet', 10 ), 'different_rates' );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 0 ) === array( '82', '83' ), 'New eligibility queried a composite ID.' );
	$GLOBALS['wpdb']->rows = array(); basket_promo( '82_84', '-1.00', '10' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 82, 84 ) ), 'jet', 10 ), '1.40', 10 );
	basket_expect( count( $GLOBALS['wpdb']->rows ) === 1, 'Historical composite row was changed.' );
} );
basket_case( 'Valid initial term is retained without searching shorter terms', function () {
	$result = jet_resolve_initial_basket_scheme( basket_source( array( 82, 84 ) ), 'jet', '12' );
	basket_valid( $result, '1.40', 12 );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 12, 12 ), 'Discovery ignored a valid preferred term.' );
} );
basket_case( 'Excluded initial term searches ascending and skips its duplicate', function () {
	basket_promo( '*', '-1.00', '12' );
	basket_valid( jet_resolve_initial_basket_scheme( basket_source( array( 82, 84 ) ), 'jet', '12' ), '1.40', 3 );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 12, 3, 3 ), 'Wrong discovery order or repeated preferred term.' );
} );
basket_case( 'Unsupported or malformed initial term still discovers the first scheme', function () {
	foreach ( array( 5, 36, '3bad', array(), null ) as $term ) {
		$GLOBALS['wpdb']->calls = array();
		basket_valid( jet_resolve_initial_basket_scheme( basket_source( array( 85 ), 100 ), 'jet', $term ), '1.40', 3 );
		basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 3 ), 'An invalid initial term skipped the first candidate.' );
	}
} );
basket_case( 'No scheme after all permitted terms are excluded', function () {
	basket_promo( '*', '-1.00' );
	basket_invalid( jet_resolve_initial_basket_scheme( basket_source( array( 85 ) ), 'jet', 10 ), 'no_scheme' );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 10, 3, 6, 9, 12, 15, 18, 24, 30, 36 ), 'Wrong complete search order.' );
} );
basket_case( 'Different rates at every term produce no scheme', function () {
	basket_promo( 82, '0.00' ); basket_promo( 83, '1.00' );
	basket_invalid( jet_resolve_initial_basket_scheme( basket_source( array( 82, 83 ) ), 'jet', 10 ), 'no_scheme' );
} );
basket_case( 'JET and Card discover different first valid terms', function () {
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' );
	$source = basket_source( array( 83, 85 ) );
	basket_valid( jet_resolve_initial_basket_scheme( $source, 'jet', 10 ), '1.40', 6 );
	basket_valid( jet_resolve_initial_basket_scheme( $source, 'jet_card', 10 ), '1.00', 3 );
} );
basket_case( 'Exact check never replaces the chosen term; discovery can', function () {
	basket_owner_promos();
	$source = basket_source( array( 82, 83 ) );
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 10 ), 'different_rates' );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 10, 10 ), 'Exact check searched another term.' );
	basket_valid( jet_resolve_initial_basket_scheme( $source, 'jet', 10 ), '1.40', 3 );
} );
basket_case( 'Principal floor and configured higher minimum', function () {
	foreach ( array( 74.99, 75, 75.01 ) as $amount ) {
		$result = jet_check_basket_scheme( basket_source( array( 85 ), $amount ), 'jet', 3 );
		if ( $amount < 75 ) { basket_invalid( $result, 'financial_constraint', 'principal_below_minimum' ); }
		else { basket_valid( $result, '1.40', 3 ); }
	}
	$GLOBALS['basket_options']['jet_minprice'] = 100;
	basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 150 ), 'jet', 3, 50.01 ), 'financial_constraint', 'principal_below_minimum' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 150 ), 'jet', 3, 50 ), '1.40', 3 );
	$GLOBALS['basket_options']['jet_minprice'] = 1;
	basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 74.99 ), 'jet', 3 ), 'financial_constraint', 'principal_below_minimum' );
	basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 150.01 ), 'jet', 3, 75.01 ), '1.40', 3 );
} );
basket_case( 'No scheme retains the final financial diagnostic', function () {
	basket_invalid( jet_resolve_initial_basket_scheme( basket_source( array( 85 ), 74.99 ), 'jet', 9 ), 'no_scheme', 'principal_below_minimum' );
	basket_expect( array_column( $GLOBALS['wpdb']->calls, 1 ) === array( 9, 3, 6, 10, 12 ), 'Discovery tried unavailable extended terms.' );
} );
basket_case( '125 EUR initial-term boundary remains with the existing caller', function () {
	foreach ( array( array( 124.99, 9 ), array( 125, 12 ), array( 125.01, 12 ) ) as $case ) {
		list( $amount, $term ) = $case;
		$preferred = jet_initial_financing_term( $amount, 12 );
		basket_expect( $preferred === $term, '125 EUR boundary changed.' );
		basket_valid( jet_resolve_initial_basket_scheme( basket_source( array( 85 ), $amount ), 'jet', $preferred ), '1.40', $term );
	}
} );
basket_case( '201/301 inclusive term thresholds use the total before downpayment', function () {
	foreach ( array( 15, 18, 24 ) as $term ) {
		basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 200.99 ), 'jet', $term ), 'financial_constraint', 'invalid_financing_term' );
		basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 201 ), 'jet', $term ), '1.40', $term );
	}
	foreach ( array( 30, 36 ) as $term ) {
		basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 300.99 ), 'jet', $term ), 'financial_constraint', 'invalid_financing_term' );
		basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 301 ), 'jet', $term, 1 ), '1.40', $term );
	}
	basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 201 ), 'jet', 24, 1 ), '1.40', 24 );
	basket_expect( jet_allowed_financing_terms( 200.99 ) === array( 3, 6, 9, 10, 12 ), 'Basic term list changed.' );
} );
basket_case( 'Minimum rounded installment and initial fallback', function () {
	$GLOBALS['basket_options']['jet_purcent'] = 0;
	basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 89.95 ), 'jet', 9 ), 'financial_constraint', 'installment_below_minimum' );
	foreach ( array( 89.96, 90, 90.01 ) as $amount ) {
		$result = jet_check_basket_scheme( basket_source( array( 85 ), $amount ), 'jet', 9 );
		basket_valid( $result, '0.00', 9 );
		basket_expect( '10.00' === number_format( $result['calculation']['jet_vnoska'], 2, '.', '' ), 'Rounded installment boundary changed.' );
	}
	basket_valid( jet_resolve_initial_basket_scheme( basket_source( array( 85 ), 89.95 ), 'jet', 9 ), '0.00', 3 );
	$GLOBALS['basket_options']['jet_purcent'] = 1.4;
	basket_valid( jet_check_basket_scheme( basket_source( array( 85 ), 80 ), 'jet', 9 ), '1.40', 9 );
	basket_invalid( jet_check_basket_scheme( basket_source( array( 85 ), 80 ), 'jet_card', 9 ), 'financial_constraint', 'installment_below_minimum' );
} );
basket_case( 'Invalid money, terms, sources and channels fail closed', function () {
	$source = basket_source( array( 85 ) );
	foreach ( array( -1, 1000, 1001, '1,00', '1e2', 0.001, array(), INF, NAN ) as $initial ) {
		$result = jet_check_basket_scheme( $source, 'jet', 12, $initial );
		basket_expect( ! $result['valid'] && 'financial_constraint' === $result['reason'] && null === $result['calculation'], 'Invalid downpayment was accepted.' );
	}
	foreach ( array( 0, -1, 5, 12.5, '12bad', array() ) as $term ) { basket_expect( ! jet_check_basket_scheme( $source, 'jet', $term )['valid'], 'Invalid term was accepted.' ); }
	foreach ( array( null, array(), array( 'amount' => 1000, 'lines' => array() ), array( 'amount' => 1000, 'lines' => array( 'bad' ) ), array( 'amount' => 1000, 'lines' => array( array( 'product_id' => '82_84', 'quantity' => 1 ) ) ), array( 'amount' => 1000, 'lines' => array( array( 'product_id' => 82, 'quantity' => 0 ) ) ), array( 'amount' => '1000.001', 'lines' => $source['lines'] ) ) as $invalid ) {
		basket_expect( ! jet_check_basket_scheme( $invalid, 'jet', 12 )['valid'], 'Invalid source was accepted.' );
		basket_expect( 'no_scheme' === jet_resolve_initial_basket_scheme( $invalid, 'jet', 12 )['reason'], 'Invalid discovery source was accepted.' );
	}
	foreach ( array( '', 'jetpayment', 'card', true, array() ) as $channel ) { basket_invalid( jet_check_basket_scheme( $source, $channel, 12 ), 'financial_constraint', 'invalid_financing_scheme' ); }
} );
basket_case( 'Currency and enabled channel constraints remain independent', function () {
	$source = basket_source( array( 85 ) );
	$GLOBALS['basket_options']['jet_card_in'] = 0;
	basket_invalid( jet_check_basket_scheme( $source, 'jet_card', 12 ), 'financial_constraint', 'financing_unavailable' );
	basket_valid( jet_check_basket_scheme( $source, 'jet', 12 ), '1.40', 12 );
	$GLOBALS['basket_options']['jet_status_in'] = 0;
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'financing_unavailable' );
	basket_reset(); $GLOBALS['basket_currency'] = 'BGN';
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'non_eur_currency' );
	basket_reset(); $GLOBALS['basket_options']['woocommerce_currency'] = 'USD';
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'non_eur_currency' );
} );
basket_case( 'Malformed minimum and non-finite or negative percent', function () {
	$source = basket_source( array( 85 ) );
	$GLOBALS['basket_options']['jet_minprice'] = 'bad';
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'invalid_number' );
	$GLOBALS['basket_options']['jet_minprice'] = 75;
	$GLOBALS['basket_options']['jet_purcent'] = INF;
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'invalid_number' );
	$GLOBALS['basket_options']['jet_purcent'] = -1;
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 12 ), 'financial_constraint', 'invalid_financial_amount' );
} );
basket_case( 'Discovery keeps source/settings/rows unchanged and creates no state', function () {
	basket_owner_promos();
	$source = basket_source( array( 82, 83 ) );
	$before = serialize( array( $source, $GLOBALS['basket_options'], $GLOBALS['wpdb']->rows, $_POST, $_SESSION ?? null ) );
	foreach ( array( 'jet', 'jet_card' ) as $channel ) { basket_valid( jet_resolve_initial_basket_scheme( $source, $channel, 10 ), 'jet' === $channel ? '1.40' : '1.00', 3 ); }
	basket_expect( $before === serialize( array( $source, $GLOBALS['basket_options'], $GLOBALS['wpdb']->rows, $_POST, $_SESSION ?? null ) ), 'Discovery changed authoritative context or request/session state.' );
} );
basket_case( 'Basket consumers migrate without changing Product behavior', function () {
	basket_owner_promos(); basket_promo( '82_83', '0.00', '10' );
	$source = basket_source( array( 82, 83 ) );
	foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
		try {
			jet_calculate_source_financing( $source, 0, 10, false, $context );
			throw new RuntimeException( 'Composite filter bypassed basket eligibility.' );
		} catch ( Jet_Financial_Validation_Exception $error ) {
			basket_expect( 'different_rates' === $error->getMessage(), 'Wrong integrated rejection.' );
		}
	}
	basket_expect( ! in_array( '82_83', array_column( $GLOBALS['wpdb']->calls, 0 ), true ), 'Basket consumer queried a composite ID.' );
	$product = jet_calculate_source_financing( basket_source( array( 82 ), 1000, 2, 8201 ), 0, 10, true, 'product' );
	basket_expect( $product['jet_vnoska'] === 100.0 && $GLOBALS['wpdb']->calls[count( $GLOBALS['wpdb']->calls ) - 1][0] === '82', 'Product promotion flow changed.' );
	basket_invalid( jet_check_basket_scheme( $source, 'jet', 10 ), 'different_rates' );
} );

echo "PASS basket eligibility: $scenarios scenarios, $checks assertions; offline selector double, real calculator, no runtime side effects.\n";
