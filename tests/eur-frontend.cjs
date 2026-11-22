/* Offline DOM/React tests. NODE_PATH may point to dependencies installed only in /tmp. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const sources = require('./source-paths.cjs');
const { JSDOM } = require('jsdom');
const { rules, quote } = require('./eur-js-fixtures.cjs');
let checks = 0;
const check = (value, message) => { checks++; assert.ok(value, message); };
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
// Timer order under concurrent PHP/Node load is not an application contract.
// Wait for observable async work; synchronous invalidation assertions stay immediate.
async function waitFor(predicate, label, flush = tick) {
	const deadline = Date.now() + 3000;
	while (!predicate()) {
		if (Date.now() >= deadline) throw new Error('Timed out waiting for ' + label);
		await flush();
	}
}
const script = name => fs.readFileSync(path.resolve(__dirname, '../' + name), 'utf8');
async function setup(html = '') {
	const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', { url: 'https://synthetic.example.test/', runScripts: 'outside-only', pretendToBeVisual: true });
	const w = dom.window;
	const observers = [];
	const closeWindow = w.close.bind(w);
	w.MutationObserver = class extends w.MutationObserver {
		constructor(callback) { super(callback); observers.push(this); }
	};
	w.close = () => { observers.forEach(observer => observer.disconnect()); closeWindow(); };
	w.eval(fs.readFileSync(sources.jquery(), 'utf8'));
	const $ = w.jQuery;
	const jqueryAjax = $.ajax;
	w.jet_js = w.jet_cart_js = w.jet_checkout_js = { ajax_url: '/offline', nonce: 'valid', available: true, rules };
	const requests = [];
	const transport = { defer: false, failure: false };
	$.ajax = options => {
		if (options.data.action === 'jet_get_nonce') return $.Deferred().resolve({ success: true, data: { nonce: 'valid' } }).promise();
		const deferred = $.Deferred();
		requests.push({ options, deferred });
		if (!transport.defer) deferred.resolve(transport.failure ? { success: 'unsuccess', code: 'stale_financial_values' } : options.data.jet_cart_discovery
			? { success: 'success', jet_schemes: { source: 'synthetic-cart', jet: { valid: true, calculation: { jet_vnoski: 12, jet_vnoska: 100, jet_priceall: 1000 } }, jet_card: { valid: true, calculation: { jet_vnoski: 12, jet_vnoska: 90, jet_priceall: 1000 } } } }
			: quote(options.data));
		return deferred.promise();
	};
	w.eval(script('js/jetcredit_offers.js'));
	await new Promise(resolve => $(resolve));
	return { dom, w, $, jqueryAjax, requests, transport };
}

async function shared() {
	const { dom, w, requests, transport } = await setup('<select id="terms"><option>12</option><option>15</option><option>24</option><option>30</option><option>36</option></select>');
	const api = w.JetCreditOffers;
	const client = new api.Client(w.jet_js);
	transport.defer = true;
	const input = { jet_context: 'product', jet_parva: '0', jet_vnoski: '12' };
	const first = client.calculate(input); await waitFor(() => requests.length === 1, 'first quote request');
	const next = Object.assign({}, input, { jet_parva: '100' });
	const second = client.calculate(next); await waitFor(() => requests.length === 2, 'second quote request');
	requests[1].deferred.resolve(quote(next)); await second;
	requests[0].deferred.resolve(quote(input));
	check(await first === null && client.current(next), 'Late response replaced a newer offer.');
	check(!client.current(input), 'Changed initial payment did not invalidate input identity.');
	client.data.jet_expires = Math.floor(Date.now() / 1000) - 1;
	check(!client.current(next), 'Expired token considered current.');
	assert.throws(() => api.fields({}), /missing_offer/); checks++;
	const select = w.document.getElementById('terms');
	for (const [amount, medium, long] of [[200.99, false, false], [201, true, false], [300.99, true, false], [301, true, true]]) {
		api.terms(select, amount, rules);
		check(select.options[1].disabled !== medium && select.options[3].disabled !== long, 'Frontend threshold boundary ' + amount);
	}
	const fields = api.fields(quote({ jet_context: 'checkout_blocks', jet_card: '1' }), true, true);
	check(fields.jet_card_offer && fields.jet_card_context === 'checkout_blocks' && fields.jet_card_vnoska_input && !fields.jet_offer, 'Card payment_data prefix.');
	check(api.decimalFromText('1 234,56 евро') === '1234.56', 'WAPF expected total parser.');
	dom.window.close();
}

async function classic() {
	const fields = prefix => `<div id="${prefix === 'jet_' ? 'jet_panel' : 'jet_panel_card'}" data-jet-initial-term="12" data-jet-checkout-source="synthetic-source">` + ['offer', 'context', 'price', 'products', 'products_qt', 'products_pr', 'products_vr', 'priceall_input', 'parva_input', 'vnoski_input', 'vnoska_input', 'total_credit_price_input', 'obshto_input', 'glp_input', 'gpr_input'].map(name => `<input id="${prefix + name}" name="${prefix + name}">`).join('') + `<input id="${prefix}parva" value="0"><select id="${prefix}vnoski"><option selected>12</option><option>9</option><option>24</option><option>36</option></select></div>`;
	const { dom, w, $, transport, requests } = await setup('<form class="checkout"><input type="radio" name="payment_method" value="jetpayment" checked><input type="radio" name="payment_method" value="jetpaymentcard">' + fields('jet_') + fields('jet_card_') + '</form>');
	w.eval(script('js/jetcredit_checkout.js')); await waitFor(() => $('#jet_offer').val(), 'Classic initial quote');
	check($('#jet_offer').val() && $('form').triggerHandler('checkout_place_order') === true, 'Classic initial offer not submitted.');
	transport.defer = true;
	$('#jet_parva').val('50').trigger('input');
	check(!$('#jet_offer').val() && $('form').triggerHandler('checkout_place_order') === false, 'Classic submit accepted during recalculation.');
	await waitFor(() => requests.at(-1).options.data.jet_parva === '50.00', 'Classic edited quote request');
	const pending = requests.at(-1); pending.deferred.resolve(quote(pending.options.data)); await waitFor(() => $('#jet_parva_input').val() === '50.00', 'Classic edited quote response');
	check($('#jet_parva_input').val() === '50.00', 'Classic down payment update.');
	$('input[value="jetpaymentcard"]').prop('checked', true).trigger('change');
	check(!$('#jet_offer').val() && $('form').triggerHandler('checkout_place_order') === false, 'Gateway switching reused regular offer.');
	await waitFor(() => requests.at(-1).options.data.jet_card === '1', 'Classic card quote request'); const card = requests.at(-1); card.deferred.resolve(quote(card.options.data)); await waitFor(() => $('#jet_card_offer').val(), 'Classic card quote response');
	check($('#jet_card_offer').val() && $('#jet_card_context').val() === 'checkout_classic', 'Classic card offer fields.');
	$(w.document.body).trigger('update_checkout');
	check(!$('#jet_card_offer').val(), 'Checkout update did not clear offer.');
	dom.window.close();
}

async function popup(cart) {
	const { dom, w, $, requests, transport } = await setup(`
		<div class="woocommerce-notices-wrapper"></div><table class="woocommerce-cart-form__contents"><tr class="cart_item"><td>synthetic</td></tr></table>
		<form class="variations_form"><input name="quantity" value="1"></form>
		<div class="wapf-product-totals" style="display:none"><span class="wapf-grand-total">1100 евро</span></div>
		<div id="jet-product-button-container"><button id="btn_jet">Open</button><button id="btn_jet_card">Card</button></div>
		<div id="jet-product-popup-container" ${cart ? 'style="display:none"' : ''}><div id="jet_step_1"></div><div id="jet_step_2"></div>
		<input id="jet_product_id" value="42"><input id="jet_variation_id" value="0"><input id="jet_price" value="1000">
		<input id="jet_parva" value="0"><select id="jet_vnoski"><option selected>12</option><option>9</option><option>24</option></select>
		<input type="checkbox" id="uslovia" checked><input type="checkbox" id="uslovia1" checked><input type="checkbox" id="uslovia2" checked>
		<button id="buy_jetcredit">Continue</button><button id="buy2_jetcredit">Send</button><span id="jet_priceall"></span><span id="jet_vnoska_popup"></span>
		</div>`);
	w.eval(script(cart ? 'js/jetcredit_cart.js' : 'js/jetcredit_product.js'));
	if (cart) { await waitFor(() => requests.some(r => r.options.data.jet_cart_discovery) && !$('#btn_jet').prop('hidden'), 'Cart initial discovery'); $('#btn_jet').trigger('click'); }
	await waitFor(() => $('#jet_vnoska_popup').text(), 'popup initial quote');
	check(!$('#jet_offer_status').length && $('#jet-product-popup-container').attr('aria-busy') === 'false', 'Completed popup calculation retained inline status or loader.');
	$('#uslovia2').prop('checked', true).triggerHandler('click');
	check(!$('#buy2_jetcredit').prop('disabled'), 'Valid popup offer did not enable submission.');
	transport.defer = true;
	$('#jet_parva').val('100').trigger('input');
	check($('#buy2_jetcredit').prop('disabled'), 'Initial payment change left submit enabled.');
	check($('#jet-product-popup-container').hasClass('jet_offer_loading') && $('#jet-product-popup-container').attr('aria-busy') === 'true', 'Pending popup calculation has no loader.');
	check(!$('#jet_step_1').find('#jet_offer_status, .jet_offer_loader').length && $('.jet_offer_loader[role="status"]').length === 1, 'Popup loader is duplicated or inside the form rows.');
	await waitFor(() => requests.at(-1).options.data.jet_parva === '100', 'popup first edited request'); const old = requests.at(-1);
	$('#jet_parva').val('200').trigger('input'); await waitFor(() => requests.at(-1).options.data.jet_parva === '200', 'popup latest edited request'); const latest = requests.at(-1);
	old.deferred.resolve(quote(old.options.data)); await Promise.resolve(old.deferred.promise()); await tick();
	check($('#jet-product-popup-container').hasClass('jet_offer_loading'), 'Older popup response hid the loader while the latest calculation was pending.');
	latest.deferred.resolve(quote(latest.options.data)); await waitFor(() => $('#jet_vnoska_popup').text() === quote(latest.options.data).jet_vnoska, 'popup latest quote response');
	check(!$('#jet-product-popup-container').hasClass('jet_offer_loading') && $('#jet-product-popup-container').attr('aria-busy') === 'false', 'Latest popup response left the loader active.');
	check($('#jet_vnoska_popup').text() === quote(latest.options.data).jet_vnoska, 'Stale popup AJAX response replaced latest result.');
	if (cart) {
		$(w.document.body).trigger('applied_coupon');
		check($('#buy2_jetcredit').prop('disabled'), 'Coupon change left cart offer current.');
	} else {
		$('input[name="quantity"]').val('2').trigger('input');
		check($('#buy2_jetcredit').prop('disabled'), 'Quantity update retained offer.');
		await waitFor(() => requests.at(-1).options.data.jet_quantity === '2', 'quantity request'); check(requests.at(-1).options.data.jet_quantity === '2', 'Quantity missing in server request.');
		$('form.variations_form').trigger('found_variation', [{ variation_id: 77 }]); await waitFor(() => requests.at(-1).options.data.jet_variation_id === '77', 'variation request');
		check(requests.at(-1).options.data.jet_variation_id === '77', 'Variation missing in request.');
		$('form.variations_form').trigger('reset_data'); check($('#buy2_jetcredit').prop('disabled'), 'Reset variation retained offer.');
		check(!$('#jet-product-popup-container').hasClass('jet_offer_loading'), 'Reset variation retained the loader.');
		transport.defer = false; transport.failure = true;
		$('.wapf-product-totals').show(); $('.wapf-grand-total').text('1200 евро'); await waitFor(() => $('#jet_offer_status').text().includes('не могат да бъдат потвърдени'), 'unsupported WAPF response');
		check($('#buy2_jetcredit').prop('disabled') && $('#jet_offer_status').text().includes('не могат да бъдат потвърдени'), 'Unsupported WAPF total did not fail safely.');
		check(!$('#jet-product-popup-container').hasClass('jet_offer_loading'), 'Failed popup calculation retained the loader.');
	}
	dom.window.close();
}

async function cartRenderedRefresh() {
	const scheme = { valid: true, percent: '0.00', calculation: { jet_vnoski: 10, jet_priceall: '1499.00', jet_vnoska: '149.90' } };
	const schemes = { source: 'a'.repeat(64), jet: scheme, jet_card: scheme };
	const buttons = data => `<div class="cart_totals"><div id="jet-product-button-container" data-jet-cart-schemes='${JSON.stringify(data)}'>
		<button id="btn_jet" data-jet-cart-channel="jet"><span id="jet_vnoska"></span></button>
		<button id="btn_jet_card" data-jet-cart-channel="jet_card"><span id="jet_vnoska_card"></span></button></div></div>`;
	const { dom, w, $, requests, transport } = await setup(`
		<form class="woocommerce-cart-form"><input class="qty" value="1">
			<div class="cart_item" data-product-id="82" data-variation-id="0"></div>
			<div class="cart_item" data-product-id="84" data-variation-id="8401"></div></form>
		${buttons({ ...schemes, source: 'b'.repeat(64) })}
		<div id="jet-product-popup-container" style="display:none">
			<div id="jet_step_1"></div><div id="jet_step_2"></div><input id="jet_parva" value="0">
			<select id="jet_vnoski"><option value="10">10</option></select><span id="jet_vnoska_popup"></span>
			<button id="buy_jetcredit" disabled>Continue</button><button id="buy2_jetcredit" disabled>Send</button>
		</div>`);
	const shown = suffix => {
		const button = $('#btn_jet' + suffix);
		return !button.prop('hidden') && button.css('display') !== 'none';
	};
	try {
		w.eval(script('js/jetcredit_cart.js'));
		await waitFor(() => $('#jet_vnoska').text() === '149.90', 'server-rendered Cart quote');
		transport.defer = true;
		const refresh = async (data, events = true) => {
			const before = requests.length;
			$('.cart_totals').replaceWith(buttons(data));
			if (events) $(w.document.body).trigger('updated_cart_totals').trigger('updated_wc_div');
			await waitFor(() => requests.length > before, 'discovery for new Cart fragment');
			return requests.at(-1);
		};
		const timeout = await refresh(schemes);
		timeout.deferred.reject({ status: 0, statusText: 'timeout' });
		await tick();
		check(shown('') && shown('_card') && $('#jet_vnoska').text() === '149.90', 'Valid new Cart fragment was hidden after discovery timeout.');
		$('#btn_jet').trigger('click');
		await waitFor(() => requests.length === 2, 'exact offer from rendered preview');
		const exact = requests.at(-1);
		check(!exact.options.data.jet_cart_discovery && exact.options.data.jet_vnoski === '10' && $('#buy2_jetcredit').prop('disabled'), 'Opening from a preview must request a signed offer for the exact term.');
		const newer = await refresh({ ...schemes, source: 'c'.repeat(64), jet: null });
		exact.deferred.resolve(quote(exact.options.data));
		await tick();
		check($('#jet_vnoska_popup').text() === '' && $('#buy2_jetcredit').prop('disabled'), 'Old exact results survived a replacement.');
		newer.deferred.reject({ status: 0, statusText: 'error' });
		await tick();
		check(!shown('') && shown('_card'), 'A network error hid the new Card-only render.');

		const stale = await refresh(schemes);
		const resolved = await refresh({ ...schemes, source: 'd'.repeat(64), jet_card: null });
		const reprice = { ...scheme, calculation: { ...scheme.calculation, jet_priceall: '1500.00', jet_vnoska: '150.00' } };
		resolved.deferred.resolve({ success: 'success', jet_schemes: { source: 'e'.repeat(64), jet: reprice, jet_card: null } });
		stale.deferred.resolve({ success: 'success', jet_schemes: schemes });
		await tick();
		check(shown('') && !shown('_card') && $('#jet_vnoska').text() === '150.00', 'A late reply or older render overwrote the current AJAX source.');

		const excluded = await refresh({ ...schemes, source: 'f'.repeat(64), jet: null, jet_card: null });
		excluded.deferred.reject({ status: 0, statusText: 'timeout' });
		await tick();
		check(!shown('') && !shown('_card'), 'Timeout exposed channels excluded by the current server render.');

		const rejected = await refresh(schemes);
		rejected.deferred.resolve({ success: 'unsuccess', code: 'invalid_financial_source' });
		await tick();
		check(!shown('') && !shown('_card'), 'An explicit server rejection resurrected the prior preview.');

		await refresh(schemes);
		$('.qty').val('2').trigger('input');
		const before = requests.length;
		$(w.document.body).trigger('updated_wc_div');
		await waitFor(() => requests.length > before, 'discovery without a fresh render');
		requests.at(-1).deferred.reject({ status: 0, statusText: 'timeout' });
		await tick();
		check(!shown('') && !shown('_card') && $('#buy2_jetcredit').prop('disabled'), 'A failed refresh re-used the previous DOM source.');

		const unconfirmed = await refresh(schemes, false);
		unconfirmed.deferred.reject({ status: 0, statusText: 'error' });
		await tick();
		check(!shown('') && !shown('_card'), 'A DOM replacement alone was accepted as a confirmed Cart render.');

		const confirmed = await refresh(schemes);
		confirmed.deferred.resolve({ success: 'success', jet_schemes: schemes });
		await tick();
		check(shown('') && shown('_card') && $('#jet_vnoska_card').text() === '149.90', 'Successful discovery hid the two valid 0% channels.');
	} finally {
		dom.window.close();
	}
}

async function cartFullPageLoad() {
	const wcScript = name => fs.readFileSync(sources.wc('assets/js/frontend/' + name + '.js'), 'utf8');
	const cartHash = (quantity, shipping = 0) => (quantity + shipping).toString(16).padStart(32, '0');
	const page = (quantity, channels, shipping = 0) => {
		const total = (quantity === 1 ? 1499 : 2199) + shipping;
		const scheme = { valid: true, percent: '0.00', calculation: { jet_vnoski: 10,
			jet_priceall: total.toFixed(2), jet_vnoska: (total / 10).toFixed(2) } };
		const schemes = { source: cartHash(quantity, shipping).padStart(64, '0'), cart_hash: cartHash(quantity, shipping),
			jet: channels.includes('jet') ? scheme : null, jet_card: channels.includes('jet_card') ? scheme : null };
		return `<div class="woocommerce"><form class="woocommerce-cart-form" action="/cart" method="post">
			<div class="woocommerce-cart-form__contents">
				<div class="cart_item" data-product-id="82"><input type="number" class="qty" name="cart[82][qty]" value="${quantity}"></div>
				<div class="cart_item" data-product-id="84" data-variation-id="8401"><input type="number" class="qty" name="cart[84][qty]" value="1"></div>
				<button type="submit" name="update_cart">Update Cart</button>
			</div></form>
			<div class="cart_totals">
				<select class="shipping_method" name="shipping_method[0]" data-index="0"><option value="standard">Standard</option><option value="express">Express</option></select>
				<form class="woocommerce-shipping-calculator" action="/cart" method="post">
					<a href="#" class="shipping-calculator-button">Calculate shipping</a>
					<section class="shipping-calculator-form">
						<p class="form-row"><select id="calc_shipping_country" class="country_to_state" name="calc_shipping_country"><option value="BG">Bulgaria</option></select></p>
						<p class="form-row"><select id="calc_shipping_state" name="calc_shipping_state"><option value="BG-22">Sofia</option></select></p>
						<button type="submit" name="calc_shipping">Update shipping</button>
					</section>
				</form>
				<div id="jet-product-button-container" data-jet-cart-schemes='${JSON.stringify(schemes)}'>
				${['jet', 'jet_card'].map(name => `<button id="btn_${name}" data-jet-cart-channel="${name}" ${schemes[name] ? '' : 'hidden'}>
					<span id="jet_vnoska${name === 'jet' ? '' : '_card'}"></span></button>`).join('')}
			</div></div></div>`;
	};
	const both = ['jet', 'jet_card'];
	for (const [scenario, channels] of [['initial', both], ['jet', ['jet']], ['card', ['jet_card']],
		['neither', []], ['reload', both], ['observer only', both], ['changed at startup', both]]) {
		const { dom, w, $, jqueryAjax, requests, transport } = await setup(page(1, channels)
			+ `<div class="widget_shopping_cart_content"></div><div id="jet-product-popup-container" style="display:none">
				<div id="jet_step_1"></div><div id="jet_step_2"></div><input id="jet_parva" value="0">
				<select id="jet_vnoski"><option value="10">10</option></select><span id="jet_vnoska_popup"></span>
				<input type="checkbox" id="uslovia2" checked><button id="buy2_jetcredit" disabled>Send</button></div>`);
		try {
			const ajax = $.ajax;
			const fragments = [];
			const updates = [];
			const fragmentsUrl = '/wc/get_refreshed_fragments';
			const shippingUrl = '/wc/update_shipping_method';
			$.ajax = options => ([fragmentsUrl, shippingUrl, '/cart'].includes(options.url) ? jqueryAjax : ajax)(options);
			$.ajaxTransport('+*', options => ({
				send(headers, complete) {
					if (options.url === fragmentsUrl) {
						fragments.push(result => complete(200, 'OK', { text: JSON.stringify(result) }, 'Content-Type: application/json'));
					} else {
						updates.push({ url: options.url, fields: new URLSearchParams(options.data),
							respond: (html, status = 200) => complete(status, '', { text: html }, 'Content-Type: text/html') });
					}
				},
				abort() {}
			}));
			w.wc_cart_params = { wc_ajax_url: '/wc/%%endpoint%%' };
			w.wc_cart_fragments_params = { wc_ajax_url: '/wc/%%endpoint%%', fragment_name: 'wc-test-fragment', cart_hash_key: 'wc-test-hash' };
			w.wc_country_select_params = { countries: JSON.stringify({ BG: scenario === 'observer only' ? {} : { 'BG-22': 'Sofia', 'BG-02': 'Burgas' } }),
				i18n_select_state_text: 'Select a region' };
			w.wc_address_i18n_params = { locale: '{"default":{}}', locale_fields: '{}' };
			w.Cookies = { get: () => undefined };
			$.fn.block = $.fn.unblock = function () { return this; };
			$.scroll_to_notices = () => {};
			const js = script('js/jetcredit_cart.js');
			w.eval(wcScript('cart')); w.eval(wcScript('cart-fragments')); w.eval(js); w.eval(js);
			await waitFor(() => fragments.length === 1 && w.jetCartOfferInitialized, 'native Cart startup');
			const visibleChannels = () => ['jet', 'jet_card'].filter(name => !$('#btn_' + name).prop('hidden') && $('#btn_' + name).css('display') !== 'none');
			const reply = (request, quantity, shipping = 0) => request({ cart_hash: cartHash(quantity, shipping),
				fragments: { 'div.widget_shopping_cart_content': '<div class="widget_shopping_cart_content">Refreshed</div>' } });
			const initialContainer = $('#jet-product-button-container')[0];
			assert.deepEqual(visibleChannels(), channels, 'Server schemes were hidden during DOM ready.'); checks++;
			transport.defer = true;
			let stateChanges = 0;
			const initialOption = $('#calc_shipping_state option')[0];
			$(w.document.body).on('change', '#calc_shipping_state', () => { stateChanges++; });
			w.eval(wcScript('country-select')); w.eval(wcScript('address-i18n'));
			await waitFor(() => !initialOption.isConnected, 'WooCommerce shipping field initialization');
			check(stateChanges === (scenario === 'observer only' ? 0 : 1), 'Unexpected WooCommerce startup state change count.');
			assert.deepEqual(visibleChannels(), channels, 'Shipping initialization hid an authoritative Cart preview.'); checks++;
			reply(fragments[0], scenario === 'changed at startup' ? 2 : 1);
			if (scenario === 'changed at startup') {
				check(visibleChannels().length === 0, 'An initial fragment request sent before Jet DOM ready can still reveal a Cart change.');
				await waitFor(() => requests.length === 1, 'discovery after Cart changed during load');
				requests[0].deferred.reject({ status: 0, statusText: 'timeout' });
				await tick();
				check(visibleChannels().length === 0, 'A startup timeout restored a preview invalidated by WooCommerce.');
				continue;
			}
			assert.deepEqual(visibleChannels(), channels, 'Native startup mini-cart refresh hid current Classic Cart schemes.'); checks++;
			if (['initial', 'reload', 'observer only'].includes(scenario)) await new Promise(resolve => setTimeout(resolve, 175));
			check($('#jet-product-button-container')[0] === initialContainer && requests.length === 0, 'Startup must not replace the Classic Cart container or calculate financing.');

			if (scenario !== 'initial') continue;
			$('.qty').first().val('2').trigger('input');
			$('button[name="update_cart"]').trigger('click');
			updates.at(-1).respond('', 500);
			await new Promise(resolve => setTimeout(resolve, 175));
			check(visibleChannels().length === 0 && $('#jet-product-button-container')[0] === initialContainer && requests.length === 0,
				'A failed Cart update must leave the unconfirmed old preview hidden.');

			$(w.document.body).trigger('wc_fragment_refresh');
			const lateFragment = fragments.at(-1);
			for (const quantity of [2, 1]) {
				const before = requests.length;
				$('.qty').first().val(String(quantity)).trigger('input');
				check(visibleChannels().length === 0, 'A pending Cart edit kept the old preview.');
				$('button[name="update_cart"]').trigger('click');
				check(updates.at(-1).fields.get('cart[82][qty]') === String(quantity), 'WooCommerce did not submit the edited quantity.');
				updates.at(-1).respond(page(quantity, channels));
				reply(fragments.at(-1), quantity);
				if (quantity === 2) reply(lateFragment, 1);
				assert.deepEqual(visibleChannels(), channels, 'The native Cart update or its mini-cart refresh hid the new schemes.'); checks++;
				check($('#jet_vnoska_card').text() === (quantity === 2 ? '219.90' : '149.90'), 'The Cart update did not use the new source.');
				await waitFor(() => requests.length > before, 'discovery after native Cart update');
				requests.at(-1).deferred.reject({ status: 0, statusText: quantity === 2 ? 'timeout' : 'error' });
				await tick();
				assert.deepEqual(visibleChannels(), channels, 'Discovery failure hid the confirmed Cart schemes.'); checks++;
			}

			$('.shipping-calculator-button').trigger('click');
			$('#calc_shipping_state').val('BG-02').trigger('change');
			assert.deepEqual(visibleChannels(), channels, 'Editing shipping calculator fields before submit discarded the current preview.'); checks++;
			const beforeOffer = requests.length;
			$('#btn_jet').trigger('click');
			await waitFor(() => requests.length > beforeOffer, 'signed quote before shipping change');
			const exact = requests.at(-1);
			check(!exact.options.data.jet_cart_discovery && exact.options.data.jet_vnoski === '10', 'The preview must open an exact offer request.');
			exact.deferred.resolve(quote(exact.options.data));
			await waitFor(() => !$('#buy2_jetcredit').prop('disabled'), 'current signed offer');

			$('form.woocommerce-shipping-calculator').trigger('submit');
			const calculation = updates.at(-1);
			check(calculation.url === '/cart' && calculation.fields.has('calc_shipping') && calculation.fields.get('calc_shipping_state') === 'BG-02',
				'WooCommerce did not submit the shipping calculator.');
			check(visibleChannels().length === 0 && $('#buy2_jetcredit').prop('disabled') && $('#jet_vnoska_popup').text() === '',
				'Shipping submit must invalidate the signed offer before WooCommerce renders a result.');
			calculation.respond(page(1, ['jet_card'], 15));
			reply(fragments.at(-1), 1, 15);
			check(visibleChannels().join() === 'jet_card' && $('#jet_vnoska_card').text() === '151.40',
				'The confirmed shipping calculator result did not determine Cart visibility and installment.');
			await waitFor(() => requests.length > beforeOffer + 1, 'discovery after shipping calculator submit');
			const staleShipping = requests.at(-1);

			$('select.shipping_method').val('express').trigger('change');
			const method = updates.at(-1);
			check(method.url === shippingUrl && method.fields.get('shipping_method[0]') === 'express', 'WooCommerce did not submit the selected shipping method.');
			check(visibleChannels().length === 0 && $('#buy2_jetcredit').prop('disabled'), 'Changing the shipping method must invalidate the Cart preview and offer.');
			method.respond($(page(1, ['jet'], 25)).find('.cart_totals')[0].outerHTML);
			staleShipping.deferred.resolve({ success: 'unsuccess', code: 'invalid_financial_source' });
			await waitFor(() => requests.at(-1) !== staleShipping, 'discovery after shipping method change');
			requests.at(-1).deferred.reject({ status: 0, statusText: 'timeout' });
			await tick();
			check(visibleChannels().join() === 'jet' && $('#jet_vnoska').text() === '152.40' && $('#buy2_jetcredit').prop('disabled'),
				'A late reply changed the confirmed shipping method schemes or restored the old offer.');

			const before = requests.length;
			$(w.document.body).trigger('wc_fragment_refresh');
			reply(fragments.at(-1), 2);
			check(visibleChannels().length === 0, 'A changed WooCommerce cart hash must clear the old preview.');
			await waitFor(() => requests.length > before, 'discovery after changed WooCommerce cart hash');
			requests.at(-1).deferred.resolve({ success: 'unsuccess', code: 'invalid_financial_source' });
			await tick();
			check(visibleChannels().length === 0, 'Server rejection must leave stale schemes hidden.');
		} finally {
			dom.window.close();
		}
	}
}

async function sharedCartController() {
	const { dom, w, $, requests, transport } = await setup(`
		<div data-jet-cart-channel="jet" id="other-ui">Other UI</div>
		<div class="wp-block-woocommerce-cart">
			<div id="jet-product-button-container" data-jet-cart-schemes="{}">
				<div id="jet_alert_overlay"></div><div id="jet_alert_box"></div>
				<button id="btn_jet" data-jet-cart-channel="jet"></button>
				<button id="btn_jet_card" data-jet-cart-channel="jet_card"></button>
			</div>
		</div>
		<div id="jet-product-popup-container" style="display:none">
			<div id="jet_step_1"></div><div id="jet_step_2"></div>
			<input id="jet_parva" value="0"><select id="jet_vnoski"><option value="6">6</option><option value="10">10</option></select>
			<span id="jet_vnoska_popup"></span><input id="uslovia2" type="checkbox" checked>
			<input id="jet_name" value="Test"><input id="jet_lastname" value="Customer">
			<input id="jet_egn" value="9001010000"><input id="jet_phone" value="0888123456">
			<input id="jet_email" value="customer@example.test"><input id="jet_lname">
			<button id="buy2_jetcredit" disabled>Send</button>
		</div>`);
	try {
		w.eval(script('js/jetcredit_cart.js'));
		await tick();
		const cartContainer = () => $('#jet-product-button-container')[0];
		const popupContainer = () => $('#jet-product-popup-container')[0];
		const mount = () => w.JetCreditCartUI.mount({ config: w.jet_cart_js, cartContainer, popupContainer });
		const scheme = term => ({ valid: true, calculation: { jet_vnoski: term, jet_priceall: '1499.00', jet_vnoska: '149.90' } });
		const initial = { source: 'a'.repeat(64), jet: scheme(10), jet_card: scheme(6) };
		const updated = { ...initial, source: 'b'.repeat(64), jet: null };
		check(!w.jetCartOfferInitialized, 'Classic Cart mounted in the adapter-only context.');
		const ui = mount();
		check(ui && mount() === null && $('#btn_jet').prop('hidden') && !$('#other-ui').prop('hidden'), 'Mount must own one Cart UI and leave external controls alone.');
		ui.setSchemes(initial);
		$(w.document.body).trigger('updated_wc_div');
		check(!$('#btn_jet').prop('hidden') && !$('#btn_jet_card').prop('hidden') && requests.length === 0, 'Classic events modified the shared UI.');

		transport.defer = true;
		$('#btn_jet').trigger('click');
		await waitFor(() => requests.length === 1, 'adapter exact offer');
		const previousRevision = ui.revision;
		ui.setPending();
		requests[0].deferred.resolve(quote(requests[0].options.data));
		await tick();
		check(ui.revision > previousRevision && !ui.hasPreview && $('#btn_jet').prop('hidden') && $('#buy2_jetcredit').prop('disabled'), 'A pending source retained an offer or accepted a late result.');
		ui.dispose();
		ui.setSchemes(initial);
		check($('#jet_alert_overlay').length === 0 && $('#jet-product-popup-container').length === 1 && $('#btn_jet').prop('hidden'), 'Unmount did not clean up or an old controller wrote after disposal.');

		const remounted = mount();
		remounted.setSchemes(updated);
		check($('#btn_jet').prop('hidden') && !$('#btn_jet_card').prop('hidden'), 'Remount did not use the new independent channel preview.');
		$('#btn_jet_card').trigger('click');
		await waitFor(() => requests.length > 1, 'one remounted exact offer');
		const exact = requests.at(-1);
		check(requests.length === 2 && exact.options.data.jet_card === '1' && exact.options.data.jet_vnoski === '6', 'Remount duplicated listeners or used the wrong terms.');
		exact.deferred.resolve(quote(exact.options.data));
		await waitFor(() => !$('#buy2_jetcredit').prop('disabled'), 'current remounted offer');
		$('#buy2_jetcredit').trigger('click');
		const send = requests.at(-1);
		check(send.options.url.includes('action=jet_send_card'), 'Shared UI did not use the existing Cart submission.');
		remounted.dispose();
		check(mount() === null, 'Unmount released an in-flight submission lock.');
		w.console.error = () => {};
		send.options.error(new Error('Offline transport'));
		check(w.document.querySelectorAll('#jet_alert_box').length === 1, 'The submission created a second alert ID.');
		$('[role="alertdialog"] button').trigger('click');
		const next = mount();
		check(next && next.revision > previousRevision, 'Acknowledgement did not release the disposed controller.');
		next.setSchemes(initial, true);
		$('#buy2_jetcredit').trigger('click');
		check(requests.length === 3 && $('#buy2_jetcredit').prop('disabled'), 'Remount retried a submission for a different financial source.');
		next.setSchemes(updated, true);
		$('#btn_jet_card').trigger('click');
		$('#buy2_jetcredit').trigger('click');
		const retry = requests.at(-1);
		check(requests.length === 4 && retry.options.data.get('jet_submission_id') === send.options.data.get('jet_submission_id'),
			'Confirmed same-source remount lost the existing submission retry identity.');
		retry.options.error(new Error('Offline transport'));
		$('[role="alertdialog"] button').trigger('click');
		next.dispose();
	} finally {
		dom.window.close();
	}
}

async function productButtonInstallments() {
	for (const type of ['wide', 'standard']) {
		const buttons = ['', '_card'].map(suffix => {
			const installment = `<span id="jet_vnoski_text${suffix}"></span> x <span id="jet_vnoska${suffix}"></span> евро`;
			return type === 'wide'
				? `<button id="btn_jet${suffix}" class="jet_wide_button"><div class="jet_wide_button_head">Купи на изплащане</div><div class="jet_wide_button_text jet_button_installment" style="display:none">${installment}</div></button>`
				: `<table><tr><td><button id="btn_jet${suffix}">Купи на изплащане</button></td></tr><tr class="jet_button_installment" style="display:none"><td>${installment}</td></tr></table>`;
		}).join('');
		const { dom, w, $, requests, transport } = await setup(`
			<form class="variations_form"><button class="single_add_to_cart_button disabled">Купи</button></form>
			<div id="jet-product-button-container">${buttons}</div>
			<div id="jet-product-popup-container" style="display:none"><div id="jet_step_1"></div><div id="jet_step_2"></div></div>
			<input id="jet_product_id" value="42"><input id="jet_variation_id" value=""><input id="jet_parva" value="0">
			<select id="jet_vnoski"><option selected>12</option></select>`);
		const rowsHidden = () => $('.jet_button_installment').toArray().every(el => $(el).css('display') === 'none');
		const rowsVisible = () => $('.jet_button_installment').toArray().every(el => $(el).css('display') !== 'none');
		check(rowsHidden(), type + ': empty installments visible before script initialization.');
		transport.defer = true;
		w.eval(script('js/jetcredit_product.js'));
		await waitFor(() => requests.length === 1, 'initial unselected product request');
		requests[0].deferred.resolve({ success: 'unsuccess', code: 'stale_financial_products' });
		await tick();
		check(rowsHidden(), type + ': empty installments visible without a selected option.');
		for (const id of ['btn_jet', 'btn_jet_card']) {
			$('#' + id).triggerHandler('click');
			check($('#jet_alert_box').text().includes('изберете първо опция'), type + ': missing option warning on ' + id);
			check($('#jet-product-popup-container').css('display') === 'none' && rowsHidden(), type + ': warning opened calculator or installments.');
			$('#jet_alert_box button').trigger('click');
		}
		check(requests.length === 1, type + ': warning triggered a calculation.');
		$('.single_add_to_cart_button').removeClass('disabled');
		$('form.variations_form').trigger('found_variation', [{ variation_id: 77 }]);
		await waitFor(() => requests.length === 2, 'selected product calculation');
		check(rowsHidden(), type + ': installments visible before selected price was calculated.');
		requests[1].deferred.resolve(quote(requests[1].options.data));
		await waitFor(rowsVisible, 'selected product installments');
		check($('#jet_vnoska').text() !== '' && $('#jet_vnoska_card').text() !== '', type + ': missing regular/card values.');
		$('form.variations_form').trigger('woocommerce_variation_select_change');
		check(rowsHidden(), type + ': old installments visible while changing option.');
		$('form.variations_form').trigger('found_variation', [{ variation_id: 78 }]);
		await waitFor(() => requests.length === 3, 'changed product calculation');
		$('form.variations_form').trigger('reset_data');
		requests[2].deferred.resolve(quote(requests[2].options.data));
		await tick();
		check(rowsHidden(), type + ': late quote restored installments after reset.');
		$('form.variations_form').trigger('found_variation', [{ variation_id: 77 }]);
		await waitFor(() => requests.length === 4, 'reselected product calculation');
		requests[3].deferred.resolve(quote(requests[3].options.data));
		await waitFor(rowsVisible, 'reselected product installments');
		$('#jet_parva').val('100').trigger('input');
		await waitFor(() => requests.length === 5, 'failed product calculation');
		requests[4].deferred.resolve({ success: 'unsuccess', code: 'stale_financial_products' });
		await tick();
		check(rowsHidden(), type + ': failed calculation retained old installments.');
		dom.window.close();
	}
}

async function blocks() {
	const { dom, w, requests, transport } = await setup('<div id="root"></div>');
	global.window = w; global.document = w.document; global.navigator = w.navigator;
	global.IS_REACT_ACT_ENVIRONMENT = true;
	const React = require('react');
	const { createRoot } = require('react-dom/client');
	const { Simulate, act: legacyAct } = require('react-dom/test-utils');
	const act = React.act || legacyAct;
	const definitions = {};
	let active = 'jetpayment';
	let cart = { totals: { total_price: '100000', currency_minor_unit: 2, currency_code: 'EUR' }, items: [{ id: 42, quantity: 1 }], coupons: [] };
	w.wp = { element: React, htmlEntities: { decodeEntities: value => value }, data: { useSelect: callback => callback(store => store === 'cart' ? { getCartData: () => cart } : { getActivePaymentMethod: () => active }) } };
	w.wc = { wcBlocksData: { cartStore: 'cart', paymentStore: 'payment' }, wcSettings: { getSetting: () => ({ config: w.jet_js, jet_vnoski: '12', title: 'Synthetic' }) }, wcBlocksRegistry: { registerPaymentMethod: definition => { definitions[definition.name] = definition; } } };
	w.eval(script('js/jetcredit_blocks.js')); w.eval(script('checkout.js')); w.eval(script('checkout_card.js'));
	const handlers = {};
	const props = name => ({ eventRegistration: { onPaymentSetup: callback => { handlers[name] = callback; return () => { delete handlers[name]; }; } }, emitResponse: { responseTypes: { ERROR: 'error', SUCCESS: 'success' }, noticeContexts: { PAYMENTS: 'payments' } } });
	const root = createRoot(w.document.getElementById('root'));
	const render = () => root.render(React.createElement(React.Fragment, {}, ...Object.entries(definitions).map(([name, definition]) => React.cloneElement(definition.content, Object.assign({ key: name }, props(name))))));
	const financialFields = ['priceall', 'total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto'];
	const layout = prefix => {
		const input = w.document.getElementById(prefix + 'parva');
		const panel = input.closest('.jet_blocks_panel');
		check(panel && panel.querySelectorAll('button').length === 1, 'Blocks must have one scoped recalculation button.');
		const button = panel.querySelector('.jet_row_parva .jet_column_right > button.jet_button_preizcisli');
		check(button && button.type === 'button' && button.parentElement === input.parentElement, 'Blocks recalculation is not next to its input.');
		for (const field of financialFields) {
			const output = w.document.getElementById(prefix + field);
			check(output.tagName === 'OUTPUT' && output.closest('.jet_input_text.jet_disable') && !output.isContentEditable && !output.hasAttribute('name'), 'Calculated value must remain a styled non-editable output: ' + field);
		}
	};
	const recalculate = async prefix => {
		layout(prefix); transport.defer = true;
		const before = requests.length;
		await act(async () => { Simulate.click(w.document.getElementById(prefix + 'parva').parentElement.querySelector('button')); await tick(); });
		check(w.document.getElementById(prefix + 'priceall').textContent === '', 'Recalculate retained old financial output.');
		await waitFor(() => requests.length === before + 1, 'Blocks recalculation request', () => act(tick));
		const pending = requests.at(-1), data = quote(pending.options.data);
		await act(async () => { pending.deferred.resolve(data); await tick(); });
		await waitFor(() => w.document.getElementById(prefix + 'priceall').textContent, 'Blocks recalculation output', () => act(tick));
		for (const field of financialFields) check(w.document.getElementById(prefix + field).textContent === data['jet_' + field], 'Recalculate did not update ' + field);
	};
	await act(async () => { render(); await tick(); });
	await waitFor(() => w.document.getElementById('jet_priceall')?.textContent, 'Blocks initial quote', () => act(tick));
	await recalculate('jet_');
	check(definitions.jetpayment.canMakePayment({ cartTotals: cart.totals }) && !definitions.jetpayment.canMakePayment({ cartTotals: { currency_code: 'BGN' } }), 'Blocks currency availability.');
	check(!definitions.jetpayment.canMakePayment({ cartTotals: { ...cart.totals, total_price: '7499' } }), 'Blocks bypassed principal floor.');
	check(handlers.jetpayment().type === 'error', 'Blocks accepted missing identity/consents.');
	const fill = async prefix => act(async () => {
		Simulate.change(w.document.getElementById(prefix + 'egn'), { target: { value: '9001010000' } });
		const panel = w.document.getElementById(prefix + 'egn').closest('.jet_panel');
		panel.querySelectorAll('input[type="checkbox"]').forEach(node => Simulate.change(node, { target: { checked: true } }));
	});
	await fill('jet_');
	let response = handlers.jetpayment();
	check(response.type === 'success' && response.meta.paymentMethodData.jet_offer && response.meta.paymentMethodData.jet_egn === '9001010000', 'Blocks regular payment_data incomplete.');
	transport.defer = true;
	await act(async () => { cart = { ...cart, totals: { ...cart.totals, total_price: '90000' }, coupons: [{ code: 'synthetic' }] }; render(); await tick(); });
	check(handlers.jetpayment().type === 'error', 'Blocks cart change reused submitted offer.');
	await waitFor(() => requests.at(-1).options.data.jet_expected_amount === '900.00', 'Blocks updated cart request', () => act(tick));
	const pending = requests.at(-1);
	await act(async () => { pending.deferred.resolve(quote(pending.options.data)); await tick(); });
	await waitFor(() => w.document.getElementById('jet_priceall').textContent === '900.00', 'Blocks updated cart response', () => act(tick));
	check(handlers.jetpayment().meta.paymentMethodData.jet_priceall_input === '900.00', 'Blocks current minor-unit cart total missing.');
	await act(async () => { active = 'jetpaymentcard'; render(); await tick(); });
	await fill('jet_card_');
	check(handlers.jetpaymentcard().type === 'error', 'Blocks method switch reused offer.');
	await waitFor(() => requests.at(-1).options.data.jet_card === '1', 'Blocks card request', () => act(tick));
	const selected = requests.at(-1);
	await act(async () => { selected.deferred.resolve(quote(selected.options.data)); await tick(); });
	await waitFor(() => w.document.getElementById('jet_card_priceall').textContent === '900.00', 'Blocks card response', () => act(tick));
	await recalculate('jet_card_');
	response = handlers.jetpaymentcard();
	check(response.type === 'success' && response.meta.paymentMethodData.jet_card_context === 'checkout_blocks' && response.meta.paymentMethodData.jet_card_uslovia1 === '1', 'Blocks card payment_data incomplete.');
	await act(async () => { Simulate.change(w.document.getElementById('jet_card_parva'), { target: { value: '100' } }); await tick(); });
	check(handlers.jetpaymentcard().type === 'error', 'Blocks edited initial payment retained offer.');
	await act(async () => { cart = { ...cart, totals: { ...cart.totals, currency_code: 'USD' } }; render(); await tick(); });
	check(handlers.jetpaymentcard().type === 'error', 'Blocks allowed a non-EUR context.');
	await act(async () => root.unmount()); dom.window.close();
	delete global.window; delete global.document; delete global.navigator;
}

// Run the installed WooCommerce 11.2.1 registry and forced-inner-block renderer.
// Other Woo UI modules and network transport are supplied by the offline fixture.
function cartBlocksRegistry(w, React) {
	const bundled = fs.readFileSync(sources.wc('assets/client/blocks/wc-cart-checkout-base-frontend.js'), 'utf8');
	w.eval(bundled);
	const modules = w.webpackChunkwebpackWcBlocksCartCheckoutFrontendJsonp[0][1];
	const registry = {};
	const components = {};
	const transparent = ({ children }) => children;
	const deps = {
		6087: React, 790: require('react/jsx-runtime'),
		7203: { QJ: () => ({ Fill: transparent, Slot: transparent }) },
		3993: { isObject: value => value !== null && typeof value === 'object' },
		4083: { registerBlockComponent: ({ blockName, component }) => {
			assert.ok(!components[blockName], 'Duplicate WooCommerce registration');
			components[blockName] = component;
		} },
		9490: { Fq: options => options },
		1000: registry, 6242: { A: transparent }
	};
	const dependency = id => deps[id] || {};
	dependency.j = '251';
	dependency.r = () => {};
	dependency.n = module => () => module;
	dependency.d = (target, getters) => Object.entries(getters).forEach(([name, get]) =>
		Object.defineProperty(target, name, { get }));
	modules[2995]({}, registry, dependency);
	const render = {};
	modules[6310]({}, render, dependency);
	return { registry, components, innerBlocks: render.S };
}

async function cartBlocks() {
	const { stdout } = await promisify(execFile)('php', [path.join(__dirname, 'cart-blocks.php'), '--fixture'], { encoding: 'utf8' });
	const fixture = JSON.parse(stdout);
	const { dom, w, $, requests, transport } = await setup(
		'<style>' + script('css/jetcredit_cart.css') + '</style><div class="wp-block-woocommerce-cart" id="root"></div>' + fixture.popup
	);
	global.window = w; global.document = w.document; global.navigator = w.navigator;
	global.IS_REACT_ACT_ENVIRONMENT = true;
	const React = require('react');
	const { createRoot } = require('react-dom/client');
	const { act } = React.act ? React : require('react-dom/test-utils');
	const { registry, components, innerBlocks } = cartBlocksRegistry(w, React);
	const cartStore = 'wc/store/cart';
	const storeListeners = new Set();
	const selectors = {};
	for (const key of ['isResolving', 'isCartDataStale', 'hasPendingItemsOperations', 'isApplyingCoupon', 'isRemovingCoupon',
		'isCustomerDataUpdating', 'isAddressFieldsForShippingRatesUpdating', 'isShippingRateBeingSelected']) selectors[key] = () => flags[key];
	const makeCart = (source = fixture.extension.source, extra = {}) => ({
		items: [{ id: 82, quantity: 1 }, { id: 8401, quantity: 1 }],
		totals: { currency_code: 'EUR', total_price: '149900' },
		extensions: { jetcredit: { source } }, ...extra
	});
	let flags = { isResolving: true };
	let cart = makeCart();
	let reloads = 0, definitions = 0;
	const notify = () => storeListeners.forEach(listener => listener());
	w.wp = {
		element: React,
		blocks: { registerBlockType: () => definitions++ },
		data: {
			select: key => {
				assert.equal(key, cartStore);
				return { ...selectors, getCartData: () => cart, hasFinishedResolution: () => !flags.isResolving,
					hasResolutionFailed: () => flags.resolutionFailed,
					getCartErrors: () => flags.error ? [{ code: 'offline' }] : [] };
			},
			subscribe: (listener, key) => {
				assert.equal(key, cartStore);
				storeListeners.add(listener);
				return () => storeListeners.delete(listener);
			},
			dispatch: key => ({ invalidateResolution: (selector, args) => {
				assert.equal(key, cartStore); assert.equal(selector, 'getCartData'); assert.deepEqual([...args], []);
				reloads++; flags = { isResolving: true }; notify();
			} })
		}
	};
	w.wc = { wcSettings: { getSetting: key => key === 'jet-cart-blocks_data' ? fixture.settings : undefined },
		wcBlocksData: { cartStore }, blocksCheckout: registry };
	transport.defer = true;
	w.eval(script('js/jetcredit_cart.js'));
	w.eval(script('js/jetcredit_cart_blocks.js'));
	w.eval(script('js/jetcredit_cart_blocks.js'));
	const root = createRoot(w.document.getElementById('root'));
	const totals = 'woocommerce/cart-totals-block';
	const defaultChildren = {
		'woocommerce/cart-order-summary-block': 'summary', 'woocommerce/cart-express-payment-block': 'express',
		'woocommerce/proceed-to-checkout-block': 'proceed', 'woocommerce/cart-accepted-payment-methods-block': 'payments'
	};
	const savedCart = w.document.createElement('div');
	savedCart.innerHTML = `<div data-block-name="${totals}">${Object.keys(defaultChildren).map(name => `<div data-block-name="${name}"></div>`).join('')}</div>`;
	const blockMap = {
		[totals]: ({ children }) => React.createElement('aside', { id: 'totals' }, children),
		...Object.fromEntries(Object.entries(defaultChildren).map(([name, id]) => [name, () => React.createElement('div', { id })])),
		...components
	};
	const renderCart = (key = 'first', markup = savedCart) => root.render(React.createElement(React.Fragment, { key },
		innerBlocks({ blockName: 'woocommerce/cart', blockMap }).getProps(markup).children));
	const run = async callback => act(async () => { callback(); await tick(); });
	const store = (next, pending = {}) => run(() => { cart = next; flags = pending; notify(); });
	const shown = () => ['jet', 'jet_card'].map(channel => {
		const button = $(`[data-jet-cart-channel="${channel}"]`);
		return button.is(':not([hidden])') && button.css('display') !== 'none';
	});
	const visible = (jet, card, label) => check(shown()[0] === jet && shown()[1] === card, label);
	const lastRequest = (before, type) => waitFor(() => requests.length === before + 1, type, () => act(tick)).then(() => {
		const request = requests.at(-1);
		check((type === 'discovery') === !!request.options.data.jet_cart_discovery, 'Wrong request type ' + type);
		return request;
	});
	const preview = (source, jet = fixture.preview.jet, jetCard = fixture.preview.jet_card) => ({
		success: 'success', jet_schemes: { source, jet, jet_card: jetCard }
	});
	const accept = (request, data) => run(() => request.deferred.resolve(data));
	const setCart = async (next, jet, jetCard) => {
		const before = requests.length;
		await store(next); visible(false, false, 'Changed source stayed visible during discovery');
		const request = await lastRequest(before, 'discovery');
		await accept(request, preview(next.extensions.jetcredit.source, jet, jetCard));
	};
	const exactQuote = request => quote(request.options.data, { jet_priceall: '1499.00', jet_vnoska: '149.90' });
	const chooseTerm = term => run(() => $('#jet_vnoski').val(term)[0].dispatchEvent(new w.Event('change', { bubbles: true })));

	try {
		await run(() => renderCart());
		visible(false, false, 'Unresolved Store started with visible financing');
		check(definitions === 1 && registry.getRegisteredBlocks(totals)[0].force === true && requests.length === 0
			&& registry.getRegisteredBlocks('woocommerce/checkout-totals-block').length === 0
			&& $('#totals').children().map((_, node) => node.id).get().join('|') === 'summary|express|proceed|payments|',
			'WooCommerce did not place the forced Cart block after its persisted children');
		check($('#totals #btn_jet').length === 1 && $('#jet-product-popup-container').parent()[0] === w.document.body,
			'Automatic Cart rendering duplicated the UI or nested the server popup');
		await setCart(cart);
		visible(true, true, 'Both 82 + variation of 84 schemes should show');
		check($('#jet_vnoski_text').text() === '10' && $('#jet_vnoska_card').text() === '149.90', 'PHP preview was not rendered independently');
		let before = requests.length;
		await run(() => { $(w.document.body).trigger('updated_wc_div'); notify(); });
		check(requests.length === before && !w.jetCartOfferInitialized, 'Classic lifecycle or an unchanged Store state caused another discovery');
		const alternate = { ...fixture.preview.jet_card, calculation: { ...fixture.preview.jet_card.calculation, jet_vnoski: 6 } };
		await setCart(makeCart('a'.repeat(64)), fixture.preview.jet, null); visible(true, false, 'JET only');
		await setCart(makeCart('b'.repeat(64)), null, alternate); visible(false, true, 'Card only');
		await setCart(makeCart('c'.repeat(64)), null, null); visible(false, false, 'Neither channel is valid');

		for (const [pending, next] of [
			['hasPendingItemsOperations', makeCart('d'.repeat(64), { items: [{ id: 82, quantity: 2 }, { id: 8401, quantity: 1 }] })],
			['hasPendingItemsOperations', makeCart('e'.repeat(64), { items: [{ id: 82, quantity: 2 }] })],
			['hasPendingItemsOperations', makeCart('f'.repeat(64), { items: [{ id: 82, quantity: 2 }, { id: 8402, quantity: 1 }] })],
			['isApplyingCoupon', makeCart('1'.repeat(64))], ['isRemovingCoupon', makeCart('2'.repeat(64))],
			['isShippingRateBeingSelected', makeCart('3'.repeat(64))], ['isAddressFieldsForShippingRatesUpdating', makeCart('4'.repeat(64))],
			['isCustomerDataUpdating', makeCart('5'.repeat(64))], ['isCartDataStale', makeCart('6'.repeat(64))]
		]) {
			before = requests.length;
			await store(cart, { [pending]: true }); visible(false, false, pending + ' kept previous financing visible');
			check(requests.length === before, pending + ' sent discovery before Store confirmation');
			await setCart(next); visible(true, true, pending + ' did not recover after Store confirmation');
		}
		before = requests.length;
		for (const next of [makeCart('a'.repeat(64), { items: [] }),
			makeCart('a'.repeat(64), { totals: { currency_code: 'USD' } }),
			makeCart(null, { totals: { currency_code: 'EUR', total_price: '7499' } }), makeCart(null)]) {
			await store(next); visible(false, false, 'Unconfirmed/ineligible Cart showed financing');
		}
		await store(makeCart(), { error: true });
		await store(makeCart(), { resolutionFailed: true });
		await store(makeCart(undefined, { errors: [{ code: 'cart_item_invalid' }] }));
		check(requests.length === before, 'Unavailable or errored Store state started discovery');
		await store(makeCart());
		const late = await lastRequest(before++, 'discovery');
		await store(makeCart('7'.repeat(64)));
		const latest = await lastRequest(before++, 'discovery');
		await accept(late, preview(fixture.extension.source)); visible(false, false, 'Late old discovery made buttons visible');
		await accept(latest, preview(fixture.extension.source)); visible(false, false, 'Mismatched discovery made buttons visible');
		check(reloads === 1, 'Mismatch did not revalidate the Cart Store');
		await store(makeCart('b'.repeat(64)));
		await accept(await lastRequest(before++, 'discovery'), preview(fixture.extension.source));
		check(reloads === 1 && requests.length === before, 'Mismatch created a Store polling loop');
		await store(makeCart('8'.repeat(64)));
		const network = await lastRequest(before++, 'discovery');
		await run(() => network.deferred.reject({ status: 0 }));
		visible(false, false, 'Discovery network error retained old schemes');

		await setCart(makeCart(), fixture.preview.jet, alternate);
		before = requests.length;
		await run(() => $('#btn_jet_card').trigger('click'));
		const exact = await lastRequest(before++, 'exact');
		check(exact.options.data.jet_expected_source === fixture.extension.source && exact.options.data.jet_vnoski === '6'
			&& exact.options.data.jet_card === '1', 'Exact request failed to bind the correct source and Card term');
		await store(cart, { isCustomerDataUpdating: true });
		await accept(exact, exactQuote(exact));
		visible(false, false, 'A late exact quote restored financing during a Store edit');
		check($('#jet_vnoska_popup').text() === '' && $('#buy2_jetcredit').prop('disabled'), 'A late exact quote bypassed the pending Store guard');
		await store(cart);
		await accept(await lastRequest(before++, 'discovery'), preview(fixture.extension.source, fixture.preview.jet, alternate));
		const afterEdit = await lastRequest(before++, 'exact');
		await accept(afterEdit, exactQuote(afterEdit));
		await chooseTerm('10');
		await accept(await lastRequest(before++, 'exact'), { success: 'unsuccess', code: 'different_rates' });
		check($('[role="alertdialog"]').length === 1 && $('#buy2_jetcredit').prop('disabled'), 'Explicit ineligible term failed to show the shared dialog');
		await run(() => $('[role="alertdialog"] button').trigger('click'));
		await chooseTerm('6');
		const expires = await lastRequest(before++, 'exact');
		await accept(expires, { ...exactQuote(expires), jet_expires: Math.floor(Date.now() / 1000) - 1 });
		await run(() => { $('#uslovia2').prop('checked', true).triggerHandler('click'); $('#buy2_jetcredit').trigger('click'); });
		check(requests.length === before && $('#buy2_jetcredit').prop('disabled'), 'Expired offer sent');
		await chooseTerm('6');
		await accept(await lastRequest(before++, 'exact'), { success: 'unsuccess', code: 'stale_cart_source' });
		visible(false, false, 'Server exact mismatch preserved the preview');
		check(reloads === 2 && $('#buy2_jetcredit').prop('disabled'), 'Server exact mismatch did not invalidate and resync');
		await setCart(makeCart('9'.repeat(64)), fixture.preview.jet, alternate);
		const recovered = await lastRequest(++before, 'exact');
		before++;
		await accept(recovered, exactQuote(recovered));
		await run(() => $('#buy2_jetcredit').trigger('click'));
		check(requests.length === before, 'Invalid customer details triggered a submission');
		await run(() => {
			for (const [field, value] of Object.entries({ name: 'Test', lastname: 'Customer', egn: '9001010000',
				phone: '0888123456', email: 'customer@example.test' })) $('#jet_' + field).val(value);
			$('#buy2_jetcredit').trigger('click').trigger('click');
		});
		const send = requests.at(-1);
		check(requests.length === before + 1 && send.options.url.includes('action=jet_send_card')
			&& send.options.data.get('jet_offer') && !send.options.data.has('jet_expected_source'), 'Shared guarded UI changed submission protocol or sent twice');
		before++;
		const withSaved = savedCart.cloneNode(true);
		withSaved.firstChild.appendChild(w.document.createElement('div')).dataset.blockName = fixture.settings.metadata.name;
		await run(() => renderCart('remount', withSaved));
		check($('#btn_jet').length === 0 && $('#jet_alert_overlay').length === 1 && requests.length === before
			&& storeListeners.size === 0, 'Pending submission escaped the lock during remount');
		await store(makeCart('a'.repeat(64)));
		w.console.error = () => {};
		await run(() => send.options.error(new Error('Offline transport')));
		await run(() => $('[role="alertdialog"] button').trigger('click'));
		const afterRemount = await lastRequest(before, 'discovery');
		await accept(afterRemount, preview(cart.extensions.jetcredit.source, fixture.preview.jet, alternate));
		check($('#btn_jet').length === 1 && $('#jet-product-popup-container').length === 1 && $('#jet_alert_overlay').length === 1
			&& storeListeners.size === 1, 'Saved child/remount duplicated the controller or UI');
		visible(true, true, 'Remounted confirmed Cart failed to regain financing');
		await run(() => { $('#btn_jet_card').trigger('click'); $('#buy2_jetcredit').trigger('click'); });
		check($('#buy2_jetcredit').prop('disabled') && requests.length === before + 1, 'Remount retried an application against a different source');
		await setCart(makeCart('9'.repeat(64)), fixture.preview.jet, alternate);
		await run(() => { $('#btn_jet_card').trigger('click'); $('#buy2_jetcredit').trigger('click'); });
		const retry = requests.at(-1);
		check(requests.length === before + 3 && retry.options.url.includes('action=jet_send_card')
			&& retry.options.data.get('jet_submission_id') === send.options.data.get('jet_submission_id')
			&& retry.options.data.get('jet_offer') === send.options.data.get('jet_offer'), 'Same-source confirmed retry lost its frozen application identity');
		await run(() => retry.options.error(new Error('Offline retry')));
		await run(() => $('[role="alertdialog"] button').trigger('click'));
	} finally {
		await act(async () => root.unmount());
		w.close();
		delete global.window; delete global.document; delete global.navigator;
	}
}

(async () => {
	await shared(); await classic(); await popup(false); await popup(true); await cartRenderedRefresh(); await cartFullPageLoad(); await sharedCartController(); await productButtonInstallments(); await blocks(); await cartBlocks();
	console.log(`PASS EUR frontend: ${checks} assertions; shared AJAX lifecycle, product/variation/quantity/WAPF, cart, Classic, Cart Blocks and both Checkout Blocks gateways.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
