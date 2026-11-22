(function ($) {
	if (window.JetCreditCartUI) return;
	let active = null;
	let cartRevision = 0;

	const jetDebounce = (callback, delay) => {
		let timer;
		const schedule = (...args) => {
			clearTimeout(timer);
			timer = setTimeout(() => callback(...args), delay);
		};
		schedule.cancel = () => clearTimeout(timer);
		return schedule;
	};

	// The adapter owns these two DOM roots and supplies the latest nodes after a render.
	function mount({ config, cartContainer, popupContainer, schemes = null, jetOverlay, getExpectedSource, onSourceMismatch }) {
		if (active) return null;
		let disposed = false;
		let alertBox = null;
		let schemeDialog = null;
		let schemeDialogControl = null;
		let lastInvalidKey = null;
		let initialSchemes = schemes;
		let previewContainer = schemes ? cartContainer() : null;
		let discoveredSource = null;
		const $buttons = selector => $(cartContainer()).find(selector);
		const $popup = selector => selector ? $(popupContainer()).find(selector) : $(popupContainer());
		const popupField = id => popupContainer()?.querySelector('#' + id);
		const hasCurrentPreview = () => !disposed && !!initialSchemes && !!previewContainer?.isConnected && previewContainer === cartContainer()
			&& (!getExpectedSource || getExpectedSource() === initialSchemes.source);
		// Share the lock if a theme or script optimizer initializes this file twice.
		const jetSubmission = window.jetCartSubmissionState || {
			locked: false,
			alert: null,
			id: null,
			previousFocus: null,
			submitWasDisabled: false
		};
		window.jetCartSubmissionState = jetSubmission;
		let card = Number(jetSubmission.attempt?.jet_card || 0);
		jetOverlay = jetOverlay || cartContainer()?.querySelector('#jet_alert_overlay') || document.createElement('div');
		jetOverlay.id = 'jet_alert_overlay';
		jetOverlay.classList.add('jet_alert_overlay');
		// Escape stacking contexts, hidden containers and pointer rules inherited from the theme.
		document.body.appendChild(jetOverlay);
		jetOverlay.style.setProperty('pointer-events', 'auto', 'important');

		const jetBlockInteraction = (event) => {
			const dialog = jetSubmission.locked ? jetSubmission.alert : schemeDialog;
			if ((!jetSubmission.locked && !schemeDialog) || (dialog && dialog.contains(event.target))) {
				return;
			}
			if (event.cancelable) {
				event.preventDefault();
			}
			event.stopImmediatePropagation();
		};
		// Capture events before theme handlers; this does not depend on theme selectors or z-index.
		const jetBlockedEvents = ['click', 'dblclick', 'auxclick', 'pointerdown', 'pointerup',
			'mousedown', 'mouseup', 'touchstart', 'touchend', 'touchmove', 'keydown', 'keyup',
			'keypress', 'submit', 'contextmenu', 'wheel', 'dragstart', 'drop'];
		jetBlockedEvents.forEach((type) => {
			window.addEventListener(type, jetBlockInteraction, { capture: true, passive: false });
		});
		const jetKeepFocus = (event) => {
			const dialog = jetSubmission.locked ? jetSubmission.alert : schemeDialog;
			if ((jetSubmission.locked || schemeDialog) && (!dialog || !dialog.contains(event.target))) {
				jetBlockInteraction(event);
				(dialog ? dialog.querySelector('button') : jetOverlay).focus();
			}
		};
		window.addEventListener('focusin', jetKeepFocus, true);

		const jetLockSubmission = () => {
			jetSubmission.locked = true;
			jetSubmission.previousFocus = document.activeElement;
			jetSubmission.submitWasDisabled = $popup('#buy2_jetcredit').prop('disabled');
			$popup('#buy2_jetcredit').prop('disabled', true).attr('aria-busy', 'true');
			jetOverlay.classList.add('show');
			jetOverlay.tabIndex = -1;
			jetOverlay.setAttribute('role', 'status');
			jetOverlay.textContent = 'Изпращане на заявката. Моля, изчакайте…';
			jetOverlay.focus();
		};

		const jetUnlockSubmission = () => {
			jetSubmission.locked = false;
			jetSubmission.alert = null;
			if (disposed) { release(); return; }
			jetOverlay.textContent = '';
			jetOverlay.removeAttribute('role');
			$popup('#buy2_jetcredit').prop('disabled', jetSubmission.submitWasDisabled).removeAttr('aria-busy');
			changeBtnJetcreditBuy();
			if (jetSubmission.previousFocus && jetSubmission.previousFocus.isConnected) {
				jetSubmission.previousFocus.focus();
			}
		};

		const jetCreateSubmissionId = () => {
			if (window.crypto && window.crypto.getRandomValues) {
				const bytes = new Uint8Array(16);
				window.crypto.getRandomValues(bytes);
				return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
			}
			return Date.now().toString(16) + Math.random().toString(16).slice(2);
		};


		let boundButtons, boundPopup;
		const jetLoad = () => {
			if (disposed) return;
			$buttons('#jet_alert_overlay').remove();
			if (alertBox) $buttons('#jet_alert_box').remove();
			const buttons = cartContainer();
			const popup = popupContainer();
			if (jetSubmission.locked || !buttons || !popup) return;
			if (boundButtons !== buttons) $(boundButtons).find('*').off('.jetCart');
			const popupChanged = boundPopup !== popup;
			if (popupChanged) $(boundPopup).find('*').off('.jetCart');
			boundButtons = buttons;
			boundPopup = popup;
			if (jetSubmission.attempt && !popupChanged) { changeBtnJetcreditBuy(); return; }
			if ($buttons('#btn_jet').length !== 0) {
				if (!jetSubmission.attempt) {
					$popup('#jet_step_1').css('display', 'block');
					$popup('#jet_step_2').css('display', 'none');
				}

				$buttons('#btn_jet').off('click.jetCart').on('click.jetCart', () => jetOpen(0));
				$buttons('#btn_jet_card').off('click.jetCart').on('click.jetCart', () => jetOpen(1));

				$popup('#back_jetcredit').off('click.jetCart').on('click.jetCart', function (event) {
					jetClose();
				});

				$popup('#close_jetcredit').off('click.jetCart').on('click.jetCart', function (event) {
					jetClose();
				});

				$popup('#buy_jetcredit').off('click.jetCart').on('click.jetCart', function (event) {
					let _taxa = parseFloat($popup('#jet_vnoska_popup').text());
					if (card == 1 && $popup('#jet_vnoska_popup').length !== 0) {
						_taxa = parseFloat($popup('#jet_vnoska_popup').text());
					}
					if (hasCurrentPreview() && offers.current(quoteInputs()) && _taxa >= Number(rules.min_installment)) {
						$popup('#jet_step_1').css('display', 'none');
						$popup('#jet_step_2').css('display', 'block');
					} else {
						$(jetOverlay).addClass("show");
						jetShowCustomAlert(window.JetCreditOffers.message('installment_below_minimum', rules), false);
					}
				});

				$popup('#back2_jetcredit').off('click.jetCart').on('click.jetCart', function (event) {
					$popup('#jet_step_2').css('display', 'none');
					$popup('#jet_step_1').css('display', 'block');
				});

				$popup('#jet_egn').off('input.jetCart').on('input.jetCart', function (event) {
					const input = $(this).val();
					const regex = /^[0-9]{0,10}$/;
					if (!regex.test(input)) {
						$(this).val(input.slice(0, -1));
					}
				});

				$popup('#jet_phone').off('input.jetCart').on('input.jetCart', function (event) {
					const input = $(this).val();
					const regex = /^[+0-9]+$/;
					if (!regex.test(input)) {
						$(this).val(input.slice(0, -1));
					}
				});

				$popup('#buy2_jetcredit').off('click.jetCart').on('click.jetCart', function (event) {
					event.preventDefault();
					if (!jetSubmission.locked && checkForm()) {
						jetSend();
					}
				});

				$popup('.jet_input_text_active').off('click.jetCart').on('click.jetCart', function (event) {
					if ($(this).hasClass('error')) {
						$(this).removeClass('error');
					}
				});

			}
		}

		const offers = new window.JetCreditOffers.Client(config);
		const rules = config.rules;
		const offerInputs = () => {
			jetSubmission.id = jetSubmission.id || jetCreateSubmissionId();
			return {
				jet_context: 'cart', jet_card: String(card), jet_submission_id: jetSubmission.id,
				jet_parva: String($popup('#jet_parva').val() || '0'), jet_vnoski: String($popup('#jet_vnoski').val() || ''),
				jet_client_revision: String(cartRevision)
			};
		};
		const quoteInputs = () => {
			const inputs = offerInputs();
			if (getExpectedSource) inputs.jet_expected_source = initialSchemes?.source;
			return inputs;
		};
		const canRetryAttempt = () => {
			if (!jetSubmission.attempt || !hasCurrentPreview()) return false;
			const inputs = offerInputs();
			const sameCart = inputs.jet_client_revision === jetSubmission.attempt.jet_client_revision
				|| !!(discoveredSource && discoveredSource === jetSubmission.attemptSource);
			return sameCart && ["jet_card", "jet_vnoski", "jet_parva"].every((key) => inputs[key] === jetSubmission.attempt[key] || (inputs[key] !== undefined && jetSubmission.attempt[key] !== undefined && Number(inputs[key]) === Number(jetSubmission.attempt[key])));
		};
		const offerStatus = (text) => {
			if (!text) { $popup('#jet_offer_status').remove(); return; }
			if (!$popup('#jet_offer_status').length) $('<div>', { id: 'jet_offer_status', role: 'status' }).prependTo($popup('#jet_step_1'));
			$popup('#jet_offer_status').text(text);
		};
		let calculationRevision = 0;
		const clearFinancialValues = () => {
			for (const name of ['priceall', 'total_credit_price', 'gpr', 'glp', 'obshto', 'vnoska_popup']) $popup('#jet_' + name).text('');
		};
		const closeSchemeDialog = (restoreFocus = false) => {
			if (schemeDialogControl) schemeDialogControl.close(restoreFocus);
		};

		const invalidateOffer = () => {
			if (disposed) return;
			++calculationRevision;
			offers.invalidate();
			closeSchemeDialog();
			clearFinancialValues();
			window.JetCreditOffers.popupLoading(false, popupContainer());
			if (!jetSubmission.locked) {
				$popup('#buy_jetcredit, #buy2_jetcredit').prop('disabled', true);
				if (jetSubmission.attempt) changeBtnJetcreditBuy();
			}
		};
		const updateTerms = (amount) => {
			const select = popupField('jet_vnoski');
			if (!select) return;
			const selected = select.value;
			window.JetCreditOffers.terms(select, amount, rules);
			// Keep the customer's choice visible even if the new Cart amount disallows it.
			if (selected) {
				select.value = selected;
				if (select.selectedOptions[0]) select.selectedOptions[0].disabled = false;
			}
		};
		const renderInitialSchemes = () => {
			for (const [name, suffix] of [['jet', ''], ['jet_card', '_card']]) {
				const scheme = initialSchemes && initialSchemes[name];
				const valid = !!(scheme && scheme.valid && scheme.calculation);
				$buttons('[data-jet-cart-channel="' + name + '"]').prop('hidden', !valid).toggle(valid);
				$buttons('#btn_jet' + suffix).prop('hidden', !valid).toggle(valid);
				$buttons('#jet_vnoski_text' + suffix).text(valid ? scheme.calculation.jet_vnoski : '');
				$buttons('#jet_vnoska' + suffix).text(valid ? scheme.calculation.jet_vnoska : '');
			}
		};
		const jetOpen = (channel) => {
			if (jetSubmission.locked || !hasCurrentPreview()) return;
			if (jetSubmission.attempt) {
				if (channel === card && canRetryAttempt()) $popup().show();
				return;
			}
			const scheme = initialSchemes && initialSchemes[channel ? 'jet_card' : 'jet'];
			if (!scheme || !scheme.valid) return;
			card = channel;
			updateTerms(Number(scheme.calculation.jet_priceall));
			$popup('#jet_vnoski').val(String(scheme.calculation.jet_vnoski));
			$popup('#jet_parva').val('0');
			$popup('#jet_step_1').show(); $popup('#jet_step_2').hide();
			$popup().show();
			jetCalculate();
		};
		const jetCalculate = async () => {
			if (jetSubmission.locked) return;
			if (jetSubmission.attempt) { invalidateOffer(); changeBtnJetcreditBuy(); return; }
			invalidateOffer();
			if (!hasCurrentPreview()) return;
			const revision = calculationRevision;
			const container = cartContainer();
			const popup = popupContainer();
			if (!popup?.isConnected) return;
			const isCurrent = () => revision === calculationRevision && hasCurrentPreview() && container === cartContainer()
				&& popup.isConnected && popup === popupContainer();
			const inputs = quoteInputs();
			offerStatus('');
			if (!inputs.jet_vnoski) { offerStatus(window.JetCreditOffers.message('invalid_financing_term', rules)); return; }
			window.JetCreditOffers.popupLoading(true, popupContainer());
			try {
				const json = await offers.calculate(inputs);
				if (!json || !isCurrent()) return;
				updateTerms(Number(json.jet_priceall));
				if (!json.jet_eligible) { offerStatus(window.JetCreditOffers.message('installment_below_minimum', rules)); return; }
				for (const name of ['priceall', 'total_credit_price', 'gpr', 'glp', 'obshto']) $popup('#jet_' + name).text(json['jet_' + name]);
				$popup('#jet_vnoska_popup').text(json.jet_vnoska);
				lastInvalidKey = null;
				changeBtnJetcredit(); changeBtnJetcreditBuy();
			} catch (error) {
				if (!isCurrent()) return;
				if (error.message === 'stale_cart_source' && onSourceMismatch) {
					onSourceMismatch();
					return;
				}
				if (error.result && error.result.jet_allowed_terms) updateTerms(Number(error.result.jet_priceall));
				if (['different_rates', 'excluded'].includes(error.message)) {
					const key = JSON.stringify([initialSchemes && initialSchemes.source || cartRevision, inputs.jet_card, inputs.jet_vnoski, window.JetCreditOffers.money(inputs.jet_parva)]);
					if (key !== lastInvalidKey && $popup().css('display') !== 'none') {
						lastInvalidKey = key;
						jetShowCustomAlert('', false, true);
					}
				} else offerStatus(window.JetCreditOffers.message(error, rules));
			} finally {
				if (isCurrent()) window.JetCreditOffers.popupLoading(false, popup);
			}
		};

		const jetClose = () => {
			invalidateOffer();
			$popup().hide();
			$popup('#jet_step_1').show(); $popup('#jet_step_2').hide();
			$popup('#uslovia, #uslovia1, #uslovia2').prop('checked', false);
			$popup('#jet_parva').val('0');
			changeBtnJetcredit();
		};

		const jetShowCustomAlert = (message, exit, information = false) => {
			if (information) {
				if (schemeDialog) return;
				const previousFocus = popupContainer()?.contains(document.activeElement) ? document.activeElement : popupField('jet_vnoski');
				schemeDialogControl = window.JetCreditOffers.informationDialog({
					id: 'jet_cart_scheme_dialog', overlay: jetOverlay,
					returnFocus: () => previousFocus && previousFocus.isConnected ? previousFocus : popupField('jet_vnoski'),
					onClose: () => { schemeDialog = null; schemeDialogControl = null; }
				});
				schemeDialog = schemeDialogControl.element;
				return;
			}
			$buttons('#jet_alert_box').remove();
			if (alertBox) alertBox.remove();
			const jetAlertBox = $('<div></div>', {
				id: 'jet_alert_box',
				css: {
					position: 'fixed',
					top: '50%',
					left: '50%',
					transform: 'translate(-50%, -50%)',
					backgroundColor: '#fff',
					padding: '20px',
					borderRadius: '5px',
					boxShadow: '0 0 10px rgba(0, 0, 0, 0.1)',
					zIndex: '2147483647',
					width: '300px',
					textAlign: 'center'
				}
			});
			const jetMessageText = $('<p></p>', {
				text: message,
				css: {
					fontFamily: '"Roboto Condensed", sans-serif',
					color: '#14532d'
				}
			});
			jetAlertBox.append(jetMessageText);
			const jetCloseButton = $('<button></button>', {
				text: 'Добре',
				css: {
					fontFamily: '"Roboto Condensed", sans-serif',
					fontWeight: '500',
					marginTop: '20px',
					padding: '10px 20px',
					border: 'none',
					backgroundColor: '#166534',
					color: '#fff',
					borderRadius: '3px',
					cursor: 'pointer'
				}
			});
			jetCloseButton.on('click', function () {
				jetAlertBox.remove();
				alertBox = null;
				if (exit) {
					// Keep the completed application locked until navigation finishes.
					jetSubmission.alert = null;
					jetOverlay.textContent = 'Пренасочване…';
					jetOverlay.focus();
					window.location.href = window.location.origin;
					return;
				}
				if (jetSubmission.alert === jetAlertBox[0]) {
					jetUnlockSubmission();
				}
				$(jetOverlay).removeClass('show');
			});
			jetAlertBox.append(jetCloseButton);
			alertBox = jetAlertBox[0];
			$('body').append(jetAlertBox);
			if (jetSubmission.locked) {
				jetSubmission.alert = jetAlertBox[0];
				jetOverlay.textContent = '';
				jetAlertBox.attr({ role: 'alertdialog', 'aria-modal': 'true', 'aria-label': message });
				jetAlertBox[0].style.setProperty('z-index', '2147483647', 'important');
				jetCloseButton[0].focus();
			}
		}

		const jetSend = () => {
			if (jetSubmission.locked) {
				return;
			}
			if (!hasCurrentPreview() || (jetSubmission.attempt ? !canRetryAttempt() : !offers.current(quoteInputs()))) {
				offerStatus(window.JetCreditOffers.message('missing_offer', rules)); changeBtnJetcreditBuy(); return;
			}
			jetLockSubmission();
			try {
				if (!jetSubmission.attempt) {
					jetSubmission.attemptSource = initialSchemes && initialSchemes.source;
					jetSubmission.attempt = Object.assign(offerInputs(), window.JetCreditOffers.fields(offers.data), {
						jet_name: $popup('#jet_name').val(), jet_lastname: $popup('#jet_lastname').val(), jet_egn: $popup('#jet_egn').val(),
						jet_email: $popup('#jet_email').val(), jet_phone: $popup('#jet_phone').val(), jet_lname: $popup('#jet_lname').val()
					});
				}
				const jetFormSendData = new FormData();
				for (const [key, value] of Object.entries(jetSubmission.attempt)) jetFormSendData.append(key, value);
				jetFormSendData.append('security', config.nonce);

				$.ajax({
					url: config.ajax_url + '?action=jet_send_card',
					method: 'POST',
					data: jetFormSendData,
					processData: false,
					contentType: false,
					dataType: 'json',
					success: function (json) {
						if (json && json.success === 'success') {
							jetShowCustomAlert(json.code === 'manual_registered' ? json.message : 'Успешно изпратихте Вашата заявка за лизинг към ПБ Лични Финанси. Очаквайте контакт за потвърждаване на направената от Вас заявка.', true);
						} else if (json && json.code === 'manual_registration_failed') {
							jetShowCustomAlert('Регистрацията в магазина изисква проверка. Не е направен опит за изпращане до банката. Моля, свържете се с магазина.', false);
						} else if (json && (json.code === 'processing' || json.code === 'uncertain')) {
							jetShowCustomAlert('Заявката вече е приета за обработка, но резултатът още не е потвърден. Моля, свържете се с магазина за проверка, преди да правите нова заявка.', false);
						} else {
							jetSubmission.attempt = null;
							invalidateOffer();
							jetShowCustomAlert('Не можете да изпратите Вашата заявка за лизинг към ПБ Лични Финанси. Моля опитайте по-късно.', false);
						}
					},
					error: function (error) {
						console.error('Error:', error);
						jetShowCustomAlert('Връзката прекъсна или получихме неочакван отговор. Заявката може да е приета. При повторно натискане на „Изпрати“ ще проверим същата заявка.', false);
					}
				});
			} catch (error) {
				console.error('Error:', error);
				jetShowCustomAlert('Възникна грешка при изпращането. Моля, опитайте отново.', false);
			}
		}

		const changeBtnJetcredit = () => {
			const enabled = hasCurrentPreview() && $popup('#uslovia').is(':checked') && $popup('#uslovia1').is(':checked') && offers.current(quoteInputs());
			$popup('#buy_jetcredit').prop('disabled', !enabled).css({ opacity: enabled ? 1 : 0.5 });
		};

		const checkForm = () => {
			let check = true;
			const jet_name = popupField('jet_name').value.trim();
			if (jet_name === '') {
				popupField('jet_name').classList.add('error');
				check = false;
			}
			const jet_lastname = popupField('jet_lastname').value.trim();
			if (jet_lastname === '') {
				popupField('jet_lastname').classList.add('error');
				check = false;
			}
			const egnRe = /^[0-9]{2}((0[1-9]|1[0-2])|(4[1-9]|5[0-2]))(0[0-9]|1[0-9]|2[0-9]|3[0-1])[0-9]{4}$/;
			const jet_egn = popupField('jet_egn').value.trim();
			if (jet_egn === '' || !egnRe.test(jet_egn)) {
				popupField('jet_egn').classList.add('error');
				check = false;
			}
			const phoneRe = /^[+0-9]+$/;
			const jet_phone = popupField('jet_phone').value.trim();
			if (jet_phone === '' || jet_phone.length < 10 || !phoneRe.test(jet_phone)) {
				popupField('jet_phone').classList.add('error');
				check = false;
			}
			const re = /^[a-zA-Z0-9.!#$%&'*+/=?^_'{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
			const jet_email = popupField('jet_email').value.trim().toLowerCase();
			const position = jet_email.indexOf('@') + 1;
			const ostatak = jet_email.substr(position);
			if (jet_email === '' || !re.test(jet_email) || ostatak.indexOf('.') === -1) {
				popupField('jet_email').classList.add('error');
				check = false;
			}
			return check;
		}



		const changeBtnJetcreditBuy = () => {
			if (jetSubmission.locked) return;
			const enabled = hasCurrentPreview() && $popup('#uslovia2').is(':checked') && (jetSubmission.attempt ? canRetryAttempt() : offers.current(quoteInputs()));
			$popup('#buy2_jetcredit').prop('disabled', !enabled).css({ opacity: enabled ? 1 : 0.5 });
		};

		const onPopupClick = (event) => {
			if (!popupContainer()?.contains(event.target)) return;
			if (event.target.id == "uslovia" || event.target.id == "uslovia1") {
				changeBtnJetcredit();
			}
			if (event.target.id == "uslovia2") {
				changeBtnJetcreditBuy();
			}
			if (event.target.id == "btn_preizcisli") {
				jetCalculate();
			}
		};

		const onPopupChange = (event) => {
			if (event.target.id == "jet_vnoski" && popupContainer()?.contains(event.target)) {
				jetCalculate();
			}
		};

		document.addEventListener('click', onPopupClick);
		document.addEventListener('change', onPopupChange);
		const scheduleCalculation = jetDebounce((revision) => { if (revision === calculationRevision) jetCalculate(); }, 250);
		$(document).on('input.jetCartUI change.jetCartUI', '#jet_parva', event => {
			if (!popupContainer()?.contains(event.target)) return;
			if (event.type === 'change') { jetCalculate(); return; }
			invalidateOffer();
			window.JetCreditOffers.popupLoading(true, popupContainer());
			scheduleCalculation(calculationRevision);
		});

		const setPending = (preview = null) => {
			if (disposed) return;
			++cartRevision;
			discoveredSource = null;
			initialSchemes = preview;
			previewContainer = preview ? cartContainer() : null;
			invalidateOffer();
			renderInitialSchemes();
			if (!jetSubmission.locked && !jetSubmission.attempt) { $popup('#jet_step_1').show(); $popup('#jet_step_2').hide(); }
		};
		const setSchemes = (schemes, confirmed = false) => {
			if (disposed) return;
			if (!schemes || (initialSchemes && initialSchemes.source !== schemes.source)) {
				++cartRevision;
				if (!schemes) { initialSchemes = null; discoveredSource = null; }
				invalidateOffer();
			}
			initialSchemes = schemes || null;
			previewContainer = schemes ? cartContainer() : null;
			discoveredSource = confirmed && schemes ? schemes.source || null : null;
			renderInitialSchemes();
			if (confirmed && schemes) {
				if (jetSubmission.attempt) changeBtnJetcreditBuy();
				else if (popupContainer() && $popup().css('display') !== 'none') jetCalculate();
			}
		};
		const release = () => {
			jetBlockedEvents.forEach(type => window.removeEventListener(type, jetBlockInteraction, true));
			window.removeEventListener('focusin', jetKeepFocus, true);
			if (alertBox) alertBox.remove();
			jetOverlay.remove();
			active = null;
			document.dispatchEvent(new Event('jetcredit:cart-ui-released'));
		};
		const dispose = () => {
			if (disposed) return;
			setPending();
			disposed = true;
			scheduleCalculation.cancel();
			document.removeEventListener('click', onPopupClick);
			document.removeEventListener('change', onPopupChange);
			$(document).off('.jetCartUI');
			$(boundButtons).find('*').off('.jetCart');
			$(boundPopup).find('*').off('.jetCart');
			$popup().hide();
			if (!jetSubmission.attempt) jetSubmission.id = null;
			// A submitted application retains its lock and acknowledgement across UI teardown.
			if (!jetSubmission.locked) release();
		};

		const controller = {
			get revision() { return cartRevision; },
			get hasPreview() { return hasCurrentPreview(); },
			get cartHash() { return initialSchemes?.cart_hash; },
			bind: jetLoad,
			setPending,
			setSchemes,
			invalidateOffer,
			dispose,
			showDiscoveryError(error) {
				if (!disposed && !initialSchemes && $popup().css('display') !== 'none') {
					offerStatus(window.JetCreditOffers.message(error, rules));
				}
			}
		};
		active = controller;
		jetLoad();
		renderInitialSchemes();
		return controller;
	}

	window.JetCreditCartUI = { mount };
	$(document).ready(function initClassicCart() {
		if (typeof jet_cart_js === 'undefined') return;
		if (document.querySelector('.wp-block-woocommerce-cart, .wc-block-cart') && !document.querySelector('.woocommerce-cart-form, .cart_totals')) return;
		if (window.jetCartOfferInitialized) return;
		const cartContainer = () => document.getElementById('jet-product-button-container');
		const popupContainer = () => document.getElementById('jet-product-popup-container');
		const jetOverlay = document.getElementById('jet_alert_overlay') || document.createElement('div');
		const readCartSchemes = (container) => {
			try {
				const schemes = JSON.parse(container.getAttribute('data-jet-cart-schemes'));
				return schemes && schemes.source ? schemes : null;
			} catch (_) { return null; }
		};
		const ui = mount({ config: jet_cart_js, cartContainer, popupContainer, jetOverlay, schemes: readCartSchemes(cartContainer()) });
		if (!ui) return;
		window.jetCartOfferInitialized = true;
		const jetMovePopupToBodyStart = () => {
			const popups = Array.from(document.querySelectorAll('#jet-product-popup-container'));
			const popup = popups.find(node => node.parentNode === document.body) || popups[0];
			for (const node of popups) if (node !== popup) node.remove();
			if (popup && document.body.firstChild !== popup) document.body.insertBefore(popup, document.body.firstChild);
			for (const node of document.querySelectorAll('#jet_alert_overlay')) if (node !== jetOverlay) node.remove();
		};
		jetMovePopupToBodyStart();
		const discovery = new window.JetCreditOffers.Client(jet_cart_js);
		let waitingForCart = false;
		const seenCartRenders = new WeakSet();
		let renderInThisTurn = null;
		const discoverInitial = async (revision) => {
			if (waitingForCart || revision !== ui.revision) return;
			const container = cartContainer();
			const isCurrent = () => revision === ui.revision && !waitingForCart && container === cartContainer();
			try {
				const result = await discovery.calculate({ jet_context: 'cart', jet_cart_discovery: '1', jet_client_revision: String(revision) });
				if (!result || !isCurrent()) return;
				jetMovePopupToBodyStart(); ui.bind();
				ui.setSchemes(result.jet_schemes, true);
			} catch (error) {
				if (!isCurrent()) return;
				// A transport error cannot invalidate a preview from this server render.
				// An explicit server rejection supersedes it.
				if (error.result) ui.setSchemes(null);
				ui.showDiscoveryError(error);
			}
		};
		const scheduleDiscovery = jetDebounce(discoverInitial, 150);
		const cartChanged = (completedRender = false) => {
			const container = cartContainer();
			if (completedRender && container && container === renderInThisTurn && !waitingForCart) return;
			const freshRender = completedRender && container && !seenCartRenders.has(container);
			if (container) seenCartRenders.add(container);
			renderInThisTurn = freshRender ? container : null;
			if (freshRender) {
				waitingForCart = false;
				// Woo fires both totals events and the observer sees the same replacement.
				setTimeout(() => { if (renderInThisTurn === container) renderInThisTurn = null; }, 0);
			}
			discovery.invalidate();
			ui.setPending(freshRender ? readCartSchemes(container) : null);
			jetMovePopupToBodyStart(); ui.bind();
			if (!waitingForCart) scheduleDiscovery(ui.revision);
		};
		$(document.body).on('updated_wc_div.jetOffers updated_cart_totals.jetOffers updated_shipping_method.jetOffers', () => {
			waitingForCart = false; cartChanged(true);
		});
		$(document.body).on('removed_from_cart.jetOffers applied_coupon.jetOffers removed_coupon.jetOffers added_to_cart.jetOffers wc_cart_emptied.jetOffers', () => {
			waitingForCart = false; cartChanged();
		});
		// Mini-cart refresh also runs at startup. Its response can confirm whether the Cart changed.
		const fragmentRevisions = new WeakMap();
		$(document).on('ajaxSend.jetOffers ajaxSuccess.jetOffers', (event, xhr, request, result) => {
			const endpoint = window.wc_cart_fragments_params?.wc_ajax_url;
			if (!endpoint || request.url !== endpoint.replace('%%endpoint%%', 'get_refreshed_fragments')) return;
			if (event.type === 'ajaxSend') {
				fragmentRevisions.set(xhr, ui.revision);
				return;
			}
			// Woo may start its initial request before this ready handler runs.
			if ((fragmentRevisions.get(xhr) ?? 0) !== ui.revision || waitingForCart || !result?.fragments) return;
			if (ui.hasPreview && result.cart_hash && result.cart_hash === ui.cartHash) return;
			cartChanged();
		});
		const markCartPending = () => {
			waitingForCart = true; cartChanged();
		};
		$(document).on('input.jetOffers change.jetOffers', '.woocommerce-cart-form input.qty, .woocommerce-cart-form select, select.shipping_method, input[name^="shipping_method"]', markCartPending);
		$(document).on('click.jetOffers', '.woocommerce-cart-form a.remove, button[name="update_cart"], button[name="apply_coupon"]', markCartPending);
		// Woo initializes address fields before the calculator submits any shipping change.
		$(document.body).on('submit.jetOffers', 'form.woocommerce-shipping-calculator', markCartPending);
		// Observe native Cart replacements/totals only; ignore our own popup and preview writes.
		new MutationObserver((records) => {
			let changed = false;
			let replacedRender = false;
			for (const record of records) {
				const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
				if (!target || target.closest('#jet-product-button-container, #jet-product-popup-container, .woocommerce-shipping-calculator, .shipping-calculator-form')) continue;
				const nodes = [...record.addedNodes, ...record.removedNodes];
				if (Array.from(record.addedNodes).some(node => {
					if (node.nodeType !== 1 || !node.isConnected) return false;
					const added = node.id === 'jet-product-button-container' ? node : node.querySelector('#jet-product-button-container');
					return added && added.closest('.cart_totals') && added === cartContainer();
				})) {
					replacedRender = true;
				}
				if (nodes.length && nodes.every(node => node.nodeType === 1 && /^jet[_-]/.test(node.id))) continue;
				const native = target.closest('.woocommerce-cart-form, .cart_totals');
				const replacement = nodes.some(node => node.nodeType === 1 && (node.matches('.woocommerce-cart-form, .cart_totals') || node.querySelector('.woocommerce-cart-form, .cart_totals')));
				if (native || replacement) { if (replacement) waitingForCart = false; changed = true; }
				else if (target.closest('.woocommerce-notices-wrapper')) changed = true;
			}
			if (!changed && !replacedRender) return;
			if (replacedRender && renderInThisTurn && renderInThisTurn === cartContainer() && !waitingForCart) return;
			cartChanged();
		}).observe(document.body, { childList: true, subtree: true, characterData: true });
		ui.bind();
		const container = cartContainer();
		if (container) {
			seenCartRenders.add(container);
			if (!ui.hasPreview) scheduleDiscovery(ui.revision);
		}
	});
})(jQuery);
