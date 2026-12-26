// A version as the widget route serves it into its frame: the stored HTML after the bridge scripts, under its own CSP.
// The sandbox gives it an origin of its own, so it reaches none of the Pi's sign-in, storage or objects; no forms,
// popups or top navigation. It may load https resources (a chart library from a CDN, a font). The bridge posts to the
// view and takes from it, from its parent window only, code to run (`run`), the answers to the widget's sends
// (`pi.send`), what became of a file it asked to save (`pi.download`: the sandbox lets it save none itself) and the
// widget's state (`pi.state`). `pi.state`'s module (`state-bridge.ts`, 40 KB with Chord Delta) is
// no part of the page: it is in the plugin's web bundle, which the browser caches, and the view posts its code into the
// frame once the bridge listens (a script from the Pi's route would be another site's request from the frame's opaque
// origin, and Chord serves no bytes to one). Until it runs, `pi.state` queues what the widget asks of it.

import { ERROR_MAX, PRESENCE_MAX, SEND_MAX } from "./contract.ts";
import { BRIDGE_CHANNEL, STATE_GLOBAL } from "./own.ts";

/** How often a frame sends its live value at most (`pi.presence.set`): ten times a second, enough for a cursor. */
const PRESENCE_MS = 100;

/**
 * The bridge, run before the widget's own scripts: errors go to the parent (`own.ts`, `BridgeMessage`), each text cut to
 * 2,000 characters, then `ready` once it listens. It runs the code the parent sends (the body of an async function) and
 * posts its answer as JSON text; `pi.send(value)` posts `value` as JSON text (a value past `SEND_MAX` is refused at
 * once) and settles when the parent says it was delivered. `pi.download(file, name)` hands the parent a Blob as it is (no
 * bytes copied) and settles once the person answered: `true` as the download started, `false` when they cancelled;
 * rejected when they weren't asked. `pi.state` is `state-bridge.ts`'s, once the parent posted
 * its module's code (run here: it leaves its factory on the global, given this channel); until then it queues watches,
 * reads and changes, and hands them over then. `pi.presence` lists who has the widget open (`people`, each with
 * `me` for this frame and the live value they set last; `watch` calls its watcher at once only once the parent posted
 * them, as `pi.state.watch` waits for the state) and sets this frame's value (`set`: sent at most every
 * `PRESENCE_MS`, the latest winning; `null` clears it; never saved). The widget's own address (its one-time token in
 * it, new at every open) reads as `widget` in an error's text, so one error is one text however often the widget is
 * opened (the store keeps each text once).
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
	const downloading = new Map();
	let sends = 0;
	const nextId = () => { sends += 1; return sends + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2); };
	const stateHeard = [];
	let stateImpl;
	const early = { watches: [], gets: [], changes: [] };
	const state = Object.freeze({
		get value() { return stateImpl ? stateImpl.value : undefined; },
		get pending() { return stateImpl ? stateImpl.pending : 0; },
		get: () => stateImpl ? stateImpl.get() : new Promise((resolve) => early.gets.push(resolve)),
		watch: (watcher) => {
			if (stateImpl) return stateImpl.watch(watcher);
			const watch = { watcher, stop: undefined, stopped: false };
			early.watches.push(watch);
			return () => { watch.stopped = true; if (watch.stop) watch.stop(); };
		},
		change: (change) => stateImpl ? stateImpl.change(change) : new Promise((resolve, reject) => early.changes.push({ change, resolve, reject })),
	});
	const startState = (code) => {
		if (stateImpl) return;
		new Function(code)();
		const make = globalThis[${JSON.stringify(STATE_GLOBAL)}];
		try { delete globalThis[${JSON.stringify(STATE_GLOBAL)}]; } catch {}
		stateImpl = make({ post, listen: (heard) => { stateHeard.push(heard); } });
		for (const watch of early.watches) if (!watch.stopped) watch.stop = stateImpl.watch(watch.watcher);
		for (const resolve of early.gets) stateImpl.get().then(resolve);
		for (const { change, resolve, reject } of early.changes) stateImpl.change(change).then(resolve, reject);
		early.watches = []; early.gets = []; early.changes = [];
	};
	let people = [];
	let peopleKnown = false;
	const presenceWatchers = new Set();
	let presenceJson, presenceSent = 0, presenceTimer;
	const presenceFlush = () => {
		presenceTimer = undefined;
		presenceSent = Date.now();
		post({ kind: "presence-set", json: presenceJson });
	};
	const presence = Object.freeze({
		get people() { return people; },
		get me() { return people.find((one) => one.me); },
		watch: (watcher) => {
			presenceWatchers.add(watcher);
			if (peopleKnown) { try { watcher(people); } catch (error) { console.error(error); } }
			return () => { presenceWatchers.delete(watcher); };
		},
		set: (value) => {
			const json = JSON.stringify(value === undefined ? null : value);
			if (json.length > ${PRESENCE_MAX}) throw new Error("pi.presence.set: the value is " + json.length + " characters of JSON; at most ${PRESENCE_MAX}");
			presenceJson = json;
			if (presenceTimer !== undefined) return;
			presenceTimer = setTimeout(presenceFlush, Math.max(0, presenceSent + ${PRESENCE_MS} - Date.now()));
		},
	});
	addEventListener("message", (event) => {
		if (event.source !== parent) return;
		const message = event.data;
		if (!message || message.channel !== channel) return;
		if (message.kind === "state-module" && typeof message.code === "string") startState(message.code);
		if (message.kind === "presence" && Array.isArray(message.people)) {
			people = Object.freeze(message.people);
			peopleKnown = true;
			for (const watcher of [...presenceWatchers]) { try { watcher(people); } catch (error) { console.error(error); } }
		}
		if (message.kind === "state" || message.kind === "changed") for (const heard of stateHeard) heard(message);
		if (message.kind === "run" && typeof message.id === "string" && typeof message.code === "string") run(message.id, message.code);
		if (message.kind === "sent" && sending.has(message.id)) {
			const { resolve, reject } = sending.get(message.id);
			sending.delete(message.id);
			if (message.ok) resolve(); else reject(new Error(String(message.error)));
		}
		if (message.kind === "downloaded" && downloading.has(message.id)) {
			const { resolve, reject } = downloading.get(message.id);
			downloading.delete(message.id);
			if (message.ok) resolve(message.saved === true); else reject(new Error(String(message.error)));
		}
	});
	const send = (value) => new Promise((resolve, reject) => {
		let json;
		try { json = JSON.stringify(value); } catch (error) { reject(error); return; }
		if (json === undefined) { reject(new Error("pi.send: the value is not JSON")); return; }
		if (json.length > ${SEND_MAX}) { reject(new Error("pi.send: the value is " + json.length + " characters of JSON; at most ${SEND_MAX}")); return; }
		const id = nextId();
		sending.set(id, { resolve, reject });
		post({ kind: "send", id, json });
	});
	const download = (file, name) => new Promise((resolve, reject) => {
		if (!(file instanceof Blob)) { reject(new Error("pi.download: the file is not a Blob")); return; }
		if (typeof name !== "string") { reject(new Error("pi.download: the name is not a string")); return; }
		const id = nextId();
		downloading.set(id, { resolve, reject });
		post({ kind: "download", id, file, name });
	});
	Object.defineProperty(globalThis, "pi", { value: Object.freeze({ send, download, state, presence }), enumerable: false });
	post({ kind: "ready" });
})();`;

/**
 * The widget route's CSP but who may frame it (`frameHeaders`): https resources and inline code (a widget is one file),
 * nothing from the Pi's origin, no frames, forms or plugins, and sandboxed with scripts and modals but without
 * `allow-same-origin`, which gives it an opaque origin of its own. `'unsafe-eval'` because charting and templating
 * libraries compile code at run time, and `pi.state`'s module runs from the code the view posts.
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
