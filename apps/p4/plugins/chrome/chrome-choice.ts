// What an app with `frame: "app"` said about the chrome (`useChrome`, `/v1/web/chrome`), passed from the hook to the
// chrome's frame (`frame.tsx`): the chrome plugin's own, not part of its contract, which offers `useChrome` alone.

import { namedContext } from "@earendil-works/p4/v1/web";
import { chromePlugin } from "./plugin.ts";

/**
 * The frame's setter of what an app with `frame: "app"` said (`useChrome`): shown, hidden, or `undefined` once the app
 * that said it went; none outside the chrome's frame. The chrome's frame provides it; named, so every copy of the
 * chrome's contract reads the one the frame provides.
 */
export const ChromeChoice = namedContext<((visible: boolean | undefined) => void) | undefined>(
	chromePlugin.id("chrome-choice"),
	undefined,
);
