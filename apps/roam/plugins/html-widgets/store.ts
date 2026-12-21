// The HTML widgets store on the server (`WidgetsStore`): each widget's versions and newest errors, keyed by its thing id,
// and its state, one keyed document per widget (`pi.state`). Versions are written once, never changed. The state changes
// by Chord Delta's ops, stored as deltas with a base now and then, and every holder of the widget gets them as deltas.
// All of it lives as long as the thing (the kind's `deleted` clears it). It checks no caller: the things layer admits
// them.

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
	keyed,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
import { assertDeltaOp, type DeltaOp } from "@earendil-works/pi-roam/v1/server";
import {
	ERROR_MAX,
	ERRORS_MAX,
	type ErrorReport,
	ErrorReports,
	STATE_BYTES_MAX,
	StateOps,
	VersionRead,
	VersionRow,
	WIDGET_BYTES_MAX,
	type WidgetEdit,
	WidgetEdits,
	WidgetError,
	WidgetErrors,
	WidgetHtml,
	WidgetId,
	WidgetState,
	WidgetVersion,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

/** Every widget's versions and errors, keyed by the widget's thing id; its named queries and every write. */
export const WidgetsStore = htmlWidgetsPlugin.local("store", {
	// 2: `states` and `changeState`.
	version: 2,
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
		/** Widget `key`'s state: `at` gives `{}` at revision 0 until first changed (`state` is a reference's own). */
		states: keyed(WidgetState),
		/** Applies `ops` to widget `widget`'s state (`WidgetKind.changeState`); answers the revision that holds them. */
		changeState: method(obj({ widget: WidgetId, ops: StateOps }), obj({ revision: int({ min: 1 }) })),
		/** Removes a widget's versions, errors and state. Safe to repeat. */
		clear: method(obj({ widget: WidgetId })),
	},
});

/** Every widget's state, by the widget's id; absent until first changed (`at`: `{}` at revision 0). */
const States = htmlWidgetsPlugin.document("state", {
	schema: WidgetState,
	version: 1,
	keyed: true,
	persist: true,
	initial: (): WidgetState => ({ value: {}, revision: 0 }),
	// A tick is a delta of a few bytes: a new base every 64, so a load replays at most that many.
	checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 64,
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
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WidgetsStore, (_params, self) => {
		const versions = self.table(Versions);
		const errors = self.table(Errors);
		const states = self.document(States);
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
			states,
			changeState: async ({ widget, ops }, ctx) => {
				const checked = checkedOps(ops);
				// Applied and bounded in the one commit, on the state as that commit finds it: a refusal (a path to nothing,
				// past the bound) throws and the commit is dropped, so changes landing together never pass the bound.
				const revision = await states.change(
					widget,
					(draft) => {
						for (const op of checked) applied(draft.value, op);
						checkStateSize(draft.value);
						draft.revision += 1;
						return draft.revision;
					},
					ctx,
				);
				return { revision };
			},
			clear: ({ widget }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(versions, (row) => eq(row.widget, widget));
					tx.delete(errors, { widget });
					await tx.retire(states, widget);
					return null;
				}, ctx),
		};
	});
}

/**
 * `ops` as Chord Delta's ops, each checked by Delta's validator (verbs, shapes, no `__proto__`, `constructor` or
 * `prototype` in a path): a frame's and a model's, a trust boundary. A replacement of the whole state (`r`) is refused:
 * a change names what it changes.
 */
function checkedOps(ops: readonly unknown[]): readonly DeltaOp[] {
	try {
		return ops.map((op) => {
			assertDeltaOp(op);
			if (op[0] === "r") throw new TypeError("a change can't replace the whole state");
			return op;
		});
	} catch (error) {
		throw stateRefused(error instanceof Error ? error.message : String(error));
	}
}

/** Refuses `value` past `STATE_BYTES_MAX` of UTF-8 JSON, saying its size. */
function checkStateSize(value: unknown): void {
	const bytes = Buffer.byteLength(JSON.stringify(value), "utf8");
	if (bytes <= STATE_BYTES_MAX) return;
	const kib = Math.ceil(bytes / 1024);
	throw invalid("args", `html-widgets: the state would be ${kib} KiB of JSON; at most ${STATE_BYTES_MAX / 1024} KiB`, {
		message: messages.message("stateTooLarge"),
	});
}

/** A JSON object or array a draft hands out: what an op's path walks through. */
type Container = Record<string | number, unknown>;

/**
 * Applies checked op `op` to `state`, a document draft's value, by plain assignments, deletions and array calls (a
 * draft refuses `defineProperty`, which Delta's own `apply` uses), so Chord records its own ops for them: the deltas
 * stored and sent. A path that doesn't lead anywhere (a missing key, an array where an object is due, an element past
 * an array's end) refuses the whole change, as Delta's applier refuses it.
 */
function applied(state: Container, op: DeltaOp): void {
	if (op[0] === "r") return;
	const path = op[1];
	if (op[0] === "p" || op[0] === "m") {
		const list = at(state, path);
		if (!Array.isArray(list)) throw stateRefused(`no array at ${JSON.stringify(path)}`);
		if (op[0] === "p") spliced(list, op[2], op[3], op[4]);
		else {
			const before = [...list];
			if (op[2].length !== before.length) throw stateRefused(`the permutation doesn't fit ${JSON.stringify(path)}`);
			op[2].forEach((from, to) => {
				list[to] = before[from];
			});
		}
		return;
	}
	const parent = at(state, path.slice(0, -1));
	const key = path[path.length - 1]!;
	// An element of an array by its index, at most one past its end (Delta's rule: no holes, which JSON can't carry).
	if (Array.isArray(parent) && (typeof key !== "number" || key > parent.length))
		throw stateRefused(`no element at ${JSON.stringify(path)}`);
	switch (op[0]) {
		case "s":
			parent[key] = op[2];
			return;
		case "d":
			if (!Array.isArray(parent)) delete parent[key];
			else if (Number(key) < parent.length) parent.splice(Number(key), 1);
			else throw stateRefused(`no element at ${JSON.stringify(path)}`);
			return;
		case "a":
		case "t": {
			const text = parent[key];
			if (typeof text !== "string") throw stateRefused(`no text at ${JSON.stringify(path)}`);
			parent[key] = op[0] === "a" ? text + op[2] : text.slice(op[2]);
		}
	}
}

/** How many items one `splice` call inserts at most: well inside every engine's argument limit. */
const SPLICE_CHUNK = 10_000;

/**
 * `list` with `remove` elements at `start` replaced by `items`, the items inserted in chunks: one `splice` call with
 * all of them as arguments overflows the engine's argument limit past about 100,000 (Chord's applier does the same).
 */
function spliced(list: unknown[], start: number, remove: number, items: readonly unknown[]): void {
	list.splice(start, remove);
	for (let offset = 0; offset < items.length; offset += SPLICE_CHUNK)
		list.splice(start + offset, 0, ...items.slice(offset, offset + SPLICE_CHUNK));
}

/** The container at `path` from `root`; refused where the path leads to none (an array's element only by index). */
function at(root: Container, path: readonly (string | number)[]): Container {
	let here: unknown = root;
	for (const segment of path) {
		if (
			typeof here !== "object" ||
			here === null ||
			(Array.isArray(here) && typeof segment !== "number") ||
			!Object.hasOwn(here, segment)
		) {
			throw stateRefused(`nothing at ${JSON.stringify(path)}`);
		}
		here = (here as Container)[segment];
	}
	if (typeof here !== "object" || here === null) throw stateRefused(`nothing to change at ${JSON.stringify(path)}`);
	return here as Container;
}

/** The refusal of a change whose op doesn't apply (`detail` for agents and logs). */
function stateRefused(detail: string) {
	return invalid("args", `html-widgets: ${detail}`, { message: messages.message("stateRefused") });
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
