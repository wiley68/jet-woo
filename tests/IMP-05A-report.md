# JET-WOO-004 / IMP-05A — отчет

Дата: 2026-11-22. Branch: main. HEAD: `301bddc38260fac450e4967a52d0ccfeb792394e`.
Версията остава 2.0.2. Локалните IMP-01/02/03/04A/04B промени са запазени.

## Решение

**GO по функционалните проверки. NO-GO за пълно приемане на IMP-05A преди IMP-05B**
до визуална проверка на Checkout Blocks или решение на собственика за оставащото
покритие. Четирите теста с отделни процеси вече минават. PHP 7.4 има успешна
статична проверка, а тестовете са изпълнени под PHP 8.3.6.

## 1. Тестова инфраструктура и възстановени зависимости

- PHP CLI 8.3.6, Node 26.13.0, Composer 2.10.3.
- Намерени и използвани само за четене WordPress **7.1.3** и WooCommerce **11.2.1**
  от `/home/wiley/integration/uni-woo-home/wordpress`. Не са зареждани wp-load,
  wp-config или работещ магазин. Readme конфигурацията WP 7.1.4 не е повторно сертифицирана.
- Преизползвани чрез NODE_PATH съществуващи jsdom **20.0.3**, React/React DOM
  **18.2.0**, Playwright **1.42.1** от uni-woo-old/node_modules. Това не е
  възстановяване на самостоятелен JetCredit npm lock. Документираният jsdom 26
  остава отделна непроверена конфигурация.
- Възстановени **15 заключени Composer development пакета**, 0 updates/removals,
  с `--no-scripts --no-plugins`. Генерираният vendor е ignored. Няма променени
  manifest/lock версии или нова production зависимост.
- При повторната проверка `pdo_sqlite.so` е извлечен в `/tmp` от официалния Ubuntu
  пакет `php8.3-sqlite3 8.3.6-0ubuntu0.24.04.13 amd64`, съответстващ на локалния
  PHP CLI пакет. SHA-256 е сверена с публикуваната стойност
  `0de5389747a3a84151634aeb3e93e4b1179801920df155d12eeda493c87daf3f`.
  Модулът е зареден само във всяка тестова команда с `php -d extension=…`.
  [Ubuntu Downloads](https://packages.ubuntu.com/noble/amd64/php8.3-sqlite3/download)
- Няма JetCredit package.json/npm lock. Не е изпълняван npm install/ci, глобална
  инсталация или browser download. Минималното предложение за manifest/lock и
  точните команди са в [README.md](README.md).
- Добавени общи конфигурируеми WP/WC source paths за PHP и JS тестовете.
  Поддържани са предишните defaults и JET_TEST_JQUERY. Визуалният тест приема
  предварително генерирани Classic HTML/reference CSS при ограничения за subprocess.

Непроменени SHA-256:
- composer.json: `133f438f23b70311c47d4f8e12e1b23f956f3e645d83aed72106be92feca84c6`
- composer.lock: `28b23c8a1f4b46fe1fc9a099f278a9a0502c5493085136dbf0c895501fc28aa2`

## 2. Блокирани и пропуснати проверки

- `blocks-visual.cjs`: липсва одобреният Storefront style.css; липсва и Chromium
  за Playwright 1.42.1 на очаквания път
  `/home/wiley/.cache/ms-playwright/chromium-1105/chrome-linux/chrome`.
  Първоначалният Node subprocess EPERM е избегнат чрез предварително подготвени
  source inputs, но визуалното изпълнение остава BLOCKED.
- PHP 7.4 executable липсва. Статичният PASS не замества runtime или цялата WP/WC матрица.
- `counter-mysql.php` не е стартиран: изисква отделно разрешени синтетични DB записи.
- `release-builder.py` не е стартиран, защото генерира ZIP файлове.
- Не са изпълнявани owner/store E2E и реални банкови заявки.

## 3. Финален интеграционен одит спрямо HEAD

Проверена е веригата eligibility → initial discovery → exact calculation →
HMAC V1 → клиентска редакция → submission validation.

- Product запазва своя selector, informational preview и бизнес логика.
- Basket проверява всеки parent product_id самостоятелно, съпоставя нормализирания
  процент за избрания канал, отказва различни проценти и приложим -1.
- Началният resolver предпочита 9 под 125 EUR/конфигурирания срок, после възходящите
  допустими срокове. JET и Card се търсят независимо.
- Cart preview, gateway availability и wrapper rendering не издават подписана
  оферта/claim/order и не правят рекурсивен calculate_totals.
- Клиентски срок/първоначална вноска се проверяват точно; initial fallback не
  замества клиентска редакция. Старите стойности и token се обезсилват.
- Cart/Classic fragments и Blocks Store updates, смяна на канал, remount/unmount,
  информационният диалог и AJAX races са покрити от offline и реалните DOM/React tests.
- HMAC V1 payload, session binding, expiry, Cart/Order fingerprint и повторно
  изчисление при submission са непроменени. Проверени са подправени полета,
  друг канал, променени филтри/суми и отказ преди банкови/поръчкови ефекти.
- Няма Basket submission bypass през legacy composite lookup. Единствените
  production jet_get_promo callers са Product adapter и индивидуалният Basket loop.
- Durable replay и duplicate guards минават и при отделни PHP процеси с временни
  SQLite бази. Покрити са 24 сценария за Product, Cart, Classic и Blocks,
  включително cross-gateway retry и ръчно обработване.

Статичното сравнение потвърди непроменени цели financial-rules, financial-order,
mail/claims helpers, административен код и Product JS; както и RATE, SQL selector,
Product rendering, gateway submission methods и HMAC/validator частта.
Няма промяна в формулите, ГЛП/ГПР, rounding, minimum principal/installment,
допустимите срокове, SQL приоритет или банковия протокол.

## 4. Намерени дефекти и минимални корекции

Няма установен production дефект в изпълнените проверки. В IMP-05A не е променян
production код. Корекциите са само в tests/docs:

1. Твърдите WP/WC/theme paths са заменени с общи конфигурируеми source paths и
   конкретна BLOCKED грешка при липса.
2. eur-backend/eur-concurrency fixtures вече подават checkout_classic като
   calculation context за Card; checkout_card остава submission канал.
3. Добавен е липсващият esc_attr double за реалното gateway form rendering.
4. Activation тестът използва реалния plugin_basename, а не директория jetcredit,
   когато checkout-ът се казва jet-woo.
5. Cart DOM fixture чака завършилата начална discovery заявка преди click.
6. React harness използва react-dom/test-utils.act при React 18.2, където React.act липсва.
7. Историческите mail fixtures съдържат синтетични произволно точни проценти.
   Adapter-ът изчислява валидната нормализирана Basket вноска; напр. измисленият
   0.8113569137191172% дава исторически 109.75, а 0.81% дава 109.73.
   JSON goldens не са променяни. Първо се проверяват immutable историческите
   bytes; после старият и новият builder се сравняват със същите валидни финансови
   входове. Адаптира се само числото във вноската, без промяна на label/header/encoding
   или останалите bytes. Формулите имат отделни backend и baseline проверки.
8. Новият final-integration.php изпълнява всички owner Basket комбинации през
   истинските selector/AJAX/HMAC/Cart-Order validators с изолирани effects.

## 5. Приемателни сценарии

Конфигурация: 82/84 — 0%, 10 месеца; 83 — 1%, 10 месеца;
другите — стандартни JET 1.40% и Card 1.00%. Сума 1000 EUR, без първоначална вноска.

| Сценарий за 10 месеца | JET | Card |
|---|---|---|
| 82 + 84 | 0%, допустим | 0%, допустим |
| 82 + 83 | different_rates | different_rates |
| 84 + 83 | different_rates | different_rates |
| 82 + 84 + 83 | different_rates | different_rates |
| 83 с quantity 2 | 1%, допустим | 1%, допустим |
| 83 + стандартен продукт | different_rates | 1%, допустим |

За 82+83 началните 10 са недопустими и discovery намира 3; изрична промяна към 10
се отказва без замяна; валидна корекция към 6 отново получава HMAC оферта.
Тези сценарии са изпълнени за Cart, Classic и Blocks, независимо за двата канала,
при спазени останали финансови ограничения. Това са локални tests, не owner E2E.

## 6. Пълна таблица от окончателното изпълнение

37 команди дават **36 PASS и 1 BLOCKED**. Числата за assertions по-долу са собствените
добавени проверки на suite-а; включените базови suites не се броят повторно.
Общо **5205 отчетени assertions**, плюс самостоятелни Product/Cart проверки и
24 concurrency сценария без отделен брой assertions. duplicate/manual означават съответните
JET_TEST_DUPLICATE_SCRIPT/JET_TEST_MANUAL flags.

| Test / вариант | Резултат | Assertions |
|---|---|---:|
| `basket-eligibility.php` | PASS | 304 |
| `basket-offers.php` | PASS | 315 |
| `cart-eligibility.php` | PASS | 103 |
| `checkout-eligibility.php` | PASS | 98 |
| `blocks-eligibility.php` | PASS | 88 |
| `final-integration.php` | PASS | 82 |
| `eur-backend.php` | PASS | 207 |
| `eur-offers.php` | PASS | 160 |
| `financial-consistency.php` | PASS | 63 |
| `eur-blocks.php` | PASS | 10 |
| `email-routing.php` | PASS | 682 |
| `checkout-email-routing.php` | PASS | 972 |
| `optional-recipient.php` | PASS | 1651 |
| `payment-method-title.php` | PASS | 24 |
| `final-remediation.php` | PASS | 17 |
| `counter-cache.php` | PASS | 12 |
| `application-counter.php` | PASS | 74 |
| `eur-concurrency.php` | PASS (4 сценария) | не отчита |
| `email-concurrency.php` | PASS (2 сценария) | не отчита |
| `checkout-email-concurrency.php` | PASS (10 сценария) | не отчита |
| `manual-concurrency.php` | PASS (8 сценария) | не отчита |
| `product-submission.php (Product)` | PASS | не отчита |
| `product-submission.php (Cart)` | PASS | не отчита |
| `cart-eligibility.cjs` | PASS | 67 |
| `checkout-eligibility.cjs` | PASS | 46 |
| `blocks-eligibility.cjs` | PASS | 92 |
| `eur-frontend.cjs` | PASS | 104 |
| `classic-financial.cjs` | PASS | 34 |
| `blocks-visual.cjs` | BLOCKED | — |
| `product-submission.cjs (Product)` | PASS | не отчита |
| `product-submission.cjs (Product, duplicate)` | PASS | не отчита |
| `product-submission.cjs (Product, manual)` | PASS | не отчита |
| `product-submission.cjs (Product, duplicate, manual)` | PASS | не отчита |
| `product-submission.cjs (Cart)` | PASS | не отчита |
| `product-submission.cjs (Cart, duplicate)` | PASS | не отчита |
| `product-submission.cjs (Cart, manual)` | PASS | не отчита |
| `product-submission.cjs (Cart, duplicate, manual)` | PASS | не отчита |

Допълнително:
- PHPCompatibilityWP 2.1.8 / PHPCompatibility 9.3.5 / PHPCS 3.13.5:
  **PASS**, testVersion=7.4, 18 runtime PHP файла, exit 0.
- PHP 8.3 lint: **PASS**, 50 PHP файла.
- Node syntax: **PASS**, 19 JS/CJS файла.
- Bash syntax на build-release.sh: **PASS**; builder не е изпълняван.
- Baseline/protected-code сравнения: **PASS**, включително неизменните JSON goldens
  и Composer lock. Това не е native PHP 7.4 runtime тест.

## 7. Git и ограничения

`git diff --check`: **PASS**. Следите от предходните IMP етапи са запазени.
Няма commit/push/tag, version bump, ZIP, deployment, промени по магазина,
WP/WC инсталация, реални банкови/email заявки или промени по системната PHP конфигурация.
Съществуващият WP/WC source и чуждите node_modules са използвани само за четене.

Пълен `git status --porcelain=v1 --untracked-files=all`:

```text
 M class-jet-card-payment-gateway-blocks.php
 M class-jet-payment-gateway-blocks.php
 M css/jetcredit_cart.css
 M includes/class-card-jet-payment-gateway.php
 M includes/class-jet-payment-gateway.php
 M includes/functions.php
 M includes/jet-verified-offer.php
 M includes/jet_calculate.php
 M js/jetcredit_blocks.js
 M js/jetcredit_cart.js
 M js/jetcredit_checkout.js
 M js/jetcredit_offers.js
 M tests/blocks-visual.cjs
 M tests/checkout-email-routing.php
 M tests/classic-financial.cjs
 M tests/counter-cache.php
 M tests/email-routing.php
 M tests/eur-backend.php
 M tests/eur-bootstrap.php
 M tests/eur-concurrency.php
 M tests/eur-frontend.cjs
 M tests/eur-regression-fixtures.php
 M tests/final-remediation.php
 M tests/financial-consistency.php
 M tests/financial-order-bootstrap.php
 M tests/product-submission.cjs
?? tests/IMP-05A-report.md
?? tests/README.md
?? tests/basket-bootstrap.php
?? tests/basket-eligibility.php
?? tests/basket-offers.php
?? tests/blocks-eligibility.cjs
?? tests/blocks-eligibility.php
?? tests/blocks-fixture.cjs
?? tests/cart-eligibility.cjs
?? tests/cart-eligibility.php
?? tests/checkout-eligibility.cjs
?? tests/checkout-eligibility.php
?? tests/final-integration.php
?? tests/frontend-fixture.cjs
?? tests/source-paths.cjs
?? tests/source-paths.php
```
