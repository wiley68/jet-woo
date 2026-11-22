(function (window) {
	'use strict';
	if (window.JetCreditBlocks) return;
	const { createElement: h, useState, useEffect, useRef } = window.wp.element;
	const { useSelect } = window.wp.data;
	const api = window.JetCreditOffers;
	const registered = new Set();
	function register(name) {
		if (registered.has(name)) return;
		registered.add(name);
		const settings = window.wc.wcSettings.getSetting(name + '_data', {});
		const config = settings.config;
		const card = name === 'jetpaymentcard';
		const prefix = card ? 'jet_card_' : 'jet_';
		const label = window.wp.htmlEntities.decodeEntities(settings.title || 'ПБ Лични Финанси');
		// Keep only financial choices across Blocks remounts; offers and customer data stay in the mount.
		const choice = { initial: '0', term: String(settings.jet_vnoski || ''), explicit: false, lastInvalid: null };
		const Content = ({ eventRegistration, emitResponse }) => {
			const state = useSelect((select) => {
				const stores = window.wc.wcBlocksData;
				return { cart: select(stores.cartStore || stores.CART_STORE_KEY).getCartData(), active: select(stores.paymentStore || stores.PAYMENT_STORE_KEY).getActivePaymentMethod() };
			}, []);
			const cart = state.cart || {};
			const totals = cart.totals || {};
			const contextKey = JSON.stringify([totals, cart.items, cart.coupons, cart.shippingRates, cart.fees, cart.shippingAddress, cart.billingAddress, cart.paymentMethods]);
			const [initial, setInitial] = useState(choice.initial);
			const [term, setTerm] = useState(choice.term);
			const [explicit, setExplicit] = useState(choice.explicit);
			const [egn, setEgn] = useState('');
			const [consent, setConsent] = useState(false);
			const [privacy, setPrivacy] = useState(false);
			const [result, setResult] = useState(null);
			const [message, setMessage] = useState('');
			const [refresh, setRefresh] = useState(0);
			const client = useRef(null);
			const attempt = useRef(null);
			const dialog = useRef(null);
			const focusID = useRef(prefix + 'vnoski');
			const context = useRef({ key: null, revision: 0 });
			const live = useRef(null);
			if (!client.current) client.current = new api.Client(config);
			if (context.current.key !== contextKey) context.current = { key: contextKey, revision: context.current.revision + 1 };
			const currency = totals.currency_code;
			const available = !Array.isArray(cart.paymentMethods) || cart.paymentMethods.includes(name);
			const expected = Number(totals.total_price) / Math.pow(10, Number(totals.currency_minor_unit));
			const inputs = { jet_context: 'checkout_blocks', jet_card: card ? '1' : '0', jet_parva: api.money(initial || '0'), jet_vnoski: explicit ? term : String(settings.jet_vnoski || ''),
				jet_expected_amount: Number.isFinite(expected) ? expected.toFixed(2) : 'unverified', jet_client_revision: String(context.current.revision) };
			if (!explicit) inputs.jet_blocks_initial = '1';
			const inputsKey = JSON.stringify(inputs);
			live.current = { inputsKey, active: state.active, available, refresh };
			const closeDialog = () => { if (dialog.current) dialog.current.close(false); };
			useEffect(() => {
				client.current.invalidate(); setResult(null); closeDialog();
				if (state.active !== name || !available) return;
				if (currency !== 'EUR') { setMessage(api.message('non_eur_currency', config.rules)); return; }
				let active = true;
				const current = () => active && live.current.inputsKey === inputsKey && live.current.active === name && live.current.available && live.current.refresh === refresh;
				const invalidKey = JSON.stringify([contextKey, inputs.jet_parva, explicit ? term : 'initial']);
				if (explicit && !term) { setMessage(api.message('invalid_financing_term', config.rules)); return; }
				setMessage('Преизчисляване…');
				client.current.calculate(inputs).then((data) => {
					if (!current() || !data) return;
					if (!client.current.current(inputs)) { setMessage(api.message('missing_offer', config.rules)); return; }
					setResult(data);
					if (!explicit) { choice.term = String(data.jet_vnoski); setTerm(choice.term); }
					choice.lastInvalid = null; setMessage('');
				}).catch((error) => {
					if (!current()) return;
					if (['different_rates', 'excluded'].includes(error.message)) {
						setMessage('');
						if (choice.lastInvalid !== invalidKey) {
							choice.lastInvalid = invalidKey;
							dialog.current = api.informationDialog({ id: 'jet_blocks_scheme_dialog',
								returnFocus: () => document.getElementById(focusID.current) || document.getElementById(prefix + 'vnoski'), onClose: () => { dialog.current = null; } });
						}
					} else setMessage(api.message(error, config.rules));
				});
				return () => { active = false; client.current.invalidate(); closeDialog(); };
			}, [inputsKey, state.active, available, currency, refresh]);
			useEffect(() => {
				const unsubscribe = eventRegistration.onPaymentSetup(() => {
					if (state.active !== name || live.current.active !== name) return;
					const fail = (text) => ({ type: emitResponse.responseTypes.ERROR, message: text, messageContext: emitResponse.noticeContexts.PAYMENTS });
					if (currency !== 'EUR') return fail(api.message('non_eur_currency', config.rules));
					if (!consent || !privacy || !/^[0-9]{10}$/.test(egn)) return fail('Попълнете ЕГН и потвърдете двете условия за кандидатстване.');
					if (!live.current.available || live.current.inputsKey !== inputsKey || live.current.refresh !== refresh || dialog.current || !client.current.current(inputs)) return fail(api.message('missing_offer', config.rules));
					let data = api.fields(client.current.data, true, card);
					const facts = JSON.stringify(Object.entries(data).filter(([key]) => !key.endsWith('offer')));
					if (attempt.current && attempt.current.context === contextKey && attempt.current.facts === facts && attempt.current.expires * 1000 > Date.now()) data = attempt.current.data;
					else attempt.current = { context: contextKey, facts, data, expires: client.current.data.jet_expires };
					return { type: emitResponse.responseTypes.SUCCESS, meta: { paymentMethodData: Object.assign({}, data, {
						[prefix + 'egn']: egn, [prefix + 'uslovia']: '1', [prefix + 'uslovia1']: '1'
					}) } };
				});
				return unsubscribe;
			}, [inputsKey, state.active, available, currency, refresh, consent, privacy, egn, eventRegistration, emitResponse]);
			const change = (field, setter) => (event) => {
				const value = event.target.value;
				focusID.current = event.target.id;
				if (field === 'initial' && api.money(value || '0') === api.money(initial || '0')) { choice.initial = value; setter(value); return; }
				client.current.invalidate(); attempt.current = null; closeDialog(); setResult(null);
				choice[field] = value; choice.explicit = true; setExplicit(true); setter(value);
			};
			const shownResult = state.active === name && available && client.current.current(inputs) ? result : null;
			const allowed = shownResult ? shownResult.jet_allowed_terms : null;
			const row = (title, value, extraClass = '') => h('div', { className: 'jet_row' + (extraClass ? ' ' + extraClass : ''), key: title }, h('div', { className: 'jet_column_left' }, title), h('div', { className: 'jet_column_right' }, value));
			const financialRow = (field, title) => row(title, h('div', { className: 'jet_input_text jet_disable' },
				h('div', {}, h('output', { id: prefix + field, 'aria-label': title }, shownResult ? shownResult['jet_' + field] : '')), h('div', {})));
			const termOptions = [3, 6, 9, 10, 12, 15, 18, 24, 30, 36].map((months) => {
				const permitted = allowed ? allowed.includes(months) : (!([15, 18, 24].includes(months) && expected < Number(config.rules.extended_term_threshold)) && !([30, 36].includes(months) && expected < Number(config.rules.long_term_threshold)));
				return h('option', { key: months, value: String(months), disabled: !permitted && String(months) !== term }, months + ' месеца');
			});
			return h('div', { className: 'jet_panel jet_blocks_panel' },
				h('p', {}, window.wp.htmlEntities.decodeEntities(settings.description || '')),
				row('Първоначална вноска (евро)', h(window.wp.element.Fragment, {},
					h('input', { id: prefix + 'parva', type: 'number', min: '0', step: '0.01', value: initial, onChange: change('initial', setInitial), className: 'jet_input_text_active' }),
					h('button', { type: 'button', className: 'jet_button_preizcisli', onClick: () => { client.current.invalidate(); attempt.current = null; setResult(null); setRefresh((value) => value + 1); } }, 'Преизчисли')), 'jet_row_parva'),
				financialRow('priceall', 'Цена на стоките (евро)'),
				row('Брой погасителни вноски', h('select', { id: prefix + 'vnoski', value: term, onChange: change('term', setTerm), className: 'jet_input_text' }, h('option', { value: '' }, 'Изберете срок'), ...termOptions)),
				...['total_credit_price', 'vnoska', 'gpr', 'glp', 'obshto'].map((field, index) => financialRow(field, ['Общо кредит (евро)', 'Месечна вноска (евро)', 'Фикс ГПР (%)', 'ГЛП (%)', 'Общо плащания (евро)'][index])),
				row('ЕГН *', h('input', { id: prefix + 'egn', type: 'text', inputMode: 'numeric', maxLength: 10, value: egn, onChange: (event) => setEgn(event.target.value.replace(/[^0-9]/g, '')), className: 'jet_input_text_active' })),
				h('label', {}, h('input', { type: 'checkbox', checked: consent, onChange: (event) => setConsent(event.target.checked) }), h('a', { href: 'https://www.postbank.bg/common-conditions-PFBG', target: '_blank', rel: 'noopener noreferrer' }, 'Запознах се с условията за кандидатстване на ПБ Лични Финанси')),
				h('label', {}, h('input', { type: 'checkbox', checked: privacy, onChange: (event) => setPrivacy(event.target.checked) }), h('a', { href: 'https://www.postbank.bg/Personal-Data-PFBG-retailers', target: '_blank', rel: 'noopener noreferrer' }, 'Запознах се с информацията за обработка на личните данни')),
				h('div', { role: 'status' }, message)
			);
		};
		window.wc.wcBlocksRegistry.registerPaymentMethod({ name, label, ariaLabel: label,
			content: h(Content), edit: h('span', {}, label),
			canMakePayment: ({ cartTotals, paymentMethods }) => {
				if (!config || !config.rules || config.available === false || !cartTotals || cartTotals.currency_code !== 'EUR') return false;
				if (Array.isArray(paymentMethods) && !paymentMethods.includes(name)) return false;
				const amount = Number(cartTotals.total_price) / Math.pow(10, Number(cartTotals.currency_minor_unit));
				return Number.isFinite(amount) && amount >= Number(config.rules.min_principal);
			},
			supports: { features: settings.supports || ['products'] }
		});
	}
	window.JetCreditBlocks = { register };
})(window);
