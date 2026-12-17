// A sign-in link's page (the owner link's and invite links'): posts the URL fragment's token, keeps the sign-in token.
// The token rides in the fragment, never sent to a server by the browser itself; an invite link through a relay
// carries it in the path instead (`<INVITE_PATH><token>`: a sign-in on the way may lose a fragment), which the page
// reads when there is no fragment. Either is dropped from the address at once. The sign-in token is kept in
// `localStorage` (origin-scoped, no cookie). The page posts with the browser's kept sign-in as a bearer token, so a
// refused link names the person still signed in and offers Pi (`/`): nobody asks for a fresh link they don't need.
// It is plain HTML before any sign-in (no page bundle), so it links the page's own stylesheets and the provider's
// `link.css`: the CSP allows stylesheets only from the origin, no inline style. The invite page links the page's
// stylesheets under the invite address (the base serves them there too), where a relay may let a request through that
// it lets nowhere else before a sign-in.

import { type Ctx, INVITE_PATH, type P4Principal, type PersonId, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import type { HttpResponse, HttpRoute } from "@earendil-works/p4/v1/server";
import { People, type RefusalReason } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/** The page's storage key, as script text. */
const STORAGE = JSON.stringify(SIGN_IN_STORAGE);

/**
 * The owner link's page at `path`: its script (the response's nonce) posts the fragment's token there, keeps the
 * sign-in token the answer brings and opens the place the answer names; a refusal says the link is used up, a request
 * that got no answer to read says to try again.
 */
export function linkPage(path: string, nonce: string): string {
	return page(nonce, PAGE_STYLESHEETS, "", [
		...prelude(path),
		`const done = (answer) => { if (answer?.token) localStorage.setItem(${STORAGE}, answer.token);`,
		"  if (answer?.open) { location.replace(answer.open); return; }",
		// No answer: the request failed (the network, the server), so the link may still be good.
		"  status.textContent = answer === undefined",
		`    ? ${JSON.stringify(messages("linkFailed"))} : ${JSON.stringify(messages("linkUsed"))}; still(answer); };`,
		"post({ token }).then(done);",
	]);
}

/**
 * An invite link's page at `path`: as `linkPage` (an invite link puts a person signed in already in as themself).
 * When the answer asks for a name (a newcomer), it shows "Your name", offering the inviter's note, and posts the token
 * again with the name typed, trimmed. A refusal (403 with its reason) is worded by its reason; any other failure says to
 * try again.
 */
export function inviteLinkPage(path: string, nonce: string): string {
	const body = [
		"<form id=join hidden>",
		`<label for=name>${messages("yourName")}</label>`,
		"<input id=name name=name required maxlength=200 autocomplete=name>",
		`<p class=hint>${messages("yourNameHint")}</p>`,
		`<button type=submit>${messages("join")}</button>`,
		"</form>",
	].join("\n");
	return page(nonce, INVITE_STYLESHEETS, body, [
		...prelude(path),
		"const form = document.getElementById('join');",
		"const name = document.getElementById('name');",
		`const done = (answer) => { if (answer?.token) localStorage.setItem(${STORAGE}, answer.token);`,
		"  if (answer?.open) { location.replace(answer.open); return; }",
		"  if (answer?.ask) { status.hidden = true; form.hidden = false; name.value = answer.ask.note; name.focus();",
		"    form.querySelector('button').disabled = false; return; }",
		`  const refusals = ${JSON.stringify(refusals())};`,
		"  form.hidden = true; status.hidden = false;",
		`  status.textContent = refusals[answer?.refused] ?? ${JSON.stringify(messages("linkFailed"))}; still(answer); };`,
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

/** A person a link's request is signed in as: their id and their name now. */
export type SignedInPerson = { readonly person: PersonId; readonly name: string };

/**
 * The person the request is signed in as (its bearer token, checked by the authenticator before the route), if it is a
 * person's sign-in and the person still exists, with their name now (a rename since the sign-in shows): a browser
 * signed in as a removed person counts as anonymous. An anonymous request reads nothing.
 */
export async function signedInPerson(ctx: Ctx): Promise<SignedInPerson | undefined> {
	// The server authenticated it: a p4 principal (Chord types an HTTP route's principal as any app's).
	const me = ctx.principal as P4Principal | undefined;
	if (me?.kind !== "person") return undefined;
	return (await (await ctx.get(People, {})).named({ person: me.person }, ctx)) ?? undefined;
}

/**
 * A refused link's answer: 403 with its reason (an invite's; the owner link's page has one wording) and, while the
 * browser is still signed in as a person who exists, that person's name, which the page shows with a way into Pi. It
 * names only whom the request proved to be, and grants nothing.
 */
export function linkRefused(signedIn: SignedInPerson | undefined, reason?: RefusalReason): HttpResponse {
	const value = {
		...(reason === undefined ? {} : { refused: reason }),
		...(signedIn === undefined ? {} : { signedIn: signedIn.name }),
	};
	return { kind: "json", status: 403, value };
}

/** The stylesheets of p4's pages a sign-in page needs (the base serves them at stable paths): Niphra Sans, the tokens. */
export const PAGE_STYLESHEETS: readonly string[] = ["/fonts/elanor/niphra-sans.css", "/tokens.css"];

/**
 * The same as the base serves them under the invite address (`INVITE_PATH`), for the invite page: a relay may let
 * requests under it through before anyone signed in, and nothing else.
 */
const INVITE_STYLESHEETS = PAGE_STYLESHEETS.map((href) => `${INVITE_PATH}${href.slice(1)}`);

/** Where a provider serves the stylesheet, relative to its page (`/_p4/sign-in/<name>/`). */
const LINK_STYLESHEET = "link.css";

/**
 * A link page: the status line, the lines for a browser still signed in (hidden: who it is, `<strong id=who>` filled
 * with the name as text; Pi's address for next time, `<a id=address>` filled with the page's own host) with the link
 * into Pi, then `body`, in a centred column; then `script` (its lines) with `nonce`; it links `stylesheets` before
 * `link.css`.
 */
function page(nonce: string, stylesheets: readonly string[], body: string, script: readonly string[]): string {
	return [
		"<!doctype html>",
		'<html lang="en">',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">',
		"<title>Pi Roam</title>",
		...[...stylesheets, LINK_STYLESHEET].map((href) => `<link rel="stylesheet" href="${href}">`),
		"<main>",
		`<p id=status>${messages("signingIn")}</p>`,
		"<div id=still hidden>",
		`<p>${slotted(messages("stillSignedIn", SLOT), "<strong id=who></strong>")}</p>`,
		`<p>${slotted(messages("nextTime", SLOT), '<a id=address href="/"></a>')}</p>`,
		`<a id=open href="/">${messages("continueToPi")}</a>`,
		"</div>",
		body,
		"</main>",
		`<script nonce="${nonce}">`,
		...script,
		"</script>",
	].join("\n");
}

/** Where a value goes in a message the page fills in: a text no value or translation holds. */
const SLOT = "\u0000";

/** `text` with its slot replaced by `element` (markup the page's script fills with text): a translation's own order. */
function slotted(text: string, element: string): string {
	return text.split(SLOT).join(element);
}

/**
 * The script's start: the token read and dropped from the address (the fragment's, else the path's after `path`),
 * `status`, `headers` with the browser's kept sign-in as a bearer token when it keeps one, `post`, and `still`, which
 * shows the line for a browser still signed in when a refusal names the person.
 */
function prelude(path: string): string[] {
	const at = JSON.stringify(path);
	return [
		`const token = location.hash.slice(1) || location.pathname.slice(${at}.length);`,
		`history.replaceState(null, '', ${at});`,
		"const status = document.getElementById('status');",
		"const headers = { 'content-type': 'application/json' };",
		`const kept = localStorage.getItem(${STORAGE});`,
		"if (kept) headers.authorization = 'Bearer ' + kept;",
		"const still = (answer) => { if (typeof answer?.signedIn !== 'string' || answer.signedIn === '') return;",
		"  document.getElementById('who').textContent = answer.signedIn;",
		"  document.getElementById('address').textContent = location.host;",
		"  document.getElementById('still').hidden = false; };",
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
/* The page's UI font as the page sets it (src/web/page.css): the brand's sans (Niphra Sans) over its serif. */
:root { --semantic-font-family-ui: var(--primitive-font-family-sans-serif); }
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
#still { display: flex; flex-direction: column; gap: var(--semantic-dimension-space-gap-small); }
#still p { margin: 0; overflow-wrap: anywhere; }
#address { color: var(--semantic-color-text-link); font-weight: 600; }
input, button, #open {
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
button, #open {
	margin-block-start: var(--semantic-dimension-space-gap-small);
	border: 0;
	box-shadow: inset 0 0 0 var(--semantic-dimension-border-width-default) var(--semantic-color-border-edge);
	background: var(--semantic-color-background-fill-primary);
	color: var(--semantic-color-text-on-primary-fill);
	cursor: pointer;
}
#open { display: flex; align-items: center; justify-content: center; text-decoration: none; }
#open:hover, button:hover:not(:disabled) { background: var(--semantic-color-background-fill-primary-hover); }
button:disabled { cursor: not-allowed; opacity: var(--semantic-number-opacity-disabled); }
`);
