/* Bounded DOM/jQuery, timers and transport doubles for Cart/Classic script tests. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { rules, quote } = require('./eur-js-fixtures.cjs');
const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const scheme = (term, monthly) => ({ valid: true, percent: '0.00', calculation: { jet_vnoski: term, jet_vnoska: Number(monthly).toFixed(2), jet_priceall: '1000.00' } });
const initial = () => ({ jet: scheme(10, 100), jet_card: scheme(6, 200), source: 'source-1' });

function setup(schemes = initial(), mode = '') {
	let document, window, now = 0, timerID = 0;
	const timers = new Map(), observers = [], requests = [];
	class Element {
		constructor(tag = 'div') {
			this.tagName = tag.toLowerCase(); this.nodeType = 1; this.id = ''; this.attributes = {}; this.children = []; this.parentNode = null;
			this.events = []; this.value = ''; this.checked = false; this.disabled = false; this.hidden = false; this._text = '';
			this.style = { setProperty(name, value) { this[name] = value; } };
			const classes = new Set();
			this.classList = { add: (...names) => names.forEach(n => classes.add(n)), remove: (...names) => names.forEach(n => classes.delete(n)), contains: n => classes.has(n) };
		}
		get firstChild() { return this.children[0]; }
		get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
		get isConnected() { return this === document.body || !!(this.parentNode && this.parentNode.isConnected); }
		get textContent() { return this._text + this.children.map(n => n.textContent).join(''); }
		set textContent(value) { this._text = String(value); for (const child of [...this.children]) child.remove(); }
		get options() { return this.children.filter(n => n.tagName === 'option'); }
		get selectedOptions() { return this.options.filter(n => n.value === this.value); }
		appendChild(node) { node.remove(); this.children.push(node); node.parentNode = this; return node; }
		insertBefore(node, reference) { node.remove(); const at = this.children.indexOf(reference); this.children.splice(at < 0 ? this.children.length : at, 0, node); node.parentNode = this; return node; }
		remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; }
		setAttribute(name, value) { if (name === 'id') this.id = value; else if (name === 'class') this.classList.add(...value.split(/\s+/)); else this.attributes[name] = String(value); }
		getAttribute(name) { return name === 'id' ? this.id : this.attributes[name] ?? null; }
		removeAttribute(name) { delete this.attributes[name]; }
		contains(node) { return node === this || this.children.some(child => child.contains(node)); }
		matches(selector) {
			return selector.split(',').some(part => {
				const tokens = part.trim().split(/\s+/); const last = tokens.pop();
				const simple = (node, token) => {
					const tag = token.match(/^[a-z][a-z0-9-]*/i), id = token.match(/#([\w-]+)/), cls = token.match(/\.([\w-]+)/), attr = token.match(/\[([\w-]+)(\^?=)?"?([^"\]]*)"?\]/);
					return (!tag || node.tagName === tag[0]) && (!id || node.id === id[1]) && (!cls || node.classList.contains(cls[1])) && (!token.includes(':checked') || node.checked)
						&& (!attr || (attr[2] === '^=' ? String(node.getAttribute(attr[1]) || '').startsWith(attr[3]) : attr[2] ? node.getAttribute(attr[1]) === attr[3] : node.getAttribute(attr[1]) !== null));
				};
				if (!simple(this, last)) return false;
				let parent = this.parentNode;
				while (tokens.length) { const token = tokens.pop(); while (parent && !simple(parent, token)) parent = parent.parentNode; if (!parent) return false; parent = parent.parentNode; }
				return true;
			});
		}
		closest(selector) { for (let node = this; node; node = node.parentElement) if (node.matches(selector)) return node; return null; }
		querySelectorAll(selector) { return this.children.flatMap(n => [...(n.matches(selector) ? [n] : []), ...n.querySelectorAll(selector)]); }
		querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
		addEventListener(type, handler) { this.events.push({ type, handler }); }
		removeEventListener(type, handler) { this.events = this.events.filter(e => e.type !== type || e.handler !== handler); }
		focus() { if (document.activeElement === this) return; document.activeElement = this; fire(this, 'focusin'); }
	}
	document = { nodeType: 9, events: [], body: new Element('body'), createElement: tag => new Element(tag), addEventListener: Element.prototype.addEventListener };
	document.querySelectorAll = selector => document.body.querySelectorAll(selector);
	document.querySelector = selector => document.body.querySelector(selector);
	document.getElementById = id => document.querySelector('#' + id);
	document.activeElement = document.body;
	window = { events: [], addEventListener: Element.prototype.addEventListener, removeEventListener: Element.prototype.removeEventListener, crypto: webcrypto, console: { error() {} }, location: { origin: 'https://synthetic.example.test' } };
	function fire(target, type, extra = {}) {
		const event = Object.assign({ target, type, cancelable: true, prevented: false, stopped: false,
			preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; } }, extra);
		const invoke = node => {
			for (const entry of [...node.events]) {
				if (event.stopped) break;
				if (entry.type !== type) continue;
				if (!entry.selector || target.matches(entry.selector)) entry.handler.call(target, event);
			}
		};
		invoke(window);
		for (let node = target; node && !event.stopped; node = node.parentNode) invoke(node);
		if (!event.stopped) invoke(document);
		return event;
	}
	class Query extends Array {
		ready(fn) { fn($); return this; }
		each(fn) { this.forEach((n, i) => fn.call(n, i, n)); return this; }
		css(name, value) { if (typeof name === 'string' && value === undefined) return this[0]?.style[name] || 'block'; return this.each(function () { Object.assign(this.style, typeof name === 'object' ? name : { [name]: value }); }); }
		prop(name, value) { if (value === undefined) return this[0]?.[name]; return this.each(function () {
			if (name === 'checked' && value && this.getAttribute('type') === 'radio') for (const radio of document.querySelectorAll('input[name="' + this.getAttribute('name') + '"]')) radio.checked = false;
			this[name] = value;
		}); }
		attr(name, value) { if (typeof name === 'string' && value === undefined) return this[0]?.getAttribute(name); return this.each(function () { for (const [k, v] of Object.entries(typeof name === 'object' ? name : { [name]: value })) this.setAttribute(k, v); }); }
		removeAttr(name) { return this.each(function () { this.removeAttribute(name); }); }
		val(value) { if (value === undefined) return this[0]?.tagName === 'select' && this[0].selectedOptions[0]?.disabled ? null : this[0]?.value; return this.each(function () { this.value = String(value); }); }
		text(value) { if (value === undefined) return this.map(n => n.textContent).join(''); return this.each(function () { this.textContent = value; }); }
		toggle(show) { return this.css('display', show ? 'block' : 'none'); }
		show() { return this.toggle(true); } hide() { return this.toggle(false); }
		addClass(name) { return this.each(function () { this.classList.add(name); }); }
		removeClass(name) { return this.each(function () { this.classList.remove(name); }); }
		toggleClass(name, on) { return on ? this.addClass(name) : this.removeClass(name); }
		hasClass(name) { return !!this[0]?.classList.contains(name); }
		is(selector) { assert.equal(selector, ':checked'); return !!this[0]?.checked; }
		remove() { return this.each(function () { this.remove(); }); }
		append(child) { const nodes = child instanceof Query ? child : [child]; return this.each(function () { for (const node of nodes) this.appendChild(node); }); }
		appendTo(target) { $(target).append(this); return this; }
		prependTo(target) { $(target).each((i, node) => this.forEach(child => node.insertBefore(child, node.firstChild))); return this; }
		insertBefore(target) { const reference = $(target)[0]; if (reference) for (const child of this) reference.parentNode.insertBefore(child, reference); return this; }
		find(selector) { return $(this.flatMap(n => n.querySelectorAll(selector))); } first() { return $(this[0] || []); }
		on(names, selector, handler) { if (typeof selector === 'function') { handler = selector; selector = null; } return this.each(function () { for (const name of names.split(' ')) { const [type, namespace] = name.split('.'); this.events.push({ type, namespace, selector, handler }); } }); }
		off(name) { const [type, namespace] = name.split('.'); return this.each(function () { this.events = this.events.filter(e => (type && e.type !== type) || (namespace && e.namespace !== namespace)); }); }
		trigger(type, extra) { return this.each(function () { fire(this, type, extra); }); }
		triggerHandler(type) { let result; for (const event of [...(this[0]?.events || [])]) if (event.type === type && !event.selector) { const value = event.handler.call(this[0], { target: this[0], type }); if (value !== undefined) result = value; } return result; }
	}
	function $(target, props) {
		let nodes;
		if (typeof target === 'string' && target.startsWith('<')) {
			const node = new Element(target.match(/^<([\w-]+)/)[1]);
			for (const [name, value] of Object.entries(props || {})) { if (value === undefined) continue; if (name === 'text') node.textContent = value; else if (name === 'css') Object.assign(node.style, value); else if (name === 'class') node.classList.add(...value.split(' ')); else node.setAttribute(name, value); }
			nodes = [node];
		} else if (target === 'body') nodes = [document.body];
		else if (typeof target === 'string') nodes = document.querySelectorAll(target);
		else nodes = Array.isArray(target) ? target : target ? [target] : [];
		const result = new Query(); result.push(...nodes); return result;
	}
	const config = { ajax_url: '/offline', nonce: 'valid', rules, available: true };
	const transport = { schemes, defer: false, error: null };
	$.ajax = options => {
		if (options.data?.action === 'jet_get_nonce') return Promise.resolve({ success: true, data: { nonce: 'valid' } });
		const request = { options }; requests.push(request);
		if (options.url.includes('action=jet_send_card')) return Promise.resolve();
		return new Promise((resolve, reject) => {
			Object.assign(request, { resolve, reject });
			if (!transport.defer) {
				if (transport.error) resolve({ success: 'unsuccess', code: transport.error });
				else resolve(options.data.jet_cart_discovery ? { success: 'success', jet_schemes: transport.schemes } : quote(options.data));
			}
		});
	};
	const node = (tag, id, parent = document.body) => { const el = new Element(tag); el.id = id; parent.appendChild(el); return el; };
	const totals = node('div', 'totals'); totals.classList.add('cart_totals');
	function buttons(parent, data = schemes) {
		const box = node('div', 'jet-product-button-container', parent);
		if (data) box.setAttribute('data-jet-cart-schemes', JSON.stringify(data));
		for (const [name, suffix] of [['jet', ''], ['jet_card', '_card']]) {
			const button = node('button', 'btn_jet' + suffix, box); button.setAttribute('data-jet-cart-channel', name);
			node('span', 'jet_vnoski_text' + suffix, button); node('span', 'jet_vnoska' + suffix, button);
		}
		return box;
	}
	buttons(totals);
	const popup = node('div', 'jet-product-popup-container', totals); popup.style.display = 'none';
	const content = node('div', 'content', popup); content.classList.add('modalpayment-content_jet');
	node('div', 'jet_step_1', content); node('div', 'jet_step_2', content);
	for (const name of ['parva', 'name', 'lastname', 'egn', 'email', 'phone', 'lname']) node('input', 'jet_' + name, content);
	$('#jet_parva').val('0'); $('#jet_name, #jet_lastname').val('Synthetic'); $('#jet_egn').val('9001010000'); $('#jet_email').val('synthetic@example.test'); $('#jet_phone').val('0888123456');
	const select = node('select', 'jet_vnoski', content);
	for (const value of [3, 6, 9, 10, 12, 15, 18, 24, 30, 36]) { const option = node('option', '', select); option.value = String(value); }
	select.value = '12';
	for (const id of ['uslovia', 'uslovia1', 'uslovia2']) node('input', id, content).checked = true;
	for (const id of ['buy_jetcredit', 'buy2_jetcredit', 'back_jetcredit', 'back2_jetcredit', 'close_jetcredit', 'btn_preizcisli']) node('button', id, content);
	for (const name of ['priceall', 'total_credit_price', 'gpr', 'glp', 'obshto', 'vnoska_popup']) node('span', 'jet_' + name, content);
	const form = node('form', 'native-cart'); form.classList.add('woocommerce-cart-form');
	const quantity = node('input', 'quantity', form); quantity.classList.add('qty');
	const notices = node('div', 'notices'); notices.classList.add('woocommerce-notices-wrapper');
	if (mode) {
		totals.remove(); form.remove();
		if (mode === 'blocks') node('div', 'blocks').classList.add('wp-block-woocommerce-cart');
	}
	const context = vm.createContext({ window, document, jQuery: $, jet_cart_js: config, jet_checkout_js: config, Node: Element, FormData,
		MutationObserver: class { constructor(callback) { observers.push(callback); } observe() {} },
		setTimeout(fn, delay) { const id = ++timerID; timers.set(id, { at: now + delay, fn }); return id; }, clearTimeout: id => timers.delete(id) });
	vm.runInContext(source('js/jetcredit_offers.js'), context);
	const cartSource = source('js/jetcredit_cart.js'); vm.runInContext(cartSource, context);
	const advance = async (ms = 300) => { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(); } await flush(); };
	const event = (id, type = 'click', extra) => fire(typeof id === 'string' ? document.getElementById(id) : id, type, extra);
	const refresh = async (type = 'updated_cart_totals') => { fire(document.body, type); await advance(); };
	return { $, document, window, transport, requests, event, advance, refresh, totals, popup, buttons, node, observers,
		load: name => vm.runInContext(source(name), context), config,
		repeat: () => vm.runInContext(cartSource, context), mutate: record => observers.forEach(fn => fn([{ addedNodes: [], removedNodes: [], ...record }])) };
}

module.exports = { setup, initial, scheme, flush };
