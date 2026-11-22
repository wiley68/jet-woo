(function () {
	const settings = window.wc.wcSettings.getSetting('jet-cart-blocks_data', {});
	const { metadata, config, buttons } = settings;
	if (!metadata || window.jetCartBlocksRegistered) return;
	window.jetCartBlocksRegistered = true;

	const { createElement, useLayoutEffect, useRef, useState } = window.wp.element;
	const { select, subscribe, dispatch } = window.wp.data;
	const { cartStore } = window.wc.wcBlocksData;

	function isUpdatingCart(store) {
		return store.hasPendingItemsOperations() || store.isApplyingCoupon() || store.isRemovingCoupon()
			|| store.isCustomerDataUpdating() || store.isAddressFieldsForShippingRatesUpdating()
			|| store.isShippingRateBeingSelected();
	}

	function currentSource(store = select(cartStore)) {
		const cart = store.getCartData();
		if (!store.hasFinishedResolution('getCartData') || store.isResolving('getCartData') || store.hasResolutionFailed('getCartData')
			|| store.isCartDataStale() || store.getCartErrors().length || cart?.errors?.length
			|| isUpdatingCart(store)) return null;
		const source = cart?.extensions?.jetcredit?.source;
		return cart?.items?.length && cart.totals?.currency_code === 'EUR'
			&& typeof source === 'string' && /^[a-f0-9]{64}$/.test(source) ? source : null;
	}

	function watchCart(ui, discovery) {
		let active = true;
		let lastSource = null;
		let lastReadySource = null;
		let refreshing = false;
		let rechecked = false;

		function resync() {
			ui.setPending();
			discovery.invalidate();
			if (rechecked) return;
			rechecked = refreshing = true;
			lastSource = null;
			dispatch(cartStore).invalidateResolution('getCartData', []);
		}

		function sync() {
			const store = select(cartStore);
			if (isUpdatingCart(store)) rechecked = refreshing = false;
			const source = currentSource(store);
			if (source === lastSource) return;
			lastSource = source;
			ui.setPending();
			discovery.invalidate();
			if (!source) return;
			// A Store reload may return a different fingerprint. It still belongs to
			// the same recheck and must not start another automatic reload.
			if (!refreshing && source !== lastReadySource) rechecked = false;
			lastReadySource = source;
			refreshing = false;

			const revision = ui.revision;
			const isCurrent = () => active && ui.revision === revision && currentSource() === source;
			discovery.calculate({
				jet_context: 'cart', jet_cart_discovery: '1', jet_client_revision: String(revision)
			}).then(result => {
				if (!result || !isCurrent()) return;
				if (result.jet_schemes?.source === source) ui.setSchemes(result.jet_schemes, true);
				else resync();
			}).catch(error => {
				if (isCurrent()) ui.showDiscoveryError(error);
			});
		}

		// Read after WooCommerce's related synchronous reducer actions have settled.
		let queued = false;
		const scheduleSync = () => {
			if (queued) return;
			queued = true;
			Promise.resolve().then(() => {
				queued = false;
				if (active) sync();
			});
		};
		const unsubscribe = subscribe(scheduleSync, cartStore);
		scheduleSync();
		return {
			resync,
			dispose() {
				active = false;
				unsubscribe();
				discovery.invalidate();
			}
		};
	}

	function CartFinancing() {
		const host = useRef(null);
		const watcher = useRef(null);
		const [ui, setUi] = useState(null);

		useLayoutEffect(() => {
			if (!config?.available || document.querySelector('.woocommerce-cart-form, .cart_totals')) return;
			const popup = document.querySelector('#jet-product-popup-container[data-jet-cart-blocks]');
			if (!popup) return;
			if (popup.parentNode !== document.body) document.body.appendChild(popup);
			let controller;
			const acquire = () => {
				if (controller) return;
				controller = window.JetCreditCartUI.mount({
					config,
					cartContainer: () => host.current?.querySelector('#jet-product-button-container'),
					popupContainer: () => popup,
					jetOverlay: document.getElementById('jet_alert_overlay'),
					getExpectedSource: currentSource,
					onSourceMismatch: () => watcher.current?.resync()
				});
				if (controller) setUi(controller);
			};
			document.addEventListener('jetcredit:cart-ui-released', acquire);
			acquire();
			return () => {
				document.removeEventListener('jetcredit:cart-ui-released', acquire);
				controller?.dispose();
			};
		}, []);

		useLayoutEffect(() => {
			if (!ui) return;
			ui.bind();
			watcher.current = watchCart(ui, new window.JetCreditOffers.Client(config));
			return () => {
				watcher.current.dispose();
				watcher.current = null;
			};
		}, [ui]);

		return config?.available ? createElement('div', { ref: host, dangerouslySetInnerHTML: ui ? { __html: buttons } : undefined }) : null;
	}

	window.wp.blocks.registerBlockType(metadata.name, {
		...metadata,
		edit: () => createElement('span', null, metadata.title),
		save: () => null
	});
	window.wc.blocksCheckout.registerCheckoutBlock({ metadata, component: CartFinancing });
})();
