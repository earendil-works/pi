// The sign-in plugin's page contract (`@earendil-works/p4/v1/web/sign-in`, target §10): signing the page out, the
// account menu's Sign out. It ends the sign-in this page started with (the page's entry keeps that token in this tab's
// `PAGE_SIGN_IN_STORAGE`), not whatever the origin's storage keeps now: another tab may have kept a new token since, or
// forgotten it. The sign-in ends on the server first, at `SIGN_OUT_PATH` over HTTP (ending it closes the page's link,
// so an answer over that link would be lost); then the page forgets its token, only while it is still the one kept, and
// loads again. A sign-in the server no longer knows (401) is as good as ended. `pageSignIn` answers that sign-in's id.
// Browser only.

import {
	type Context,
	forbidden,
	forgetSignIn,
	PAGE_SIGN_IN_STORAGE,
	SIGN_OUT_PATH,
	type SignInId,
} from "@earendil-works/p4/v1";
import { signInOf } from "./contract.ts";

/**
 * Ends the page's sign-in on the server, then forgets its token (unless another tab kept a new one) and loads the page
 * signed out. Rejects, the page still signed in, with Chord's `forbidden` when the server refuses to end it (a
 * sign-in another authenticator issued), else with an error when the server could not be reached or failed.
 */
export async function signOut(context: Context): Promise<void> {
	const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
	if (token !== null) {
		const response = await fetch(SIGN_OUT_PATH, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
			signal: context.abortSignal,
		});
		if (response.status === 403) throw forbidden("p4: the server can't end this sign-in");
		if (!response.ok && response.status !== 401) throw new Error(`p4: signing out failed (${response.status})`);
		forgetSignIn(token);
	}
	location.reload();
}

/**
 * The id of the sign-in this page started with (its token kept in this tab's `PAGE_SIGN_IN_STORAGE`), `undefined`
 * signed out: how the page tells its own among a person's sign-ins (`/me`).
 */
export function pageSignIn(): SignInId | undefined {
	const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
	return token === null ? undefined : signInOf(token);
}
