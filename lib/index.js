/**
 * Host half of the sidebar-fold bundle. Pure UI plugin: the sidebar list is the
 * browser half (`exports["./client"]`, discovered through `dsh.client`), so the
 * node half only needs an empty apply.
 */

/** Host plugin body — no host-side behavior for the sidebar list plugin. */
export function apply() {}
