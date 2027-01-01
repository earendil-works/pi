// The chrome's contexts for the drawing app's choices, which the contract's hooks read (`useChrome`, `usePhoneNavigation`).
// Frozen: plugins built with the contract read them by these names, so only optional fields join them.

import { namedContext } from "@earendil-works/pi-roam/v1/web";
import type { PhoneNavigation } from "./contract.web.ts";
import { chromePlugin } from "./plugin.ts";

/**
 * The frame's setter of what an app with `chrome: "app"` said (`useChrome`): shown, hidden, or `undefined` once the app
 * that said it went; none outside the chrome's frame. The chrome's frame provides it; named, so every copy of the
 * chrome's contract reads the one the frame provides.
 */
export const ChromeChoice = namedContext<((visible: boolean | undefined) => void) | undefined>(
	chromePlugin.id("chrome-choice"),
	undefined,
);

/** The title bar's setter while a shared phone bar can take the app's navigation. */
export const SharedPhoneBar = namedContext<((navigation: PhoneNavigation | undefined) => void) | undefined>(
	chromePlugin.id("shared-phone-bar"),
	undefined,
);
