<?php
/**
 * Shared offline basket fixture (PHP 7.4+, no WP/WC or extra dependencies).
 * Uses production source helpers, promotion selector and financial calculator.
 * The SQL contract is guarded; selection uses in-memory rows and a frozen DB date,
 * not a MySQL connection. Callers reject effects or record them in memory.
 */
error_reporting( E_ALL );
set_error_handler( function ( $severity, $message, $file, $line ) {
	throw new ErrorException( $message, 0, $severity, $file, $line );
} );
define( 'ABSPATH', '/jet-basket-offline/' );
define( 'JET_INCLUDES_DIR', dirname( __DIR__ ) . '/includes' );
define( 'ARRAY_A', 'ARRAY_A' );

function add_action( ...$args ) {}
function add_filter( ...$args ) {}
function get_option( $key, $default = false ) { return $GLOBALS['basket_options'][$key] ?? $default; }
function get_woocommerce_currency() { return $GLOBALS['basket_currency']; }
function basket_forbidden() { throw new RuntimeException( 'Unexpected runtime side effect or context rebuild.' ); }
class JetBasketDatabase {
	public $prefix = 'offline_';
	public $rows = array();
	public $calls = array();
	public $today = '2026-06-15 00:00:00';

	public function prepare( $sql, ...$args ) { return array( $sql, $args ); }
	public function query( ...$args ) { basket_forbidden(); }
	public function get_row( $prepared, $format ) {
		list( $sql, $args ) = $prepared;
		// Guard the production selector's predicates/priority before emulating them.
		$contract = "SELECT jet_product_percent FROM offline_jet_kop WHERE (jet_product_id = '*' OR jet_product_id = %s) AND FIND_IN_SET(%d, REPLACE(jet_product_meseci, '_', ',')) AND %f >= jet_product_price AND jet_product_start <= CURDATE() AND jet_product_end >= CURDATE() ORDER BY CASE WHEN jet_product_id = %s THEN 0 ELSE 1 END, id ASC LIMIT 1";
		if ( preg_replace( '/\s+/', ' ', trim( $sql ) ) !== $contract || ARRAY_A !== $format || count( $args ) !== 4 || $args[0] !== $args[3] ) {
			throw new RuntimeException( 'Unexpected promotion SQL contract.' );
		}
		$this->calls[] = $args;
		list( $id, $term, $principal ) = $args;
		$rows = array_filter( $this->rows, function ( $row ) use ( $id, $term, $principal ) {
			return ( '*' === $row['jet_product_id'] || $id === $row['jet_product_id'] )
				&& in_array( (string) $term, explode( '_', $row['jet_product_meseci'] ), true )
				&& $principal >= (float) $row['jet_product_price']
				&& $row['jet_product_start'] <= $this->today && $row['jet_product_end'] >= $this->today;
		} );
		usort( $rows, function ( $a, $b ) use ( $id ) {
			$priority_a = $a['jet_product_id'] === $id ? 0 : 1;
			$priority_b = $b['jet_product_id'] === $id ? 0 : 1;
			return $priority_a === $priority_b ? $a['id'] <=> $b['id'] : $priority_a <=> $priority_b;
		} );
		return $rows ? array( 'jet_product_percent' => $rows[0]['jet_product_percent'] ) : null;
	}
}

function basket_reset() {
	$GLOBALS['basket_options'] = array( 'woocommerce_currency' => 'EUR', 'jet_status_in' => 1, 'jet_card_in' => 1, 'jet_minprice' => 75, 'jet_purcent' => 1.4, 'jet_purcent_card' => 1, 'jet_vnoski_default' => 12 );
	$GLOBALS['basket_currency'] = 'EUR';
	$GLOBALS['wpdb'] = new JetBasketDatabase();
}
basket_reset();
require JET_INCLUDES_DIR . '/functions.php';
require JET_INCLUDES_DIR . '/jet_calculate.php';

$checks = 0;
$scenarios = 0;
function basket_expect( $condition, $label ) {
	++$GLOBALS['checks'];
	if ( ! $condition ) { throw new RuntimeException( $label ); }
}
function basket_case( $label, $test ) {
	basket_reset();
	++$GLOBALS['scenarios'];
	try { $test(); } catch ( Throwable $error ) { throw new RuntimeException( $label . ': ' . $error->getMessage(), 0, $error ); }
}
function basket_valid( $result, $percent, $term ) {
	basket_expect( $result['valid'] && 'valid' === $result['reason'] && null === $result['constraint'], 'Expected a valid scheme.' );
	basket_expect( $percent === $result['percent'], 'Wrong effective percent.' );
	basket_expect( $term === $result['calculation']['jet_vnoski'], 'Wrong selected term.' );
}
function basket_invalid( $result, $reason, $constraint = null ) {
	basket_expect( ! $result['valid'] && $reason === $result['reason'] && $constraint === $result['constraint'], 'Wrong rejection: ' . json_encode( $result ) );
	basket_expect( null === $result['percent'] && null === $result['calculation'], 'Invalid scheme exposed financial results.' );
}
function basket_source( $ids, $amount = 1000, $quantity = 1, $variation = 0 ) {
	$lines = array();
	foreach ( $ids as $id ) { $lines[] = jet_financial_line( $id, $variation, $quantity, $amount / count( $ids ) / $quantity ); }
	return jet_financial_source( $amount, $lines );
}
function basket_promo( $id, $percent, $terms = '3_6_9_10_12_15_18_24_30_36', $overrides = array() ) {
	$GLOBALS['wpdb']->rows[] = array_merge( array(
		'id' => count( $GLOBALS['wpdb']->rows ) + 1, 'jet_product_id' => (string) $id,
		'jet_product_percent' => $percent, 'jet_product_meseci' => $terms, 'jet_product_price' => '0.00',
		'jet_product_start' => '2020-01-01 00:00:00', 'jet_product_end' => '2099-12-31 00:00:00',
	), $overrides );
}
function basket_owner_promos() {
	basket_promo( 82, '0.00', '10' );
	basket_promo( 84, '0.00', '10' );
	basket_promo( 83, '1.00', '10' );
}
