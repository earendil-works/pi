// A version as the page route serves it into its frame: the stored HTML after the bridge script, under its own CSP.
// The sandbox gives it an origin of its own, so it reaches none of the Pi's sign-in, storage or objects; no forms,
// popups or top navigation. It may load https resources (a chart library from a CDN, a font). The bridge posts to the
// view and takes from it, from its parent window only, code to run (`run`) and the answers to the page's sends
// (`pi.send`).

import { BRIDGE_CHANNEL } from "./own.ts";

/**
 * The bridge, run before the page's own scripts: errors and the height go to the parent (`own.ts`, `BridgeMessage`),
 * then `ready` once it listens; it runs the code the parent sends (the body of an async function) and posts its answer
 * as JSON text; `pi.send(value)` posts `value` as JSON text and settles when the parent says it was delivered.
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
	const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
	const run = async (id, code) => {
		try {
			const value = await new AsyncFunction(code)();
			let json;
			try { json = value === undefined ? undefined : JSON.stringify(value); } catch (error) { throw new Error("The value is not JSON: " + (error && error.message)); }
			post({ kind: "answer", id, ok: true, json });
		} catch (error) {
			post({ kind: "answer", id, ok: false, error: unaddressed(String((error && error.stack) || error)).slice(0, 2000) });
		}
	};
	const sending = new Map();
	let sends = 0;
	addEventListener("message", (event) => {
		if (event.source !== parent) return;
		const message = event.data;
		if (!message || message.channel !== channel) return;
		if (message.kind === "run" && typeof message.id === "string" && typeof message.code === "string") run(message.id, message.code);
		if (message.kind === "sent" && sending.has(message.id)) {
			const { resolve, reject } = sending.get(message.id);
			sending.delete(message.id);
			if (message.ok) resolve(); else reject(new Error(String(message.error)));
		}
	});
	const send = (value) => new Promise((resolve, reject) => {
		let json;
		try { json = JSON.stringify(value); } catch (error) { reject(error); return; }
		if (json === undefined) { reject(new Error("pi.send: the value is not JSON")); return; }
		sends += 1;
		const id = sends + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
		sending.set(id, { resolve, reject });
		post({ kind: "send", id, json });
	});
	Object.defineProperty(globalThis, "pi", { value: Object.freeze({ send }), enumerable: false });
	post({ kind: "ready" });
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
