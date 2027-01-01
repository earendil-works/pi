// What the server's pages for a home screen (`home-screen-page.ts`) and Pi's own page (`home-screen-button.tsx`) share.

import { signInPlugin } from "./plugin.ts";

/**
 * Where a press on Pi's page leaves its mark for the page with the steps (`sessionStorage`: this tab's, and only this
 * origin writes it), so that page makes a start at once: taken away as it is read.
 */
export const HOME_SCREEN_PRESSED = signInPlugin.id("home-screen-pressed");
