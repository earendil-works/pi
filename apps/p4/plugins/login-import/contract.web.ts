// The login import's web contract (`@earendil-works/p4/v1/web/login-import`, target §18): the component it offers
// others, as a token; its implementation comes with the plugin's web facet (`Components`). `ImportLogins`: the owner's
// card that finds the logins where the server runs (the API keys in its login shell's environment and pi's auth.json)
// and imports the ones they pick (the home app shows it beside its first-login card; a first-run screen embeds it).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const loginImportWeb = plugin("pi.login-import");

/** The owner's import of logins found where the server runs; nothing for anyone else. */
export const ImportLogins = loginImportWeb.component<Record<never, never>>("import-logins");
