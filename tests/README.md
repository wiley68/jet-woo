# Local regression tests

Tests use synthetic data and intercepted mail/order/database services. The WP/WC
trees below supply source files only: do not load `wp-load.php`, connect to a shop,
or run the real MySQL test without separate authorization.

## Source paths

Set these explicitly; the historical plugin-in-WordPress layout remains the default:

```bash
export JET_TEST_WP_ROOT=/path/to/wordpress
export JET_TEST_WC_ROOT=/path/to/woocommerce
export NODE_PATH=/path/to/existing/test/node_modules
```

Optional overrides: `JET_TEST_JQUERY` is a single jQuery file;
`JET_TEST_STOREFRONT_ROOT` contains the approved Storefront `style.css`.
`JET_TEST_SOURCE_ROOT` has a different purpose: it selects historical JetCredit
code for frozen-fixture provenance tests, not WordPress/WooCommerce sources.

IMP-05A reused these existing, read-only sources, with no new shop or WP bootstrap:

| Source | Observed version | Local root |
|---|---|---|
| WordPress | 7.1.3 | `/home/wiley/integration/uni-woo-home/wordpress` |
| WooCommerce | 11.2.1 | `$JET_TEST_WP_ROOT/wp-content/plugins/woocommerce` |
| jsdom | 20.0.3 | `/home/wiley/projects/uni-woo-old/node_modules` |
| React / React DOM | 18.2.0 / 18.2.0 | Same node_modules |
| Playwright | 1.42.1 | Same node_modules |

The PHP tests need WC `includes/class-wc-checkout.php` (six native copy methods),
`src/StoreApi/Payments/{PaymentContext,PaymentResult}.php` and `src/StoreApi/Legacy.php`.
WP source tests need `wp-includes/{plugin,class-wp-hook,cache,option}.php` and their
local includes. DOM tests use `wp-includes/js/jquery/jquery.min.js`.
Classic JS also reads WC `assets/js/frontend/checkout.js`; visuals read
`assets/client/blocks/checkout.css` and Storefront `style.css`.
Use complete approved source trees, not hand-written replacements for these APIs.

The release readme records WordPress 7.1.4 as a previous tested configuration;
this run used the available 7.1.3 source. It does not re-certify 7.1.4 or the minimum
WP/WC versions. Storefront's required reference version was not recorded and must
be supplied by the owner with provenance before visual parity can be certified.

## Dependency recovery

This repository has no npm manifest or lock file. No npm install, lock generation,
global install or browser download was performed. `NODE_PATH` reused installed
packages; their exact versions also occur in the other project's lock file, which
is not adopted as JetCredit's dependency specification. RELEASE.md mentions jsdom
26; the successful DOM run here used 20.0.3 and must be reported as such.

Minimal proposal for a reproducible JS environment: restore the original JetCredit
test manifest/lock. If unavailable, review a test-only manifest/lock pinning the
four observed packages above (or an explicitly approved jsdom 26 version), then use
`npm ci --ignore-scripts`. Do not create or install this proposal automatically.

The existing Composer lock was restored with scripts and plugins disabled:

```bash
COMPOSER_HOME=/tmp/jet-composer-home COMPOSER_CACHE_DIR=/tmp/jet-composer-cache \
  php /path/to/composer.phar install --no-interaction --no-scripts --no-plugins --prefer-dist
```

No dependency versions or lock files changed. `vendor/` is ignored and excluded
from the release manifest. For PHP 7.4 static compatibility, run from the repo:

```bash
php vendor/bin/phpcs --standard=PHPCompatibilityWP \
  --runtime-set installed_paths "$PWD/vendor/phpcompatibility/php-compatibility,$PWD/vendor/phpcompatibility/phpcompatibility-wp,$PWD/vendor/phpcompatibility/phpcompatibility-paragonie" \
  --runtime-set testVersion 7.4 --extensions=php \
  includes jetcredit.php class-jet-payment-gateway-blocks.php class-jet-card-payment-gateway-blocks.php uninstall.php
```

This isolates compatibility from unrelated legacy WPCS style findings. It is not
runtime execution under PHP 7.4. Separate-worker tests additionally need `pcntl`
and `pdo_sqlite`; no system PHP configuration was changed.

## Run

Dependency-free eligibility checks:

```bash
php tests/basket-eligibility.php
php tests/basket-offers.php
php tests/cart-eligibility.php
php tests/checkout-eligibility.php
php tests/blocks-eligibility.php
php tests/final-integration.php
node tests/cart-eligibility.cjs
node tests/checkout-eligibility.cjs
node tests/blocks-eligibility.cjs
```

With the source paths and existing JS dependencies configured:

```bash
php tests/eur-backend.php
php tests/eur-offers.php
php tests/financial-consistency.php
php tests/eur-blocks.php
php tests/email-routing.php
php tests/checkout-email-routing.php
php tests/optional-recipient.php
php tests/payment-method-title.php
php tests/final-remediation.php
php tests/counter-cache.php
php tests/application-counter.php
php tests/product-submission.php
JET_TEST_CART=1 php tests/product-submission.php
node tests/eur-frontend.cjs
php tests/classic-form.php > /tmp/jet-classic-form.html
JET_CLASSIC_HTML=/tmp/jet-classic-form.html node tests/classic-financial.cjs
node tests/product-submission.cjs
JET_TEST_CART=1 node tests/product-submission.cjs
```

Product/Cart DOM variants also accept `JET_TEST_DUPLICATE_SCRIPT=1` and
`JET_TEST_MANUAL=1`, separately or together. Separate-worker suites are
`eur-concurrency.php`, `email-concurrency.php`, `checkout-email-concurrency.php`
and `manual-concurrency.php` (temporary SQLite doubles only).

If the PHP CLI lacks `pdo_sqlite`, a matching Ubuntu package can supply the
extension for the test process. Verify the package checksum and extract it into
a temporary directory with `dpkg-deb -x`. IMP-05A used Ubuntu
`php8.3-sqlite3` 8.3.6-0ubuntu0.24.04.13 amd64 with PHP API 20230831, loaded
with `php -d extension=/path/to/pdo_sqlite.so tests/eur-concurrency.php`.
Use the same option for the other three suites.

Visuals require the approved Storefront source and an existing compatible Chromium.
Where subprocess restrictions apply, prepare the two source inputs separately:

```bash
php tests/classic-form.php > /tmp/jet-classic-form.html
git show adb74f355cd3384ac2a41644f12097c84aebe3be:css/jetcredit_checkout.css > /tmp/jet-reference-checkout.css
JET_CLASSIC_HTML=/tmp/jet-classic-form.html \
JET_TEST_REFERENCE_CSS=/tmp/jet-reference-checkout.css \
JET_TEST_STOREFRONT_ROOT=/path/to/approved/storefront \
JET_TEST_BROWSER=/path/to/existing/chromium node tests/blocks-visual.cjs
```

The visual harness blocks external resources. Do not substitute a live shop,
download an arbitrary theme/browser, or silently replace a missing reference.
Do not run `release-builder.py` under a no-ZIP task: it creates synthetic ZIPs.

## Historical mail fixtures

Frozen JSON files remain unchanged. Their synthetic installments imply rates such
as `0.8113569137191172`, whereas Basket eligibility uses two decimal percentages.
The adapter derives the valid normalized installment (e.g. 109.73 instead of the
historical synthetic 109.75). Tests first reproduce the immutable historical
message, then compare the historical and current builders at verified financial
inputs. Only the expected monthly numeric value is adapted; labels, separators,
headers, encoding and the remaining protocol bytes stay strictly checked.
Product fixtures retain the original coefficient behavior. The financial formula
itself is checked separately by the backend regressions and baseline audit.
