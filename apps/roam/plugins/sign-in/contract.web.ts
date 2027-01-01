// The sign-in plugin's page contract (`@earendil-works/pi-roam/v1/web/sign-in`, target §10): signing the page out, and
// "Sign in another device" and, on an iPhone, "Add to home screen" for the screens that offer them.
// It ends the sign-in this page started with (kept in this tab's `PAGE_SIGN_IN_STORAGE`), not what the origin's storage
// keeps now: another tab may have kept a new token since, or forgotten it. The sign-in ends on the server first, over
// HTTP (ending it closes the page's link, so an answer over that link would be lost); then the page forgets its token,
// only while it is still the one kept. A 401 is as good as ended. An answer naming where to leave to (a relay's path,
// `sign-out.ts`) is followed instead of a reload. Browser only.

import {
	type Context,
	forbidden,
	forgetSignIn,
	PAGE_SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	type SignInId,
} from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { signInOf } from "./contract.ts";
import { signInPlugin } from "./plugin.ts";

/**
 * "Sign in another device": a one-time link for the person on the page (`MySignIns.linkDevice`), shown with Copy and a
 * QR code to take to the other device, and a button making a new one. `start` says how it opens: `"hint"` (the
 * default) with what a link does and a button making the first, `"link"` with a link made at once (a screen opened to
 * show one) when the Pi has a host name; without one no link reaches another device, so the ways other plugins offer
 * (`PublicAddressParts` at `device`) come first and a link for another browser on this device waits for a press. Drawn by Your settings' Sign in another device and the public address's Settings.
 */
export const SignInAnotherDevice = plugin(signInPlugin.name).component<{ readonly start?: DeviceLinkStart }>(
	"sign-in-another-device",
);

/**
 * "Add to home screen" on an iPhone or iPad: what it does and the button to the page with the steps
 * (`HOME_SCREEN_PATH`), where the icon gets the start that signs it in. The chrome draws it in Your settings.
 */
export const AddToHomeScreen = plugin(signInPlugin.name).component<Record<never, never>>("add-to-home-screen");

/** How "Sign in another device" opens (see `SignInAnotherDevice`). */
export type DeviceLinkStart = "hint" | "link";

/**
 * Ends the page's sign-in on the server, then forgets its token (unless another tab kept a new one) and loads the page
 * signed out, or the path the server names to leave by. Rejects, the page still signed in, with Chord's `forbidden` when the server refuses to end it (a
 * sign-in another authenticator issued), else with an error when the server could not be reached or failed.
 */
export async function signOut(context: Context): Promise<void> {
	const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
	let leave: string | undefined;
	if (token !== null) {
		const response = await fetch(SIGN_OUT_PATH, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
			signal: context.abortSignal,
		});
		if (response.status === 403) throw forbidden("pi-roam: the server can't end this sign-in");
		if (!response.ok && response.status !== 401) throw new Error(`pi-roam: signing out failed (${response.status})`);
		if (response.status === 200) leave = leaveOf(await response.json().catch(() => undefined));
		forgetSignIn(token);
	}
	if (leave === undefined) location.reload();
	else location.assign(leave);
}

/** The path a sign-out's answer names to leave by: a path on this origin only (no other origin, at a trust boundary). */
function leaveOf(answer: unknown): string | undefined {
	const leave = (answer as { readonly leave?: unknown } | undefined)?.leave;
	// `//` and `/\` start another origin's address.
	return typeof leave === "string" && /^\/(?![/\\])/.test(leave) ? leave : undefined;
}

/**
 * The id of the sign-in this page started with (its token kept in this tab's `PAGE_SIGN_IN_STORAGE`), `undefined`
 * signed out: how the page tells its own among a person's sign-ins (the person's own modal route).
 */
export function pageSignIn(): SignInId | undefined {
	const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
	return token === null ? undefined : signInOf(token);
}
