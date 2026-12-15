// The login import's web contract (`@earendil-works/p4/v1/web/login-import`, target §18): its component, as a token.
// Its implementation comes with the plugin's web facet (`Components`).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const loginImportWeb = plugin("pi.login-import");

/** The owner's import of logins found where the server runs; nothing for anyone else. */
export const ImportLogins = loginImportWeb.component<Record<never, never>>("import-logins");
