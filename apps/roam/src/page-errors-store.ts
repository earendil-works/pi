// The errors signed-in people's pages hit (`pi.page-errors`), kept in the server's memory for the owner's Plugins page
// and the agents (`ServerRuntime.plugins.pageErrors`). A page sends raw frames; here each is mapped through the
// published scripts' source maps (Chord's `pagePosition`) and the error goes to the plugin of its first frame in a
// plugin's script: a frame in the base (a `/v1/web` hook throwing on a bad argument) is passed over, the plugin that
// called it being the culprit; with none, the error is the page's own (`plugin: null`), still kept.
//
// An error is one entry per plugin, kind, message and place (where it was thrown, mapped; else its first raw frame):
// the same error from another page, or from the combined file and later a plugin's own script, only counts. A page
// keys its errors by kind, message and first raw frame, and sends a known one's further hits as counts under that key,
// so each entry keeps the raw keys pages reported it under. Bounds: the newest `KEPT_PER_PLUGIN` entries per plugin (the
// page's own among them), the oldest going first; each reporter at most `REPORTS_PER_MINUTE` reports a minute, the rest
// dropped and counted, so a broken or hostile page floods neither the memory nor the log. Each new entry is told once to
// the server's log. An apply's page step that publishes a plugin's script anew (added, changed or removed) clears that
// plugin's entries: the pages load the new script, and an error it still throws is new. A restart forgets them all.
//
// The view (`followed`) is published only when something changed; an unchanged entry keeps its row object.

import type { PagePosition } from "@earendil-works/chord/surfaces";
import {
	type Caller,
	type CallerKey,
	type EpochMs,
	epochNow,
	PAGE_ERROR_PAGES,
	type PageError,
	type PluginName,
	type PluginPath,
	type ReloadReport,
} from "@earendil-works/pi-roam/v1";
import { FollowedValue } from "./followed-value.ts";
import type { PageErrorReport, PageErrorsReport, PageFrame } from "./page-errors.ts";

/** What the store shows: the entries, oldest first, and how many errors pages or the store dropped by their bounds. */
export type PageErrorsView = { readonly errors: readonly PageError[]; readonly dropped: number };

/** Who sent a report: their caller and its key, a person's name as their sign-in says it, whether they are an owner. */
export type Reporter = { readonly by: Caller; readonly key: CallerKey; readonly name: string; readonly owner: boolean };

/** What the store needs of the server. */
export type PageErrorsOptions = {
	/** Where a page's position is in its plugin's sources (the web surface's `pagePosition`). */
	readonly position: (url: string, line: number, column: number, fn?: string) => PagePosition | undefined;
	/** A plugin's declared name by its Chord name, for the log. */
	readonly nameOf: (plugin: PluginPath) => PluginName | undefined;
	/** Told each new entry's line, once. */
	readonly log: (line: string) => void;
};

/** How many entries one plugin keeps (the page's own as one more): the newest. */
export const KEPT_PER_PLUGIN = 20;

/** How many reports one reporter may send a minute; later ones are dropped and counted. */
export const REPORTS_PER_MINUTE = 60;

/** One entry: its row as shown, its key, the raw keys pages reported it under, the pages that hit it. */
type Entry = {
	row: PageError;
	readonly key: string;
	readonly raw: Set<string>;
	readonly pages: Set<string>;
};

/** A reporter's reports in the current minute, from its start. */
type Rate = { from: EpochMs; reports: number };

/** The errors pages hit, by plugin (see the file's head). */
export class PageErrorsStore {
	readonly #options: PageErrorsOptions;
	/** Every entry by its key. */
	readonly #entries = new Map<string, Entry>();
	/** Every entry by each raw key pages reported it under. */
	readonly #raw = new Map<string, Entry>();
	/** Each plugin's entries (the page's own under `null`), oldest first. */
	readonly #byPlugin = new Map<PluginPath | null, Entry[]>();
	readonly #rates = new Map<CallerKey, Rate>();
	#nextId = 1;
	#dropped = 0;
	/** What the owner's Plugins page and the agents follow. */
	readonly followed = new FollowedValue<PageErrorsView>({ errors: [], dropped: 0 });

	constructor(options: PageErrorsOptions) {
		this.#options = options;
	}

	/** Takes one page's report from `reporter`: past the reporter's bound, dropped and counted. */
	report(reporter: Reporter, report: PageErrorsReport): void {
		const now = epochNow();
		if (!this.#admit(reporter.key, now)) {
			this.#dropped += report.errors.length + report.counts.length + report.dropped;
			this.#publish();
			return;
		}
		this.#dropped += report.dropped;
		for (const error of report.errors) this.#take(reporter, report.page, error, now);
		for (const { kind, message, frame, count } of report.counts) {
			const entry = this.#raw.get(rawKey(kind, message, frame));
			if (entry !== undefined) this.#hit(entry, report.page, count, now);
		}
		this.#publish();
	}

	/** An apply's page step: the plugins whose script it published anew lose their entries (see the file's head). */
	published(plugins: ReloadReport["plugins"]): void {
		let changed = false;
		for (const plugin of [...plugins.added, ...plugins.changed, ...plugins.removed]) {
			// A step names plugins by their Chord names: the entries' own.
			const entries = this.#byPlugin.get(plugin as PluginPath);
			if (entries === undefined) continue;
			for (const entry of entries) this.#forget(entry);
			this.#byPlugin.delete(plugin as PluginPath);
			changed = true;
		}
		if (changed) this.#publish();
	}

	/** Whether `key` may report now: at most `REPORTS_PER_MINUTE` a minute. */
	#admit(key: CallerKey, now: EpochMs): boolean {
		const rate = this.#rates.get(key);
		if (rate === undefined || now - rate.from >= MINUTE) {
			this.#rates.set(key, { from: now, reports: 1 });
			return true;
		}
		if (rate.reports >= REPORTS_PER_MINUTE) return false;
		rate.reports++;
		return true;
	}

	/** A page's new error: mapped and attributed, then a new entry (logged once) or another hit of a known one. */
	#take(reporter: Reporter, page: string, error: PageErrorReport, now: EpochMs): void {
		const { position, nameOf, log } = this.#options;
		const mapped = error.frames.map((frame) => position(frame.url, frame.line, frame.column, nameIn(frame.fn)));
		const at = mapped.findIndex((each) => each !== undefined);
		const thrown = at < 0 ? undefined : mapped[at];
		// The Chord name of the plugin whose script threw it, as the published set names it.
		const plugin = thrown === undefined ? null : (thrown.plugin as PluginPath);
		const where = thrown === undefined ? null : `${thrown.source}:${thrown.line}:${thrown.column}`;
		const first = error.frames[0] ?? null;
		const key = JSON.stringify([
			plugin,
			error.kind,
			error.message,
			where ?? (first === null ? null : rawFrame(first)),
		]);
		const raw = rawKey(error.kind, error.message, first);
		const known = this.#entries.get(key);
		if (known !== undefined) {
			known.raw.add(raw);
			this.#raw.set(raw, known);
			this.#hit(known, page, error.count, now);
			return;
		}
		const component = plugin === null ? null : componentOf(error.components, plugin, position);
		const row: PageError = {
			id: this.#nextId++,
			plugin,
			kind: error.kind,
			message: error.message,
			where,
			component,
			stack: error.frames.map((frame, index) => stackLine(frame, mapped[index])),
			count: error.count,
			pages: 1,
			first: now,
			last: now,
			by: reporter.by,
			name: reporter.name,
			owner: reporter.owner,
		};
		const entry: Entry = { row, key, raw: new Set([raw]), pages: new Set([page]) };
		this.#entries.set(key, entry);
		this.#raw.set(raw, entry);
		const entries = this.#byPlugin.get(plugin) ?? [];
		entries.push(entry);
		this.#byPlugin.set(plugin, entries);
		if (entries.length > KEPT_PER_PLUGIN) this.#forget(entries.shift()!);
		log(logLine(row, plugin === null ? undefined : (nameOf(plugin) ?? plugin)));
	}

	/** `count` more hits of `entry` from `page`: a new row. */
	#hit(entry: Entry, page: string, count: number, now: EpochMs): void {
		if (entry.pages.size < PAGE_ERROR_PAGES) entry.pages.add(page);
		entry.row = { ...entry.row, count: entry.row.count + count, pages: entry.pages.size, last: now };
	}

	/** Drops `entry` from the lookups (its plugin's list is the caller's). */
	#forget(entry: Entry): void {
		this.#entries.delete(entry.key);
		for (const raw of entry.raw) if (this.#raw.get(raw) === entry) this.#raw.delete(raw);
	}

	/** Publishes the entries by number, oldest first, when they or the dropped count changed. */
	#publish(): void {
		const errors: PageError[] = [];
		for (const entries of this.#byPlugin.values()) for (const { row } of entries) errors.push(row);
		errors.sort((a, b) => a.id - b.id);
		const before = this.followed.value;
		const same =
			before.dropped === this.#dropped &&
			before.errors.length === errors.length &&
			before.errors.every((row, index) => row === errors[index]);
		if (!same) this.followed.set({ errors, dropped: this.#dropped });
	}
}

/** A minute, in ms. */
const MINUTE = 60_000;

/** A frame's function as its script names it: the last identifier of the stack's name (`Object.run`: `run`). */
function nameIn(fn: string): string | undefined {
	return /[\w$]+$/.exec(fn)?.[0];
}

/** A frame's place as the page names it: its URL, line and column. */
function rawFrame(frame: PageFrame): string {
	return `${frame.url}:${frame.line}:${frame.column}`;
}

/** The key a page names an error by (`PageErrorCount`): its kind, message and first frame. */
function rawKey(kind: string, message: string, frame: PageFrame | null): string {
	return JSON.stringify([kind, message, frame === null ? null : rawFrame(frame)]);
}

/**
 * The component whose rendering threw: the innermost entry of React's component stack in `plugin`'s script, by the
 * name its source gives it; `null` where none is named.
 */
function componentOf(
	components: readonly PageFrame[],
	plugin: PluginPath,
	position: PageErrorsOptions["position"],
): string | null {
	for (const frame of components) {
		const fn = nameIn(frame.fn);
		const found = position(frame.url, frame.line, frame.column, fn);
		if (found?.plugin === plugin) return found.name ?? null;
	}
	return null;
}

/** A stack line: mapped, `at <name> (<plugin>/<file>:<line>:<column>)`; else as the page named it, its URL's path. */
function stackLine(frame: PageFrame, mapped: PagePosition | undefined): string {
	const fn = frame.fn === "" ? "<anonymous>" : frame.fn;
	if (mapped === undefined) return `at ${fn} (${pathOf(frame.url)}:${frame.line}:${frame.column})`;
	// Looked up without a function's name, the map names the identifier at the position: no function's name.
	const name = nameIn(frame.fn) === undefined ? fn : (mapped.name ?? fn);
	return `at ${name} (${mapped.plugin}/${mapped.source}:${mapped.line}:${mapped.column})`;
}

/** A URL's path (the page's origin says nothing here); the text as it is when it is no URL. */
function pathOf(url: string): string {
	return URL.parse(url)?.pathname ?? url;
}

/** The log's line of a new entry: its plugin (or the page), component, message's first line, place and reporter. */
function logLine(row: PageError, plugin: string | undefined): string {
	const what = row.message.split("\n", 1)[0];
	const thrower = row.component === null ? "" : `${row.component} `;
	const where = row.where === null ? "" : ` at ${row.where}`;
	const from = row.name === "" ? row.by.kind : row.name;
	return `page error: ${plugin ?? "the page"}: ${thrower}(${row.kind}) ${what}${where}, from ${from}`;
}
