/* Run: node tests/cart-eligibility.cjs. Real scripts with offline DOM/AJAX doubles. */
const assert = require('node:assert/strict');
const { setup, initial, scheme, flush } = require('./frontend-fixture.cjs');
const { quote } = require('./eur-js-fixtures.cjs');
let checks = 0;
const check = (value, message) => { checks++; assert.ok(value, message); };

(async () => {
	{
		const t = setup(); await flush();
		check(t.requests.length === 0, 'SSR discovery must not issue HMAC offers');
		check(t.$('#jet_vnoski_text').text() === '10' && t.$('#jet_vnoski_text_card').text() === '6', 'Independent initial terms');
		check(t.$('#jet_vnoska').text() === '100.00' && t.$('#jet_vnoska_card').text() === '200.00', 'Independent initial installments');
		for (const [button, term, card] of [['btn_jet', '10', '0'], ['btn_jet_card', '6', '1'], ['btn_jet', '10', '0']]) {
			t.event(button); await flush(); const request = t.requests.at(-1).options.data;
			check(request.jet_vnoski === term && request.jet_card === card, 'Opening/reopening must use that channel initial scheme');
			check(!t.$('#buy_jetcredit').prop('disabled') && t.$('#jet_vnoska_popup').text(), 'Valid quote enables continuation');
			check(t.$('#jet_vnoski_text_card').text() === '6', 'Exact quote must not overwrite other button preview');
			t.event('back_jetcredit'); check(t.$('#buy_jetcredit').prop('disabled'), 'Closing invalidates offer');
			t.$('#uslovia, #uslovia1').prop('checked', true);
		}
		t.repeat(); const before = t.requests.length; t.event('btn_jet'); await flush();
		check(t.requests.length === before + 1 && t.observers.length === 1, 'Repeated initialization adds no handlers or observers');
	}
	for (const available of ['jet', 'jet_card', 'neither']) {
		const data = { source: 'source-' + available, jet: available === 'jet' ? scheme(10, 100) : null, jet_card: available === 'jet_card' ? scheme(6, 200) : null };
		const t = setup(data); await flush();
		check(t.$('#btn_jet').prop('hidden') === (available !== 'jet') && t.$('#btn_jet_card').prop('hidden') === (available !== 'jet_card'), 'Channel availability isolation');
		const button = available === 'jet_card' ? 'btn_jet_card' : 'btn_jet'; t.event(button); await flush();
		check(available === 'neither' ? t.requests.length === 0 : t.requests.length === 1, 'Hidden/unavailable channel cannot open');
	}
	{
		const t = setup(); t.event('btn_jet'); await flush();
		t.transport.error = 'different_rates'; t.$('#jet_vnoski').val('12')[0].focus(); t.event('jet_vnoski', 'change');
		check(t.$('#buy_jetcredit').prop('disabled') && t.$('#jet_vnoska_popup').text() === '', 'Invalidate/clear immediately');
		await flush();
		const dialog = t.document.getElementById('jet_cart_scheme_dialog');
		check(dialog && dialog.getAttribute('role') === 'alertdialog' && dialog.getAttribute('aria-modal') === 'true', 'Separate accessible modal');
		check(dialog.querySelector('h3').textContent === 'Информация' && dialog.querySelectorAll('button').length === 1 && dialog.querySelector('button').textContent === 'Добре', 'Exact title and single acknowledgement');
		check(dialog.querySelectorAll('p')[0].textContent === 'За избраните условия продуктите в количката не могат да бъдат закупени заедно на изплащане. Моля, изберете друг срок или условия.' && dialog.querySelectorAll('p')[1].textContent === 'Ако желаете, можете да закупите на изплащане всеки продукт поотделно.', 'Exact information text');
		check(t.$('#jet-product-popup-container').css('display') !== 'none' && t.$('#jet_vnoski').val() === '12' && !t.$('#jet_vnoski').prop('disabled'), 'Main popup/controls remain available for correction');
		check(t.event(dialog.querySelector('button'), 'keydown', { key: 'Tab', shiftKey: true }).prevented && t.document.activeElement === dialog.querySelector('button'), 'Tab remains in modal');
		t.document.getElementById('jet_parva').focus(); check(t.document.activeElement === dialog.querySelector('button'), 'Focus cannot escape modal');
		t.event(dialog.querySelector('button')); check(!t.document.getElementById('jet_cart_scheme_dialog') && t.document.activeElement.id === 'jet_vnoski', 'Acknowledge returns focus');
		t.event('btn_preizcisli'); await flush(); check(!t.document.getElementById('jet_cart_scheme_dialog'), 'Same unchanged invalid state does not repeat dialog');
		t.transport.defer = true; await t.refresh(); t.requests.at(-1).resolve({ success: 'success', jet_schemes: initial() }); await flush();
		t.requests.at(-1).resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(!t.document.getElementById('jet_cart_scheme_dialog'), 'Harmless Cart refresh does not repeat an unchanged invalid state');
		t.transport.defer = false;
		const discoveries = t.requests.filter(r => r.options.data?.jet_cart_discovery).length;
		t.transport.error = 'excluded'; t.$('#jet_parva').val('100')[0].focus(); t.event('jet_parva', 'input'); await t.advance();
		const next = t.document.getElementById('jet_cart_scheme_dialog'); check(next && t.document.querySelectorAll('#jet_cart_scheme_dialog').length === 1, 'New invalid conditions show one dialog');
		t.event(next.querySelector('button'), 'keydown', { key: 'Escape' }); check(!t.document.getElementById('jet_cart_scheme_dialog') && t.document.activeElement.id === 'jet_parva', 'Escape closes only information dialog and restores input focus');
		const beforeSend = t.requests.length; t.event('buy2_jetcredit'); check(t.requests.length === beforeSend, 'Invalid offer cannot submit');
		t.transport.error = null; t.$('#jet_vnoski').val('10'); t.event('jet_vnoski', 'change'); await flush();
		check(!t.$('#buy_jetcredit').prop('disabled') && t.$('#jet_vnoska_popup').text() !== '' && !t.$('#jet_offer_status').length, 'Valid correction restores current offer');
		check(t.requests.filter(r => r.options.data?.jet_cart_discovery).length === discoveries, 'Customer edits never search another term');
		for (const error of ['invalid_financing_term', 'installment_below_minimum', 'stale_financial_values']) {
			t.transport.error = error; t.event('btn_preizcisli'); await flush();
			check(!t.document.getElementById('jet_cart_scheme_dialog') && t.$('#jet_offer_status').text() && t.$('#buy_jetcredit').prop('disabled'), 'Other failures are not rate-mismatch dialogs');
		}
	}
	{
		const t = setup(); t.transport.defer = true; t.event('btn_jet'); await flush(); const old = t.requests.at(-1);
		t.$('#jet_vnoski').val('12'); t.event('jet_vnoski', 'change'); await flush(); const latest = t.requests.at(-1);
		latest.resolve(quote(latest.options.data, { jet_vnoska: '77.00' })); await flush();
		old.resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		check(t.$('#jet_vnoska_popup').text() === '77.00' && !t.document.getElementById('jet_cart_scheme_dialog'), 'Stale failure cannot replace new valid quote');
		t.$('#jet_parva').val('50'); t.event('jet_parva', 'input');
		check(t.$('#jet_vnoska_popup').text() === '' && t.$('#buy_jetcredit').prop('disabled'), 'Input invalidates before debounce');
		await t.advance(); const stale = t.requests.at(-1); t.event('jet_parva', 'change'); await flush(); const newer = t.requests.at(-1);
		stale.resolve(quote(stale.options.data)); await flush(); check(t.$('#buy_jetcredit').prop('disabled'), 'Debounced stale response cannot enable continuation');
		newer.reject(new Error('network')); await flush(); check(t.$('#buy_jetcredit').prop('disabled') && !t.document.getElementById('jet_cart_scheme_dialog'), 'Network failure remains blocked without mismatch dialog');
	}
	{
		const t = setup(); t.event('btn_jet'); await flush();
		t.transport.defer = true; t.event('quantity', 'input');
		check(t.$('#btn_jet').prop('hidden') && t.$('#buy_jetcredit').prop('disabled'), 'Pending native quantity edit invalidates offers/previews');
		const count = t.requests.length; await t.advance(); check(t.requests.length === count, 'Do not discover against uncommitted Cart edits');
		t.mutate({ target: t.document.getElementById('native-cart'), addedNodes: [t.node('div', 'spinner')] }); await t.advance();
		check(t.requests.length === count, 'Intermediate native loading DOM does not mark Cart updates complete');
		await t.refresh('updated_wc_div'); const old = t.requests.at(-1);
		await t.refresh('applied_coupon'); const current = t.requests.at(-1);
		current.resolve({ success: 'success', jet_schemes: { jet: null, jet_card: scheme(9, 150) } }); await flush();
		old.resolve({ success: 'success', jet_schemes: initial() }); await flush();
		check(t.$('#btn_jet').prop('hidden') && !t.$('#btn_jet_card').prop('hidden') && t.$('#jet_vnoski_text_card').text() === '9', 'Stale discovery cannot restore an unavailable channel');
		const pendingQuote = t.requests.at(-1); t.transport.defer = false;
		const oldPopup = t.popup; t.totals.remove(); const fresh = t.node('div', 'new-totals'); fresh.classList.add('cart_totals'); t.buttons(fresh);
		const duplicate = t.node('div', 'jet-product-popup-container', fresh);
		t.mutate({ target: t.document.body, addedNodes: [fresh], removedNodes: [t.totals] });
		check(t.document.querySelectorAll('#jet-product-popup-container').length === 1 && oldPopup.isConnected && !duplicate.isConnected, 'DOM replacement keeps one financial popup');
		if (pendingQuote.resolve) pendingQuote.resolve(quote(pendingQuote.options.data)); await flush();
		check(t.$('#jet_vnoska_popup').text() === '', 'Cart replacement invalidates pending exact quote');
		await t.advance(); t.event('btn_jet_card'); await flush();
		check(t.requests.at(-1).options.data.jet_card === '1', 'New buttons work after DOM replacement');
		for (const type of ['removed_from_cart', 'removed_coupon', 'updated_shipping_method', 'added_to_cart']) {
			await t.refresh(type); check(t.requests.some(r => r.options.data?.jet_cart_discovery === '1'), 'Lifecycle rediscovery: ' + type);
		}
	}
	{
		const t = setup(); t.event('btn_jet_card'); await flush();
		t.event('buy2_jetcredit');
		const sends = () => t.requests.filter(r => r.options.url.includes('action=jet_send_card'));
		check(sends().length === 1 && sends()[0].options.data.get('jet_card') === '1' && sends()[0].options.data.get('jet_vnoski') === '6', 'Submission uses selected channel/term');
		t.event('buy2_jetcredit'); check(sends().length === 1, 'In-flight lock prevents duplicate submissions');
		sends()[0].options.error(new Error('offline'));
		t.event(t.document.querySelector('[role="alertdialog"] button'));
		check(!t.$('#buy2_jetcredit').prop('disabled'), 'Unchanged uncertain attempt remains retryable');
		t.transport.defer = true;
		t.totals.remove();
		const replacement = t.node('div', 'replacement'); replacement.classList.add('cart_totals'); t.buttons(replacement);
		t.event(t.document.body, 'updated_cart_totals');
		t.mutate({ target: t.document.body, addedNodes: [replacement], removedNodes: [t.totals] });
		await t.advance();
		t.requests.at(-1).reject({ status: 0, statusText: 'timeout' }); await flush();
		check(!t.$('#btn_jet_card').prop('hidden') && t.$('#buy2_jetcredit').prop('disabled'), 'A current rendered preview does not reactivate an old signed attempt after timeout');
		t.event('buy2_jetcredit'); check(sends().length === 1, 'Preview-only fallback must not retry submission');
		t.transport.defer = false;
		await t.refresh(); check(!t.$('#buy2_jetcredit').prop('disabled'), 'Harmless refresh preserves same-source retry');
		t.event('buy2_jetcredit'); check(sends().length === 2 && sends()[1].options.data.get('jet_submission_id') === sends()[0].options.data.get('jet_submission_id'), 'Retry preserves frozen submission identity');
		sends()[1].options.error(new Error('offline')); t.event(t.document.querySelector('[role="alertdialog"] button'));
		t.transport.schemes = { ...initial(), source: 'changed-source' }; await t.refresh('applied_coupon');
		check(t.$('#buy2_jetcredit').prop('disabled'), 'Changed Cart source blocks retry with old offer');
		t.event('buy2_jetcredit'); check(sends().length === 2, 'Old offer is not sent after Cart changes');
	}
	{
		const t = setup(); t.transport.defer = true; t.event('btn_jet'); await flush(); const old = t.requests.at(-1);
		t.$('#jet_vnoski').val('12'); t.event('jet_vnoski', 'change'); await flush();
		t.requests.at(-1).resolve({ success: 'unsuccess', code: 'different_rates' }); await flush();
		old.resolve(quote(old.options.data)); await flush();
		check(t.document.querySelectorAll('#jet_cart_scheme_dialog').length === 1 && t.$('#jet_vnoska_popup').text() === '' && t.$('#buy_jetcredit').prop('disabled'), 'Late valid response cannot clear new invalid state');
	}
	for (const statusText of ['timeout', 'error']) {
		const t = setup(null); t.transport.defer = true; await t.advance();
		check(t.requests.length === 1 && t.requests[0].options.data.jet_cart_discovery === '1', 'No SSR data triggers discovery, not HMAC calculation');
		t.requests[0].reject({ status: 0, statusText }); await flush();
		t.event('buy2_jetcredit');
		check(t.$('#btn_jet').prop('hidden') && t.$('#btn_jet_card').prop('hidden') && t.requests.length === 1, 'Startup discovery failure cannot expose an unconfirmed scheme or allow submission');
	}
	{
		const t = setup(initial(), 'empty'); await flush();
		check(t.requests.length === 0, 'Empty Classic Cart does not calculate an offer');
		const totals = t.node('div', 'filled-cart'); totals.classList.add('cart_totals'); t.buttons(totals);
		const popup = t.node('div', 'jet-product-popup-container', totals); popup.style.display = 'none';
		t.mutate({ target: t.document.body, addedNodes: [totals] }); await t.advance();
		check(!t.$('#btn_jet').prop('hidden') && !t.$('#btn_jet_card').prop('hidden'), 'New Classic Cart content is initialized after empty Cart');
		const blocks = setup(initial(), 'blocks'); await blocks.advance();
		check(blocks.requests.length === 0 && blocks.observers.length === 0, 'Cart Blocks receives no Classic Cart integration');
	}
	console.log(`PASS Cart JS: ${checks} assertions; real scripts with DOM/jQuery/timer/transport doubles; browser layout remains owner E2E.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
