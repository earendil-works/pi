// A sign-in link's page (the owner link's and invite links'): its script posts the token from the URL's fragment (never
// sent to a server by the browser itself) to the provider's route, keeps the sign-in token it answers in `localStorage`
// (origin-scoped: scheme, host and port; no cookie) and opens the place it answers. The owner link's page, refused,
// falls back to the sign-in the browser keeps; an invite link's page sends it with the post, and asks a newcomer their
// name first, when the route answers that it asks. The page is plain HTML before any sign-in (no page bundle), so it
// links the page's own stylesheets (its fonts and the brand's tokens, the stable files every page of p4 links) and the
// provider's `link.css` (`linkStylesheet`), which sets it in Elanor's tokens: the CSP allows stylesheets only from the
// origin, no inline style.

import { SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import type { HttpResponse, HttpRoute } from "@earendil-works/p4/v1/server";
import type { RefusalReason } from "../things/contract.server.ts";
import { messages } from "./messages.ts";

/** The page's storage key, as script text. */
const STORAGE = JSON.stringify(SIGN_IN_STORAGE);

/**
 * The base's route that answers whether a bearer token still signs in (200, else 401), at the stable path the base
 * serves it (the page asks it before each reconnect).
 */
const SIGNED_IN = "/_p4/signed-in";

/**
 * The owner link's page at `path`: its script (the response's nonce) posts the fragment's token there, keeps the
 * sign-in token the answer brings and opens the place the answer names. A link refused (used up, expired) falls back to
 * the sign-in the browser keeps: while the server still accepts it (`SIGNED_IN`), the page opens Pi with it, so a
 * person who opens their link again finds Pi; else it says the link is used up. The link is always tried first, so a
 * valid one is used up and its sign-in kept, as at a first use.
 */
export function linkPage(path: string, nonce: string): string {
	return page(nonce, `<p id=status>${messages("signingIn")}</p>`, [
		...prelude(path),
		`const used = () => { status.textContent = ${JSON.stringify(messages("linkUsed"))}; };`,
		"const fallBack = () => !kept ? used() :",
		`  fetch(${JSON.stringify(SIGNED_IN)}, { headers: { authorization: 'Bearer ' + kept } })`,
		"    .then((r) => r.ok ? location.replace('/') : used(), used);",
		`const done = (answer) => { if (answer?.token) localStorage.setItem(${STORAGE}, answer.token);`,
		"  if (answer?.open) location.replace(answer.open);",
		"  else fallBack(); };",
		"post({ token }).then(done);",
	]);
}

/**
 * An invite link's page at `path`: as `linkPage`, with the browser's own sign-in token as a bearer token when it keeps
 * one (an invite link puts a person signed in already in as themself). When the answer asks for a name (a newcomer),
 * it shows "Your name", offering the inviter's note, and posts the token again with the name typed, trimmed. A refusal
 * (403 with its reason) is worded by its reason; any other failure says to try again.
 */
export function inviteLinkPage(path: string, nonce: string): string {
	const body = [
		`<p id=status>${messages("signingIn")}</p>`,
		"<form id=join hidden>",
		`<label for=name>${messages("yourName")}</label>`,
		"<input id=name name=name required maxlength=200 autocomplete=name>",
		`<p class=hint>${messages("yourNameHint")}</p>`,
		`<button type=submit>${messages("join")}</button>`,
		"</form>",
	].join("\n");
	return page(nonce, body, [
		...prelude(path),
		"if (kept) headers.authorization = 'Bearer ' + kept;",
		"const form = document.getElementById('join');",
		"const name = document.getElementById('name');",
		`const done = (answer) => { if (answer?.token) localStorage.setItem(${STORAGE}, answer.token);`,
		"  if (answer?.open) { location.replace(answer.open); return; }",
		"  if (answer?.ask) { status.hidden = true; form.hidden = false; name.value = answer.ask.note; name.focus();",
		"    form.querySelector('button').disabled = false; return; }",
		`  const refusals = ${JSON.stringify(refusals())};`,
		"  form.hidden = true; status.hidden = false;",
		`  status.textContent = refusals[answer?.refused] ?? ${JSON.stringify(messages("linkFailed"))}; };`,
		"form.addEventListener('submit', (event) => { event.preventDefault();",
		"  const typed = name.value.trim(); if (typed === '') return;",
		"  form.querySelector('button').disabled = true; post({ token, name: typed }).then(done); });",
		"post({ token }).then(done);",
	]);
}

/** Each refusal's words on an invite link's page, by its reason. */
function refusals(): { readonly [R in RefusalReason]: string } {
	return {
		invalid: messages("refusedInvalid"),
		expired: messages("refusedExpired"),
		gone: messages("refusedGone"),
		inviter: messages("refusedInviter"),
		guestsOut: messages("refusedGuestsOut"),
		groupGone: messages("refusedGroupGone"),
	};
}

/** The route of the link pages' stylesheet, `link.css` beside each provider's page: public, cached for a day. */
export const linkStylesheet: HttpRoute = async () => ({
	kind: "bytes",
	mime: "text/css; charset=utf-8",
	size: STYLESHEET.length,
	inline: true,
	read: async (offset, length) => STYLESHEET.subarray(offset, offset + length),
	headers: { "Cache-Control": "public, max-age=86400" },
});

/** The answer a redeemed link gets: the sign-in's token to keep (none for a browser signed in already), where to go. */
export function linkAnswer(open: string, token?: string): HttpResponse {
	return { kind: "json", value: token === undefined ? { open } : { token, open } };
}

/** The stylesheets every page of p4 links (the base serves them at these stable paths): Inter, the brand's tokens. */
const PAGE_STYLESHEETS = ["/fonts/inter/index.css", "/tokens.css"];

/** Where a provider serves the stylesheet, relative to its page (`/_p4/sign-in/<name>/`). */
const LINK_STYLESHEET = "link.css";

/** A link page: `body` in a centred column, then `script` (its lines) with `nonce`. */
function page(nonce: string, body: string, script: readonly string[]): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		"<title>Pi</title>",
		...[...PAGE_STYLESHEETS, LINK_STYLESHEET].map((href) => `<link rel="stylesheet" href="${href}">`),
		`<main>${body}</main>`,
		`<script nonce="${nonce}">`,
		...script,
		"</script>",
	].join("\n");
}

/**
 * The script's start: the fragment's token read and dropped from the address, `status`, the sign-in the browser keeps
 * (`kept`, or `null`), `headers` and `post`.
 */
function prelude(path: string): string[] {
	return [
		"const token = location.hash.slice(1); history.replaceState(null, '', location.pathname);",
		"const status = document.getElementById('status');",
		`const kept = localStorage.getItem(${STORAGE});`,
		"const headers = { 'content-type': 'application/json' };",
		`const post = (body) => fetch(${JSON.stringify(path)}, { method: 'POST', headers, body: JSON.stringify(body) })`,
		// A refusal is a 403 that may say why (an invite's reason): read as JSON when it is.
		"  .then((r) => r.ok || r.status === 403 ? r.json().catch(() => undefined) : undefined, () => undefined);",
	];
}

/**
 * The link pages' look in Elanor's tokens (the `pi` brand's `/tokens.css`, both colour schemes by its variables), as
 * Elanor's own Field, Input and primary Button use them: a column centred on the canvas; the field and the button at
 * least 48 px high, a phone's touch target.
 */
const STYLESHEET = Buffer.from(`
/* The page's UI font as the page sets it (src/web/page.css): Inter, served by the base, over the brand's serif. */
:root { --semantic-font-family-ui: "Inter Variable", var(--primitive-font-family-sans-serif); }
body {
	margin: 0;
	min-block-size: 100dvh;
	display: grid;
	place-items: center;
	background: var(--semantic-color-background-canvas);
	color: var(--semantic-color-text-primary);
	font: var(--semantic-typography-ui-primary);
}
main {
	box-sizing: border-box;
	inline-size: min(100%, var(--semantic-dimension-size-max-width-modal));
	padding: var(--semantic-dimension-space-gap-large);
}
form { display: flex; flex-direction: column; gap: var(--semantic-dimension-space-gap-small); }
[hidden] { display: none !important; }
label { font: var(--semantic-typography-ui-label); }
.hint { margin: 0; font: var(--semantic-typography-ui-secondary); color: var(--semantic-color-text-secondary); }
input, button {
	box-sizing: border-box;
	min-block-size: var(--semantic-dimension-size-x-large);
	border-radius: var(--semantic-dimension-radius-small);
	font: var(--semantic-typography-ui-primary);
	padding-inline: var(--semantic-dimension-space-control-padding-inline-small);
}
input {
	inline-size: 100%;
	background: var(--semantic-color-background-fill-secondary);
	border: var(--semantic-dimension-border-width-default) solid var(--semantic-color-border-edge);
	color: var(--semantic-color-text-primary);
}
button {
	margin-block-start: var(--semantic-dimension-space-gap-small);
	border: 0;
	box-shadow: inset 0 0 0 var(--semantic-dimension-border-width-default) var(--semantic-color-border-edge);
	background: var(--semantic-color-background-fill-primary);
	color: var(--semantic-color-text-on-primary-fill);
	cursor: pointer;
}
button:hover:not(:disabled) { background: var(--semantic-color-background-fill-primary-hover); }
button:disabled { cursor: not-allowed; opacity: var(--semantic-number-opacity-disabled); }
`);
