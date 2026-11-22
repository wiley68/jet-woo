<?php

use Automattic\WooCommerce\Blocks\Integrations\IntegrationInterface;
use Automattic\WooCommerce\StoreApi\Schemas\V1\CartSchema;
use Automattic\WooCommerce\StoreApi\SessionHandler as StoreApiSessionHandler;

defined( 'ABSPATH' ) || exit;

class Jet_Cart_Blocks implements IntegrationInterface {
	const HANDLE = 'jet-cart-blocks-ui';
	const BLOCK_NAME = 'jetcredit/cart-financing';

	public function get_name() {
		return 'jet-cart-blocks';
	}

	private function block_metadata() {
		return array(
			'name'       => self::BLOCK_NAME,
			'apiVersion' => 3,
			'title'      => 'JET / Card',
			'category'   => 'woocommerce',
			'parent'     => array( 'woocommerce/cart-totals-block' ),
			'supports'   => array( 'multiple' => false, 'inserter' => false ),
			'attributes' => array(
				'lock' => array( 'type' => 'object', 'default' => array( 'remove' => true, 'move' => true ) ),
			),
		);
	}

	public function initialize() {
		$metadata = $this->block_metadata();
		register_block_type(
			self::BLOCK_NAME,
			array(
				'api_version'     => $metadata['apiVersion'],
				'title'           => $metadata['title'],
				'category'        => $metadata['category'],
				'parent'          => $metadata['parent'],
				'supports'        => $metadata['supports'],
				'attributes'      => $metadata['attributes'],
				'render_callback' => static function () {
					return '<div class="wp-block-jetcredit-cart-financing"></div>';
				},
			)
		);
		jet_register_cart_script();
		wp_register_script(
			self::HANDLE,
			JET_JS_URI . 'jetcredit_cart_blocks.js',
			array( 'jet_cart_js', 'wc-blocks-checkout', 'wc-blocks-data-store', 'wc-settings', 'wp-element', 'wp-data', 'wp-blocks' ),
			filemtime( JET_PLUGIN_DIR . '/js/jetcredit_cart_blocks.js' ),
			true
		);
	}

	public function get_script_handles() {
		return array( self::HANDLE );
	}

	public function get_editor_script_handles() {
		return $this->get_script_handles();
	}

	public function get_script_data() {
		$config = jet_frontend_configuration();
		unset( $config['nonce'] ); // The existing Offers client obtains its nonce via AJAX.
		$config['available'] = $config['available'] && jet_cart_blocks_enabled();
		$buttons = '';
		if ( $config['available'] ) {
			ob_start();
			jet_render_cart_buttons( array(), (int) get_option( 'jet_card_in' ), false );
			$buttons = ob_get_clean();
		}
		return array( 'metadata' => $this->block_metadata(), 'config' => $config, 'buttons' => $buttons );
	}
}

function jet_cart_blocks_enabled() {
	return 0 !== (int) get_option( 'jet_cart_show' ) && 1 === (int) get_option( 'jet_status_in' );
}

add_action( 'woocommerce_blocks_cart_block_registration', static function ( $registry ) {
	$registry->register( new Jet_Cart_Blocks() );
} );

add_action( 'woocommerce_blocks_enqueue_cart_block_scripts_after', static function () {
	if ( jet_cart_blocks_enabled() && ! is_product() && ! is_checkout() ) {
		jet_enqueue_cart_style();
		add_action( 'wp_footer', 'jet_cart_blocks_render_popup' );
	}
} );

function jet_cart_blocks_render_popup() {
	static $rendered = false;
	if ( $rendered || did_action( 'woocommerce_after_cart_totals' ) ) {
		return;
	}
	try {
		jet_require_eur_context();
		jet_minimum_principal();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		return;
	}
	$rendered = true;
	jet_render_cart_popup( get_option( 'jet_vnoski_default' ), true );
	echo '<div id="jet_alert_overlay" class="jet_alert_overlay"></div>';
}

function jet_cart_blocks_store_data() {
	// Store API cart routes calculate totals before CartSchema builds the response.
	// An AJAX offer uses the site's cookie session, so don't advertise a token cart.
	if ( ! jet_cart_blocks_enabled() || ! did_action( 'woocommerce_after_calculate_totals' ) ||
		! WC()->cart || WC()->cart->is_empty() || WC()->session instanceof StoreApiSessionHandler ) {
		return array();
	}
	try {
		$source = jet_cart_financial_source();
		return $source['amount'] >= jet_minimum_principal() ? array( 'source' => jet_cart_source_fingerprint( $source ) ) : array();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		return array();
	}
}

if ( function_exists( 'woocommerce_store_api_register_endpoint_data' ) ) {
	woocommerce_store_api_register_endpoint_data(
		array(
			'endpoint'        => CartSchema::IDENTIFIER,
			'namespace'       => 'jetcredit',
			'data_callback'   => 'jet_cart_blocks_store_data',
			'schema_callback' => static function () {
				return array( 'source' => array( 'description' => 'Financial Cart fingerprint', 'type' => 'string', 'readonly' => true ) );
			},
		)
	);
}
