<?php
/** Read source files only; never bootstrap a WordPress installation. */
function jet_test_source_file( $system, $relative ) {
	$variable = 'wp' === $system ? 'JET_TEST_WP_ROOT' : 'JET_TEST_WC_ROOT';
	$default = 'wp' === $system ? dirname( __DIR__, 4 ) : dirname( __DIR__, 2 ) . '/woocommerce';
	$path = rtrim( getenv( $variable ) ?: $default, '/\\' ) . '/' . $relative;
	if ( ! is_file( $path ) ) {
		throw new RuntimeException( 'BLOCKED: missing ' . $system . ' source ' . $relative . '; set ' . $variable . ' to the approved source tree (see tests/README.md).' );
	}
	return $path;
}
