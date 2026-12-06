// The home app's id (target §21, "Home"): what the page registers it under and what the server offers as the install's
// default. Data only: the server and the page import it.

import { homePlugin } from "./plugin.ts";

/** The home app's id (`appView`'s `app`): made here, where the app's registration and the server's offer take it. */
export const HOME_APP = homePlugin.app("app");
