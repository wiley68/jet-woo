<?php
/**
 * Run: php tests/basket-offers.php. Real AJAX, HMAC, validators and submission gates
 * with offline WC data objects. No core installation, database, files or transport.
 * Native Product/Cart order copying remains covered by the separate WC-dependent suites.
 */
define( 'MINUTE_IN_SECONDS', 60 );
define( 'DAY_IN_SECONDS', 86400 );
class JetBasketResponse extends RuntimeException {
	public $value;
	public function __construct( $value ) { $this->value = $value; }
}
function WC() { return $GLOBALS['offer_wc']; }
function wp_salt( $scheme ) { return 'synthetic-basket-offer-test-key'; }
function wp_json_encode( $value ) { return json_encode( $value ); }
function wp_unslash( $value ) { return $value; }
function wp_create_nonce( $action ) { return 'valid'; }
function wp_send_json( $value ) { throw new JetBasketResponse( $value ); }
function check_ajax_referer( ...$args ) { if ( 'valid' !== ( $_POST['security'] ?? '' ) ) { wp_send_json( array( 'success' => 'unsuccess', 'code' => 'bad_nonce' ) ); } }
function wp_cache_delete( ...$args ) {}
function maybe_serialize( $value ) { return serialize( $value ); }
function update_option( $key, $value, ...$args ) {
	++$GLOBALS['offer_effects']['writes'];
	$changed = get_option( $key ) !== $value;
	$GLOBALS['basket_options'][$key] = $value;
	return $changed;
}
function delete_option( $key ) { ++$GLOBALS['offer_effects']['writes']; unset( $GLOBALS['basket_options'][$key] ); }
function wp_schedule_single_event( ...$args ) {}
function wp_mail( ...$args ) { ++$GLOBALS['offer_effects']['mails']; $GLOBALS['offer_mails'][] = $args; return true; }
function wc_create_order() { basket_forbidden(); }
class WC_Order {
	public function __construct() { ++$GLOBALS['offer_effects']['orders']; basket_forbidden(); }
}
function apply_filters( $name, $value, ...$args ) { return $value; }
function is_email( $email ) { return filter_var( $email, FILTER_VALIDATE_EMAIL ); }
function sanitize_text_field( $value ) { return trim( strip_tags( (string) $value ) ); }
function sanitize_email( $value ) { return filter_var( $value, FILTER_SANITIZE_EMAIL ); }
function absint( $value ) { return abs( (int) $value ); }
function get_bloginfo( $name ) { return 'shop@example.test'; }
function is_user_logged_in() { return false; }
function is_wp_error( $value ) { return false; }
function wp_get_post_terms( ...$args ) { return array(); }
function get_term_by( ...$args ) { return false; }
function wc_get_order_statuses() { return array( 'wc-on-hold' => 'On hold' ); }
function wc_get_order( $id ) { return 314 === $id ? $GLOBALS['offer_order'] : false; }
function wc_add_notice( $text, $type ) { $GLOBALS['offer_notices'][] = $type; }
function wc_get_product( $id ) { return isset( $GLOBALS['offer_catalog'][$id] ) ? new WC_Product( $id ) : false; }
function wc_get_price_including_tax( $product, $args = array() ) { return $product->get_price() * ( $args['qty'] ?? 1 ); }
class WC_Product {
	public $id;
	public function __construct( $id ) { $this->id = (int) $id; }
	public function get_id() { return $this->id; }
	public function get_parent_id() { return $GLOBALS['offer_parents'][$this->id] ?? 0; }
	public function is_type( $type ) { return $type === ( $this->get_parent_id() ? 'variation' : 'simple' ); }
	public function get_price() { return $GLOBALS['offer_catalog'][$this->id]; }
	public function get_title() { return 'Synthetic product'; }
	public function get_attributes() { return array(); }
}
class WC_Product_Variation extends WC_Product {}
class WC_Payment_Gateway {
	public $id, $icon, $has_fields, $method_title, $method_description, $title, $description, $form_fields, $settings;
	public $enabled = 'yes', $max_amount = 0, $supports = array( 'products' );
	public function init_settings() { $this->settings = array( 'order_status' => 'wc-on-hold' ); }
	public function get_option( $name, $default = '' ) { return $this->settings[$name] ?? $default; }
	public function get_return_url( $order ) { return '/synthetic-receipt'; }
	public function get_order_total() { return WC()->cart->get_total( 'float' ); }
	public function get_description() { return $this->description; }
}

require __DIR__ . '/basket-bootstrap.php';
require JET_INCLUDES_DIR . '/class-jet-payment-gateway.php';
require JET_INCLUDES_DIR . '/class-card-jet-payment-gateway.php';

class JetBasketClaimDatabase extends JetBasketDatabase {
	public $options = 'offline_options';
	public function query( ...$queries ) {
		list( $sql, $args ) = $queries[0];
		if ( 0 !== strpos( $sql, 'INSERT IGNORE INTO offline_options ' ) ) { basket_forbidden(); }
		if ( false !== get_option( $args[0] ) ) { return 0; }
		++$GLOBALS['offer_effects']['claims'];
		$GLOBALS['basket_options'][$args[0]] = unserialize( $args[1] );
		if ( isset( $GLOBALS['offer_after_claim'] ) ) {
			$callback = $GLOBALS['offer_after_claim']; unset( $GLOBALS['offer_after_claim'] ); $callback();
		}
		return 1;
	}
}
trait JetBasketAdjustments {
	public $adjustments = array();
	public function get_discount_total() { return $this->adjustments['discount_total'] ?? 0; }
	public function get_discount_tax() { return $this->adjustments['discount_tax'] ?? 0; }
	public function get_shipping_total() { return $this->adjustments['shipping_total'] ?? 0; }
	public function get_shipping_tax() { return $this->adjustments['shipping_tax'] ?? 0; }
	public function get_fee_total() { return $this->adjustments['fees'] ?? 0; }
	public function get_total_fees() { return $this->get_fee_total(); }
	public function get_fee_tax() { return 0; }
	public function get_applied_coupons() { return $this->adjustments['coupons'] ?? array(); }
	public function get_coupon_codes() { return $this->get_applied_coupons(); }
}
class JetBasketOfferCart {
	use JetBasketAdjustments;
	public $items = array(), $total = 1000, $refreshes = 0;
	public function get_cart() { return $this->items; }
	public function is_empty() { return ! $this->items; }
	public function get_cart_hash() { return md5( json_encode( $this->items ) . $this->total ); }
	public function get_total( $context = '' ) { return $this->total; }
	public function calculate_totals() { ++$this->refreshes; }
	public function empty_cart() { $this->items = array(); ++$GLOBALS['offer_effects']['empties']; }
}
class JetBasketOfferSession {
	public $customer = 'synthetic-session';
	public function has_session() { return true; }
	public function get_customer_id() { return $this->customer; }
}
class JetBasketOfferItem {
	public $line;
	public function __construct( $line ) { $this->line = $line; }
	public function get_product_id() { return $this->line['product_id']; }
	public function get_variation_id() { return $this->line['variation_id']; }
	public function get_quantity() { return $this->line['quantity']; }
	public function get_subtotal() { return $this->line['line_subtotal']; }
	public function get_subtotal_tax() { return $this->line['line_subtotal_tax']; }
	public function get_total() { return $this->line['line_total']; }
	public function get_total_tax() { return $this->line['line_tax']; }
}
class JetBasketOfferOrder {
	use JetBasketAdjustments;
	public $items, $total, $currency = 'EUR';
	public function __construct( $cart ) { $this->items = $cart->items; $this->total = $cart->total; $this->adjustments = $cart->adjustments; }
	public function get_id() { return 314; }
	public function get_currency( $context = '' ) { return $this->currency; }
	public function get_total() { return $this->total; }
	public function get_items( $type ) { return 'line_item' === $type ? array_map( function ( $line ) { return new JetBasketOfferItem( $line ); }, $this->items ) : array(); }
	public function update_status( ...$args ) { ++$GLOBALS['offer_effects']['statuses']; }
	public function __call( $method, $args ) { return 'get_billing_email' === $method ? 'synthetic@example.test' : 'Synthetic'; }
}

function offer_reset( $ids = array( 82, 84 ), $amount = 1000, $quantity = 1, $variation = 0 ) {
	$GLOBALS['wpdb'] = new JetBasketClaimDatabase();
	$GLOBALS['basket_options']['jet_email'] = 'bank@example.test';
	$GLOBALS['basket_options']['jet_id'] = 'SYNTHETIC';
	$GLOBALS['offer_effects'] = array( 'claims' => 0, 'writes' => 0, 'orders' => 0, 'mails' => 0, 'statuses' => 0, 'empties' => 0 );
	$GLOBALS['offer_mails'] = $GLOBALS['offer_notices'] = $GLOBALS['offer_catalog'] = $GLOBALS['offer_parents'] = array();
	unset( $GLOBALS['offer_after_claim'] );
	$cart = new JetBasketOfferCart(); $cart->total = $amount;
	foreach ( $ids as $id ) {
		$price = $amount / count( $ids ) / $quantity;
		$GLOBALS['offer_catalog'][$variation ?: $id] = $price;
		if ( $variation ) { $GLOBALS['offer_parents'][$variation] = $id; }
		$cart->items[] = array( 'product_id' => $id, 'variation_id' => $variation, 'quantity' => $quantity, 'data' => new WC_Product( $variation ?: $id ), 'line_subtotal' => $price * $quantity, 'line_subtotal_tax' => 0, 'line_total' => $price * $quantity, 'line_tax' => 0 );
	}
	$GLOBALS['offer_wc'] = (object) array( 'cart' => $cart, 'session' => new JetBasketOfferSession() );
	$GLOBALS['offer_order'] = new JetBasketOfferOrder( $cart );
	$_POST = array();
}
function offer_case( $label, $test ) { basket_case( $label, function () use ( $test ) { offer_reset(); $test(); } ); }
function offer_reject( $callback, $reason ) {
	try { $callback(); } catch ( Jet_Financial_Validation_Exception $error ) {
		basket_expect( $reason === $error->getMessage(), 'Wrong rejection: ' . $error->getMessage() ); return;
	}
	throw new RuntimeException( 'Rejected input was accepted: ' . $reason );
}
function offer_json( $callback ) {
	try { $callback(); } catch ( JetBasketResponse $response ) { return $response->value; }
	throw new RuntimeException( 'Missing JSON response.' );
}
function offer_clean() { basket_expect( ! array_filter( $GLOBALS['offer_effects'] ), 'Unexpected side effects: ' . json_encode( $GLOBALS['offer_effects'] ) ); }
function offer_ajax( $context, $card = false, $term = 10, $initial = 0, $overrides = array() ) {
	$_POST = array_merge( array( 'security' => 'valid', 'jet_context' => $context, 'jet_card' => $card ? '1' : '0', 'jet_vnoski' => $term, 'jet_parva' => $initial,
		'jet_product_id' => 82, 'jet_variation_id' => 0, 'jet_quantity' => 1, 'jet_submission_id' => str_repeat( 'a', 32 ), 'jet_lname' => '' ), $overrides );
	return offer_json( 'jet_calculate' );
}
function offer_payload( $quote ) {
	$checkout = 0 === strpos( $quote['jet_context'], 'checkout' );
	$prefix = $checkout && '1' === $quote['jet_card'] ? 'jet_card_' : 'jet_';
	$data = array_merge( $_POST, array( $prefix . 'offer' => $quote['jet_offer'], $prefix . 'context' => $quote['jet_context'] ) );
	foreach ( array( 'priceall', 'parva', 'vnoski', 'vnoska', 'total_credit_price', 'obshto', 'glp', 'gpr' ) as $field ) { $data[$prefix . $field . ( $checkout ? '_input' : '' )] = $quote['jet_' . $field]; }
	foreach ( array( 'products', 'products_qt', 'products_pr', 'products_vr' ) as $field ) { $data[$prefix . $field] = $quote['jet_' . $field]; }
	if ( $checkout ) { $data[$prefix . 'uslovia'] = $data[$prefix . 'uslovia1'] = '1'; $data[$prefix . 'egn'] = 'synthetic'; }
	return $data;
}
function offer_decoded( $token ) { return json_decode( base64_decode( strtr( explode( '.', $token )[0], '-_', '+/' ) ), true ); }
function offer_signed( $payload ) {
	$encoded = rtrim( strtr( base64_encode( wp_json_encode( $payload ) ), '+/', '-_' ), '=' );
	return $encoded . '.' . hash_hmac( 'sha256', $encoded, wp_salt( 'nonce' ) );
}

foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
	foreach ( array( false, true ) as $card ) {
		$label = $context . ( $card ? '/card' : '/jet' );
		offer_case( "$label uniform AJAX, HMAC and Cart/Order validation", function () use ( $context, $card ) {
			basket_owner_promos();
			$quote = offer_ajax( $context, $card );
			basket_expect( 'success' === $quote['success'] && $quote['jet_eligible'] && '100.00' === $quote['jet_vnoska'], 'Uniform AJAX failed.' );
			$payload = offer_payload( $quote );
			$expected = jet_verify_financial_offer( $quote['jet_offer'], $context, array(), $card, 'cart' === $context ? str_repeat( 'a', 32 ) : '' );
			basket_expect( jet_validate_submission_financing( $payload, 'cart' === $context ? 'cart' : ( $card ? 'checkout_card' : 'checkout_classic' ), 'cart' === $context ? null : $GLOBALS['offer_order'] ) === $expected, 'Final validator disagreed with the quote.' );
			basket_expect( 1 === WC()->cart->refreshes, 'Calculation refreshed totals more than once.' );
			offer_clean();
		} );
		offer_case( "$label rejects mixed rates without fallback or an offer", function () use ( $context, $card ) {
			offer_reset( array( 82, 83 ) ); basket_owner_promos(); basket_promo( '82_83', '0.00', '10' );
			$quote = offer_ajax( $context, $card, 10, 0, array( 'jet_initial' => '1' ) );
			basket_expect( 'unsuccess' === $quote['success'] && 'different_rates' === $quote['code'] && ! isset( $quote['jet_offer'] ), 'Mixed rates issued an offer or triggered discovery.' );
			offer_reject( function () use ( $context, $card ) { jet_create_verified_offer( $context, array(), 0, 10, $card, 'cart' === $context ? str_repeat( 'a', 32 ) : '' ); }, 'different_rates' );
			basket_expect( ! in_array( '82_83', array_column( $GLOBALS['wpdb']->calls, 0 ), true ) && array_unique( array_column( $GLOBALS['wpdb']->calls, 1 ) ) === array( 10 ), 'Composite or term fallback was used.' );
			offer_clean();
		} );
		foreach ( array( '1.00' => 'different_rates', '-1.00' => 'excluded' ) as $percent => $reason ) {
			offer_case( "$label current filters: $reason before submission", function () use ( $context, $card, $percent, $reason ) {
				basket_owner_promos(); $quote = offer_ajax( $context, $card ); $payload = offer_payload( $quote );
				$GLOBALS['wpdb']->rows[1]['jet_product_percent'] = $percent;
				offer_reject( function () use ( $payload, $context, $card ) { jet_validate_submission_financing( $payload, 'cart' === $context ? 'cart' : ( $card ? 'checkout_card' : 'checkout_classic' ), 'cart' === $context ? null : $GLOBALS['offer_order'] ); }, $reason );
				$_POST = $payload;
				if ( 'cart' === $context ) {
					$result = offer_json( 'jet_send_card' ); basket_expect( 'unsuccess' === $result['success'] && $reason === $result['code'], 'Cart submission accepted changed filters.' );
				} else {
					$gateway = $card ? new Jet_Card_Payment_Gateway() : new Jet_Payment_Gateway();
					basket_expect( ! $gateway->validate_fields() && 'failure' === $gateway->process_payment( 314 )['result'], 'Checkout submission accepted changed filters.' );
				}
				offer_clean();
			} );
		}
		offer_case( "$label posted financial values and HMAC boundaries", function () use ( $context, $card ) {
			basket_owner_promos(); $quote = offer_ajax( $context, $card ); $payload = offer_payload( $quote );
			$checkout = 'cart' !== $context; $prefix = $checkout && $card ? 'jet_card_' : 'jet_'; $suffix = $checkout ? '_input' : '';
			foreach ( array( 'vnoski' => '12', 'parva' => '1.00', 'priceall' => '999.00', 'vnoska' => '101.00' ) as $field => $value ) {
				$changed = $payload; $changed[$prefix . $field . $suffix] = $value;
				offer_reject( function () use ( $changed, $checkout, $card ) { jet_validate_submission_financing( $changed, $checkout ? ( $card ? 'checkout_card' : 'checkout_classic' ) : 'cart', $checkout ? $GLOBALS['offer_order'] : null ); }, 'stale_financial_values' );
			}
			$changed = $payload; $changed[$prefix . 'products_qt'] = '9_9';
			offer_reject( function () use ( $changed, $checkout, $card ) { jet_validate_submission_financing( $changed, $checkout ? ( $card ? 'checkout_card' : 'checkout_classic' ) : 'cart' ); }, 'stale_financial_products' );
			$id = $checkout ? '' : str_repeat( 'a', 32 );
			offer_reject( function () use ( $quote, $context, $card, $id ) { jet_verify_financial_offer( $quote['jet_offer'] . 'x', $context, array(), $card, $id ); }, 'invalid_offer' );
			$expired = offer_decoded( $quote['jet_offer'] ); $expired['expires'] = time() - 1;
			offer_reject( function () use ( $expired, $context, $card, $id ) { jet_verify_financial_offer( offer_signed( $expired ), $context, array(), $card, $id ); }, 'stale_offer' );
			offer_reject( function () use ( $quote, $context, $card, $id ) { jet_verify_financial_offer( $quote['jet_offer'], $context, array(), ! $card, $id ); }, 'stale_offer' );
			WC()->session->customer = 'different-session';
			offer_reject( function () use ( $quote, $context, $card, $id ) { jet_verify_financial_offer( $quote['jet_offer'], $context, array(), $card, $id ); }, 'stale_offer' );
			offer_clean();
		} );
	}
}

offer_case( 'Product and single-product Basket keep separate minimum-preview behavior', function () {
	offer_reset( array( 82 ), 80 );
	$product = offer_ajax( 'product', true, 9 );
	basket_expect( 'success' === $product['success'] && ! $product['jet_eligible'] && '' === $product['jet_offer'], 'Product informational preview changed.' );
	foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
		$basket = offer_ajax( $context, true, 9 );
		basket_expect( 'unsuccess' === $basket['success'] && 'installment_below_minimum' === $basket['code'], 'Single-product basket bypassed the resolver.' );
	}
	offer_clean();
} );
offer_case( 'Explicitly invalid Basket terms never become the default term', function () {
	foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
		foreach ( array( 0, '0', false, null, 'bad', array() ) as $term ) {
			$result = offer_ajax( $context, false, $term );
			basket_expect( 'unsuccess' === $result['success'] && 'invalid_integer' === $result['code'] && ! isset( $result['jet_offer'] ), 'Explicit invalid Basket term was replaced by the default.' );
		}
		$result = offer_ajax( $context, false, '' );
		basket_expect( 'success' === $result['success'] && '12' === $result['jet_vnoski'], 'Legacy blank-term default changed.' );
		unset( $_POST['jet_vnoski'] ); $result = offer_json( 'jet_calculate' );
		basket_expect( 'success' === $result['success'] && '12' === $result['jet_vnoski'], 'Legacy missing-term default changed.' );
		$result = offer_ajax( $context, false, 5 );
		basket_expect( 'unsuccess' === $result['success'] && 'invalid_financing_term' === $result['code'], 'Unsupported term was replaced or accepted.' );
	}
	$product = offer_ajax( 'product', false, 0 );
	basket_expect( 'success' === $product['success'] && '12' === $product['jet_vnoski'], 'Product default behavior changed.' );
	offer_clean();
} );
offer_case( 'Product offers preserve parent promotion, quantity and variation validation', function () {
	offer_reset( array( 82 ), 1000, 2, 8201 ); basket_owner_promos();
	$quote = offer_ajax( 'product', false, 10, 100, array( 'jet_quantity' => '2', 'jet_variation_id' => '8201' ) );
	basket_expect( 'success' === $quote['success'] && '90.00' === $quote['jet_vnoska'], 'Product promotion changed.' );
	$payload = offer_payload( $quote );
	basket_expect( jet_validate_submission_financing( $payload, 'product' )['jet_total_credit_price'] === 900.0, 'Product signed offer failed.' );
	basket_expect( array_unique( array_column( $GLOBALS['wpdb']->calls, 0 ) ) === array( '82' ), 'Product variation promotion did not use parent ID.' );
	$payload['jet_product_id'] = '83';
	offer_reject( function () use ( $payload ) { jet_validate_submission_financing( $payload, 'product' ); }, 'invalid_application_product' );
	offer_clean();
} );
offer_case( 'One product, equal promo/standard rates and independent channels', function () {
	offer_reset( array( 83, 85 ) ); basket_owner_promos();
	basket_expect( 'different_rates' === offer_ajax( 'cart' )['code'], 'JET accepted different rates.' );
	basket_expect( 'success' === offer_ajax( 'cart', true )['success'], 'JET failure blocked Card.' );
	$GLOBALS['wpdb']->rows = array(); basket_promo( 83, '1.40', '10' );
	basket_expect( 'success' === offer_ajax( 'checkout_blocks' )['success'], 'Equal promo/standard rates were rejected.' );
	offer_reset( array( 82 ) ); basket_owner_promos();
	basket_expect( 'success' === offer_ajax( 'cart' )['success'], 'Single-product Cart failed.' );
	offer_clean();
} );
offer_case( 'Initial integration is explicit and creates no offer or runtime state', function () {
	basket_promo( '*', '-1.00', '10' ); basket_promo( 83, '1.00', '3' );
	$source = basket_source( array( 83, 85 ) );
	foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
		basket_valid( jet_resolve_initial_source_financing( $source, 0, 10, false, $context ), '1.40', 6 );
		basket_valid( jet_resolve_initial_source_financing( $source, 0, 10, true, $context ), '1.00', 3 );
		offer_reject( function () use ( $source, $context ) { jet_calculate_source_financing( $source, 0, 10, false, $context ); }, 'excluded' );
	}
	foreach ( array( 'product', 'checkout_card', 'unknown' ) as $context ) {
		offer_reject( function () use ( $source, $context ) { jet_resolve_initial_source_financing( $source, 0, 10, false, $context ); }, 'invalid_offer_context' );
	}
	$GLOBALS['wpdb']->rows = array(); basket_promo( '*', '-1.00' );
	basket_invalid( jet_resolve_initial_source_financing( $source, 0, 10, false, 'cart' ), 'no_scheme' );
	basket_expect( 0 === WC()->cart->refreshes, 'Initial integration rebuilt the authoritative source.' );
	offer_clean();
} );
offer_case( 'Unsigned context cannot switch a Product offer into Cart or Checkout', function () {
	offer_reset( array( 82 ) ); basket_owner_promos(); $quote = offer_ajax( 'product' ); $payload = offer_payload( $quote );
	$payload['jet_context'] = 'cart';
	offer_reject( function () use ( $payload ) { jet_validate_submission_financing( $payload, 'cart' ); }, 'stale_offer' );
	$payload['jet_context'] = 'checkout_blocks';
	offer_reject( function () use ( $payload ) { jet_validate_submission_financing( $payload, 'checkout_classic' ); }, 'stale_offer' );
	$quote = offer_ajax( 'checkout_classic' ); $payload = offer_payload( $quote ); $payload['jet_context'] = 'checkout_blocks';
	offer_reject( function () use ( $payload ) { jet_validate_submission_financing( $payload, 'checkout_classic' ); }, 'stale_offer' );
	offer_reject( function () { jet_calculate_source_financing( jet_cart_financial_source(), 0, 10, false, 'unknown' ); }, 'invalid_offer_context' );
	offer_clean();
} );

foreach ( array( 'cart', 'order' ) as $target ) {
	foreach ( array( 'product', 'quantity', 'variation', 'price', 'shipping', 'coupon' ) as $change ) {
		offer_case( "$target source change: $change", function () use ( $target, $change ) {
			offer_reset( array( 85, 86 ) ); $context = 'cart' === $target ? 'cart' : 'checkout_blocks';
			$quote = offer_ajax( $context ); $payload = offer_payload( $quote );
			$object = 'cart' === $target ? WC()->cart : $GLOBALS['offer_order'];
			switch ( $change ) {
				case 'product': $object->items[0]['product_id'] = 87; break;
				case 'quantity': $object->items[0]['quantity'] = 2; break;
				case 'variation': $object->items[0]['variation_id'] = 8501; break;
				case 'price': $object->total = 999; $object->items[0]['line_total'] = 499; break;
				case 'shipping': $object->adjustments['shipping_total'] = 1; break;
				case 'coupon': $object->adjustments['coupons'] = array( 'synthetic-coupon' ); break;
			}
			offer_reject( function () use ( $payload, $target ) { jet_validate_submission_financing( $payload, 'cart' === $target ? 'cart' : 'checkout_classic', 'cart' === $target ? null : $GLOBALS['offer_order'] ); }, 'stale_offer' );
			offer_clean();
		} );
	}
}
offer_case( 'Equivalent discounted/taxed Cart and Order sources verify', function () {
	offer_reset( array( 85 ) );
	$cart = WC()->cart;
	$cart->items[0]['line_subtotal_tax'] = 200;
	$cart->items[0]['line_total'] = 900; $cart->items[0]['line_tax'] = 180;
	$cart->adjustments = array( 'discount_total' => 100, 'discount_tax' => 20, 'shipping_total' => 5, 'shipping_tax' => 1, 'fees' => 2, 'coupons' => array( 'synthetic-coupon' ) );
	$cart->total = 1088; $GLOBALS['offer_order'] = new JetBasketOfferOrder( $cart );
	$quote = offer_ajax( 'checkout_blocks' ); $payload = offer_payload( $quote );
	basket_expect( jet_cart_financial_source() === jet_order_financial_source( $GLOBALS['offer_order'] ), 'Equivalent sources differ.' );
	basket_expect( jet_validate_submission_financing( $payload, 'checkout_classic', $GLOBALS['offer_order'] )['jet_priceall'] === 1088.0, 'Adjusted snapshot failed.' );
	offer_clean();
} );
offer_case( 'Unchanged V1 token contract and old uniform offers remain compatible', function () {
	basket_owner_promos(); basket_promo( '82_84', '0.00', '10' );
	$quote = offer_ajax( 'cart' ); $decoded = offer_decoded( $quote['jet_offer'] );
	basket_expect( array_keys( $decoded ) === array( 'version', 'currency', 'context', 'card', 'binding', 'submission_id', 'issued', 'expires', 'source', 'calculation' ), 'HMAC payload format changed.' );
	basket_expect( 1 === $decoded['version'] && $decoded['expires'] >= $decoded['issued'] + 30 * MINUTE_IN_SECONDS && $decoded['expires'] <= time() + 30 * MINUTE_IN_SECONDS && $quote['jet_offer'] === offer_signed( $decoded ), 'HMAC format or lifetime changed.' );
	$legacy_promo = jet_get_promo( '82_84', 10, 1000 );
	$decoded['calculation'] = jet_financial_calculation( 1000, 0, 10, $legacy_promo['jet_purcent'] );
	basket_expect( jet_verify_financial_offer( offer_signed( $decoded ), 'cart', array(), false, str_repeat( 'a', 32 ) ) === $decoded['calculation'], 'Old valid uniform offer was rejected.' );
	$GLOBALS['wpdb']->rows[1]['jet_product_percent'] = '1.00';
	offer_reject( function () use ( $decoded ) { jet_verify_financial_offer( offer_signed( $decoded ), 'cart', array(), false, str_repeat( 'a', 32 ) ); }, 'different_rates' );
	offer_clean();
} );
foreach ( array( 'cart', 'checkout_classic', 'checkout_blocks' ) as $context ) {
	offer_case( "$context filter changes after claim but before delivery", function () use ( $context ) {
		basket_owner_promos(); $_POST = offer_payload( offer_ajax( $context ) );
		$GLOBALS['offer_after_claim'] = function () { $GLOBALS['wpdb']->rows[1]['jet_product_percent'] = '1.00'; };
		if ( 'cart' === $context ) { $result = offer_json( 'jet_send_card' ); basket_expect( 'different_rates' === $result['code'], 'Cart missed its owned-claim recheck.' ); }
		else { basket_expect( 'failure' === ( new Jet_Payment_Gateway() )->process_payment( 314 )['result'], 'Checkout missed its owned-claim recheck.' ); }
		basket_expect( 1 === $GLOBALS['offer_effects']['claims'] && ! array_filter( array_keys( $GLOBALS['basket_options'] ), function ( $key ) { return 0 === strpos( $key, 'jet_submission_' ) || 0 === strpos( $key, 'jet_checkout_submission_' ); } ), 'Pre-delivery rejection did not release its claim.' );
		foreach ( array( 'orders', 'mails', 'statuses', 'empties' ) as $effect ) { basket_expect( 0 === $GLOBALS['offer_effects'][$effect], 'Post-claim rejection had a delivery/order effect.' ); }
	} );
}
offer_case( 'Completed Cart replay precedes consumed offer and current-filter checks', function () {
	basket_owner_promos(); $_POST = offer_payload( offer_ajax( 'cart' ) );
	$stored = array( 'success' => 'success', 'code' => 'manual_registered' );
	$GLOBALS['basket_options'][jet_product_submission_key( $_POST, 'cart' )] = $stored;
	WC()->cart->items = array(); WC()->session = null; unset( $_POST['jet_offer'] );
	$GLOBALS['wpdb']->rows = array(); basket_promo( '*', '-1.00' );
	basket_expect( $stored === offer_json( 'jet_send_card' ), 'Completed Cart request was revalidated or resent.' );
	offer_clean();
} );
foreach ( array( 'checkout_classic', 'checkout_blocks' ) as $context ) {
	foreach ( array( false, true ) as $card ) {
		offer_case( "$context manual submission and durable cross-gateway replay", function () use ( $context, $card ) {
			basket_owner_promos(); $_POST = offer_payload( offer_ajax( $context, $card ) );
			$GLOBALS['basket_options']['jet_email'] = '';
			$gateway = $card ? new Jet_Card_Payment_Gateway() : new Jet_Payment_Gateway();
			basket_expect( $gateway->validate_fields(), 'Valid checkout fields failed.' );
			$result = $gateway->process_payment( 314 );
			basket_expect( 'success' === $result['result'] && 'manual_registered' === $result['code'], 'Manual checkout failed.' );
			basket_expect( array( 'state' => 'manual_registered' ) === get_option( 'jet_checkout_submission_314' ), 'Completion was not durable.' );
			basket_expect( 1 === $GLOBALS['offer_effects']['claims'] && 1 === $GLOBALS['offer_effects']['statuses'] && 1 === $GLOBALS['offer_effects']['empties'] && 0 === $GLOBALS['offer_effects']['orders'], 'Unexpected order lifecycle.' );
			basket_expect( 2 === count( $GLOBALS['offer_mails'] ), 'Manual checkout notifications were not exercised.' );
			foreach ( $GLOBALS['offer_mails'] as $mail ) { basket_expect( ! in_array( 'bank@example.test', (array) $mail[0], true ), 'Manual registration attempted bank delivery.' ); }
			$before = $GLOBALS['offer_effects']; $_POST = array(); WC()->session = null;
			$GLOBALS['wpdb']->rows = array(); basket_promo( '*', '-1.00' ); $GLOBALS['basket_options']['jet_email'] = 'invalid';
			$other = $card ? new Jet_Payment_Gateway() : new Jet_Card_Payment_Gateway();
			basket_expect( $other->process_payment( 314 ) === $result && $before === $GLOBALS['offer_effects'], 'Replay resent or revalidated a completed order.' );
		} );
	}
}
foreach ( array( 'success', 'processing', 'bank_sent', 'uncertain' ) as $state ) {
	offer_case( "Store API replay state $state", function () use ( $state ) {
		$GLOBALS['basket_options']['jet_checkout_submission_314'] = array( 'state' => $state );
		WC()->cart->items = array(); WC()->session = null; $_POST = array();
		$context = (object) array( 'payment_method' => 'jetpaymentcard', 'order' => $GLOBALS['offer_order'] );
		$result = new class {
			public $status, $details, $redirect;
			public function set_status( $value ) { $this->status = $value; }
			public function set_payment_details( $value ) { $this->details = $value; }
			public function set_redirect_url( $value ) { $this->redirect = $value; }
		};
		jet_checkout_store_api_replay( $context, $result );
		basket_expect( $result->status === ( 'success' === $state ? 'success' : 'failure' ), 'Wrong Store API replay result.' );
		offer_clean();
	} );
}
offer_case( 'Nonce boundary remains before Cart submission validation', function () {
	$_POST = array( 'security' => 'invalid' );
	basket_expect( 'bad_nonce' === offer_json( 'jet_send_card' )['code'], 'Nonce boundary changed.' );
	offer_clean();
} );

echo "PASS basket integration: $scenarios scenarios, $checks assertions; real AJAX/HMAC/submission gates, offline effects only.\n";
