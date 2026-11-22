/* Bounded hooks/store/DOM doubles, not React or a browser. Production component and Client run unchanged. */
const assert = require('node:assert/strict');
const { setup, initial, flush } = require('./frontend-fixture.cjs');
function blocks({ defer = false, terms = { jetpayment: '6', jetpaymentcard: '3' } } = {}) {
	const t = setup(initial(), 'blocks');
	const definitions = {}, mounts = new Map(), handlers = {};
	let active = 'jetpayment', cart = { totals: { total_price: '100000', currency_minor_unit: 2, currency_code: 'EUR' }, items: [{ id: 42, quantity: 1 }], coupons: [], paymentMethods: ['jetpayment', 'jetpaymentcard', 'other'] };
	let current, rendering = false;
	const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
	const schedule = () => queueMicrotask(render);
	const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
	const hooks = {
		createElement: h, Fragment: Symbol('Fragment'),
		useState(value) {
			const owner = current, index = owner.cursor++;
			if (!(index in owner.slots)) owner.slots[index] = { value: typeof value === 'function' ? value() : value };
			return [owner.slots[index].value, next => {
				if (!owner.mounted) return;
				const previous = owner.slots[index].value, value = typeof next === 'function' ? next(previous) : next;
				if (!Object.is(previous, value)) { owner.slots[index].value = value; owner.dirty = true; schedule(); }
			}];
		},
		useRef(value) { const index = current.cursor++; if (!(index in current.slots)) current.slots[index] = { current: value }; return current.slots[index]; },
		useEffect(callback, dependencies) {
			const index = current.cursor++, previous = current.slots[index];
			if (!previous || !same(previous.dependencies, dependencies)) {
				current.slots[index] = { dependencies, cleanup: previous?.cleanup };
				current.effects.push({ index, callback });
			}
		}
	};
	function dom(tree, parent) {
		if (tree === null || tree === undefined || typeof tree === 'boolean') return;
		if (typeof tree !== 'object') { const text = t.node('span', '', parent); text.textContent = tree; return; }
		if (tree.type === hooks.Fragment) { for (const child of tree.children) dom(child, parent); return; }
		assert.equal(typeof tree.type, 'string');
		const node = t.node(tree.type, tree.props.id || '', parent);
		for (const [key, value] of Object.entries(tree.props)) {
			if (key === 'className') node.classList.add(...value.split(' '));
			else if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(), value);
			else if (['value', 'checked', 'disabled', 'hidden'].includes(key)) node[key] = value;
			else if (key !== 'key') node.setAttribute(key, value);
		}
		for (const child of tree.children) dom(child, node);
	}
	function render() {
		if (rendering) return;
		rendering = true;
		try {
			let loops = 0;
			while ([...mounts.values()].some(m => m.dirty)) {
				assert(++loops < 100, 'Hook renders did not settle');
				for (const mount of mounts.values()) {
					if (!mount.dirty) continue;
					mount.dirty = false; mount.cursor = 0; mount.effects = []; current = mount;
					const tree = mount.component(mount.props); current = null;
					for (const child of [...mount.root.children]) child.remove();
					dom(tree, mount.root);
					for (const { index, callback } of mount.effects) {
						const slot = mount.slots[index]; if (slot.cleanup) slot.cleanup(); slot.cleanup = callback();
					}
				}
			}
		} finally { rendering = false; }
	}
	t.window.wp = { element: hooks, htmlEntities: { decodeEntities: value => value }, data: { useSelect: callback => callback(store => store === 'cart' ? { getCartData: () => cart } : { getActivePaymentMethod: () => active }) } };
	t.window.wc = { wcBlocksData: { cartStore: 'cart', paymentStore: 'payment' }, wcSettings: { getSetting: key => ({ title: 'Synthetic', description: '', jet_vnoski: terms[key.replace(/_data$/, '')], config: t.config }) },
		wcBlocksRegistry: { registerPaymentMethod: definition => { definitions[definition.name] = definition; } } };
	t.load('js/jetcredit_blocks.js'); t.load('checkout.js'); t.load('checkout_card.js');
	function mount(name = active) {
		assert(!mounts.has(name), 'Duplicate component mount');
		const root = t.node('section', 'root-' + name);
		const props = { eventRegistration: { onPaymentSetup: callback => { handlers[name] = callback; return () => { delete handlers[name]; }; } }, emitResponse: { responseTypes: { ERROR: 'error', SUCCESS: 'success' }, noticeContexts: { PAYMENTS: 'payments' } } };
		mounts.set(name, { root, props, component: definitions[name].content.type, slots: [], dirty: true, mounted: true }); render();
	}
	function unmount(name) {
		const m = mounts.get(name); m.mounted = false;
		for (const slot of m.slots) if (slot.cleanup) slot.cleanup();
		m.root.remove(); mounts.delete(name);
	}
	const update = (next = {}) => { cart = { ...cart, ...next }; for (const m of mounts.values()) m.dirty = true; render(); };
	const select = name => { active = name; update(); };
	const change = (id, value) => { const node = t.document.getElementById(id); node.focus(); node.value = value; t.event(node, 'change'); render(); };
	const click = node => { t.event(node); render(); };
	const fill = (name = active) => {
		const prefix = name === 'jetpaymentcard' ? 'jet_card_' : 'jet_'; change(prefix + 'egn', '9001010000');
		for (const box of t.document.getElementById(prefix + 'egn').closest('.jet_panel').querySelectorAll('input[type="checkbox"]')) { box.checked = true; t.event(box, 'change'); render(); }
	};
	t.transport.defer = defer;
	return Object.assign(t, { definitions, handlers, mount, unmount, render, update, select, change, click, fill, getCart: () => cart,
		payment: name => handlers[name || active]?.(), recalculate: (name = active) => click(t.document.getElementById(name === 'jetpaymentcard' ? 'jet_card_parva' : 'jet_parva').parentNode.querySelector('button')) });
}
module.exports = { blocks, flush };
