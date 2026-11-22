/* Run: node tests/blocks-eligibility.cjs. Actual component/Client/dialog with bounded offline hooks/store/DOM. */
const assert = require('node:assert/strict');
const { blocks, flush } = require('./blocks-fixture.cjs');
const { quote } = require('./eur-js-fixtures.cjs');
let checks = 0;
const check = (value, message) => { checks++; assert.ok(value, message); };
const value = (t, id) => t.document.getElementById(id).value;
const output = (t, id) => t.document.getElementById(id).textContent;
const financial = ['priceall', 'total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto'];
const empty = (t, prefix = 'jet_') => financial.every(name => output(t, prefix + name) === '');
const resolve = async (t, request = t.requests.at(-1), overrides = {}) => { request.resolve(quote(request.options.data, overrides)); await flush(); };
const dialog = t => t.document.getElementById('jet_blocks_scheme_dialog');
(async () => {
	{
		const t = blocks(); t.mount(); t.mount('jetpaymentcard'); await flush();
		check(t.requests.length === 1 && t.requests[0].options.data.jet_vnoski === '6' && t.requests[0].options.data.jet_blocks_initial === '1', 'Initial JET uses PHP term and explicit server discovery mode');
		check(value(t, 'jet_vnoski') === '6' && output(t, 'jet_vnoska') && empty(t, 'jet_card_'), 'Only active channel displays current results');
		check(t.payment().type === 'error', 'Identity and both consents remain mandatory');
		t.fill(); check(t.payment().type === 'success' && t.payment().meta.paymentMethodData.jet_context === 'checkout_blocks', 'Signed JET payment data is complete');
		const definition = t.definitions.jetpayment;
		check(definition.canMakePayment({ cartTotals: t.getCart().totals, paymentMethods: ['jetpayment'] }), 'Eligible server-listed gateway remains available');
		check(!definition.canMakePayment({ cartTotals: t.getCart().totals, paymentMethods: ['jetpaymentcard'] }) && !definition.canMakePayment({ cartTotals: t.getCart().totals, paymentMethods: [] }), 'canMakePayment cannot restore a server-removed gateway');
		check(!definition.canMakePayment({ cartTotals: { ...t.getCart().totals, currency_code: 'USD' } }) && !definition.canMakePayment({ cartTotals: { ...t.getCart().totals, total_price: '7499' } }), 'Currency and principal floor checks preserved');
		t.select('jetpaymentcard'); await flush(); t.fill('jetpaymentcard');
		check(t.requests.at(-1).options.data.jet_card === '1' && value(t, 'jet_card_vnoski') === '3', 'Card has independent PHP initial term');
		check(t.payment().meta.paymentMethodData.jet_card_offer && empty(t), 'Card cannot reuse JET offer/results');
		t.select('other'); await flush(); check(empty(t) && empty(t, 'jet_card_') && t.handlers.jetpayment() === undefined, 'Unrelated method remains untouched');
		const before = Object.keys(t.definitions).length; t.load('js/jetcredit_blocks.js'); t.load('checkout.js');
		check(Object.keys(t.definitions).length === before, 'Repeated script initialization does not register duplicate methods');
	}
	{
		const t = blocks({ defer: true }); t.mount(); t.fill(); await flush();
		check(t.payment().type === 'error' && empty(t), 'PHP preview alone cannot submit');
		await resolve(t, undefined, { jet_vnoski: '9', jet_offer: 'found-nine' });
		check(value(t, 'jet_vnoski') === '9' && t.requests.length === 1 && t.payment().meta.paymentMethodData.jet_vnoski_input === '9', 'Fresh discovered initial term is displayed and signed without a second request');
		for (const raw of ['0', '0.00', '00.000']) t.change('jet_parva', raw);
		await flush(); check(t.requests.length === 1, 'Equivalent money does not invalidate a current quote');
		t.change('jet_parva', '100'); check(empty(t) && t.payment().type === 'error', 'Downpayment edit immediately clears all results and blocks payment');
		await flush(); let request = t.requests.at(-1);
		check(request.options.data.jet_vnoski === '9' && request.options.data.jet_parva === '100.00' && !request.options.data.jet_blocks_initial, 'First client edit freezes the displayed discovered term and uses exact mode');
		await resolve(t); check(t.payment().meta.paymentMethodData.jet_parva_input === '100.00', 'Valid downpayment correction enables a new offer');
		t.change('jet_vnoski', '10'); await flush(); request = t.requests.at(-1);
		check(!request.options.data.jet_blocks_initial && request.options.data.jet_vnoski === '10' && empty(t), 'Term change is exact and has no discovery fallback');
		request.resolve({ success: 'unsuccess', code: 'invalid_financing_term' }); await flush();
		check(!dialog(t) && value(t, 'jet_vnoski') === '10' && t.payment().type === 'error', 'Invalid term is retained and blocked without a promotion dialog');
		t.change('jet_vnoski', ''); await flush(); const count = t.requests.length;
		check(value(t, 'jet_vnoski') === '' && t.payment().type === 'error', 'Blank explicit term does not become the default');
		t.render(); await flush(); check(t.requests.length === count, 'Blank term does not issue an implicit-default request');
		t.change('jet_vnoski', '6'); await flush(); await resolve(t);
		check(t.payment().type === 'success' && value(t, 'jet_vnoski') === '6', 'Valid exact term restores payment');
	}
	for (const code of ['different_rates', 'excluded']) {
		const t = blocks(); t.mount(); await flush(); t.fill(); t.transport.error = code;
		t.change('jet_vnoski', '10'); await flush(); const box = dialog(t);
		check(box && box.getAttribute('role') === 'alertdialog' && box.getAttribute('aria-modal') === 'true', code + ': separate accessible dialog');
		check(box.querySelector('h3').textContent === 'Информация' && box.querySelectorAll('button').length === 1 && box.querySelector('button').textContent === 'Добре', 'Exact title and one acknowledgement');
		check(box.style.maxWidth === 'calc(100vw - 32px)' && box.style.maxHeight === 'calc(100vh - 32px)' && box.style.overflow === 'auto', 'Shared dialog retains mobile viewport limits');
		check(box.querySelectorAll('p')[0].textContent === 'За избраните условия продуктите в количката не могат да бъдат закупени заедно на изплащане. Моля, изберете друг срок или условия.' && box.querySelectorAll('p')[1].textContent === 'Ако желаете, можете да закупите на изплащане всеки продукт поотделно.', 'Exact two-paragraph information message');
		const panel = t.document.getElementById('jet_parva').closest('.jet_panel');
		check(panel && !panel.hidden && !t.document.getElementById('jet_parva').disabled && !t.document.getElementById('jet_vnoski').disabled && financial.every(field => t.document.getElementById('jet_' + field)), 'Full financial component remains available for correction');
		check(panel.querySelector('[role="status"]').textContent === '' && empty(t) && t.payment().type === 'error', 'Mismatch has no inline error or stale financial values');
		check(t.event(box.querySelector('button'), 'keydown', { key: 'Tab', shiftKey: true }).prevented && t.document.activeElement === box.querySelector('button'), 'Tab remains in dialog');
		t.document.getElementById('jet_parva').focus(); check(t.document.activeElement === box.querySelector('button'), 'Focus cannot escape');
		t.event(box.querySelector('button'), 'keydown', { key: 'Escape' });
		check(!dialog(t) && t.document.activeElement.id === 'jet_vnoski', 'Escape restores the edited control');
		t.recalculate(); await flush(); check(!dialog(t), 'Same invalid conditions do not repeat a dialog');
		t.update(); await flush(); check(!dialog(t), 'Unchanged Store rerender does not repeat an invalid dialog');
		t.change('jet_parva', '25'); await flush(); check(dialog(t) && t.document.querySelectorAll('#jet_blocks_scheme_dialog').length === 1, 'New invalid action opens one dialog');
		t.event(dialog(t).querySelector('button')); check(t.document.activeElement.id === 'jet_parva', 'Добре restores downpayment focus');
		t.transport.error = null; t.change('jet_vnoski', '6'); await flush();
		check(t.payment().type === 'success' && !dialog(t), 'Valid correction restores payment');
	}
	{
		const t = blocks({ defer: true }); t.mount(); t.fill(); await flush(); await resolve(t);
		t.change('jet_vnoski', '10'); await flush(); await resolve(t); t.change('jet_parva', '50'); await flush(); await resolve(t);
		for (const update of [{ items: [{ id: 42, quantity: 2 }] }, { coupons: [{ code: 'synthetic' }] }, { shippingRates: [{ id: 'rate-2', selected: true }] }, { shippingAddress: { city: 'Synthetic city' } }, { billingAddress: { postcode: 'SYNTHETIC' } }, { fees: [{ total: '5' }] }, { totals: { ...t.getCart().totals, total_price: '110000' } }]) {
			const oldHandler = t.handlers.jetpayment;
			t.update(update); check(empty(t) && t.payment().type === 'error' && oldHandler().type === 'error', 'Store change invalidates outputs, payment and stale setup callback immediately');
			await flush(); const request = t.requests.at(-1);
			check(request.options.data.jet_vnoski === '10' && request.options.data.jet_parva === '50.00' && !request.options.data.jet_blocks_initial && /^\d+$/.test(request.options.data.jet_client_revision), 'Refresh preserves exact user choices and sends only an opaque revision');
			await resolve(t); check(t.payment().type === 'success', 'Fresh exact quote restores payment after Store update');
		}
		t.update({ paymentMethods: ['jetpaymentcard', 'other'] }); await flush();
		check(empty(t) && t.payment().type === 'error' && t.getCart().paymentMethods.join(',') === 'jetpaymentcard,other', 'Removed gateway is not restored or switched by component');
	}
	{
		const t = blocks(); t.mount(); await flush(); t.fill(); t.change('jet_vnoski', '36'); await flush();
		t.transport.error = 'invalid_financing_term'; t.update({ totals: { ...t.getCart().totals, total_price: '10000' } }); await flush();
		check(value(t, 'jet_vnoski') === '36' && t.requests.at(-1).options.data.jet_vnoski === '36' && !t.requests.at(-1).options.data.jet_blocks_initial, 'Amount threshold change never replaces a selected long term');
		check(!t.document.getElementById('jet_vnoski').selectedOptions[0].disabled && empty(t) && t.payment().type === 'error', 'Unavailable selected term remains visible for correction and cannot submit');
	}
	{
		const t = blocks({ defer: true }); t.mount(); t.fill(); await flush(); const old = t.requests.at(-1);
		t.update({ coupons: [{ code: 'changed-before-initial' }] }); await flush(); const newest = t.requests.at(-1);
		check(newest.options.data.jet_blocks_initial === '1', 'Before explicit choice a new Cart context searches its own initial scheme');
		await resolve(t, newest, { jet_vnoski: '3', jet_vnoska: '350.00' });
		old.resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(value(t, 'jet_vnoski') === '3' && output(t, 'jet_vnoska') === '350.00' && !dialog(t), 'Late failure cannot replace latest initial scheme');
		t.change('jet_vnoski', '10'); await flush(); const stale = t.requests.at(-1);
		t.change('jet_vnoski', '12'); await flush(); t.requests.at(-1).resolve({ success: 'unsuccess', code: 'excluded' }); await flush();
		await resolve(t, stale);
		check(dialog(t) && empty(t) && value(t, 'jet_vnoski') === '12' && t.payment().type === 'error', 'Late success cannot overwrite current invalid state');
		t.unmount('jetpayment'); check(!dialog(t) && !t.document.getElementById('jet_blocks_scheme_dialog_overlay') && !t.handlers.jetpayment, 'Unmount removes dialog, overlay and payment subscription');
		const listeners = t.window.events.length; t.document.body.focus();
		check(t.document.activeElement === t.document.body && listeners === 0, 'Unmount releases modal focus/event guards');
		t.mount(); t.fill(); await flush(); const resumed = t.requests.at(-1);
		check(value(t, 'jet_vnoski') === '12' && !resumed.options.data.jet_blocks_initial && t.payment().type === 'error', 'Remount preserves choices but cannot reuse an old offer');
		resumed.resolve({ success: 'unsuccess', code: 'excluded' }); await flush(); check(!dialog(t), 'Remount does not repeat the unchanged invalid condition');
		t.change('jet_parva', '30'); await flush(); const pending = t.requests.at(-1); t.unmount('jetpayment'); pending.resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(!dialog(t) && !t.handlers.jetpayment, 'Late unmounted request cannot recreate dialog or setup handler');
	}
	{
		const t = blocks({ defer: true }); t.mount(); t.mount('jetpaymentcard'); t.fill(); await flush(); const jet = t.requests.at(-1);
		t.select('jetpaymentcard'); t.fill('jetpaymentcard'); await flush(); const card = t.requests.at(-1);
		await resolve(t, card); jet.resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(!dialog(t) && t.payment().type === 'success' && empty(t), 'Switch ignores old channel errors');
		t.change('jet_card_parva', '25'); await flush(); await resolve(t);
		t.select('jetpayment'); await flush(); await resolve(t);
		t.select('jetpaymentcard'); await flush();
		check(value(t, 'jet_card_parva') === '25' && !t.requests.at(-1).options.data.jet_blocks_initial && t.payment().type === 'error', 'Switch back preserves Card conditions and requires a fresh quote');
		await resolve(t); check(t.payment().type === 'success', 'Fresh Card quote enables payment');
	}
	{
		const t = blocks({ defer: true }); t.mount(); t.fill(); await flush(); await resolve(t, undefined, { jet_offer: 'first-attempt' });
		check(t.payment().meta.paymentMethodData.jet_offer === 'first-attempt' && t.payment().meta.paymentMethodData.jet_offer === 'first-attempt', 'Repeated payment setup retains the signed attempt for replay');
		t.select('other'); t.select('jetpayment'); await flush();
		check(t.payment().type === 'error', 'Frozen attempt cannot bypass current eligibility after switching');
		await resolve(t, undefined, { jet_offer: 'fresh-equivalent' });
		check(t.payment().meta.paymentMethodData.jet_offer === 'first-attempt', 'Fresh equivalent quote preserves the prior delivery attempt');
		t.update({ coupons: [{ code: 'new-context' }] }); await flush(); await resolve(t, undefined, { jet_offer: 'new-context' });
		check(t.payment().meta.paymentMethodData.jet_offer === 'new-context', 'Changed context never reuses prior attempt');
		t.recalculate(); await flush(); await resolve(t, undefined, { jet_offer: 'expired', jet_expires: Math.floor(Date.now() / 1000) - 1 });
		check(empty(t) && t.payment().type === 'error', 'Expired response cannot display or submit results');
		t.recalculate(); await flush(); t.requests.at(-1).reject(new Error('network')); await flush();
		check(empty(t) && !dialog(t) && t.payment().type === 'error', 'Transport failure stays distinct and blocked');
		t.update({ totals: { ...t.getCart().totals, currency_code: 'USD' } }); await flush(); check(t.payment().type === 'error' && empty(t), 'Non-EUR update invalidates financial state');
	}
	console.log(`PASS Blocks JS: ${checks} assertions; actual component/Client/dialog with offline hooks/store/DOM doubles; native React/browser E2E remains separate.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
