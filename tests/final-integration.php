<?php
/** IMP-05A owner scenarios through real selectors, AJAX and signed Cart/Order validation, offline only. */
require __DIR__ . '/basket-offers.php';
$integration_checks = $checks; $integration_scenarios = $scenarios;
foreach ( array(
	array( '82 + 84', array( 82, 84 ), true, true, '0.00' ),
	array( '82 + 83', array( 82, 83 ), false, false, null ),
	array( '84 + 83', array( 84, 83 ), false, false, null ),
	array( '82 + 84 + 83', array( 82, 84, 83 ), false, false, null ),
	array( '83 quantity 2', array( 83 ), true, true, '1.00' ),
	array( '83 + standard', array( 83, 85 ), false, true, '1.00' ),
) as $case ) {
	offer_case( 'Acceptance: ' . $case[0], function () use ( $case ) {
		offer_reset( $case[1], 1000, '83 quantity 2' === $case[0] ? 2 : 1 ); basket_owner_promos();
		foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
			foreach ( array( false, true ) as $card ) {
				$quote = offer_ajax( $context, $card, 10 );
				if ( ! $case[$card ? 3 : 2] ) {
					basket_expect( 'different_rates' === $quote['code'] && ! isset( $quote['jet_offer'] ), 'Mixed rates were signed: ' . $case[0] );
					continue;
				}
				basket_expect( 'success' === $quote['success'] && '10' === $quote['jet_vnoski'], 'Eligible exact scheme changed term.' );
				$payload = offer_payload( $quote );
				$calculation = jet_validate_submission_financing( $payload, 'cart' === $context ? 'cart' : ( $card ? 'checkout_card' : 'checkout_classic' ), 'cart' === $context ? null : $GLOBALS['offer_order'] );
				$expected = jet_financial_calculation( 1000, 0, 10, $case[4] );
				basket_expect( $expected === $calculation, 'Signed financial results disagree with the known common rate.' );
			}
		}
		offer_clean();
	} );
}
offer_case( 'Initial fallback, exact invalid edit and valid correction', function () {
	offer_reset( array( 82, 83 ) ); basket_owner_promos();
	foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
		foreach ( array( false, true ) as $card ) {
			$scheme = jet_resolve_initial_source_financing( jet_cart_financial_source(), 0, 10, $card, $context );
			basket_expect( $scheme['valid'] && 3 === $scheme['calculation']['jet_vnoski'], 'Initial fallback is not the first allowed ascending term.' );
			$initial = offer_ajax( $context, $card, 3 ); basket_expect( ! empty( $initial['jet_offer'] ), 'Discovered initial term could not be signed.' );
			$invalid = offer_ajax( $context, $card, 10 ); basket_expect( 'different_rates' === $invalid['code'] && ! isset( $invalid['jet_offer'] ), 'Explicit invalid edit was replaced or signed.' );
			$corrected = offer_ajax( $context, $card, 6 ); basket_expect( '6' === $corrected['jet_vnoski'] && ! empty( $corrected['jet_offer'] ), 'Valid exact correction did not restore financing.' );
		}
	}
	offer_clean();
} );
echo 'PASS final integration: ' . ( $scenarios - $integration_scenarios ) . ' scenarios, ' . ( $checks - $integration_checks ) . " assertions; owner Basket cases in Cart/Classic/Blocks, independent channels and signed exact corrections.\n";
