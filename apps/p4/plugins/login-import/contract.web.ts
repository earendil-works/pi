// The login import's web contract (`/v1/web`, target §18): the component it offers others, a token the base bundle
// carries; its implementation comes with the plugin's web facet (`Components`). `ImportLogins`: the owner's card that
// finds the logins on the Pi's machines and imports the ones they pick (the home app shows it beside its first-login
// card; a first-run screen embeds it).

import { plugin } from "@earendil-works/p4/v1/web";

/** The plugin's names on the page: its component token. */
const loginImportWeb = plugin("p4.login-import");

/** The owner's import of logins found on the Pi's machines; nothing for anyone else. */
export const ImportLogins = loginImportWeb.component<Record<never, never>>("import-logins");
