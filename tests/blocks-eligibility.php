<?php
/** Real Blocks wrappers, AJAX/HMAC and order validators with offline WP/WC objects. */
require __DIR__ . '/checkout-eligibility.php';
function admin_url( $path ) { return '/synthetic/' . $path; }
$blocks_checks = $checks; $blocks_scenarios = $scenarios;
function blocks_wrapper( $card ) {
	$GLOBALS['woocommerce'] = WC();
	$wrapper = $card ? new Jet_Card_Payment_Gateway_Blocks() : new Jet_Payment_Gateway_Blocks();
	$wrapper->initialize();
	return $wrapper;
}
offer_case( 'PHP data and initial AJAX independently discover JET 6 / Card 3', function () {
	offer_reset( array( 83, 85 ) ); $GLOBALS['basket_options']['jet_vnoski_default'] = 10;
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' );
	foreach ( array( false, true ) as $card ) {
		$wrapper = blocks_wrapper( $card ); $data = $wrapper->get_payment_method_data();
		basket_expect( $wrapper->is_active() && $data['jet_vnoski'] === ( $card ? '3' : '6' ), 'Blocks localized the wrong initial term.' );
		basket_expect( $data['config']['available'] && ! isset( $data['jet_offer'] ) && 0 === WC()->cart->refreshes, 'PHP preview issued an offer or refreshed totals.' );
	}
	offer_clean();
	foreach ( array( false, true ) as $card ) {
		$quote = offer_ajax( 'checkout_blocks', $card, 10, 0, array( 'jet_blocks_initial' => '1' ) );
		basket_expect( 'success' === $quote['success'] && $quote['jet_vnoski'] === ( $card ? '3' : '6' ) && $quote['jet_offer'], 'Initial AJAX disagrees with the wrapper.' );
		$_POST = offer_payload( $quote );
		basket_expect( checkout_gateway( $card )->validate_fields(), 'Blocks signed offer failed the existing gateway validator.' );
		basket_expect( jet_validate_submission_financing( $_POST, $card ? 'checkout_card' : 'checkout_classic', $GLOBALS['offer_order'] )['jet_vnoski'] === ( $card ? 3 : 6 ), 'Order validator disagrees with initial scheme.' );
		$exact = offer_ajax( 'checkout_blocks', $card, 10 );
		basket_expect( 'excluded' === $exact['code'] && ! isset( $exact['jet_offer'] ), 'Explicit invalid term was automatically replaced.' );
	}
	offer_clean();
} );
foreach ( array( 'jet', 'jet_card', 'neither' ) as $available ) {
	offer_case( "Blocks data never enables an unavailable channel: $available", function () use ( $available ) {
		offer_reset( array( 83, 85 ) );
		basket_promo( 83, 'jet' === $available ? '1.40' : ( 'jet_card' === $available ? '1.00' : '0.00' ) );
		foreach ( array( false, true ) as $card ) {
			$wrapper = blocks_wrapper( $card ); $valid = ( $card ? 'jet_card' : 'jet' ) === $available;
			basket_expect( $wrapper->is_active() === $valid && ( array() !== $wrapper->get_payment_method_data() ) === $valid, 'Wrapper data bypasses server availability.' );
			$quote = offer_ajax( 'checkout_blocks', $card, 12, 0, array( 'jet_blocks_initial' => '1' ) );
			basket_expect( ( 'success' === $quote['success'] ) === $valid && ( ! empty( $quote['jet_offer'] ) ) === $valid, 'Initial lookup signed an invalid scheme.' );
		}
		offer_clean();
	} );
}
offer_case( 'Blocks preferred term at the 125 boundary and independent low-amount fallback', function () {
	foreach ( array( array( 124.99, 9, 9 ), array( 125, 12, 12 ), array( 80, 9, 3 ) ) as $case ) {
		offer_reset( array( 85 ), $case[0] );
		foreach ( array( false, true ) as $card ) {
			$data = blocks_wrapper( $card )->get_payment_method_data();
			$quote = offer_ajax( 'checkout_blocks', $card, 36, 0, array( 'jet_blocks_initial' => '1' ) );
			basket_expect( (string) $case[$card ? 2 : 1] === $data['jet_vnoski'] && $data['jet_vnoski'] === $quote['jet_vnoski'], 'Initial threshold/default/fallback disagrees.' );
		}
	}
	offer_clean();
} );
offer_case( 'Fresh Blocks initial lookup handles changed promotions and totals', function () {
	offer_reset( array( 83, 85 ) );
	$wrapper = blocks_wrapper( false ); basket_expect( '12' === $wrapper->get_payment_method_data()['jet_vnoski'], 'Wrong configured preference.' );
	basket_promo( '*', '-1.00', '12' );
	$quote = offer_ajax( 'checkout_blocks', false, 12, 0, array( 'jet_blocks_initial' => '1' ) );
	basket_expect( '3' === $quote['jet_vnoski'], 'Static PHP settings overrode current promotions.' );
	WC()->cart->total = 100;
	$quote = offer_ajax( 'checkout_blocks', false, 12, 0, array( 'jet_blocks_initial' => '1', 'jet_expected_amount' => '100.00' ) );
	basket_expect( '9' === $quote['jet_vnoski'], 'Changed Cart did not rediscover its own initial preference.' );
	$bad = offer_ajax( 'checkout_blocks', false, 12, 0, array( 'jet_blocks_initial' => '1', 'jet_expected_amount' => '1000.00' ) );
	basket_expect( 'stale_financial_values' === $bad['code'] && ! isset( $bad['jet_offer'] ), 'Stale Store amount was accepted.' );
	offer_clean();
} );
offer_case( 'Initial lookup is isolated to Blocks and zero downpayment', function () {
	foreach ( array( 'cart', 'product', 'checkout_classic' ) as $context ) {
		$quote = offer_ajax( $context, false, 10, 0, array( 'jet_blocks_initial' => '1' ) );
		basket_expect( 'invalid_offer_context' === $quote['code'] && ! isset( $quote['jet_offer'] ), 'Blocks initial discovery leaked into another context.' );
	}
	foreach ( array( 0, false, null, '0', array() ) as $flag ) {
		$quote = offer_ajax( 'checkout_blocks', false, 10, 0, array( 'jet_blocks_initial' => $flag ) );
		basket_expect( 'invalid_offer_context' === $quote['code'], 'Malformed initial flag accepted.' );
	}
	$quote = offer_ajax( 'checkout_blocks', false, 10, 1, array( 'jet_blocks_initial' => '1' ) );
	basket_expect( 'invalid_offer_context' === $quote['code'], 'Client downpayment triggered automatic discovery.' );
	offer_clean();
} );
offer_case( 'Unavailable settings and missing Cart produce no Blocks financing data', function () {
	foreach ( array( 'jet_status_in', 'jet_card_in' ) as $option ) {
		$GLOBALS['basket_options'][$option] = 0;
		basket_expect( array() === blocks_wrapper( true )->get_payment_method_data(), 'Disabled channel exposed initial data.' );
		$GLOBALS['basket_options'][$option] = 1;
	}
	WC()->cart = null;
	foreach ( array( false, true ) as $card ) basket_expect( array() === blocks_wrapper( $card )->get_payment_method_data(), 'Missing Cart had a fabricated initial scheme.' );
	offer_clean();
} );
foreach ( array( false, true ) as $card ) {
	offer_case( 'Blocks submission guards for ' . ( $card ? 'Card' : 'JET' ), function () use ( $card ) {
		$quote = offer_ajax( 'checkout_blocks', $card, 12, 0, array( 'jet_blocks_initial' => '1' ) );
		$payload = offer_payload( $quote ); $prefix = $card ? 'jet_card_' : 'jet_'; $gateway = checkout_gateway( $card );
		foreach ( array( 'missing', 'signature', 'expired', 'channel', 'term', 'downpayment', 'installment' ) as $mutation ) {
			$_POST = $payload;
			if ( 'missing' === $mutation ) { unset( $_POST[$prefix . 'offer'] ); }
			elseif ( 'signature' === $mutation ) { $_POST[$prefix . 'offer'] .= 'x'; }
			elseif ( 'expired' === $mutation || 'channel' === $mutation ) {
				$decoded = offer_decoded( $quote['jet_offer'] );
				if ( 'expired' === $mutation ) { $decoded['expires'] = time() - 1; } else { $decoded['card'] = ! $card; }
				$_POST[$prefix . 'offer'] = offer_signed( $decoded );
			} else { $_POST[$prefix . ( 'term' === $mutation ? 'vnoski' : ( 'downpayment' === $mutation ? 'parva' : 'vnoska' ) ) . '_input'] = '1'; }
			basket_expect( ! $gateway->validate_fields() && 'failure' === $gateway->process_payment( 314 )['result'], 'Invalid Blocks payment passed: ' . $mutation );
			offer_clean();
		}
		$_POST = $payload; ++$GLOBALS['offer_order']->total;
		basket_expect( $gateway->validate_fields() && 'failure' === $gateway->process_payment( 314 )['result'], 'Final validation trusted Cart instead of the actual order.' );
		offer_clean();
	} );
}
echo 'PASS Blocks PHP: ' . ( $scenarios - $blocks_scenarios ) . ' scenarios, ' . ( $checks - $blocks_checks ) . " assertions; real wrapper data, initial/exact AJAX, HMAC and order validation.\n";
