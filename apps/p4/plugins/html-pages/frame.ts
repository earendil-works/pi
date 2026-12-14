// A version as the page route serves it into its frame: the stored HTML with one script in front, the bridge, under a
// CSP of its own. The CSP sandboxes it (scripts and modals, no same origin: an origin of its own, so it reaches none of
// the Pi's sign-in, storage or objects; no forms, popups or top navigation) and lets it load https resources (a chart
// library from a CDN, a font). The bridge posts to the view what the page hit (its console's errors, uncaught errors
// and rejections, CSP violations) and its content's height; it receives nothing.

import { BRIDGE_CHANNEL } from "./own.ts";

/**
 * The bridge, run before the page's own scripts: errors and the height go to the parent (`own.ts`, `BridgeMessage`),
 * each text cut to 2,000 characters; the height is the document's, measured again whenever it changes size. The page's
 * own address (its one-time token in it, new at every open) reads as `page` in an error's text, so one error is one
 * text however often the page is opened (the store keeps each text once).
 */
const BRIDGE_SCRIPT = `(() => {
	const channel = ${JSON.stringify(BRIDGE_CHANNEL)};
	const post = (message) => { try { parent.postMessage({ channel, ...message }, "*"); } catch {} };
	const here = String(location.href);
	const unaddressed = (text) => text.split(here).join("page");
	const text = (values) => unaddressed(values.map((value) => { try { return typeof value === "string" ? value : value instanceof Error ? String(value.stack || value) : JSON.stringify(value); } catch { return String(value); } }).join(" ")).slice(0, 2000);
	const error = (source, values) => post({ kind: "error", source, text: text(values) });
	const original = console.error;
	console.error = (...values) => { error("console", values); original.apply(console, values); };
	addEventListener("error", (event) => error("uncaught", [event.error || event.message, event.filename ? event.filename + ":" + event.lineno + ":" + event.colno : ""].filter(Boolean)));
	addEventListener("unhandledrejection", (event) => error("uncaught", [event.reason || "Unhandled promise rejection"]));
	addEventListener("securitypolicyviolation", (event) => error("blocked", ["Blocked by the page's security policy:", event.violatedDirective, event.blockedURI || ""]));
	let reported = 0;
	const measure = () => {
		const root = document.documentElement;
		if (!root) return;
		const height = Math.ceil(Math.max(root.getBoundingClientRect().height, document.body ? document.body.scrollHeight : 0));
		if (height === reported) return;
		reported = height;
		post({ kind: "size", height });
	};
	const observe = () => {
		try { const observer = new ResizeObserver(measure); observer.observe(document.documentElement); if (document.body) observer.observe(document.body); } catch {}
		measure();
	};
	addEventListener("load", measure);
	if (document.readyState === "loading") addEventListener("DOMContentLoaded", observe); else observe();
})();`;

/**
 * The page route's CSP but who may frame it (`frameHeaders`): https resources and inline code (a page is one file),
 * nothing from the Pi's origin, no frames, forms or plugins, and sandboxed with scripts and modals but without
 * `allow-same-origin`, which gives it an opaque origin of its own. `'unsafe-eval'` because charting and templating
 * libraries compile code at run time.
 */
export const FRAME_CSP = [
	"default-src 'none'",
	"script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' https:",
	"style-src 'unsafe-inline' https:",
	"img-src data: blob: https:",
	"font-src data: https:",
	"media-src data: blob: https:",
	"connect-src https:",
	"worker-src blob:",
	"frame-src 'none'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
	"sandbox allow-scripts allow-modals",
].join("; ");

/**
 * What a framed version's answer adds: its CSP (the route's replaces the page's), framed by the Pi's own page and by
 * the request's framer (the Radius shell around the Pi's page: `frame-ancestors` is checked against every ancestor).
 * With a framer, `frame-ancestors` alone speaks (`X-Frame-Options` names no origin); without one, `SAMEORIGIN`
 * replaces Chord's default `DENY`, as the Files page route does.
 */
export function frameHeaders(framer: string | undefined): Readonly<Record<string, string>> {
	if (framer === undefined) {
		return { "Content-Security-Policy": `${FRAME_CSP}; frame-ancestors 'self'`, "X-Frame-Options": "SAMEORIGIN" };
	}
	return { "Content-Security-Policy": `${FRAME_CSP}; frame-ancestors 'self' ${framer}` };
}

/**
 * `html` with the bridge at the top of its head, else right after its doctype (a script before it would put the page
 * in quirks mode), else at its start; the stored HTML unchanged.
 */
export function framedPage(html: string): string {
	const script = `<script>${BRIDGE_SCRIPT}</script>`;
	const before = /<head(?:\s[^>]*)?>/i.exec(html) ?? /^\s*<!doctype[^>]*>/i.exec(html);
	if (before === null) return `${script}${html}`;
	const at = before.index + before[0].length;
	return `${html.slice(0, at)}${script}${html.slice(at)}`;
}
