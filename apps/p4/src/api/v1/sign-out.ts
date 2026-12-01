// Signing the page out (`/v1/web`, target §10): the account menu's Sign out. The sign-in ends on the server first, at
// `SIGN_OUT_PATH` over HTTP (ending it closes the page's link, so an answer over that link would be lost); then the page
// forgets its token and loads again, signed out. A sign-in the server no longer knows (401) is as good as ended. Browser
// only.

import { type Context, SIGN_IN_STORAGE, SIGN_OUT_PATH } from "./index.ts";

/**
 * Ends the page's sign-in on the server, then forgets the token and loads the page signed out; rejects, the page still
 * signed in, when the server could not be reached or refused for another reason.
 */
export async function signOut(context: Context): Promise<void> {
	const token = localStorage.getItem(SIGN_IN_STORAGE);
	if (token !== null) {
		const response = await fetch(SIGN_OUT_PATH, {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
			signal: context.abortSignal,
		});
		if (!response.ok && response.status !== 401) throw new Error(`p4: signing out failed (${response.status})`);
		// Another tab may have kept a new token meanwhile (storage is the origin's): that one stays.
		if (localStorage.getItem(SIGN_IN_STORAGE) === token) localStorage.removeItem(SIGN_IN_STORAGE);
	}
	location.reload();
}
