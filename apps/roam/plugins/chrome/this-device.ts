// Whether Pi can go onto this device as an icon of its own, and how (`me-this-device.tsx`): by the steps of an iPhone,
// or by the browser's own prompt or menu. Nothing to offer in a browser that can't (Firefox on a computer; Safari on a
// Mac, whose Dock app would open signed out), and where Pi is no page in a browser's tab: in an app's window already, in
// another page's frame, and in a host that keeps the sign-in (the macOS and Windows apps, the Radius shell).

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { HostKeepsSignIn } from "./contract.web.ts";

/** How Pi goes onto a device, by its browser: on a phone or tablet to the home screen, on a computer as an app. */
export type DeviceWay = "iphone" | "android" | "chrome" | "edge";

/** The device's browser, as `navigator` says it. */
type Browser = Pick<Navigator, "userAgent" | "maxTouchPoints" | "platform">;

/**
 * The way for `browser`, `undefined` for one that has none. An iPad says that it is a Mac, Chrome on Android with "Desktop site" on that it runs on Linux
 * (its platform stays Android's), and Opera says Chrome too.
 */
export function deviceWay({ userAgent, maxTouchPoints, platform }: Browser): DeviceWay | undefined {
	if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "iphone";
	if (/Android|Linux armv81/.test(`${userAgent} ${platform}`)) return "android";
	if (/\bEdg\//.test(userAgent)) return "edge";
	return /Chrome\//.test(userAgent) && !/\bOPR\//.test(userAgent) ? "chrome" : undefined;
}

/**
 * The way for this page's device; `undefined` where there is nothing to offer (see the file's head). Read once for the
 * component's life: a tab that becomes an app's window meanwhile keeps what it says.
 */
export function useDeviceWay(): DeviceWay | undefined {
	const [way] = useState(() => (isInTab() ? deviceWay(navigator) : undefined));
	return useRegistry(HostKeepsSignIn) === true ? undefined : way;
}

/** Whether a device of `way` is a phone or tablet, where Pi goes onto the home screen; else it is a computer. */
export function isPhoneWay(way: DeviceWay): boolean {
	return way === "iphone" || way === "android";
}

/** The display modes of an app's window. */
const APP_MODES = ["standalone", "window-controls-overlay", "minimal-ui"];

/** Whether the page is a tab of a browser. */
function isInTab(): boolean {
	return window.top === window && !APP_MODES.some((mode) => matchMedia(`(display-mode: ${mode})`).matches);
}
