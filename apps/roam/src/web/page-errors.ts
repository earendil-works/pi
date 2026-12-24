// The page's side of `pi.page-errors` (`../page-errors.ts`): what the page hits while it runs, collected by the page's
// entry and sent to the server, which maps each frame to its plugin's file (`page-errors-store.ts`). The entry feeds it
// from everything that can throw on the page, so no plugin and no boundary has to: React's root handlers (a render
// error, caught by a boundary or not, with its component stack), the window's `error` and `unhandledrejection` (event
// handlers, timers, promises nobody awaited), and `reportError` (`/v1`'s report sink: what page code caught and
// reported). One error object is taken once: a boundary that catches a render error and reports it is one error. The
// browser's note about an unfinished `ResizeObserver` round, an `error` event no code threw, is none.
//
// Bounds, so a page in a loop of errors sends little: an error is keyed by its kind, message and first frame, the same
// key again only counted; a new key goes out within `NEW_MS` (batched), counts of known keys at most every `COUNTS_MS`;
// at most `NEW_PER_MINUTE` new keys a minute (the rest counted as dropped); a message cut at `PAGE_MESSAGE_MAX`, a
// stack at its `PAGE_FRAMES_MAX` innermost frames, a component stack at `PAGE_COMPONENTS_MAX`; `KNOWN_MAX` keys kept,
// the oldest forgotten first (it counts as new again). The collector outlives the remount at an apply (the entry keeps
// it, outside React), keeps no error object and no plugin's code (its keys and frames are text), and forgets its keys
// when the page takes a new script set (`scriptsChanged`), so an error the changed code still throws is reported anew.

import {
	BACKGROUND_CONTEXT,
	type Host,
	isChordError,
	type PageErrorKind,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	PAGE_COMPONENTS_MAX,
	PAGE_FN_MAX,
	PAGE_FRAMES_MAX,
	PAGE_MESSAGE_MAX,
	PAGE_REPORT_COUNTS_MAX,
	PAGE_URL_MAX,
	type PageErrorCount,
	type PageErrorReport,
	PageErrors,
	type PageErrorsReport,
	type PageFrame,
} from "../page-errors.ts";

/** How soon a new error goes out, batched with the others of that time. */
export const NEW_MS = 1_000;

/** How often counts of known errors go out at most. */
export const COUNTS_MS = 10_000;

/** How many new errors a minute a page sends at most. */
export const NEW_PER_MINUTE = 20;

/** How many errors' keys a page keeps at most. */
export const KNOWN_MAX = 100;

/** An error sent before, by its key: its key's parts and its hits not sent yet. */
type Known = {
	readonly kind: PageErrorKind;
	readonly message: string;
	readonly frame: PageFrame | null;
	unsent: number;
};

/** A new error not sent yet: as it goes out, its count rising meanwhile. */
type Pending = { -readonly [K in keyof PageErrorReport]: PageErrorReport[K] };

/** The page's errors, collected and sent (see the file's head). */
export class PageErrorCollector {
	/** This page's id for the server, which counts the pages hitting an error by it. */
	readonly #page = crypto.randomUUID();
	readonly #known = new Map<string, Known>();
	readonly #pending = new Map<string, Pending>();
	/** The error objects taken: another handler meeting one again takes nothing. */
	readonly #taken = new WeakSet<object>();
	#dropped = 0;
	/** The minute new errors are counted in: when it started and how many came. */
	#minute = { from: 0, news: 0 };
	#newTimer: ReturnType<typeof setTimeout> | undefined;
	#countsTimer: ReturnType<typeof setTimeout> | undefined;
	#sentAt = 0;
	/** Where reports go, once the page has a host: before, they wait here (bounded as above). */
	#send: ((report: PageErrorsReport) => void) | undefined;
	/** Set while the collector hands an error to the browser itself, whose `error` event it then ignores. */
	#forwarding = false;

	/** Sends the reports through `send` from now on, those waiting first. */
	connect(send: (report: PageErrorsReport) => void): void {
		this.#send = send;
		if (this.#pending.size > 0 || this.#dropped > 0) this.#scheduleNew();
		else this.#scheduleCounts();
	}

	/** A render error React reported (`componentStack`: its component stack, the innermost first). */
	render(error: unknown, componentStack: string | undefined): void {
		this.#take("render", error, messageOf(error), framesOf(componentStack ?? "", PAGE_COMPONENTS_MAX));
	}

	/** Hands `error` to the browser as an uncaught error (React's own way), which the page's `error` event then skips. */
	forward(error: unknown): void {
		this.#forwarding = true;
		try {
			window.reportError(error);
		} finally {
			this.#forwarding = false;
		}
	}

	/** The window's `error` event: code that threw outside rendering, and nothing caught it. */
	uncaught(event: ErrorEvent): void {
		if (this.#forwarding) return;
		const error: unknown = event.error;
		// A script's error the browser hides (another origin's) has no error, only where it was.
		if (error === null || error === undefined) {
			if (event.message === RESIZE_NOTE) return;
			const frame = { fn: "", url: event.filename, line: event.lineno, column: event.colno };
			this.#keep("uncaught", cut(event.message), event.filename === "" ? [] : [frame], []);
			return;
		}
		this.#take("uncaught", error, messageOf(error), []);
	}

	/** The window's `unhandledrejection` event: a promise nobody awaited rejected. */
	rejection(reason: unknown): void {
		this.#take("rejection", reason, messageOf(reason), []);
	}

	/** `reportError`'s report: what page code caught, and its words. */
	reported(what: string, error: unknown): void {
		this.#take("reported", error, `${what}: ${messageOf(error)}`, []);
	}

	/** The page took a new script set (an apply's end): every key is forgotten, so an error after it is new. */
	scriptsChanged(): void {
		this.#known.clear();
	}

	/** Takes `error` once (an object met again is skipped), by its message and stack. */
	#take(kind: PageErrorKind, error: unknown, message: string, components: PageFrame[]): void {
		if (typeof error === "object" && error !== null) {
			if (this.#taken.has(error)) return;
			this.#taken.add(error);
		}
		this.#keep(kind, cut(message), framesOf(stackOf(error), PAGE_FRAMES_MAX), components);
	}

	/** One error: another hit of a key, or a new key within the minute's bound. */
	#keep(kind: PageErrorKind, message: string, frames: PageFrame[], components: PageFrame[]): void {
		const frame = frames[0] ?? null;
		// A text key, built once per error: the `Map`'s.
		const key = JSON.stringify([kind, message, frame === null ? null : [frame.url, frame.line, frame.column]]);
		const pending = this.#pending.get(key);
		if (pending !== undefined) {
			pending.count++;
			return;
		}
		const known = this.#known.get(key);
		if (known !== undefined) {
			known.unsent++;
			this.#scheduleCounts();
			return;
		}
		const now = Date.now();
		if (now - this.#minute.from >= MINUTE) this.#minute = { from: now, news: 0 };
		if (this.#minute.news >= NEW_PER_MINUTE) {
			this.#dropped++;
			this.#scheduleCounts();
			return;
		}
		this.#minute.news++;
		this.#pending.set(key, { kind, message, frames, components, count: 1 });
		this.#scheduleNew();
	}

	/** Sends the new errors within `NEW_MS`. */
	#scheduleNew(): void {
		if (this.#send === undefined || this.#newTimer !== undefined) return;
		clearTimeout(this.#countsTimer);
		this.#countsTimer = undefined;
		this.#newTimer = setTimeout(() => this.#flush(), NEW_MS);
	}

	/** Sends the counts once `COUNTS_MS` passed since the last report, unless a report goes sooner. */
	#scheduleCounts(): void {
		if (this.#send === undefined || this.#newTimer !== undefined || this.#countsTimer !== undefined) return;
		const wait = Math.max(0, this.#sentAt + COUNTS_MS - Date.now());
		this.#countsTimer = setTimeout(() => this.#flush(), wait);
	}

	/** Sends what waits: the new errors (known from now on), the counts (`PAGE_REPORT_COUNTS_MAX`), the dropped. */
	#flush(): void {
		this.#newTimer = undefined;
		this.#countsTimer = undefined;
		const send = this.#send;
		if (send === undefined) return;
		const errors = [...this.#pending.values()];
		for (const [key, { kind, message, frames }] of this.#pending) {
			this.#known.delete(key);
			this.#known.set(key, { kind, message, frame: frames[0] ?? null, unsent: 0 });
		}
		this.#pending.clear();
		while (this.#known.size > KNOWN_MAX) this.#known.delete(this.#known.keys().next().value!);
		const counts: PageErrorCount[] = [];
		let more = false;
		for (const known of this.#known.values()) {
			if (known.unsent === 0) continue;
			if (counts.length === PAGE_REPORT_COUNTS_MAX) {
				more = true;
				break;
			}
			counts.push({ kind: known.kind, message: known.message, frame: known.frame, count: known.unsent });
			known.unsent = 0;
		}
		const dropped = this.#dropped;
		this.#dropped = 0;
		if (errors.length === 0 && counts.length === 0 && dropped === 0) return;
		this.#sentAt = Date.now();
		send({ page: this.#page, errors, counts, dropped });
		if (more) this.#scheduleCounts();
	}
}

/**
 * The browser's note that a size changed while sizes were being told: it tells the rest a frame later, and no code
 * failed.
 */
const RESIZE_NOTE = "ResizeObserver loop completed with undelivered notifications.";

/** A minute, in ms. */
const MINUTE = 60_000;

/**
 * Sends `report` on `host`'s page link as soon as the page has its host; a refusal (a page signed in as no person) is
 * dropped, any other failure said on the console.
 */
export function sendOnHost(host: Promise<Host<PiRoamPrincipal>>): (report: PageErrorsReport) => void {
	return (report) =>
		void host.then((ready) =>
			ready
				.root(async (ctx) => (await ctx.get(PageErrors, {})).report(report, ctx), BACKGROUND_CONTEXT)
				.catch((error: unknown) => {
					if (isChordError(error, "forbidden")) return;
					console.error("pi-roam: the page's errors did not reach the server:", error);
				}),
		);
}

/** A value's message as a page shows it: an error's `Name: message`, any other value as text; never throws. */
function messageOf(value: unknown): string {
	try {
		if (value instanceof Error) return String(value);
		if (typeof value === "string") return value;
		if (typeof value === "object" && value !== null) return JSON.stringify(value) ?? String(value);
		return String(value);
	} catch {
		return `[an unprintable ${typeof value}]`;
	}
}

/** A value's stack as the browser wrote it (`""`: none); never throws. */
function stackOf(value: unknown): string {
	try {
		const stack: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "stack") : undefined;
		return typeof stack === "string" ? stack : "";
	} catch {
		return "";
	}
}

/** `text` cut to `PAGE_MESSAGE_MAX`. */
function cut(text: string): string {
	return text.length > PAGE_MESSAGE_MAX ? text.slice(0, PAGE_MESSAGE_MAX) : text;
}

/** The frames of a stack's text, Chromium's and Safari's or Firefox's lines alike, the first `max` that have a place. */
function framesOf(stack: string, max: number): PageFrame[] {
	const frames: PageFrame[] = [];
	for (const line of stack.split("\n")) {
		const found = V8_FRAME.exec(line) ?? AT_FRAME.exec(line);
		if (found === null) continue;
		const [, fn = "", url = "", at, column] = found;
		// A frame with a longer address than the wire takes names no script of the page's.
		if (url.length > PAGE_URL_MAX || fn.length > PAGE_FN_MAX) continue;
		frames.push({ fn, url, line: Number(at), column: Number(column) });
		if (frames.length === max) break;
	}
	return frames;
}

/** Chromium's frame: `    at fn (url:line:column)` or `    at url:line:column`. */
const V8_FRAME = /^\s*at (?:(.*?) \()?(\S+?):(\d+):(\d+)\)?\s*$/;

/** Safari's and Firefox's frame: `fn@url:line:column`. */
const AT_FRAME = /^\s*(.*?)@(\S+?):(\d+):(\d+)\s*$/;
