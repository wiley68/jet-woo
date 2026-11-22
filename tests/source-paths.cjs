/* Source files only; no WordPress bootstrap, package installation or network access. */
const fs = require('node:fs');
const path = require('node:path');
function file(root, relative, variable) {
	const filename = path.resolve(root, relative);
	if (!fs.existsSync(filename)) throw new Error(`BLOCKED: missing source ${relative}; set ${variable} (see tests/README.md).`);
	return filename;
}
const wp = relative => file(process.env.JET_TEST_WP_ROOT || path.resolve(__dirname, '../../../..'), relative, 'JET_TEST_WP_ROOT');
const wc = relative => file(process.env.JET_TEST_WC_ROOT || path.resolve(__dirname, '../../woocommerce'), relative, 'JET_TEST_WC_ROOT');
const jquery = () => process.env.JET_TEST_JQUERY ? file(process.env.JET_TEST_JQUERY, '', 'JET_TEST_JQUERY') : wp('wp-includes/js/jquery/jquery.min.js');
const storefront = () => file(process.env.JET_TEST_STOREFRONT_ROOT || path.resolve(__dirname, '../../../themes/storefront'), 'style.css', 'JET_TEST_STOREFRONT_ROOT');
module.exports = { wp, wc, jquery, storefront };
