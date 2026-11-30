// A sign-in link's page (the owner link's; ERNDL-1247's invite links too): its script posts the token from the URL's
// fragment (never sent to a server by the browser itself) to the provider's route, keeps the sign-in token it answers
// in `localStorage` (origin-scoped: scheme, host and port; no cookie) and opens Pi.

import type { HttpResponse } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/** Where the page keeps the sign-in's token (the base's `SIGN_IN_STORAGE`). */
const SIGN_IN_STORAGE = "p4.sign-in";

/** A link's page at `path`: its script (the response's nonce) posts the fragment's token there, keeps the answer. */
export function linkPage(path: string, nonce: string): string {
	return [
		`<!doctype html><title>Pi</title><p id=status>${messages("signingIn")}</p>`,
		`<script nonce="${nonce}">`,
		"const token = location.hash.slice(1); history.replaceState(null, '', location.pathname);",
		`fetch(${JSON.stringify(path)}, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) })`,
		"  .then((r) => r.ok ? r.json() : undefined)",
		`  .then((answer) => { if (answer?.token) { localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, answer.token); location.replace('/'); }`,
		`    else document.getElementById('status').textContent = ${JSON.stringify(messages("linkUsed"))}; });`,
		"</script>",
	].join("\n");
}

/** The answer a redeemed link gets: the issued sign-in's token, which the page keeps. */
export function tokenAnswer(token: string): HttpResponse {
	return { kind: "json", value: { token } };
}
