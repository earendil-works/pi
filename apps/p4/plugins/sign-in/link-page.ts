// A sign-in link's page (the owner link's and invite links'): its script posts the token from the URL's fragment (never
// sent to a server by the browser itself) to the provider's route, keeps the sign-in token it answers in `localStorage`
// (origin-scoped: scheme, host and port; no cookie) and opens the place it answers.

import { SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import type { HttpResponse } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/**
 * A link's page at `path`: its script (the response's nonce) posts the fragment's token there, with the browser's own
 * sign-in token as a bearer token when it keeps one (an invite link puts a person signed in already in as themself);
 * keeps the sign-in token the answer brings, if any, and opens the place the answer names.
 */
export function linkPage(path: string, nonce: string): string {
	const storage = JSON.stringify(SIGN_IN_STORAGE);
	return [
		`<!doctype html><title>Pi</title><p id=status>${messages("signingIn")}</p>`,
		`<script nonce="${nonce}">`,
		"const token = location.hash.slice(1); history.replaceState(null, '', location.pathname);",
		`const kept = localStorage.getItem(${storage});`,
		"const headers = { 'content-type': 'application/json' };",
		"if (kept) headers.authorization = 'Bearer ' + kept;",
		`fetch(${JSON.stringify(path)}, { method: 'POST', headers, body: JSON.stringify({ token }) })`,
		"  .then((r) => r.ok ? r.json() : undefined)",
		`  .then((answer) => { if (answer?.token) localStorage.setItem(${storage}, answer.token);`,
		"    if (answer?.open) location.replace(answer.open);",
		`    else document.getElementById('status').textContent = ${JSON.stringify(messages("linkUsed"))}; });`,
		"</script>",
	].join("\n");
}

/** The answer a redeemed link gets: the sign-in's token to keep (none for a browser signed in already), where to go. */
export function linkAnswer(open: string, token?: string): HttpResponse {
	return { kind: "json", value: token === undefined ? { open } : { token, open } };
}
