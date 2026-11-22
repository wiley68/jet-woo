<?php
require_once __DIR__ . '/jet-financial-rules.php';
require_once JET_INCLUDES_DIR . '/class-jet-button-schemes.php';

/**
 * Sanitize a field value for bank email rows.
 * Rows end with ";" — any ";" or newlines inside values would break parsing.
 *
 * @param mixed $value Raw field value.
 * @return string
 */
function jet_sanitize_bank_email_field( $value ) {
	$value = (string) $value;
	$value = str_replace( ';', '', $value );
	$value = preg_replace( '/[\r\n]+/', ' ', $value );
	$value = preg_replace( '/\s+/', ' ', $value );
	return trim( $value );
}

function jet_do_output_buffer() {
	ob_start();
}
add_action( 'init', 'jet_do_output_buffer' );

function jet_load_class_plugin() {
	if ( ! class_exists( 'WC_Payment_Gateway' ) ) {
		return;
	}
	include JET_INCLUDES_DIR . '/class-jet-payment-gateway.php';
	include JET_INCLUDES_DIR . '/class-card-jet-payment-gateway.php';
}
add_action( 'plugins_loaded', 'jet_load_class_plugin', 0 );

function add_jet_gateway_class( $gateways ) {
	$gateways[] = 'Jet_Payment_Gateway';
	$gateways[] = 'Jet_Card_Payment_Gateway';
	return $gateways;
}
add_filter( 'woocommerce_payment_gateways', 'add_jet_gateway_class' );

add_action('wp_ajax_nopriv_jet_get_nonce', 'jet_get_nonce');
add_action('wp_ajax_jet_get_nonce', 'jet_get_nonce');

function jet_get_nonce() {
	try {
		jet_ensure_offer_session();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		wp_send_json_error( array( 'code' => $error->getMessage() ) );
	}
	wp_send_json_success([
		'nonce' => wp_create_nonce('jet_nonce'),
	]);
}

function jet_add_meta_admin() {
	$screen = get_current_screen();
	if ( isset( $screen->id ) && 'settings_page_jet-options' === $screen->id ) {
		if ( ! wp_style_is( 'jet_style_admin', 'enqueued' ) ) {
			wp_enqueue_style(
				'jet_style_admin',
				plugin_dir_url( __FILE__ ) . '../css/jet_admin.css',
				array(),
				filemtime(JET_PLUGIN_DIR . '/css/jet_admin.css'),
				'all'
			);
		}
		if ( ! wp_script_is( 'jet_credit_admin', 'enqueued' ) ) {
			wp_enqueue_script(
				'jet_credit_admin',
				plugin_dir_url( __FILE__ ) . '../js/jet_admin.js',
				array( 'jquery' ),
				filemtime(JET_PLUGIN_DIR . '/js/jet_admin.js'),
				true
			);
		}
		wp_localize_script(
			'jet_credit_admin',
			'jet_admin',
			array(
				'ajax_url' => admin_url( 'admin-ajax.php' ),
				'nonce'    => wp_create_nonce( 'jet_nonce' ),
			)
		);
	}
}
add_action( 'admin_enqueue_scripts', 'jet_add_meta_admin' );

function jet_frontend_configuration() {
	$rules = jet_financial_rules();
	$available = true;
	try {
		jet_require_eur_context();
		$rules['min_principal'] = jet_minimum_principal();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		$available = false;
	}
	return array( 'ajax_url' => admin_url( 'admin-ajax.php' ), 'nonce' => wp_create_nonce( 'jet_nonce' ), 'rules' => $rules, 'available' => $available );
}

function jet_register_offer_script() {
	if ( ! wp_script_is( 'jet-offers', 'registered' ) ) {
		wp_register_script( 'jet-offers', JET_JS_URI . 'jetcredit_offers.js', array( 'jquery' ), filemtime( JET_PLUGIN_DIR . '/js/jetcredit_offers.js' ), true );
	}
}

function jet_register_cart_script() {
	jet_register_offer_script();
	if ( ! wp_script_is( 'jet_cart_js', 'registered' ) ) {
		wp_register_script( 'jet_cart_js', JET_JS_URI . '/jetcredit_cart.js', array( 'jquery', 'jet-offers' ), filemtime( JET_PLUGIN_DIR . '/js/jetcredit_cart.js' ), true );
	}
}

function jet_enqueue_cart_style() {
	wp_enqueue_style( 'jet_cart_styles', JET_CSS_URI . '/jetcredit_cart.css', array(), filemtime( JET_PLUGIN_DIR . '/css/jetcredit_cart.css' ), 'all' );
}

function jet_add_meta() {
	global $post;
	if ( is_product() || is_cart() || is_checkout() ) { jet_register_offer_script(); }
	if ( is_product() ) {
		wp_enqueue_style(
			'jet_styles',
			JET_CSS_URI . '/jetcredit_product.css',
			array(),
			filemtime(JET_PLUGIN_DIR . '/css/jetcredit_product.css'),
			'all'
		);
		wp_enqueue_script(
			'jet_js',
			JET_JS_URI . '/jetcredit_product.js',
			array( 'jquery', 'jet-offers' ),
			filemtime(JET_PLUGIN_DIR . '/js/jetcredit_product.js'),
			true
		);
		wp_localize_script(
			'jet_js',
			'jet_js',
			jet_frontend_configuration()
		);
	}
	if ( is_cart() ) {
		jet_enqueue_cart_style();
		jet_register_cart_script();
		wp_enqueue_script( 'jet_cart_js' );
		wp_localize_script(
			'jet_cart_js',
			'jet_cart_js',
			jet_frontend_configuration()
		);
	}
	if ( is_checkout() ) {
		wp_enqueue_style(
			'jet_checkout_styles',
			JET_CSS_URI . '/jetcredit_checkout.css',
			array(),
			filemtime(JET_PLUGIN_DIR . '/css/jetcredit_checkout.css'),
			'all'
		);
		wp_enqueue_script(
			'jet_checkout_js',
			JET_JS_URI . '/jetcredit_checkout.js',
			array( 'jquery', 'jet-offers' ),
			filemtime(JET_PLUGIN_DIR . '/js/jetcredit_checkout.js'),
			true
		);
		wp_localize_script(
			'jet_checkout_js',
			'jet_checkout_js',
			jet_frontend_configuration()
		);
	}
}
add_action( 'wp_enqueue_scripts', 'jet_add_meta' );

if ( function_exists( 'is_cart' ) && is_cart() ) {
	return function_exists( 'WC' ) && WC()->cart && is_page( wc_get_page_id( 'cart' ) );
}

function jet_create_tables() {
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';

	$table_kop_name   = $wpdb->prefix . 'jet_kop';
	$charset_collate  = $wpdb->get_charset_collate();
	$table_kop_exists = ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table_kop_name ) ) === $table_kop_name );

	if ( ! $table_kop_exists ) {
		$sql_kop = "CREATE TABLE $table_kop_name (
			id mediumint(9) NOT NULL AUTO_INCREMENT,
			jet_product_id varchar(20) NOT NULL,
			jet_product_percent DECIMAL(5,2) NOT NULL,
			jet_product_meseci varchar(50) NOT NULL,
			jet_product_price DECIMAL(10,2) UNSIGNED NOT NULL,
			jet_product_start DATETIME NOT NULL,
			jet_product_end DATETIME NOT NULL,
			PRIMARY KEY (id),
			FULLTEXT idx (`jet_product_id`)
		) $charset_collate;";
		dbDelta( $sql_kop );
	}
}

function jet_read_kop() {
	global $wpdb;
	$results = $wpdb->get_results( "SELECT * FROM {$wpdb->prefix}jet_kop", OBJECT );
	return $results;
}

function jet_get_promo( $jet_product_id, $jet_vnoski, $jet_total_credit_price ) {
	$result = array();
	$jet_purcent = (float) get_option( 'jet_purcent' );
	$jet_purcent_card = (float) get_option( 'jet_purcent_card' );
	$jet_show_button = true;

	global $wpdb;

	$table = $wpdb->prefix . 'jet_kop';

	$sql = $wpdb->prepare(
		"
		SELECT jet_product_percent
		FROM {$table}
		WHERE (jet_product_id = '*' OR jet_product_id = %s)
		  AND FIND_IN_SET(%d, REPLACE(jet_product_meseci, '_', ','))
		  AND %f >= jet_product_price
		  AND jet_product_start <= CURDATE()
		  AND jet_product_end >= CURDATE()
		ORDER BY CASE WHEN jet_product_id = %s THEN 0 ELSE 1 END, id ASC
		LIMIT 1
		",
		(string) $jet_product_id,
		(int) $jet_vnoski,
		(float) $jet_total_credit_price,
		(string) $jet_product_id
	);

	$row = $wpdb->get_row($sql, ARRAY_A);

	if (!empty($row)) {
		if ((float)$row['jet_product_percent'] === -1.00) {
			$jet_show_button = false;
		} else {
			$jet_purcent = (float)$row['jet_product_percent'];
			$jet_purcent_card = (float)$row['jet_product_percent'];
		}
	}

	$result = [
		'jet_show_button' => $jet_show_button,
		'jet_purcent' => $jet_purcent,
		'jet_purcent_card' => $jet_purcent_card,
	];
	return $result;
}

function jet_credit_button() {
	try {
		jet_require_eur_context();
		$jet_minimum = jet_minimum_principal();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		return null;
	}

	$jet_product = wc_get_product();

	$jet_price = (float) wc_get_price_including_tax( $jet_product );
	if ( 0 === $jet_price ) {
		return null;
	}

	$jet_currency_code = get_woocommerce_currency();
	if ( 'EUR' !== $jet_currency_code || 'EUR' !== get_option( 'woocommerce_currency' ) ) {
		return null;
	}

	$is_active = (int) get_option( 'jet_status_in' );
	if ( 0 === $is_active ) {
		return null;
	}

	$jet_sign = 'евро';

	$jet_initial_term_threshold = JET_INITIAL_TERM_THRESHOLD_EUR;

	$_minprice = $jet_minimum;
	$jet_show_button_initial = $jet_price >= $_minprice;

	$jet_gap            = (int) get_option( 'jet_gap' );
	$jet_vnoski_default = get_option( 'jet_vnoski_default' );
	$jet_button_type    = get_option( 'jet_button_type', 'standard' );
	if ( ! in_array( $jet_button_type, array( 'standard', 'wide' ), true ) ) {
		$jet_button_type = 'standard';
	}
	$jet_btn_text        = get_option( 'jet_btn_text', 'Купи на изплащане с' );
	$jet_btn_text_card   = get_option( 'jet_btn_text_card', 'На вноски с твоята кредитна карта' );
	$jet_btn_logo        = (int) get_option( 'jet_btn_logo', 1 );
	$jet_btn_max_width   = (int) get_option( 'jet_btn_max_width', 570 );
	$jet_btn_round       = (int) get_option( 'jet_btn_round', 16 );
	$jet_btn_font        = (int) get_option( 'jet_btn_font', 14 );
	if ( $jet_btn_max_width < 30 ) {
		$jet_btn_max_width = 30;
	} elseif ( $jet_btn_max_width > 1200 ) {
		$jet_btn_max_width = 1200;
	}
	if ( $jet_btn_round < 0 ) {
		$jet_btn_round = 0;
	} elseif ( $jet_btn_round > 25 ) {
		$jet_btn_round = 25;
	}
	if ( $jet_btn_font < 6 ) {
		$jet_btn_font = 6;
	} elseif ( $jet_btn_font > 36 ) {
		$jet_btn_font = 36;
	}
	$jet_button_scheme_idx = Jet_Button_Schemes::normalize_index( get_option( 'jet_button_scheme', '0' ) );
	$jet_wide_wrap_style   = Jet_Button_Schemes::wrap_inline_style( $jet_button_scheme_idx ) . sprintf( '--jet-wide-max-width:%dpx;--jet-wide-radius:%dpx;--jet-wide-font-size:%dpx;', $jet_btn_max_width, $jet_btn_round, $jet_btn_font );
	if ( $jet_price < $jet_initial_term_threshold ) {
		$jet_vnoski = '9';
	} else {
		$jet_vnoski = $jet_vnoski_default;
	}

	$jet_card_in = (int) get_option( 'jet_card_in' );
	$is_vnoska   = (int) get_option( 'jet_vnoska' );

	$jet_name     = '';
	$jet_lastname = '';
	$jet_email    = '';
	$jet_phone    = '';
	if ( function_exists( 'wp_get_current_user' ) ) {
		$jet_customer = wp_get_current_user();
		$jet_name     = $jet_customer->user_firstname;
		$jet_lastname = $jet_customer->user_lastname;
		$jet_email    = $jet_customer->user_email;
		$jet_user_id  = $jet_customer->ID;
		$jet_phone    = get_user_meta( $jet_user_id, 'phone_number', true );
	}

	?>
	<input type="hidden" id="jet_price" value="<?php echo (float)wc_get_price_including_tax($jet_product); ?>" />
	<input type="hidden" id="jet_product_id" value="<?php echo (int)$jet_product->get_Id(); ?>" />
	<input type="hidden" id="jet_variation_id" value="" />
	<input type="hidden" id="jet_card_in" value="<?php echo (int)$jet_card_in; ?>" />
	<div
		id="jet-product-button-container"
		data-jet-minprice="<?php echo esc_attr( number_format( $_minprice, 2, '.', '' ) ); ?>"
		data-jet-currency="<?php echo esc_attr( $jet_currency_code ); ?>"
		style="display:<?php echo $jet_show_button_initial ? 'block' : 'none'; ?>;padding-top:<?php echo $jet_gap; ?>px;"
	>
		<div id="jet_alert_overlay" class="jet_alert_overlay"></div>
		<div id="jet_alert_box"></div>
		<?php if ( 'wide' === $jet_button_type ) { ?>
			<div class="jet_wide_button_wrap" style="<?php echo esc_attr( $jet_wide_wrap_style ); ?>">
				<button
					type="button"
					id="btn_jet"
					class="jet_wide_button"
				>
					<div class="jet_wide_button_head">
						<span><?php echo esc_html( $jet_btn_text ); ?></span>
						<?php if ( 1 === $jet_btn_logo ) { ?>
							<img src="<?php echo esc_url( JET_IMAGES_URI . '/jet_logo.png' ); ?>" alt="ПБ Лични Финанси" class="jet_wide_button_logo" />
						<?php } ?>
					</div>
					<?php if (1 === (int) $is_vnoska) { ?>
						<div class="jet_wide_button_text jet_button_installment" style="display: none;">

								<span id="jet_vnoski_text"></span> x <span id="jet_vnoska"></span> <?php echo $jet_sign; ?>

						</div>
					<?php } ?>
				</button>

				<?php if (1 === (int) $jet_card_in) { ?>
					<button
						type="button"
						id="btn_jet_card"
						class="jet_wide_button"
					>
						<div class="jet_wide_button_head">
							<span><?php echo esc_html( $jet_btn_text_card ); ?></span>
							<?php if ( 1 === $jet_btn_logo ) { ?>
								<img src="<?php echo esc_url( JET_IMAGES_URI . '/jet_logo.png' ); ?>" alt="ПБ Лични Финанси" class="jet_wide_button_logo" />
							<?php } ?>
						</div>
						<?php if (1 === (int) $is_vnoska) { ?>
							<div class="jet_wide_button_text jet_button_installment" style="display: none;">

									<span id="jet_vnoski_text_card"></span> x <span id="jet_vnoska_card"></span> <?php echo $jet_sign; ?>

							</div>
						<?php } ?>
					</button>
				<?php } ?>
			</div>
		<?php } else { ?>
			<table class="jet_table_img">
				<tr>
					<td class="jet_button_table">
						<img
							id="btn_jet"
							class="jet_logo"
							src="<?php echo JET_IMAGES_URI; ?>/jet.png"
							alt="Кредитен модул ПБ Лични Финанси"
							title="Кредитен модул ПБ Лични Финанси"
						/>
					</td>
				</tr>
				<?php if ($is_vnoska == 1) { ?>
				<tr class="jet_button_installment" style="display: none;">
					<td class="jet_button_table">

							<p><span id="jet_vnoski_text"></span> x <span id="jet_vnoska"></span> <?php echo $jet_sign; ?></p>

					</td>
				</tr>
				<?php } ?>
			</table>
			 <?php if ($jet_card_in == 1) { ?>
			<table class="jet_table_img">
				<tr>
					<td class="jet_button_table">
						<img
							id="btn_jet_card"
							class="jet_logo"
							src="<?php echo JET_IMAGES_URI; ?>/jet_card.png"
							alt="Специални предложения само за клиенти, които вече имат кредитна карта, издадена от ПБ Лични Финанси."
							title="Специални предложения само за клиенти, които вече имат кредитна карта, издадена от ПБ Лични Финанси."
						/>
					</td>
				</tr>
				<?php if ($is_vnoska == 1) { ?>
				<tr class="jet_button_installment" style="display: none;">
					<td class="jet_button_table">

							<p><span id="jet_vnoski_text_card"></span> x <span id="jet_vnoska_card"></span> <?php echo $jet_sign; ?></p>

					</td>
				</tr>
				<?php } ?>
			</table>
			<?php } ?>
		<?php } ?>
	</div>

	<div id="jet-product-popup-container" class="modalpayment_jet">
		<div class="modalpayment-content_jet">
			<div id="jet_body">
				<div class="jet_PopUp_Detailed_v1">
					<div class="jet_Mask">
						<div id="jet_step_1">
							<div class="jet_row jet_row_parva">
								<div class="jet_column_left">
									Първоначална вноска (<?php echo $jet_sign; ?>)
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active"
										type="number"
										min="0"
										step="0.01"
										id="jet_parva"
										value=0
									/>
									<button
										type="button"
										id="btn_preizcisli"
										class="jet_button_preizcisli"
									>Преизчисли</button>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Цена на стоките (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_priceall"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Брой погасителни вноски
								</div>
								<div class="jet_column_right">
									<select
										id="jet_vnoski"
										class="jet_input_text"
									>
										<option value="3" <?php if ($jet_vnoski == 3) { echo 'selected'; } ?>>3 месеца</option>
										<option value="6" <?php if ($jet_vnoski == 6) { echo 'selected'; } ?>>6 месеца</option>
										<option value="9" <?php if ($jet_vnoski == 9) { echo 'selected'; } ?>>9 месеца</option>
										<option value="10" <?php if ($jet_vnoski == 10) { echo 'selected'; } ?>>10 месеца</option>
										<option value="12" <?php if ($jet_vnoski == 12) { echo 'selected'; } ?>>12 месеца</option>
										<option value="15" <?php if ($jet_vnoski == 15) { echo 'selected'; } ?>>15 месеца</option>
										<option value="18" <?php if ($jet_vnoski == 18) { echo 'selected'; } ?>>18 месеца</option>
										<option value="24" <?php if ($jet_vnoski == 24) { echo 'selected'; } ?>>24 месеца</option>
										<option value="30" <?php if ($jet_vnoski == 30) { echo 'selected'; } ?>>30 месеца</option>
										<option value="36" <?php if ($jet_vnoski == 36) { echo 'selected'; } ?>>36 месеца</option>
									</select>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Общо кредит (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_total_credit_price"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Месечна вноска (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_vnoska_popup"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Фикс ГПР (%)
								</div>
								<div class="jet_column_right">
									<div class="jet_input_text jet_disable">
										<div><span id="jet_gpr"></span></div>
										<div></div>
									</div>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									ГЛП (%)
								</div>
								<div class="jet_column_right">
									<div class="jet_input_text jet_disable">
										<div><span id="jet_glp"></span></div>
										<div></div>
									</div>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Общо плащания (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_obshto"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_hr"></div>
							<div class="jet_row_footer">
								<div style="padding-bottom: 5px;">
									<input
										type="checkbox"
										name="uslovia"
										value="uslovia"
										id="uslovia"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/common-conditions-PFBG"
										class="jet_uslovia_a"
										title="Условия за кандидатстване на ПБ Лични Финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Запознах се с условията за кандидатстване на ПБ Лични финанси</span>
									</a>
								</div>
								<div>
									<input
										type="checkbox"
										name="uslovia1"
										value="uslovia1"
										id="uslovia1"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/Personal-Data-PFBG-retailers"
										class="jet_uslovia_a"
										title="Регламент (ЕС) 2016/679 от 27 април 2016 г. за защита на физическите лица по отношение на обработката на лични данни и за свободното движение на такива данни и за отмяна на Директива 95/46 / ЕО"
										target="_blank"
									>
										<span style="font-size: 14px;">"GDPR" означава Регламент (ЕС) 2016/679 от 27 април 2016 г. за защита на физическите лица по отношение на обработката на лични данни и за свободното движение на такива данни и за отмяна на Директива 95/46 / ЕО</span>
									</a>
								</div>
							</div>
							<div class="jet_row_bottom">
								<button
									type="button"
									class="jet_btn"
									id="back_jetcredit"
								>Откажи</button>
								<button
									type="button"
									class="jet_btn"
									id="buy_cart_jetcredit"
								>Добави в количката</button>
								<button
									type="button"
									class="jet_btn"
									id="buy_jetcredit"
									style="opacity: 0.5;"
									disabled
								>Купи на изплащане</button>
							</div>
						</div>

						<div id="jet_step_2">
							<div class="jet_row">
								<div class="jet_column_left">
									Име *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_name"
										autocomplete="off"
										value="<?php echo $jet_name; ?>"
									/>
									<input
										type="hidden"
										id="jet_lname"
										autocomplete="off"
										value=""
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Фамилия *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_lastname"
										autocomplete="off"
										value="<?php echo $jet_lastname; ?>"
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									ЕГН *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_egn"
										autocomplete="off"
										value=""
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Моб. телефон *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_phone"
										autocomplete="off"
										value="<?php echo $jet_phone; ?>"
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									E-Mail *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_email"
										autocomplete="off"
										value="<?php echo $jet_email; ?>"
									/>
								</div>
							</div>
							<div class="jet_hr"></div>
							<div class="jet_row_footer">
								<div style="padding-bottom: 5px;">
									<input
										type="checkbox"
										name="uslovia2"
										value="uslovia2"
										id="uslovia2"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/common-conditions-PFBG"
										class="jet_uslovia_a"
										title="Условия за кандидатстване на ПБ Лични Финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Запознах се с условията за кандидатстване на ПБ Лични финанси</span>
									</a>
								</div>
								<div style="padding-bottom: 5px;">
									<a
										href="https://www.postbank.bg/product-information-PBPG-retailers"
										class="jet_uslovia_a"
										title="Продуктова Информация на ПБ Лични финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Продуктова Информация на ПБ Лични финанси</span>
									</a>
								</div>
							</div>
							<div class="jet_row_bottom">
								<button
									type="button"
									class="jet_btn"
									id="back2_jetcredit"
								>Назад</button>
								<div style="flex: 1;"></div>
								<button
									type="button"
									class="jet_btn"
									id="close_jetcredit"
								>Откажи</button>
								<button
									type="button"
									class="jet_btn"
									id="buy2_jetcredit"
									style="opacity: 0.5;"
									disabled
								>Изпрати</button>
							</div>
						</div>

					</div>
				</div>
			</div>
		</div>
	</div>
<?php }
$jet_hook = get_option( 'jet_hook' );
if ( ! empty( $jet_hook ) ) {
	add_action( $jet_hook, 'jet_credit_button', 1 );
}

function jet_credit_button_cart() {
	try {
		jet_require_eur_context();
		$jet_minimum = jet_minimum_principal();
	} catch ( Jet_Financial_Validation_Exception $error ) {
		return null;
	}

	global $woocommerce;

	$jet_cart_show = (int) get_option( 'jet_cart_show' );
	if ( $jet_cart_show === 0 ) {
		return null;
	}

	$jet_currency_code = get_woocommerce_currency();
	if ( 'EUR' !== $jet_currency_code || 'EUR' !== get_option( 'woocommerce_currency' ) ) {
		return null;
	}

	$jet_price = $woocommerce->cart->get_total('float');
	if ( $jet_price === 0 ) {
		return null;
	}

	$is_active = (int) get_option( 'jet_status_in' );
	if ( $is_active === 0 ) {
		return null;
	}

	$jet_initial_term_threshold = JET_INITIAL_TERM_THRESHOLD_EUR;

	$_minprice = $jet_minimum;
	if ($jet_price < $_minprice) {
		return null;
	}

	try {
		$jet_initial_schemes = jet_cart_initial_schemes( jet_cart_financial_source() );
	} catch ( Jet_Financial_Validation_Exception $error ) {
		return null;
	}

	$jet_vnoski_default = get_option("jet_vnoski_default");
	if ($jet_price < $jet_initial_term_threshold) {
		$jet_vnoski = '9';
	} else {
		$jet_vnoski = $jet_vnoski_default;
	}

	$jet_card_in = (int)get_option("jet_card_in");

	$jet_products = '';
	$jet_products_qt = '';
	$jet_products_pr = '';
	$jet_products_vr = '';
	foreach ($woocommerce->cart->get_cart() as $cart_item) {
		$jet_products .= $cart_item['product_id'] . '_';
		$jet_products_qt .= $cart_item['quantity'] . '_';
		// При вариация взимаме продукта по variation_id, за да имаме цена с атрибутите
		$jet_product = ! empty($cart_item['variation_id'])
			? wc_get_product($cart_item['variation_id'])
			: wc_get_product($cart_item['product_id']);
		$jet_products_pr_current = (float)wc_get_price_including_tax($jet_product);

		$jet_products_pr .= number_format($jet_products_pr_current, 2, ".", "") . '_';
		$jet_products_vr .= $cart_item['variation_id'] . '_';
	}
	$jet_products = trim($jet_products, "_");
	$jet_products_qt = substr($jet_products_qt, 0, -1);
	$jet_products_pr = substr($jet_products_pr, 0, -1);
	$jet_products_vr = substr($jet_products_vr, 0, -1);
	?>
	<input type="hidden" id="jet_price" value="<?php echo $woocommerce->cart->get_total('float'); ?>" />
	<input type="hidden" id="jet_card_in" value="<?php echo (int)$jet_card_in; ?>" />
	<input type="hidden" id="jet_products" value="<?php echo $jet_products; ?>" />
	<input type="hidden" id="jet_products_qt" value="<?php echo $jet_products_qt; ?>" />
	<input type="hidden" id="jet_products_pr" value="<?php echo $jet_products_pr; ?>" />
	<input type="hidden" id="jet_products_vr" value="<?php echo $jet_products_vr; ?>" />
<?php
	jet_render_cart_buttons( $jet_initial_schemes, $jet_card_in );
	jet_render_cart_popup( $jet_vnoski );
}

/** Render the Cart buttons using a preview supplied by the caller. */
function jet_render_cart_buttons( $jet_initial_schemes, $jet_card_in, $render_overlay = true ) {
	$jet_sign = 'евро';
	$jet_gap = (int)get_option("jet_gap");
	$jet_button_type = get_option( 'jet_button_type', 'standard' );
	if ( ! in_array( $jet_button_type, array( 'standard', 'wide' ), true ) ) {
		$jet_button_type = 'standard';
	}
	$jet_btn_text        = get_option( 'jet_btn_text', 'Купи на изплащане с' );
	$jet_btn_text_card   = get_option( 'jet_btn_text_card', 'На вноски с твоята кредитна карта' );
	$jet_btn_logo        = (int) get_option( 'jet_btn_logo', 1 );
	$jet_btn_max_width   = (int) get_option( 'jet_btn_max_width', 570 );
	$jet_btn_round       = (int) get_option( 'jet_btn_round', 16 );
	$jet_btn_font        = (int) get_option( 'jet_btn_font', 14 );
	if ( $jet_btn_max_width < 30 ) {
		$jet_btn_max_width = 30;
	} elseif ( $jet_btn_max_width > 1200 ) {
		$jet_btn_max_width = 1200;
	}
	if ( $jet_btn_round < 0 ) {
		$jet_btn_round = 0;
	} elseif ( $jet_btn_round > 25 ) {
		$jet_btn_round = 25;
	}
	if ( $jet_btn_font < 6 ) {
		$jet_btn_font = 6;
	} elseif ( $jet_btn_font > 36 ) {
		$jet_btn_font = 36;
	}
	$jet_button_scheme_idx = Jet_Button_Schemes::normalize_index( get_option( 'jet_button_scheme', '0' ) );
	$jet_wide_wrap_style   = Jet_Button_Schemes::wrap_inline_style( $jet_button_scheme_idx ) . sprintf( '--jet-wide-max-width:%dpx;--jet-wide-radius:%dpx;--jet-wide-font-size:%dpx;', $jet_btn_max_width, $jet_btn_round, $jet_btn_font );
	$is_vnoska = (int)get_option("jet_vnoska");
	?>
	<div id="jet-product-button-container" data-jet-cart-schemes="<?php echo esc_attr( wp_json_encode( $jet_initial_schemes ) ); ?>" style="padding-top:<?php echo $jet_gap; ?>px;">
<?php if ( $render_overlay ) { ?>
		<div id="jet_alert_overlay" class="jet_alert_overlay"></div>
<?php } ?>
		<div id="jet_alert_box"></div>
		<?php if ( 'wide' === $jet_button_type ) { ?>
			<div class="jet_wide_button_wrap" style="<?php echo esc_attr( $jet_wide_wrap_style ); ?>">
				<button
					type="button"
					id="btn_jet"
					data-jet-cart-channel="jet" <?php echo ! empty( $jet_initial_schemes['jet']['valid'] ) ? '' : 'hidden'; ?>
					class="jet_wide_button"
				>
					<div class="jet_wide_button_head">
						<span><?php echo esc_html( $jet_btn_text ); ?></span>
						<?php if ( 1 === $jet_btn_logo ) { ?>
							<img src="<?php echo esc_url( JET_IMAGES_URI . '/jet_logo.png' ); ?>" alt="ПБ Лични Финанси" class="jet_wide_button_logo" />
						<?php } ?>
					</div>
					<?php if (1 === (int) $is_vnoska) { ?>
						<div class="jet_wide_button_text">

								<span id="jet_vnoski_text"><?php echo esc_html( $jet_initial_schemes['jet']['calculation']['jet_vnoski'] ?? '' ); ?></span> x <span id="jet_vnoska"><?php echo isset( $jet_initial_schemes['jet']['calculation'] ) ? number_format( $jet_initial_schemes['jet']['calculation']['jet_vnoska'], 2, '.', '' ) : ''; ?></span> <?php echo $jet_sign; ?>

						</div>
					<?php } ?>
				</button>
				<?php if (1 === (int) $jet_card_in) { ?>
					<button
						type="button"
						id="btn_jet_card"
						data-jet-cart-channel="jet_card" <?php echo ! empty( $jet_initial_schemes['jet_card']['valid'] ) ? '' : 'hidden'; ?>
						class="jet_wide_button"
					>
						<div class="jet_wide_button_head">
							<span><?php echo esc_html( $jet_btn_text_card ); ?></span>
							<?php if ( 1 === $jet_btn_logo ) { ?>
								<img src="<?php echo esc_url( JET_IMAGES_URI . '/jet_logo.png' ); ?>" alt="ПБ Лични Финанси" class="jet_wide_button_logo" />
							<?php } ?>
						</div>
						<?php if (1 === (int) $is_vnoska) { ?>
							<div class="jet_wide_button_text">

									<span id="jet_vnoski_text_card"><?php echo esc_html( $jet_initial_schemes['jet_card']['calculation']['jet_vnoski'] ?? '' ); ?></span> x <span id="jet_vnoska_card"><?php echo isset( $jet_initial_schemes['jet_card']['calculation'] ) ? number_format( $jet_initial_schemes['jet_card']['calculation']['jet_vnoska'], 2, '.', '' ) : ''; ?></span> <?php echo $jet_sign; ?>

							</div>
						<?php } ?>
					</button>
				<?php } ?>
			</div>
		<?php } else { ?>
			<table class="jet_table_img" data-jet-cart-channel="jet" <?php echo ! empty( $jet_initial_schemes['jet']['valid'] ) ? '' : 'hidden'; ?>>
				<tr>
					<td class="jet_button_table">
						<img
							id="btn_jet"
							class="jet_logo"
							src="<?php echo JET_IMAGES_URI; ?>/jet.png"
							alt="Кредитен модул ПБ Лични Финанси"
							title="Кредитен модул ПБ Лични Финанси"
						/>
					</td>
				</tr>
				<?php if ($is_vnoska == 1) { ?>
				<tr>
					<td class="jet_button_table">

							<p><span id="jet_vnoski_text"><?php echo esc_html( $jet_initial_schemes['jet']['calculation']['jet_vnoski'] ?? '' ); ?></span> x <span id="jet_vnoska"><?php echo isset( $jet_initial_schemes['jet']['calculation'] ) ? number_format( $jet_initial_schemes['jet']['calculation']['jet_vnoska'], 2, '.', '' ) : ''; ?></span> <?php echo $jet_sign; ?></p>

					</td>
				</tr>
				<?php } ?>
			</table>
			<?php if ($jet_card_in == 1) { ?>
				<table class="jet_table_img" data-jet-cart-channel="jet_card" <?php echo ! empty( $jet_initial_schemes['jet_card']['valid'] ) ? '' : 'hidden'; ?>>
					<tr>
						<td class="jet_button_table">
							<img
								id="btn_jet_card"
								class="jet_logo"
								src="<?php echo JET_IMAGES_URI; ?>/jet_card.png"
								alt="Специални предложения само за клиенти, които вече имат кредитна карта, издадена от ПБ Лични Финанси."
								title="Специални предложения само за клиенти, които вече имат кредитна карта, издадена от ПБ Лични Финанси."
							/>
						</td>
					</tr>
					<?php if ($is_vnoska == 1) { ?>
					<tr>
						<td class="jet_button_table">

								<p><span id="jet_vnoski_text_card"><?php echo esc_html( $jet_initial_schemes['jet_card']['calculation']['jet_vnoski'] ?? '' ); ?></span> x <span id="jet_vnoska_card"><?php echo isset( $jet_initial_schemes['jet_card']['calculation'] ) ? number_format( $jet_initial_schemes['jet_card']['calculation']['jet_vnoska'], 2, '.', '' ) : ''; ?></span> <?php echo $jet_sign; ?></p>

						</td>
					</tr>
					<?php } ?>
				</table>
			<?php } ?>
		<?php } ?>
	</div>

<?php
}

/** Render the popup for the active Cart UI, independently of its buttons. */
function jet_render_cart_popup( $jet_vnoski, $is_blocks = false ) {
	$jet_sign = 'евро';
	$jet_name = "";
	$jet_lastname = "";
	$jet_email = "";
	$jet_phone = "";
	if (function_exists("wp_get_current_user")) {
		$jet_customer = wp_get_current_user();
		$jet_name = $jet_customer->user_firstname;
		$jet_lastname = $jet_customer->user_lastname;
		$jet_email = $jet_customer->user_email;
		$jet_user_id = $jet_customer->ID;
		$jet_phone = get_user_meta($jet_user_id, 'phone_number', true);
	}
	?>
	<div id="jet-product-popup-container" class="modalpayment_jet"<?php if ( $is_blocks ) { ?> data-jet-cart-blocks<?php } ?>>
		<div class="modalpayment-content_jet">
			<div id="jet_body">
				<div class="jet_PopUp_Detailed_v1">
					<div class="jet_Mask">
						<div id="jet_step_1">
							<div class="jet_row jet_row_parva">
								<div class="jet_column_left">
									Първоначална вноска (<?php echo $jet_sign; ?>)
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active"
										type="number"
										min="0"
										step="0.01"
										id="jet_parva"
										value=0
									/>
									<button
										type="button"
										id="btn_preizcisli"
										class="jet_button_preizcisli"
									>Преизчисли</button>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Цена на стоките (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_priceall"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Брой погасителни вноски
								</div>
								<div class="jet_column_right">
									<select
										id="jet_vnoski"
										class="jet_input_text"
									>
										<option value="3" <?php if ($jet_vnoski == 3) { echo 'selected'; } ?>>3 месеца</option>
										<option value="6" <?php if ($jet_vnoski == 6) { echo 'selected'; } ?>>6 месеца</option>
										<option value="9" <?php if ($jet_vnoski == 9) { echo 'selected'; } ?>>9 месеца</option>
										<option value="10" <?php if ($jet_vnoski == 10) { echo 'selected'; } ?>>10 месеца</option>
										<option value="12" <?php if ($jet_vnoski == 12) { echo 'selected'; } ?>>12 месеца</option>
										<option value="15" <?php if ($jet_vnoski == 15) { echo 'selected'; } ?>>15 месеца</option>
										<option value="18" <?php if ($jet_vnoski == 18) { echo 'selected'; } ?>>18 месеца</option>
										<option value="24" <?php if ($jet_vnoski == 24) { echo 'selected'; } ?>>24 месеца</option>
										<option value="30" <?php if ($jet_vnoski == 30) { echo 'selected'; } ?>>30 месеца</option>
										<option value="36" <?php if ($jet_vnoski == 36) { echo 'selected'; } ?>>36 месеца</option>
									</select>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Общо кредит (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_total_credit_price"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Месечна вноска (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_vnoska_popup"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Фикс ГПР (%)
								</div>
								<div class="jet_column_right">
									<div class="jet_input_text jet_disable">
										<div><span id="jet_gpr"></span></div>
										<div></div>
									</div>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									ГЛП (%)
								</div>
								<div class="jet_column_right">
									<div class="jet_input_text jet_disable">
										<div><span id="jet_glp"></span></div>
										<div></div>
									</div>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">

										Общо плащания (<?php echo $jet_sign; ?>)

								</div>
								<div class="jet_column_right">

										<div class="jet_input_text jet_disable">
											<div><span id="jet_obshto"></span></div>
											<div></div>
										</div>

								</div>
							</div>
							<div class="jet_hr"></div>
							<div class="jet_row_footer">
								<div style="padding-bottom: 5px;">
									<input
										type="checkbox"
										name="uslovia"
										value="uslovia"
										id="uslovia"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/common-conditions-PFBG"
										class="jet_uslovia_a"
										title="Условия за кандидатстване на ПБ Лични Финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Запознах се с условията за кандидатстване на ПБ Лични финанси</span>
									</a>
								</div>
								<div>
									<input
										type="checkbox"
										name="uslovia1"
										value="uslovia1"
										id="uslovia1"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/Personal-Data-PFBG-retailers"
										class="jet_uslovia_a"
										title="Регламент (ЕС) 2016/679 от 27 април 2016 г. за защита на физическите лица по отношение на обработката на лични данни и за свободното движение на такива данни и за отмяна на Директива 95/46 / ЕО"
										target="_blank"
									>
										<span style="font-size: 14px;">"GDPR" означава Регламент (ЕС) 2016/679 от 27 април 2016 г. за защита на физическите лица по отношение на обработката на лични данни и за свободното движение на такива данни и за отмяна на Директива 95/46 / ЕО</span>
									</a>
								</div>
							</div>
							<div class="jet_row_bottom">
								<button
									type="button"
									class="jet_btn"
									id="back_jetcredit"
								>Откажи</button>
								<button
									type="button"
									class="jet_btn"
									id="buy_jetcredit"
									style="color: gray;background: #696969;"
									disabled
								>Купи на изплащане</button>
							</div>
						</div>

						<div id="jet_step_2">
							<div class="jet_row">
								<div class="jet_column_left">
									Име *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_name"
										autocomplete="off"
										value="<?php echo $jet_name; ?>"
									/>
									<input
										type="hidden"
										id="jet_lname"
										autocomplete="off"
										value=""
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Фамилия *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_lastname"
										autocomplete="off"
										value="<?php echo $jet_lastname; ?>"
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									ЕГН *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_egn"
										autocomplete="off"
										value=""
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									Моб. телефон *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_phone"
										autocomplete="off"
										value=""
									/>
								</div>
							</div>
							<div class="jet_row">
								<div class="jet_column_left">
									E-Mail *
								</div>
								<div class="jet_column_right">
									<input
										class="jet_input_text_active jet_left"
										type="text"
										id="jet_email"
										autocomplete="off"
										value="<?php echo $jet_email; ?>"
									/>
								</div>
							</div>
							<div class="jet_hr"></div>
							<div class="jet_row_footer">
								<div style="padding-bottom: 5px;">
									<input
										type="checkbox"
										name="uslovia2"
										value="uslovia2"
										id="uslovia2"
										class="jet_uslovia"
									/>
									&nbsp;&nbsp;&nbsp;
									<a
										href="https://www.postbank.bg/common-conditions-PFBG"
										class="jet_uslovia_a"
										title="Условия за кандидатстване на ПБ Лични Финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Запознах се с условията за кандидатстване на ПБ Лични финанси</span>
									</a>
								</div>
								<div style="padding-bottom: 5px;">
									<a
										href="https://www.postbank.bg/product-information-PBPG-retailers"
										class="jet_uslovia_a"
										title="Продуктова Информация на ПБ Лични финанси"
										target="_blank"
									>
										<span style="font-size: 14px;">Продуктова Информация на ПБ Лични финанси</span>
									</a>
								</div>
							</div>
							<div class="jet_row_bottom">
								<button
									type="button"
									class="jet_btn"
									id="back2_jetcredit"
								>Назад</button>
								<div style="flex: 1;"></div>
								<button
									type="button"
									class="jet_btn"
									id="close_jetcredit"
								>Откажи</button>
								<button
									type="button"
									class="jet_btn"
									id="buy2_jetcredit"
									style="color: gray;background: #696969;"
									disabled
								>Изпрати</button>
							</div>
						</div>

					</div>
				</div>
			</div>
		</div>
	</div>
	<?php
}
add_action( 'woocommerce_after_cart_totals', 'jet_credit_button_cart', 1 );


function jet_add_query_vars_filter($vars) {
	$vars[] = "product";
	$vars[] = "products_price";
	$vars[] = "vnoski";
	$vars[] = "redoven";
	$vars[] = "product_q";
	$vars[] = "product_p";
	$vars[] = "product_c";
	$vars[] = "product_m";
	$vars[] = "parva";
	$vars[] = "jet_card";
	return $vars;
}
add_filter( 'query_vars', 'jet_add_query_vars_filter' );

function jet_wordpress_get_params($param = null, $null_return = null) {
	if ($param) {
		$value = (
			!empty($_POST[$param]) ?
			trim(esc_sql($_POST[$param])) : (!empty($_GET[$param]) ?
				trim(esc_sql($_GET[$param])) : $null_return));
		return $value;
	} else {
		$params = array();
		foreach ($_POST as $key => $param) {
			$params[trim(esc_sql($key))] = (!empty($_POST[$key]) ? trim(esc_sql($_POST[$key])) :  $null_return);
		}
		foreach ($_GET as $key => $param) {
			$key = trim(esc_sql($key));
			if (!isset($params[$key])) {
				$params[trim(esc_sql($key))] = (!empty($_GET[$key]) ? trim(esc_sql($_GET[$key])) : $null_return);
			}
		}
		return $params;
	}
}

function jet_addfilter() {
	if ( ! current_user_can( 'manage_options' ) ) {
		wp_send_json_error( [ 'message' => 'Нямате права за тази операция.' ] );
	}

	check_ajax_referer('jet_nonce', 'security');

	$json = array();
	$jet_product_id = sanitize_text_field( $_POST['jet_product_id'] ?? '' );
	$jet_product_percent = (float) ( $_POST['jet_product_percent'] ?? -1.00 );
	$jet_product_meseci = sanitize_text_field( $_POST['jet_product_meseci'] ?? '' );
	$jet_product_price = (float) ( $_POST['jet_product_price'] ?? 0 );
	$jet_product_start = sanitize_text_field( $_POST['jet_product_start'] ?? '' );
	$jet_product_end = sanitize_text_field( $_POST['jet_product_end'] ?? '' );

	global $wpdb;
	$table_name = $wpdb->prefix . 'jet_kop';
	$exists = $wpdb->get_var( $wpdb->prepare(
		"SELECT COUNT(*) FROM $table_name WHERE jet_product_id = %s",
		$jet_product_id
	) );
	if ( $exists ) {
		$json['exist'] = 'Вече имате такъв филтър';
	} else {
		$json['exist'] = '';
		$jet_categories_current = array(
			"jet_product_id" => $jet_product_id,
			"jet_product_percent" => $jet_product_percent,
			"jet_product_meseci" => $jet_product_meseci,
			"jet_product_price" => $jet_product_price,
			"jet_product_start" => $jet_product_start,
			"jet_product_end" => $jet_product_end
		);
		$inserted = $wpdb->insert(
			$table_name,
			$jet_categories_current,
			array(
				'%s',
				'%f',
				'%s',
				'%f',
				'%s',
				'%s'
			)
		);
		if ($inserted) {
			$json['success'] = 'success';
		} else {
			$json['success'] = 'unsuccess';
		}
	}

	echo (json_encode($json));
	die();
}
add_action( 'wp_ajax_jet_addfilter', 'jet_addfilter' );
add_action( 'wp_ajax_nopriv_jet_addfilter', 'jet_addfilter' );

function jet_removefilter() {
	check_ajax_referer('jet_nonce', 'security');

	if ( ! current_user_can( 'manage_options' ) ) {
		wp_send_json_error( [ 'message' => 'Нямате права за тази операция.' ] );
	}

	$json = array();
	if (isset($_POST['jet_product_id'])) {
		$jet_product_id = $_POST['jet_product_id'];
	} else {
		$jet_product_id = '';
	}
	global $wpdb;
	$table_name = $wpdb->prefix . 'jet_kop';
	$deleted = $wpdb->delete(
		$table_name,
		array( 'jet_product_id' => $jet_product_id ),
		array( '%s' )
	);
	if ($deleted) {
		$json['success'] = 'success';
	} else {
		$json['success'] = 'unsuccess';
	}
	echo (json_encode($json));
	die();
}
add_action( 'wp_ajax_jet_removefilter', 'jet_removefilter' );
add_action( 'wp_ajax_nopriv_jet_removefilter', 'jet_removefilter' );
