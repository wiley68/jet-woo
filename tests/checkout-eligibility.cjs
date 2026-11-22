/* Run: node tests/checkout-eligibility.cjs. Real Classic/shared scripts, offline DOM/AJAX doubles. */
const assert = require('node:assert/strict');
const { setup, initial, flush } = require('./frontend-fixture.cjs');
const { quote } = require('./eur-js-fixtures.cjs');
let checks = 0;
const check = (value, message) => { checks++; assert.ok(value, message); };
function classic({ jet = '6', card = '3', source = 'source-A', method = 'jetpayment', defer = false } = {}) {
	const t = setup(initial(), 'blocks');
	t.document.getElementById('blocks').remove();
	let form, payment;
	const field = (tag, id, parent, name = id) => { const node = t.node(tag, id, parent); node.setAttribute('name', name); return node; };
	const fragment = ({ jet: jetTerm = jet, card: cardTerm = card, source: fingerprint = source, method: selected = method, methods = ['jetpayment', 'jetpaymentcard', 'other'], replaceForm = false } = {}) => {
		if (replaceForm && form) { form.remove(); form = null; }
		if (!form) { form = t.node('form', 'checkout'); form.classList.add('checkout'); }
		if (payment) payment.remove();
		payment = t.node('div', 'payment', form);
		for (const name of methods) {
			const row = t.node('div', 'row-' + name, payment);
			const radio = field('input', 'method-' + name, row, 'payment_method');
			radio.setAttribute('type', 'radio'); radio.setAttribute('value', name); radio.value = name; radio.checked = name === selected;
			if (name === 'other') continue;
			const isCard = name === 'jetpaymentcard', prefix = isCard ? 'jet_card_' : 'jet_';
			const panel = t.node('div', isCard ? 'jet_panel_card' : 'jet_panel', row); panel.classList.add('jet_panel');
			panel.setAttribute('data-jet-initial-term', isCard ? cardTerm : jetTerm); panel.setAttribute('data-jet-checkout-source', fingerprint);
			const down = field('input', prefix + 'parva', panel, prefix + 'parva_input'); down.value = '0';
			const select = field('select', prefix + 'vnoski', panel, prefix + 'vnoski_input');
			for (const term of [3, 6, 9, 10, 12, 15, 18, 24, 30, 36]) { const option = t.node('option', '', select); option.value = String(term); }
			select.value = isCard ? cardTerm : jetTerm;
			t.node('button', isCard ? 'jet_card_btn_preizcisli' : 'btn_preizcisli', panel);
			for (const name of ['offer', 'context', 'price', 'products', 'products_qt', 'products_pr', 'products_vr']) field('input', prefix + name, panel).value = name === 'price' ? '1000' : '';
			for (const name of ['priceall', 'total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto']) { t.node('span', prefix + name, panel); field('input', prefix + name + '_input', panel); }
			const error = t.node('div', isCard ? 'jet_panel_card_error' : 'jet_panel_error', row); error.hidden = true; error.style.display = 'none';
		}
	};
	fragment(); t.transport.defer = defer; t.load('js/jetcredit_checkout.js');
	return Object.assign(t, { fragment, getForm: () => t.$('form.checkout'), place: () => t.$('form.checkout').triggerHandler('checkout_place_order'),
		select: name => { t.$('#method-' + name).prop('checked', true); t.event('method-' + name, 'change'); },
		update: () => t.event(t.document.body, 'update_checkout'), updated: () => t.event(t.document.body, 'updated_checkout') });
}
(async () => {
	{
		const t = classic(); await flush();
		check(t.requests.length === 1 && t.requests[0].options.data.jet_vnoski === '6' && t.requests[0].options.data.jet_card === '0', 'JET uses its found initial term');
		check(t.$('#jet_offer').val() && t.$('#jet_vnoska').text() && t.place() === true, 'Initial signed quote enables submit');
		t.select('jetpaymentcard'); await flush();
		check(t.requests.at(-1).options.data.jet_vnoski === '3' && t.requests.at(-1).options.data.jet_card === '1', 'Card uses its own found initial term');
		check(!t.$('#jet_offer').val() && t.$('#jet_card_offer').val() && t.place() === true, 'Gateway switch never reuses the other offer');
		t.select('other'); check(t.place() === true && !t.$('#jet_card_offer').val(), 'Unrelated gateway remains independent');
		t.select('jetpayment'); await flush(); check(t.$('#jet_vnoski').val() === '6' && t.place(), 'Reopening JET preserves its own conditions');
		const before = t.requests.length; t.load('js/jetcredit_checkout.js'); t.$('#jet_parva').val('10'); t.event('jet_parva', 'input'); await flush();
		check(t.requests.length === before + 1, 'Repeated initialization adds no handlers');
	}
	{
		const t = classic({ defer: true }); await flush();
		check(t.place() === false && !t.$('#jet_offer').val(), 'Preview alone cannot submit during initial HMAC request');
		const first = t.requests.at(-1); first.resolve(quote(first.options.data)); await flush();
		check(t.place() === true, 'Current signed initial quote is required');
		for (const value of ['0', '0.00', '00.000']) { t.$('#jet_parva').val(value); t.event('jet_parva', 'input'); }
		await flush(); check(t.requests.length === 1, 'Equivalent money formatting does not recalculate');
		t.$('#jet_parva').val('50'); t.event('jet_parva', 'input');
		check(!t.$('#jet_offer').val() && t.$('#jet_vnoska').text() === '' && t.$('#jet_vnoska_input').val() === '' && t.place() === false, 'Client edit immediately clears token/results and blocks submit');
		await flush(); const old = t.requests.at(-1);
		t.$('#jet_parva').val('60'); t.event('jet_parva', 'input'); await flush(); const latest = t.requests.at(-1);
		latest.resolve(quote(latest.options.data, { jet_vnoska: '77.00' })); await flush(); old.resolve(quote(old.options.data)); await flush();
		check(t.$('#jet_vnoska').text() === '77.00' && t.$('#jet_parva').val() === '60.00' && t.place() === true, 'Late success cannot overwrite latest conditions');
	}
	{
		const t = classic(); await flush();
		t.transport.error = 'different_rates'; t.$('#jet_vnoski').val('10')[0].focus(); t.event('jet_vnoski', 'change'); await flush();
		const dialog = t.document.getElementById('jet_checkout_scheme_dialog');
		check(dialog && dialog.getAttribute('role') === 'alertdialog' && dialog.getAttribute('aria-modal') === 'true', 'Separate accessible information dialog');
		check(dialog.querySelector('h3').textContent === 'Информация' && dialog.querySelectorAll('button').length === 1 && dialog.querySelector('button').textContent === 'Добре', 'Exact title and single button');
		check(dialog.querySelectorAll('p')[0].textContent === 'За избраните условия продуктите в количката не могат да бъдат закупени заедно на изплащане. Моля, изберете друг срок или условия.' && dialog.querySelectorAll('p')[1].textContent === 'Ако желаете, можете да закупите на изплащане всеки продукт поотделно.', 'Exact information text');
		check(t.$('#jet_vnoski').val() === '10' && !t.$('#jet_vnoski').prop('disabled') && !t.$('#jet_parva').prop('disabled') && !t.$('#jet_panel').prop('hidden') && t.$('#jet_panel_error').prop('hidden'), 'Full financial controls remain usable without inline mismatch panel');
		check(t.$('#jet_vnoska').text() === '' && t.place() === false && t.document.getElementById('jet_checkout_scheme_dialog') === dialog, 'Invalid submit cannot dismiss dialog or reuse values');
		check(t.event(dialog.querySelector('button'), 'keydown', { key: 'Tab', shiftKey: true }).prevented && t.document.activeElement === dialog.querySelector('button'), 'Tab is trapped');
		t.document.getElementById('jet_parva').focus(); check(t.document.activeElement === dialog.querySelector('button'), 'Focus cannot escape dialog');
		t.event(dialog.querySelector('button')); check(!t.document.getElementById('jet_checkout_scheme_dialog') && t.document.activeElement.id === 'jet_vnoski', 'Acknowledge restores term focus');
		t.event('btn_preizcisli'); await flush(); check(!t.document.getElementById('jet_checkout_scheme_dialog'), 'Same invalid conditions do not repeat');
		t.$('#jet_parva').val('20')[0].focus(); t.event('jet_parva', 'input'); await flush();
		check(t.document.querySelectorAll('#jet_checkout_scheme_dialog').length === 1, 'New invalid client action shows one dialog');
		t.event(t.document.querySelector('#jet_checkout_scheme_dialog button'), 'keydown', { key: 'Escape' }); check(t.document.activeElement.id === 'jet_parva', 'Escape restores edited input');
		t.transport.error = 'excluded'; t.$('#jet_vnoski').val('12'); t.event('jet_vnoski', 'change'); await flush();
		check(t.document.getElementById('jet_checkout_scheme_dialog') && t.$('#jet_vnoski').val() === '12', 'Excluded exact term is retained');
		t.event(t.document.querySelector('#jet_checkout_scheme_dialog button'));
		t.transport.error = null; t.$('#jet_vnoski').val('6'); t.event('jet_vnoski', 'change'); await flush();
		check(t.$('#jet_offer').val() && t.place() === true && !t.document.getElementById('jet_checkout_scheme_dialog'), 'Valid correction restores submission');
		check(t.requests.every(r => !r.options.data?.jet_cart_discovery), 'Client edits never invoke initial discovery');
		for (const error of ['invalid_financing_term', 'principal_below_minimum', 'stale_financial_values']) {
			t.transport.error = error; t.event('btn_preizcisli'); await flush();
			check(!t.document.getElementById('jet_checkout_scheme_dialog') && t.$('#jet_offer_status').text() && t.place() === false && !t.$('#jet_offer').val(), 'Non-promotion failure stays distinct and blocked');
		}
	}
	{
		const t = classic(); await flush();
		t.$('#jet_vnoski').val('10'); t.event('jet_vnoski', 'change'); await flush();
		t.$('#jet_parva').val('100'); t.event('jet_parva', 'input'); await flush();
		t.update(); check(t.place() === false && !t.$('#jet_offer').val() && t.$('#jet_vnoska').text() === '', 'update_checkout invalidates before fragment replacement');
		t.fragment({ jet: '3', card: '9' }); t.updated(); await flush();
		check(t.$('#jet_vnoski').val() === '10' && t.$('#jet_parva').val() === '100.00', 'Benign fragment refresh preserves explicit conditions');
		check(t.requests.at(-1).options.data.jet_vnoski === '10' && t.requests.at(-1).options.data.jet_parva === '100.00' && t.place() === true, 'Refreshed form recalculates exact conditions');
		t.transport.error = 'different_rates'; t.update(); t.fragment({ jet: '3', source: 'shipping-changed' }); t.updated(); await flush();
		check(t.$('#jet_vnoski').val() === '10' && t.$('#jet_parva').val() === '100.00' && !t.$('#jet_offer').val() && t.document.getElementById('jet_checkout_scheme_dialog'), 'Shipping change checks selected conditions rather than replacing them');
		t.event(t.document.querySelector('#jet_checkout_scheme_dialog button')); t.update(); t.fragment({ jet: '6', source: 'shipping-changed' }); t.updated(); await flush();
		check(!t.document.getElementById('jet_checkout_scheme_dialog'), 'Unchanged invalid state is not repeated after refresh');
		t.update(); t.fragment({ source: 'coupon-changed' }); t.updated(); await flush();
		check(t.document.getElementById('jet_checkout_scheme_dialog'), 'New coupon context reevaluates invalid state');
		t.event(t.document.querySelector('#jet_checkout_scheme_dialog button'));
		t.transport.error = null; t.update(); t.fragment({ methods: ['jetpaymentcard', 'other'], method: 'jetpaymentcard', card: '9', source: 'card-only' }); t.updated(); await flush();
		check(!t.document.getElementById('method-jetpayment') && t.$('#method-jetpaymentcard').prop('checked') && t.requests.at(-1).options.data.jet_vnoski === '9', 'WooCommerce availability selection is respected without resurrecting JET');
	}
	{
		const t = classic({ defer: true }); await flush(); const old = t.requests.at(-1);
		t.select('jetpaymentcard'); await flush(); const card = t.requests.at(-1);
		card.resolve(quote(card.options.data)); await flush(); old.resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(t.$('#jet_card_offer').val() && !t.document.getElementById('jet_checkout_scheme_dialog'), 'Late error from other channel cannot show a dialog');
		t.update(); t.fragment({ source: 'new-source', method: 'jetpaymentcard', replaceForm: true }); t.updated(); await flush(); const replaced = t.requests.at(-1);
		replaced.resolve(quote(replaced.options.data)); await flush(); check(t.place() === true, 'Entire form replacement rebinds the submit gate');
		t.$('#jet_card_vnoski').val('10'); t.event('jet_card_vnoski', 'change'); await flush(); const failed = t.requests.at(-1);
		t.$('#jet_card_vnoski').val('12'); t.event('jet_card_vnoski', 'change'); await flush(); const newest = t.requests.at(-1);
		newest.resolve({ success: 'unsuccess', code: 'excluded' }); await flush(); failed.resolve(quote(failed.options.data)); await flush();
		check(t.document.getElementById('jet_checkout_scheme_dialog') && t.$('#jet_card_vnoska').text() === '' && t.place() === false, 'Late valid result cannot overwrite current invalid state');
	}
	{
		const t = classic({ defer: true }); await flush();
		let request = t.requests.at(-1); request.resolve(quote(request.options.data, { jet_offer: 'attempt-one' })); await flush();
		check(t.place() === true && t.$('#jet_offer').val() === 'attempt-one', 'First submission freezes its signed attempt');
		t.update(); t.fragment(); t.updated(); await flush();
		check(t.place() === false && !t.$('#jet_offer').val(), 'Retry still requires fresh eligibility after checkout update');
		request = t.requests.at(-1); request.resolve(quote(request.options.data, { jet_offer: 'refreshed-preview' })); await flush();
		check(t.place() === true && t.$('#jet_offer').val() === 'attempt-one', 'Equivalent refresh keeps the original delivery attempt for replay');
		t.update(); t.fragment({ source: 'quantity-changed' }); t.updated(); await flush();
		request = t.requests.at(-1); request.resolve(quote(request.options.data, { jet_offer: 'changed-source' })); await flush();
		check(t.place() === true && t.$('#jet_offer').val() === 'changed-source', 'Changed source cannot reuse the frozen attempt');
		t.event('btn_preizcisli'); await flush(); request = t.requests.at(-1);
		request.resolve(quote(request.options.data, { jet_offer: 'explicit-recalculation' })); await flush();
		check(t.place() === true && t.$('#jet_offer').val() === 'explicit-recalculation', 'Explicit recalculation releases the prior attempt');
	}
	{
		const t = classic({ defer: true }); await flush(); const request = t.requests.at(-1);
		request.resolve(quote(request.options.data, { jet_expires: Math.floor(Date.now() / 1000) - 1 })); await flush();
		check(!t.$('#jet_offer').val() && t.$('#jet_vnoska').text() === '' && t.place() === false, 'Expired offer is not displayed or submitted as current');
		await flush(); t.requests.at(-1).reject(new Error('network')); await flush();
		check(!t.document.getElementById('jet_checkout_scheme_dialog') && !t.$('#jet_offer').val(), 'Network failure is not a rate mismatch');
	}
	console.log(`PASS Classic Checkout JS: ${checks} assertions; real scripts with offline DOM/AJAX doubles; browser rendering remains owner E2E.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
