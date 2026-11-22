jQuery(document).ready(function ($) {
	'use strict';
	let form = $('form.checkout');
	if (!form.length || window.jetClassicOffersInitialized) return;
	window.jetClassicOffersInitialized = true;
	const api = window.JetCreditOffers;
	const config = jet_checkout_js;
	const states = new Map();
	let revision = 0;
	let updating = false;
	let dialog = null;
	const selected = () => $('input[name="payment_method"]:checked').val();
	const financing = name => name === 'jetpayment' || name === 'jetpaymentcard';
	const panel = s => document.getElementById(s.name === 'jetpaymentcard' ? 'jet_panel_card' : 'jet_panel');
	const present = s => !!(panel(s) && document.getElementById(s.prefix + 'parva') && document.getElementById(s.prefix + 'vnoski'));
	const closeDialog = () => { if (dialog) dialog.close(false); };
	const state = name => {
		if (!states.has(name)) states.set(name, { name, prefix: name === 'jetpaymentcard' ? 'jet_card_' : 'jet_', client: new api.Client(config), attempt: null, choice: null, generation: 0, lastInvalid: null });
		return states.get(name);
	};
	const remember = s => {
		if (present(s)) s.choice = { initial: api.money($('#' + s.prefix + 'parva').val() || '0'), term: document.getElementById(s.prefix + 'vnoski').value };
	};
	const restore = s => {
		if (!present(s)) return;
		if (!s.choice) s.choice = { initial: '0.00', term: panel(s).getAttribute('data-jet-initial-term') || '' };
		$('#' + s.prefix + 'parva').val(s.choice.initial);
		const select = document.getElementById(s.prefix + 'vnoski');
		select.value = s.choice.term;
		if (select.selectedOptions[0]) select.selectedOptions[0].disabled = false;
	};
	const inputs = s => ({ jet_context: 'checkout_classic', jet_card: s.name === 'jetpaymentcard' ? '1' : '0',
		jet_parva: api.money($('#' + s.prefix + 'parva').val() || '0'), jet_vnoski: document.getElementById(s.prefix + 'vnoski')?.value || '', jet_client_revision: String(revision) });
	const conditionKey = s => JSON.stringify([s.name, panel(s)?.getAttribute('data-jet-checkout-source'), inputs(s).jet_parva, inputs(s).jet_vnoski]);
	const status = (s, text) => {
		let node = $('#' + s.prefix + 'offer_status');
		if (!node.length && present(s)) node = $('<div>', { id: s.prefix + 'offer_status', role: 'status' }).insertBefore('#' + s.prefix + 'parva');
		node.text(text);
	};
	const restriction = (s, visible) => $(s.name === 'jetpaymentcard' ? '#jet_panel_card_error' : '#jet_panel_error').prop('hidden', !visible).toggle(visible);
	const invalidate = s => {
		++s.generation; s.pending = false; s.client.invalidate();
		$('#' + s.prefix + 'offer').val('');
		for (const name of ['priceall', 'total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto']) {
			$('#' + s.prefix + name).text(''); $('#' + s.prefix + name + '_input').val('');
		}
		if (panel(s)) panel(s).setAttribute('aria-busy', 'false');
	};
	const populate = data => { for (const [name, value] of Object.entries(data)) form.find('[name="' + name + '"]').val(value); };
	const terms = (s, amount) => {
		const select = document.getElementById(s.prefix + 'vnoski');
		if (!select) return;
		const choice = select.value;
		api.terms(select, amount, config.rules);
		if (choice) { select.value = choice; if (select.selectedOptions[0]) select.selectedOptions[0].disabled = false; }
	};
	const calculate = async s => {
		closeDialog(); invalidate(s);
		if (updating || selected() !== s.name || !present(s)) return;
		remember(s);
		const node = panel(s), generation = s.generation, request = inputs(s), key = conditionKey(s);
		const current = () => generation === s.generation && !updating && selected() === s.name && panel(s) === node;
		restriction(s, false);
		if (!request.jet_vnoski) { status(s, api.message('invalid_financing_term', config.rules)); return; }
		status(s, 'Преизчисляване…'); s.pending = true; node.setAttribute('aria-busy', 'true');
		try {
			const result = await s.client.calculate(request);
			if (!result || !current()) return;
			terms(s, Number(result.jet_priceall));
			if (!result.jet_eligible) { restriction(s, true); status(s, api.message('installment_below_minimum', config.rules)); return; }
			if (!s.client.current(inputs(s))) { status(s, api.message('missing_offer', config.rules)); return; }
			for (const name of ['priceall', 'total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto']) $('#' + s.prefix + name).text(result['jet_' + name]);
			populate(api.fields(result, true, s.name === 'jetpaymentcard'));
			s.lastInvalid = null; status(s, '');
		} catch (error) {
			if (!current()) return;
			if (error.result) terms(s, Number(error.result.jet_priceall));
			if (['different_rates', 'excluded'].includes(error.message)) {
				status(s, '');
				if (s.lastInvalid !== key) {
					s.lastInvalid = key;
					const focusID = node.contains(document.activeElement) ? document.activeElement.id : s.prefix + 'vnoski';
					dialog = api.informationDialog({ id: 'jet_checkout_scheme_dialog',
						returnFocus: () => document.getElementById(focusID) || document.getElementById(s.prefix + 'vnoski'), onClose: () => { dialog = null; } });
				}
			} else { restriction(s, true); status(s, api.message(error, config.rules)); }
		} finally {
			if (current()) { s.pending = false; node.setAttribute('aria-busy', 'false'); }
		}
	};
	const refresh = () => {
		form = $('form.checkout'); bindForm(); closeDialog();
		for (const s of states.values()) { invalidate(s); if (s.choice) restore(s); }
		if (updating) return;
		const name = selected();
		if (financing(name)) { const s = state(name); restore(s); calculate(s); }
	};
	const edit = () => {
		const name = selected(); if (!financing(name)) return;
		const s = state(name);
		if (s.client.current(inputs(s))) return;
		remember(s); s.attempt = null; calculate(s);
	};
	const placeOrder = () => {
		const name = selected(); if (!financing(name)) return true;
		const s = state(name);
		if (updating || !present(s) || s.pending || dialog) return false;
		if (!s.client.current(inputs(s))) { status(s, api.message('missing_offer', config.rules)); calculate(s); return false; }
		const fields = api.fields(s.client.data, true, name === 'jetpaymentcard');
		const facts = JSON.stringify(Object.entries(fields).filter(([key]) => !key.endsWith('offer')));
		const key = conditionKey(s);
		if (s.attempt && s.attempt.key === key && s.attempt.facts === facts && s.attempt.expires * 1000 > Date.now()) populate(s.attempt.fields);
		else { populate(fields); s.attempt = { key, facts, fields, expires: s.client.data.jet_expires }; }
		return true;
	};
	const bindForm = () => {
		form.off('.jetClassic');
		form.on('input.jetClassic change.jetClassic', '#jet_parva, #jet_card_parva, #jet_vnoski, #jet_card_vnoski', edit);
		form.on('click.jetClassic', '#btn_preizcisli, #jet_card_btn_preizcisli', () => { const name = selected(); if (financing(name)) { const s = state(name); s.attempt = null; calculate(s); } });
		form.on('change.jetClassic', 'input[name="payment_method"]', () => { ++revision; refresh(); });
		form.on('checkout_place_order.jetClassic', placeOrder);
	};
	$(document.body).on('update_checkout.jetClassic', () => {
		updating = true; ++revision; closeDialog();
		for (const s of states.values()) { if (s.choice) remember(s); invalidate(s); }
	});
	$(document.body).on('updated_checkout.jetClassic', () => { updating = false; ++revision; refresh(); });
	$(document.body).on('checkout_error.jetClassic', () => {
		const errors = $('.woocommerce-error').text();
		if (errors.includes('не беше подадена') || errors.includes('Условията за финансиране са невалидни')) {
			const s = states.get(selected()); if (s) { s.attempt = null; calculate(s); }
		}
	});
	refresh();
});
