// The HTML widgets store on the server (`WidgetsStore`): each widget's versions and newest errors, keyed by its thing id.
// Versions are written once, never changed. They live as long as the thing (the kind's `deleted` clears them). It
// checks no caller: the things layer admits them.

import {
	and,
	arr,
	bool,
	Caller,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	obj,
	opt,
	type P4Principal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/p4/v1";
import {
	ERROR_MAX,
	ERRORS_MAX,
	type ErrorReport,
	ErrorReports,
	VersionRead,
	VersionRow,
	WIDGET_BYTES_MAX,
	type WidgetEdit,
	WidgetEdits,
	WidgetError,
	WidgetErrors,
	WidgetHtml,
	WidgetId,
	WidgetVersion,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

/** Every widget's versions and errors, keyed by the widget's thing id; its named queries and every write. */
export const WidgetsStore = htmlWidgetsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Widget `widget`'s versions, the newest first; version `version` of it alone (`one`: none when it has none). */
		versions: queries(VersionRow, {
			ofWidget: obj({ widget: WidgetId }),
			one: obj({ widget: WidgetId, version: WidgetVersion }),
		}),
		/** What widget `widget`'s newest version reported; no row while it reported nothing. */
		errors: queries(WidgetErrors, { ofWidget: obj({ widget: WidgetId }) }),
		/** Writes widget `widget`'s next version (its first for a new widget); answers its number. */
		write: method(obj({ widget: WidgetId, html: WidgetHtml }), WidgetVersion),
		/** Writes widget `widget`'s next version as its newest with `edits` applied; answers its number. */
		edit: method(obj({ widget: WidgetId, edits: WidgetEdits }), WidgetVersion),
		/** Version `version` of widget `widget` (its newest when left out). Refused for a version it doesn't have. */
		read: method(obj({ widget: WidgetId, version: opt(WidgetVersion) }), VersionRead),
		/** Keeps what version `version` of widget `widget` hit, while it is the newest (`WidgetKind.report`). */
		report: method(
			obj({
				widget: WidgetId,
				version: WidgetVersion,
				errors: ErrorReports,
				by: Caller,
				name: str(),
				writes: bool(),
			}),
		),
		/** Removes a widget's versions and errors. Safe to repeat. */
		clear: method(obj({ widget: WidgetId })),
	},
});

/** One row per version, never changed once written. The key orders a widget's versions. */
const Versions = htmlWidgetsPlugin.table("versions", {
	version: 1,
	columns: { widget: WidgetId, version: int(), html: str(), writtenAt: EpochMs },
	key: ["widget", "version"],
});

/** Version 1 of `Errors`: each error its text and when it first came (`{ text, at }`). */
export const ErrorsV1 = htmlWidgetsPlugin.table("errors", {
	version: 1,
	columns: {
		widget: WidgetId,
		version: int(),
		errors: json(arr(obj({ text: str({ max: ERROR_MAX }), at: EpochMs })), { version: 1 }),
	},
	key: ["widget"],
});

/**
 * One row per widget whose newest version reported something; a new version removes it. Version 2: each error says its
 * kind and who reported it (`WidgetError`). Version 1 is its history's base only: no store kept this table at version 1
 * (its rows were the earlier plugin's, under another name), but stores record version 2 now, so both stay. Were version
 * 1's errors ever read, they would read as none: they name no reporter, and giving them one (the server's, trusted)
 * would tell the agent untrusted text came from trusted code.
 */
const Errors = evolveTable(ErrorsV1, (t) =>
	t.json("errors", json(arr(WidgetError), { version: 2, migrate: (): WidgetError[] => [] })),
);

/** Serves `WidgetsStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(WidgetsStore, (_params, self) => {
		const versions = self.table(Versions);
		const errors = self.table(Errors);
		/** Widget `widget`'s newest version as stored, read in `tx` (the key's last row). */
		const newestIn = async (tx: Tx, widget: WidgetId) => (await tx.page(versions, newestFirst(widget), 1)).items[0];
		/** Writes `html` as widget `widget`'s next version after `newest`, its errors dropped; answers its number. */
		const next = (tx: Tx, widget: WidgetId, newest: number, html: string): number => {
			checkSize(html);
			const version = newest + 1;
			tx.put(versions, { widget, version, html, writtenAt: epochNow() });
			tx.delete(errors, { widget });
			return version;
		};
		return {
			versions: self.queries(
				versions,
				{
					map: ({ version, writtenAt }) => ({ version, writtenAt }),
					reads: ["version", "writtenAt"],
				},
				{
					// The key: the widget fixed, its versions the newest first.
					ofWidget: ({ widget }: { widget: WidgetId }) => newestFirst(widget),
					// The key, whole: one row or none, its HTML unread.
					one: ({ widget, version }: { widget: WidgetId; version: number }) =>
						query(Versions).where((row) => and(eq(row.widget, widget), eq(row.version, version))),
				},
			),
			errors: self.queries(
				errors,
				{ map: ({ version, errors }) => ({ version, errors }), reads: ["version", "errors"] },
				// The key.
				{ ofWidget: ({ widget }: { widget: WidgetId }) => query(Errors).where((row) => eq(row.widget, widget)) },
			),
			write: ({ widget, html }, ctx) =>
				self.tx(async (tx) => next(tx, widget, (await newestIn(tx, widget))?.version ?? 0, html), ctx),
			edit: ({ widget, edits }, ctx) =>
				self.tx(async (tx) => {
					const newest = await newestIn(tx, widget);
					if (newest === undefined) throw noVersion(widget, undefined);
					return next(tx, widget, newest.version, edited(newest.html, edits));
				}, ctx),
			read: ({ widget, version }, ctx) =>
				self.tx(async (tx) => {
					const row =
						version === undefined ? await newestIn(tx, widget) : await tx.get(versions, { widget, version });
					if (row === undefined) throw noVersion(widget, version);
					return { version: row.version, writtenAt: row.writtenAt, html: row.html };
				}, ctx),
			report: ({ widget, version, errors: reports, by, name, writes }, ctx) =>
				self.tx(async (tx) => {
					// Only the newest version's errors are kept: a widget open on an older one says nothing about the newest.
					if ((await newestIn(tx, widget))?.version !== version) return null;
					const kept = await tx.get(errors, { widget });
					const known = kept?.version === version ? kept.errors : [];
					const merged = mergedErrors(known, reports, { by, name, writes });
					if (merged === known) return null;
					tx.put(errors, { widget, version, errors: merged });
					return null;
				}, ctx),
			clear: ({ widget }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(versions, (row) => eq(row.widget, widget));
					tx.delete(errors, { widget });
					return null;
				}, ctx),
		};
	});
}

/** Widget `widget`'s versions, the newest first: the key, the widget fixed. */
function newestFirst(widget: WidgetId) {
	return query(Versions)
		.where((row) => eq(row.widget, widget))
		.orderBy((row) => row.version, "desc");
}

/** Refuses `html` past `WIDGET_BYTES_MAX` of UTF-8, saying its size. */
function checkSize(html: string): void {
	const bytes = Buffer.byteLength(html, "utf8");
	if (bytes <= WIDGET_BYTES_MAX) return;
	const mib = (bytes / (1024 * 1024)).toFixed(1);
	throw invalid("args", `html-widgets: the widget is ${mib} MiB (${bytes} bytes of UTF-8); at most 2 MiB`, {
		message: messages.message("tooLarge"),
	});
}

/**
 * `html` with `edits` applied in order, each `old` exactly once in the text it applies to; refused otherwise, and when
 * they leave nothing (no version is empty: a write and a make refuse one too).
 */
function edited(html: string, edits: readonly WidgetEdit[]): string {
	let text = html;
	for (const { old, new: replacement } of edits) {
		const at = text.indexOf(old);
		if (at < 0) throw editRefused(`a replacement's old text is not in the widget: ${preview(old)}`, "editNotFound");
		if (text.indexOf(old, at + 1) >= 0) {
			throw editRefused(
				`a replacement's old text is in the widget more than once (give more of it): ${preview(old)}`,
				"editNotUnique",
			);
		}
		text = text.slice(0, at) + replacement + text.slice(at + old.length);
	}
	if (text === "") throw editRefused("the edits leave the widget empty; write it again instead", "editEmpty");
	return text;
}

/**
 * `known` with each report of `reports` whose text isn't in it yet, at the time it came and by `reporter`, up to
 * `ERRORS_MAX`; `known` itself when nothing new came, so a widget that keeps reporting the same error writes
 * nothing.
 */
function mergedErrors(
	known: WidgetError[],
	reports: readonly ErrorReport[],
	reporter: Pick<WidgetError, "by" | "name" | "writes">,
): WidgetError[] {
	const seen = new Set(known.map(({ text }) => text));
	const added: WidgetError[] = [];
	const at = epochNow();
	for (const { kind, text } of reports) {
		if (known.length + added.length === ERRORS_MAX) break;
		if (seen.has(text)) continue;
		seen.add(text);
		added.push({ kind, text, at, ...reporter });
	}
	return added.length === 0 ? known : [...known, ...added];
}

/** The start of `text` for a refusal: enough to find it. */
function preview(text: string): string {
	return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** The refusal of an edit that doesn't apply (`detail` for agents and logs, `key` the message people read). */
function editRefused(detail: string, key: "editNotFound" | "editNotUnique" | "editEmpty") {
	return invalid("args", `html-widgets: ${detail}`, { message: messages.message(key) });
}

/** The refusal of a version the widget doesn't have (`undefined`: it has none). */
function noVersion(widget: WidgetId, version: number | undefined) {
	const which = version === undefined ? "no version" : `no version ${version}`;
	return invalid("args", `html-widgets: ${widget} has ${which}`, { message: messages.message("noVersion") });
}
