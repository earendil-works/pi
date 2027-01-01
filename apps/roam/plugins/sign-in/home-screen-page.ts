// The two pages that put Pi on an iPhone's home screen (`home-screen.ts`): the steps, in the browser the person is
// signed in on, and the one an icon without a sign-in goes to. Plain HTML and script in the reader's language, no page
// bundle: Safari reads a page's manifest once, as its link is parsed, so Pi's own page could not take one with a start.
//
// The page with the steps makes no start by being opened, as another site's link may have led there: it says what it does
// and waits for a press, but for one that was made on Pi's own page (`HOME_SCREEN_PRESSED`). No page may frame either.

import {
	HOME_SCREEN_PATH,
	HOME_SCREEN_START,
	type MessagesOf,
	SIGN_IN_STORAGE,
	type Translator,
} from "@earendil-works/pi-roam/v1";
import type { HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { HOME_SCREEN_PRESSED } from "./home-screen-names.ts";
import { PAGE_STYLESHEETS } from "./link-page.ts";
import type { messages } from "./messages.ts";

/** The plugin's texts in the page's language. */
type Words = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

/** The page with the steps. */
export function stepsPage(nonce: string, t: Words, language: string): HttpResponse {
	const w = (key: TextKey) => escaped(t(key));
	return page(
		nonce,
		language,
		`<img src="/icons/apple-touch-icon.png" alt="" width="72" height="72">
<section id="ask" hidden>
<h1 tabindex="-1">${w("homeTitle")}</h1>
<p>${w("homeText")}</p>
<button id="begin" type="button">${w("homeShow")}</button>
</section>
<section id="steps" hidden>
<h1 tabindex="-1">${w("homeTitle")}</h1>
<ol><li>${w("homeShare")}</li><li>${w("homeAdd")}</li><li>${w("homeConfirm")}</li></ol>
<p id="by-itself">${w("homeOpenSoon")}</p>
<p id="once-more" hidden>${w("homeOpenOnceMore")}</p>
<p>${w("homeOldIcon")}</p>
</section>
<section id="signed-out" hidden>
<h1 tabindex="-1">${w("homeSignInFirst")}</h1>
<p>${w("homeSignInFirstText")}</p>
<p>${w("homeSignInFirstOwner")}</p>
</section>
<section id="not-here" hidden>
<h1 tabindex="-1">${w("homeTitle")}</h1>
<p>${w("linkNotHere")}</p>
</section>
<section id="elsewhere" hidden>
<h1 tabindex="-1">${w("homeElsewhere")}</h1>
<p>${w("homeElsewhereText")}</p>
</section>
<section id="failed" hidden>
<h1 tabindex="-1">${w("homeFailed")}</h1>
<button id="retry" type="button">${w("tryAgain")}</button>
</section>
<a id="on" href="/">${w("continueToPi")}</a>`,
		STEPS_SCRIPT,
	);
}

/** The page an icon without a sign-in goes to with its start: it signs the icon in, and opens Pi either way. */
export function openPage(nonce: string, t: Words, language: string): HttpResponse {
	const w = (key: TextKey) => escaped(t(key));
	return page(
		nonce,
		language,
		`<section id="opening" hidden>
<h1 tabindex="-1">${w("signingIn")}</h1>
</section>
<section id="failed" hidden>
<h1 tabindex="-1">${w("homeFailed")}</h1>
<button id="retry" type="button">${w("tryAgain")}</button>
</section>`,
		OPEN_SCRIPT,
	);
}

/** The plugin's texts that take no values. */
type TextKey = {
	[K in keyof MessagesOf<typeof messages>]: MessagesOf<typeof messages>[K] extends string ? K : never;
}[keyof MessagesOf<typeof messages>] &
	string;

/** `text` as the text of an element. */
const escaped = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

/** What both scripts start with: `show`, one section alone, its heading read out, and `post`, with this browser's sign-in. */
const SCRIPT_START = `const by = (id) => document.getElementById(id);
const show = (id) => {
	for (const section of document.querySelectorAll("section")) section.hidden = section.id !== id;
	document.querySelector("section:not([hidden]) h1").focus();
};
const kept = localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)});
const post = async (to, body) => {
	const headers = { "content-type": "application/json" };
	if (kept) headers.authorization = "Bearer " + kept;
	const response = await fetch(${JSON.stringify(HOME_SCREEN_PATH)} + to, { method: "POST", headers, body: JSON.stringify(body) });
	if (!response.ok && response.status !== 403) throw new Error(String(response.status));
	return response.json();
};`;

/**
 * The steps' script. The manifest is Pi's own with this page's addresses and, when one was made, the start in its
 * `start_url`; its `id` stays Pi's. A `data:` address resolves nothing, so every address in it is whole.
 */
const STEPS_SCRIPT = `${SCRIPT_START}
const isIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const begin = async () => {
	try {
		const answer = await post("start", {});
		if (answer.refused) return show(answer.refused);
		const manifest = await (await fetch("/manifest.webmanifest")).json();
		const whole = (address) => new URL(address, location.origin).href;
		for (const key of ["id", "scope", "start_url"]) manifest[key] = whole(manifest[key]);
		for (const icon of manifest.icons) icon.src = whole(icon.src);
		// Without a start, as through a relay, the icon still asks the server how it signs in.
		manifest.start_url += ${JSON.stringify(`#${HOME_SCREEN_START}=`)} + (answer.start ?? "");
		const link = document.createElement("link");
		link.rel = "manifest";
		link.href = "data:application/manifest+json," + encodeURIComponent(JSON.stringify(manifest));
		document.head.append(link);
		by("by-itself").hidden = !answer.start;
		by("once-more").hidden = !!answer.start;
		show("steps");
	} catch {
		show("failed");
	}
};
by("begin").addEventListener("click", begin);
by("retry").addEventListener("click", begin);
const isPressed = sessionStorage.getItem(${JSON.stringify(HOME_SCREEN_PRESSED)}) !== null;
sessionStorage.removeItem(${JSON.stringify(HOME_SCREEN_PRESSED)});
// Pi would only say the same.
by("on").hidden = kept === null;
if (!isIphone) show("elsewhere");
else if (kept === null) show("signed-out");
else if (isPressed) begin();
else show("ask");`;

/**
 * The script of an icon's page: the secret leaves the address first. In a browser it signs in nobody: a start somebody
 * else made would sign it in as them without a word. Pi's own page says what a start that is used or ended leaves to do.
 */
const OPEN_SCRIPT = `${SCRIPT_START}
const start = location.hash.slice(1);
history.replaceState(null, "", location.pathname + location.search);
const open = async () => {
	show("opening");
	try {
		const { token } = await post("open", { start });
		if (token) localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, token);
		location.replace("/");
	} catch {
		show("failed");
	}
};
by("retry").addEventListener("click", open);
if (kept !== null || start === "" || navigator.standalone !== true) location.replace("/");
else open();`;

/** A page of `body` in `language`, with a policy of its own: its script, this origin's files, a manifest made on it. */
function page(nonce: string, language: string, body: string, script: string): HttpResponse {
	const policy = [
		"default-src 'none'",
		`script-src 'nonce-${nonce}'`,
		"style-src 'self'",
		"font-src 'self'",
		"img-src 'self'",
		"manifest-src data:",
		"connect-src 'self'",
		"base-uri 'none'",
		"form-action 'none'",
		"frame-ancestors 'none'",
	].join("; ");
	return {
		kind: "html",
		headers: { "Cache-Control": "no-store", "Content-Security-Policy": policy },
		body: `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="apple-mobile-web-app-title" content="Pi Roam">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>Pi Roam</title>
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
${[...PAGE_STYLESHEETS, `${HOME_SCREEN_PATH}home-screen.css`].map((href) => `<link rel="stylesheet" href="${href}">`).join("\n")}
</head>
<body>
<main>
${body}
</main>
<script nonce="${nonce}">
${script}
</script>
</body>
</html>
`,
	};
}

/** The pages' look in Elanor's tokens, as the link pages' (`link-page.ts`): a centred column, touch targets of 48 px. */
export const HOME_SCREEN_STYLES =
	Buffer.from(`:root { color-scheme: light dark; --semantic-font-family-ui: var(--primitive-font-family-sans-serif); }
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
	inline-size: min(100%, 24rem);
	padding: var(--semantic-dimension-space-gap-large);
	padding-block-end: calc(var(--semantic-dimension-space-gap-large) + env(safe-area-inset-bottom));
	text-align: center;
}
[hidden] { display: none !important; }
/* Safari's Share sheet rises over the page's lower part, on an iPad beside its left: what is still to tap stays readable
   at the top, without the picture. */
body:has(#steps:not([hidden])) { place-items: start center; }
body:has(#steps:not([hidden])) main { padding-block-start: var(--semantic-dimension-space-gap-medium); }
body:has(#steps:not([hidden])) img { display: none; }
@media (width >= 40rem) {
	body:has(#steps:not([hidden])) { place-items: start; }
	body:has(#steps:not([hidden])) main { inline-size: 21rem; }
}
img { border-radius: 22%; margin-block-end: var(--semantic-dimension-space-gap-medium); }
h1 { margin: 0; outline: 0; font: var(--semantic-typography-ui-label); font-size: 1.25rem; line-height: 1.75rem; }
p { margin: var(--semantic-dimension-space-gap-small) 0 0; color: var(--semantic-color-text-secondary); }
ol { margin: var(--semantic-dimension-space-gap-medium) 0; padding-inline-start: 1.5rem; text-align: start; }
li { padding-block: var(--semantic-dimension-space-gap-x-small); }
button, #on {
	box-sizing: border-box;
	display: flex;
	align-items: center;
	justify-content: center;
	inline-size: 100%;
	min-block-size: var(--semantic-dimension-size-x-large);
	margin-block-start: var(--semantic-dimension-space-gap-medium);
	border: 0;
	border-radius: var(--semantic-dimension-radius-small);
	font: var(--semantic-typography-ui-primary);
	text-decoration: none;
	cursor: pointer;
}
button {
	background: var(--semantic-color-background-fill-primary);
	color: var(--semantic-color-text-on-primary-fill);
}
button:hover { background: var(--semantic-color-background-fill-primary-hover); }
#on { margin-block-start: var(--semantic-dimension-space-gap-small); color: var(--semantic-color-text-secondary); }
`);
