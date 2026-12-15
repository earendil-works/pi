// A version as the widget route serves it into its frame: the stored HTML after the bridge script, under its own CSP.
// The sandbox gives it an origin of its own, so it reaches none of the Pi's sign-in, storage or objects; no forms,
// popups or top navigation. It may load https resources (a chart library from a CDN, a font). The bridge posts to the
// view and takes from it, from its parent window only, code to run (`run`) and the answers to the widget's sends
// (`pi.send`).

import { ERROR_MAX, SEND_MAX } from "./contract.ts";
import { BRIDGE_CHANNEL } from "./own.ts";

/**
 * The bridge, run before the widget's own scripts: errors go to the parent (`own.ts`, `BridgeMessage`), each text cut to
 * 2,000 characters, then `ready` once it listens. It runs the code the parent sends (the body of an async function) and
 * posts its answer as JSON text; `pi.send(value)` posts `value` as JSON text (a value past `SEND_MAX` is refused at
 * once) and settles when the parent says it was delivered. The widget's own address (its one-time token in it, new at
 * every open) reads as `widget` in an error's text, so one error is one text however often the widget is opened (the
 * store keeps each text once).
 */
const BRIDGE_SCRIPT = `(() => {
	const channel = ${JSON.stringify(BRIDGE_CHANNEL)};
	const post = (message) => { try { parent.postMessage({ channel, ...message }, "*"); } catch {} };
	const here = String(location.href);
	const unaddressed = (text) => text.split(here).join("widget");
	const text = (values) => unaddressed(values.map((value) => { try { return typeof value === "string" ? value : value instanceof Error ? String(value.stack || value) : JSON.stringify(value); } catch { return String(value); } }).join(" ")).slice(0, ${ERROR_MAX});
	const error = (source, values) => post({ kind: "error", source, text: text(values) });
	const original = console.error;
	console.error = (...values) => { error("console", values); original.apply(console, values); };
	addEventListener("error", (event) => error("uncaught", [event.error || event.message, event.filename ? event.filename + ":" + event.lineno + ":" + event.colno : ""].filter(Boolean)));
	addEventListener("unhandledrejection", (event) => error("uncaught", [event.reason || "Unhandled promise rejection"]));
	addEventListener("securitypolicyviolation", (event) => error("blocked", ["Blocked by the widget's security policy:", event.violatedDirective, event.blockedURI || ""]));
	const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
	const run = async (id, code) => {
		try {
			const value = await new AsyncFunction(code)();
			let json;
			try { json = value === undefined ? undefined : JSON.stringify(value); } catch (error) { throw new Error("The value is not JSON: " + (error && error.message)); }
			post({ kind: "answer", id, ok: true, json });
		} catch (error) {
			post({ kind: "answer", id, ok: false, error: unaddressed(String((error && error.stack) || error)).slice(0, ${ERROR_MAX}) });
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
		if (json.length > ${SEND_MAX}) { reject(new Error("pi.send: the value is " + json.length + " characters of JSON; at most ${SEND_MAX}")); return; }
		sends += 1;
		const id = sends + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
		sending.set(id, { resolve, reject });
		post({ kind: "send", id, json });
	});
	Object.defineProperty(globalThis, "pi", { value: Object.freeze({ send }), enumerable: false });
	post({ kind: "ready" });
})();`;

/**
 * The widget route's CSP but who may frame it (`frameHeaders`): https resources and inline code (a widget is one file),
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
 * What a framed version's answer adds: its CSP (the route's replaces the widget's), framed by the Pi's own page and by
 * the request's framer (the Radius shell around the Pi's page: `frame-ancestors` is checked against every ancestor).
 * With a framer, `frame-ancestors` alone speaks (`X-Frame-Options` names no origin); without one, `SAMEORIGIN`
 * replaces Chord's default `DENY`, as Files' page route does.
 */
export function frameHeaders(framer: string | undefined): Readonly<Record<string, string>> {
	if (framer === undefined) {
		return { "Content-Security-Policy": `${FRAME_CSP}; frame-ancestors 'self'`, "X-Frame-Options": "SAMEORIGIN" };
	}
	return { "Content-Security-Policy": `${FRAME_CSP}; frame-ancestors 'self' ${framer}` };
}

/**
 * `html` with the bridge in front of everything but a leading doctype (a script before it would put the widget in quirks
 * mode): the parser puts a script there into the head, before the widget's own scripts, whatever the widget's markup
 * holds (a `<head>` in a comment or an attribute is no place to look for one). The stored HTML unchanged.
 */
export function framedPage(html: string): string {
	const script = `<script>${BRIDGE_SCRIPT}</script>`;
	// Only what may come before a doctype: white space and comments, then `<!doctype …>`, whose name is a word.
	const doctype = /^(?:\s|<!--[\s\S]*?-->)*<!doctype\s+html\b[^>]*>/i.exec(html);
	if (doctype === null) return `${script}${html}`;
	const at = doctype[0].length;
	return `${html.slice(0, at)}${script}${html.slice(at)}`;
}
