// Keeping things in step with a config file (target §4, "Kept things"): `keepThingsFrom`, the loop a plugin (the
// keeper) runs over its file's state to keep one kept thing per entry. One serialized routine on a JSON wake (the file's
// generation, its kinds' registration, a restore under way, the keeper's own dependencies): a pass prepares every entry
// (`spec.entries`: its checks, its placement) and decides one verdict per thing before it writes anything, then makes,
// updates and removes, each write fenced by the generation it decided from; one report per pass (`file.report`).
//
// A wake different from the one a running pass read cancels it (its waits end: a placement, a keyed make's claim or its
// wait for a retirement, the store's line) and the routine's next call runs on the newest values; the same wake never
// cancels its own pass (the first value both routines get, one edit from idle).
//
// The declarations (what the keeper declares per thing: the winning entry's prepared value, for policy to judge) are
// bound to the file's state: a new state withdraws, in the same change, every declaration whose entry changed, moved to
// a weaker layer, was overridden or became uncertain; an unrelated edit withdraws nothing. A preparation that a newer
// state overtook is never published. `settled` names the things whose entry is in force and whose writes succeeded.

import {
	type ConfigLayer,
	type Context,
	type Contract,
	type Ctx,
	type JsonValue,
	type KindName,
	type NativeWatchable,
	type P4Principal,
	type PluginName,
	type Self,
	type ThingId,
	type Watchable,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import {
	type ConfigEntryReport,
	type ConfigFileDef,
	type ConfigGeneration,
	type ConfigState,
	configFile,
} from "../config/config-file.ts";
import { ThingKinds, Things } from "./contract.server.ts";
import type { KeptRemoval, Source } from "./contract.ts";
import { isStaleConfig } from "./kept.ts";
import type { KeptDeclaration } from "./kept-declaration.ts";
import { derivedId } from "./keyed-make.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import { refusalKey } from "./messages.ts";
import { readAll } from "./read-all.ts";
import { isRestoreRefusal } from "./restores.ts";
import { sameValue } from "./world-rows.ts";

/** One entry of a config file for a kind, as its keeper prepared it (`keptEntry` builds it typed). */
export type KeptEntry = {
	readonly thingKind: KindName;
	/** The entry's key in its file (`mcpServers.linear` → `linear`): the keyed make's key, and what `raw` is found by. */
	readonly key: string;
	/** The thing's name at its make (the file key for mcp; a provider's display name). */
	readonly name: string;
	/** The make's input, checked against the kind's `input` by the keeper's `entries` and again by the make path. */
	readonly input: JsonValue;
	/** The kind's prepared value: what the entry runs once placed (mcp: `{ transport, source? }`). */
	readonly prepared: JsonValue;
	readonly layer: ConfigLayer;
	/** Where the entry is in its layer's value (`/mcpServers/linear`): what reports name. */
	readonly at: string;
	/** The entry as the file has it (JSON): what `stillWinning` compares with `rawEntries` of the state now. */
	readonly raw: JsonValue;
	/**
	 * What the keeping kind does with its existing thing before the kept make answers it, fenced by `generation` at its
	 * own write (a new thing gets only its make: `making` writes what it needs). `undefined`: nothing.
	 */
	readonly update: ((thing: ThingId, generation: ConfigGeneration, context: Context) => Promise<void>) | undefined;
};

/**
 * A typed `KeptEntry`: `input` checked against `Kind`'s input type at compile time, as `makeThing` does. `prepared` is
 * only bound to JSON here: its agreement with the kind is the kind's runtime check of its prepared schema.
 */
export function keptEntry<C extends Contract, I extends JsonValue, F, P extends JsonValue>(
	Kind: ThingKind<C, I, F>,
	entry: Omit<KeptEntry, "thingKind" | "input" | "prepared" | "update"> & {
		readonly input: I;
		readonly prepared: P;
		readonly update?: (
			thing: IdOf<ThingKind<C, I, F>>,
			generation: ConfigGeneration,
			context: Context,
		) => Promise<void>;
	},
): KeptEntry {
	const { update, ...rest } = entry;
	return {
		...rest,
		thingKind: Kind.name,
		// A thing this loop keeps for `Kind`'s entry is one of `Kind`'s things.
		update: update as KeptEntry["update"],
	};
}

/** What one layer says of one file key. */
export type LayerEntry =
	/** Valid, enabled, prepared; `note`: what its record says besides (value-free: a field the kind doesn't apply). */
	| { readonly kind: "entry"; readonly entry: KeptEntry; readonly note?: string }
	/** Off in its file (`enabled: false`). */
	| { readonly kind: "disabled"; readonly at: string; readonly raw: JsonValue }
	/** Refused by the keeper's checks: why, value-free. */
	| { readonly kind: "refused"; readonly at: string; readonly raw: JsonValue; readonly reason: string }
	/** Waiting for something not there yet (a kind's plugin, This device's seed): why, value-free. */
	| { readonly kind: "waiting"; readonly at: string; readonly raw: JsonValue; readonly reason: string };

/** One read layer's value: the admin's (its schema `A`) or the Pi's (`T`). */
export type LayerValue<T, A> =
	| { readonly layer: "admin"; readonly value: A }
	| { readonly layer: "pi"; readonly value: T };

/** What a keeper does with its file. */
export type KeepSpec<T, A> = {
	readonly keeper: PluginName;
	/** Names its reports (`<plugin>Plugin.id("keeper")`), as the file's `reporters` lists it. */
	readonly reporter: string;
	/** The kinds it keeps: their registration is part of the wake. */
	readonly kinds: readonly KindName[];
	/** What else its preparation depends on, as JSON watchables in the wake: a change runs a pass. */
	readonly dependencies: readonly (Watchable<JsonValue> | NativeWatchable<JsonValue>)[];
	/** Who makes a new thing, read once per pass: the plugin, or the Pi's owner. */
	readonly by: (ctx: Ctx<P4Principal>) => Promise<Source>;
	/** Where key `key`'s entry is in a layer's value (`/mcpServers/<key>`, escaped): what a record names. */
	readonly pointer: (key: string) => string;
	/** A layer's raw entries by file key, pure and synchronous: what `stillWinning` reads. */
	readonly rawEntries: (read: LayerValue<T, A>) => Readonly<Record<string, JsonValue>>;
	/**
	 * A layer's entries by file key, each prepared (placement, the input's check). Never rejects for one entry: each
	 * failure is that entry's `refused`, a dependency not there yet its `waiting`. Called only for `read` layers.
	 */
	readonly entries: (
		read: LayerValue<T, A>,
		ctx: Ctx<P4Principal>,
		context: Context,
	) => Promise<ReadonlyMap<string, LayerEntry>>;
};

/** What a keeper loop answers: both followed, both withdrawn per thing the moment its entry stops winning. */
export type KeptState = {
	/** The declarations in force (a JSON array: a member or a contribution takes it as is). */
	readonly declarations: Watchable<KeptDeclaration[]>;
	/** The ids of the things whose entry is in force and applied: what a kind gates use on by membership. */
	readonly settled: Watchable<ThingId[]>;
};

/** The layers a file's state carries, strongest first (`CONFIG_LAYERS`' order). */
const LAYERS = ["admin", "pi"] as const;

/** A layer a file's state carries. */
type StateLayer = (typeof LAYERS)[number];

/** What a pass reads at its start: the file's generation, its kinds registered, a restore, the dependencies. */
type Wake = {
	readonly generation: ConfigGeneration;
	// Mutable arrays: a derive's value is JSON.
	readonly registered: boolean[];
	readonly restoring: boolean;
	readonly dependencies: JsonValue[];
};

/** One entry a pass prepared to keep: its declaration, and the raw entry, layer, key and thing it was prepared from. */
type PreparedEntry = {
	readonly declaration: KeptDeclaration;
	readonly raw: JsonValue;
	readonly layer: ConfigLayer;
	readonly key: string;
	readonly thing: ThingId;
};

/** The entries a pass published (JSON). */
type PreparedSet = { readonly entries: readonly PreparedEntry[] };

/** What a thing's last successful keep applied: the layer and raw entry (JSON). */
type AppliedEntry = { readonly layer: ConfigLayer; readonly raw: JsonValue };

/** The successful keeps by thing (JSON). */
type Applied = Readonly<Record<ThingId, AppliedEntry>>;

/** Each read layer's raw entries (JSON). */
type RawLayers = {
	readonly admin?: Readonly<Record<string, JsonValue>>;
	readonly pi?: Readonly<Record<string, JsonValue>>;
};

const NONE: PreparedSet = { entries: [] };
const NONE_APPLIED: Applied = {};

/** Keeps the things `spec` derives from config file `file` in step with it, from `self`'s object (the file's head). */
export function keepThingsFrom<T, A>(
	self: Self<P4Principal>,
	file: ConfigFileDef<T, A>,
	spec: KeepSpec<T, A>,
): KeptState {
	const config = configFile(self, file);
	const state = self.follow(config.attach);
	const things = self.get(Things, {});
	const kinds = self.registry(ThingKinds);
	const registered = self.derive([kinds], ([table]) => spec.kinds.map((kind) => table.has(kind)));
	const wake = self.derive(
		[state, registered, things.restoring, ...spec.dependencies],
		([s, r, restoring, ...dependencies]): Wake => ({
			generation: s.generation,
			registered: r,
			restoring,
			dependencies: [...dependencies],
		}),
	);
	const prepared = self.writable<PreparedSet>(NONE);
	const applied = self.writable<Applied>(NONE_APPLIED);
	// Each read layer's raw entries, projected once per state (one `rawEntries` call per layer), never per declaration.
	const raw = self.derive([state], ([s]): RawLayers => rawLayers(s, spec.rawEntries));
	const declarations = self.derive([state, raw, prepared], ([s, r, p]) =>
		p.entries.filter((entry) => stillWinning(s, r, entry)).map((entry) => entry.declaration),
	);
	const settled = self.derive([declarations, prepared, applied], ([d, p, a]) => settledIds(d, p, a));

	/** One pass over the newest values (see the file's head); `context` is cancelled by a newer wake. */
	const pass = async (ctx: Ctx<P4Principal>, context: Context): Promise<void> => {
		const s = state.value;
		if (things.restoring.value) {
			config.report({ generation: s.generation, reporter: spec.reporter, entries: heldAll(s, spec) });
			return;
		}
		const by = await spec.by(ctx);
		const pi = await things.pi({}, context);
		const rows = await readAll(things.kept.ofKeeper, { keeper: spec.keeper, file: file.name }, context);
		const decided = await decide(s, spec, pi, rows, ctx, context);
		// A preparation a newer state overtook is never published: that state's pass prepares again.
		if (cancelled(context) || !config.current(s.generation)) return;
		const next = preparedOf(s.generation, spec.keeper, file.name, decided, prepared.value);
		const pruned = prunedApplied(applied.value, next);
		if (pruned !== applied.value) applied.set(pruned);
		if (next !== prepared.value) prepared.set(next);
		const reports: ConfigEntryReport[] = [];
		const applies: [ThingId, AppliedEntry][] = [];
		const actions = decided.verdicts;
		for (let at = 0; at < actions.length; at++) {
			const verdict = actions[at]!;
			try {
				const report = await act(verdict, by, pi, s.generation, context);
				if (report !== undefined) reports.push(report);
				if (verdict.kind === "keep" && report?.status === "applied")
					applies.push([verdict.thing, { layer: verdict.entry.layer, raw: verdict.entry.raw }]);
			} catch (error) {
				// Superseded: the newer pass reports. A newer generation: its pass reports.
				if (cancelled(context) || isStaleConfig(error)) return;
				if (isRestoreRefusal(error)) {
					// The rest waits for the restore's end (its end is a wake).
					for (const rest of actions.slice(at)) {
						const held = heldOf(rest, "a restore is under way: kept as it was");
						if (held !== undefined) reports.push(held);
					}
					break;
				}
				const failed = notApplied(verdict, reasonOf(error));
				if (failed !== undefined) reports.push(failed);
			}
		}
		if (applies.length > 0) applied.set(withApplied(applied.value, applies));
		config.report({ generation: s.generation, reporter: spec.reporter, entries: [...decided.reports, ...reports] });
	};

	/** The pass running now and the wake it read; a different wake cancels it. */
	let running: { readonly wake: Wake; readonly cancel: (reason?: unknown) => void } | undefined;
	self.on(wake, async ({ value }, ctx) => {
		const { context, cancel } = withCancel(ctx);
		const mine = { wake: value, cancel };
		running = mine;
		try {
			await pass(ctx, context);
		} catch (error) {
			// Superseded anywhere in the pass: quiet, the routine's next call runs the newest wake. Only the object's own
			// end, or a real failure, leaves the routine.
			if (!(cancelled(context) && !cancelled(ctx))) throw error;
		} finally {
			if (running === mine) running = undefined;
		}
	});
	// A wake different from the one the running pass read supersedes it; the same one never does.
	self.on(wake, ({ value }) => {
		if (running !== undefined && !sameWake(running.wake, value)) running.cancel(new Error("superseded"));
	});

	/**
	 * What `verdict` writes, in order, each fenced by `generation`; answers its report (`undefined`: none, a removal of
	 * a key gone from the file).
	 */
	const act = async (
		verdict: Verdict,
		by: Source,
		pi: WorkspaceId,
		generation: ConfigGeneration,
		context: Context,
	): Promise<ConfigEntryReport | undefined> => {
		const removal = (thing: ThingId) =>
			things.remove(
				{ thing, kept: { keeper: spec.keeper, file: file.name, generation } satisfies KeptRemoval },
				context,
			);
		switch (verdict.kind) {
			case "keep": {
				const { entry } = verdict;
				// A kind that left meanwhile starts no wait on its retirement: the entry waits for it.
				if (!kinds.value.has(entry.thingKind)) return waitingFor(verdict.record, entry.thingKind);
				if (verdict.live && entry.update !== undefined) await entry.update(verdict.thing, generation, context);
				await things.make(
					{
						kind: entry.thingKind,
						workspace: pi,
						name: entry.name,
						input: entry.input,
						by,
						key: entry.key,
						kept: { keeper: spec.keeper, layer: entry.layer, file: file.name, generation },
					},
					context,
				);
				return { ...verdict.record, status: "applied" };
			}
			case "disabled":
				for (const thing of verdict.things) await removal(thing);
				return { ...verdict.record, status: "applied" };
			case "remove":
				await removal(verdict.thing);
				return undefined;
			case "held":
			case "refused":
			case "waiting":
				return undefined;
		}
	};

	return { declarations, settled };
}

/** A report record before its status: where, the winning layer, how layers combine, and its text (value-free). */
type EntryRecord = Omit<ConfigEntryReport, "status">;

/** What a pass decided for one thing or key, before any write. */
type Verdict =
	/** Keep `thing` from `entry` (live: it exists now; its `update` runs first). */
	| {
			readonly kind: "keep";
			readonly entry: KeptEntry;
			readonly thing: ThingId;
			readonly live: boolean;
			readonly record: EntryRecord;
	  }
	/** Off in its file: the things of its key removed. */
	| { readonly kind: "disabled"; readonly things: readonly ThingId[]; readonly record: EntryRecord }
	/** No layer names it, every layer read whole or absent: removed. */
	| { readonly kind: "remove"; readonly thing: ThingId }
	/** Nothing written: held (an unreadable stronger layer), refused or waiting; reported before any write. */
	| { readonly kind: "held" | "refused" | "waiting" };

/** What `decide` answers: the verdicts with writes, in order, and the records of those without. */
type Decided = {
	readonly verdicts: readonly Verdict[];
	readonly reports: readonly ConfigEntryReport[];
};

/**
 * One verdict per thing or file key, from every read layer and every row the keeper keeps from the file (`rows`),
 * before any write: a key's strongest layer that names it decides it (see the table in the design: an unreadable layer
 * holds, an entry keeps, a refused or waiting entry holds, a disabled one removes); a row no layer names is removed
 * only when every layer was read whole or is absent.
 */
async function decide<T, A>(
	s: ConfigState<T, A>,
	spec: KeepSpec<T, A>,
	pi: WorkspaceId,
	rows: readonly { readonly thing: ThingId; readonly kind: KindName }[],
	ctx: Ctx<P4Principal>,
	context: Context,
): Promise<Decided> {
	const layers = new Map<StateLayer, ReadonlyMap<string, LayerEntry>>();
	const { admin, pi: piLayer } = s.layers;
	if (admin.kind === "read")
		layers.set("admin", await spec.entries({ layer: "admin", value: admin.value }, ctx, context));
	if (piLayer.kind === "read")
		layers.set("pi", await spec.entries({ layer: "pi", value: piLayer.value }, ctx, context));
	const unreadable = LAYERS.filter((layer) => s.layers[layer].kind === "unreadable");
	const keys = new Set<string>();
	for (const entries of layers.values()) for (const key of entries.keys()) keys.add(key);
	// The keeper's rows by id, and each key's rows (a row's id derives from its kind and its key).
	const rowKinds = new Set(rows.map((row) => row.kind));
	const byId = new Map(rows.map((row) => [row.thing, row]));
	const matched = new Set<ThingId>();
	const verdicts: Verdict[] = [];
	const reports: ConfigEntryReport[] = [];
	for (const key of keys) {
		const ofKey: ThingId[] = [];
		for (const kind of rowKinds) {
			const thing = derivedId(pi, kind, key);
			if (byId.has(thing)) ofKey.push(thing);
		}
		for (const thing of ofKey) matched.add(thing);
		const decision = decideKey(key, s, layers, ofKey, pi, spec.pointer);
		verdicts.push(...decision.verdicts);
		if (decision.report !== undefined) reports.push(decision.report);
	}
	// A row no read layer names: removed when every layer was read whole or is absent, else held.
	if (unreadable.length === 0)
		for (const row of rows) if (!matched.has(row.thing)) verdicts.push({ kind: "remove", thing: row.thing });
	return { verdicts, reports };
}

/** One file key's verdicts (its things') and its record when nothing is written for it (held, refused, waiting). */
function decideKey<T, A>(
	key: string,
	s: ConfigState<T, A>,
	layers: ReadonlyMap<StateLayer, ReadonlyMap<string, LayerEntry>>,
	ofKey: readonly ThingId[],
	pi: WorkspaceId,
	pointer: (key: string) => string,
): { readonly verdicts: readonly Verdict[]; readonly report: ConfigEntryReport | undefined } {
	for (let index = 0; index < LAYERS.length; index++) {
		const layer = LAYERS[index]!;
		const read = s.layers[layer];
		const weaker = LAYERS.slice(index + 1).filter((other) => layers.get(other)?.has(key) === true);
		if (read.kind === "unreadable") {
			// No takeover while a stronger claim is unknown: the key's things stay as they are.
			return {
				verdicts: [{ kind: "held" }],
				report: {
					at: pointer(key),
					layer,
					status: "held",
					text: `${layerName(layer)} can't be read: kept as it was`,
				},
			};
		}
		const entry = layers.get(layer)?.get(key);
		if (entry === undefined) continue;
		const record = (text: string): EntryRecord => ({
			at: entry.kind === "entry" ? entry.entry.at : entry.at,
			layer,
			rule: "strongest",
			text: weaker.length === 0 ? text : `${text}; ${weaker.map(layerName).join(" and ")} overridden`,
		});
		switch (entry.kind) {
			case "entry": {
				const thing = derivedId(pi, entry.entry.thingKind, key);
				const others = ofKey.filter((other) => other !== thing);
				return {
					verdicts: [
						{
							kind: "keep",
							entry: entry.entry,
							thing,
							live: ofKey.includes(thing),
							record: record(entry.note === undefined ? "kept" : `kept; ${entry.note}`),
						},
						// Its things of another kind (the entry's kind changed): no layer names them now.
						...others.map((other): Verdict => ({ kind: "remove", thing: other })),
					],
					report: undefined,
				};
			}
			case "disabled":
				return {
					verdicts: [{ kind: "disabled", things: ofKey, record: record("off in its file") }],
					report: undefined,
				};
			case "refused":
				return { verdicts: [{ kind: "refused" }], report: { ...record(entry.reason), status: "not-applied" } };
			case "waiting":
				return { verdicts: [{ kind: "waiting" }], report: { ...record(entry.reason), status: "waiting" } };
		}
	}
	// Named by no layer (a key only an unreadable layer's held content had is never here: no read layer has it).
	return { verdicts: ofKey.map((thing): Verdict => ({ kind: "remove", thing })), report: undefined };
}

/** How a report names a layer's file. */
function layerName(layer: ConfigLayer): string {
	switch (layer) {
		case "admin":
			return "the administrator's file";
		case "organization":
			return "the organization's file";
		case "pi":
			return "this Pi's file";
	}
}

/** Each read layer's raw entries in state `s`, projected once. */
function rawLayers<T, A>(s: ConfigState<T, A>, rawEntries: KeepSpec<T, A>["rawEntries"]): RawLayers {
	const admin = s.layers.admin;
	const pi = s.layers.pi;
	return {
		...(admin.kind === "read" ? { admin: rawEntries({ layer: "admin", value: admin.value }) } : {}),
		...(pi.kind === "read" ? { pi: rawEntries({ layer: "pi", value: pi.value }) } : {}),
	};
}

/**
 * Whether `entry` still wins in state `s` (its raw layers `r`): every stronger layer read or absent without its key,
 * its own layer read with its key holding the same raw entry. Own keys only: a server named `constructor` is an entry,
 * an inherited property is none.
 */
function stillWinning<T, A>(s: ConfigState<T, A>, r: RawLayers, entry: PreparedEntry): boolean {
	for (const layer of LAYERS) {
		const read = s.layers[layer];
		if (layer === entry.layer) {
			const own = r[layer];
			return (
				read.kind === "read" &&
				own !== undefined &&
				Object.hasOwn(own, entry.key) &&
				sameValue(own[entry.key], entry.raw)
			);
		}
		if (read.kind === "unreadable") return false;
		const raw = r[layer];
		if (raw !== undefined && Object.hasOwn(raw, entry.key)) return false;
	}
	return false;
}

/** The things whose declaration is in force (`d`, by identity) and whose applied entry is the one prepared. */
function settledIds(d: readonly KeptDeclaration[], p: PreparedSet, a: Applied): ThingId[] {
	const inForce = new Set(d);
	return p.entries
		.filter((entry) => {
			const done = a[entry.thing];
			return (
				inForce.has(entry.declaration) &&
				done !== undefined &&
				done.layer === entry.layer &&
				sameValue(done.raw, entry.raw)
			);
		})
		.map((entry) => entry.thing);
}

/** The entries `decided` keeps, as published for generation `generation`. */
function preparedOf(
	generation: ConfigGeneration,
	keeper: PluginName,
	file: string,
	decided: Decided,
	previous: PreparedSet,
): PreparedSet {
	const before = new Map(previous.entries.map((entry) => [entry.thing, entry]));
	const entries: PreparedEntry[] = [];
	for (const verdict of decided.verdicts) {
		if (verdict.kind !== "keep") continue;
		const { entry, thing } = verdict;
		// The same preparation keeps its declaration object (its generation the one it was first prepared at): a reader
		// comparing by identity sees no change for an edit elsewhere in the file.
		const earlier = before.get(thing);
		if (earlier !== undefined && samePreparation(earlier, entry)) {
			entries.push(earlier);
			continue;
		}
		entries.push({
			declaration: {
				keeper,
				kind: entry.thingKind,
				key: entry.key,
				layer: entry.layer,
				prepared: entry.prepared,
				file,
				generation,
			},
			raw: entry.raw,
			layer: entry.layer,
			key: entry.key,
			thing,
		});
	}
	if (entries.length === previous.entries.length && entries.every((entry, at) => entry === previous.entries[at]))
		return previous;
	return entries.length === 0 ? NONE : { entries };
}

/** Whether `entry` is prepared as `earlier` was: its kind, key, layer, raw entry and prepared value. */
function samePreparation(earlier: PreparedEntry, entry: KeptEntry): boolean {
	return (
		earlier.declaration.kind === entry.thingKind &&
		earlier.key === entry.key &&
		earlier.layer === entry.layer &&
		sameValue(earlier.raw, entry.raw) &&
		sameValue(earlier.declaration.prepared, entry.prepared)
	);
}

/**
 * `applied` without the records no current entry names, or whose entry differs from the one prepared now (`next`):
 * the same object when nothing goes.
 */
function prunedApplied(applied: Applied, next: PreparedSet): Applied {
	const now = new Map(next.entries.map((entry) => [entry.thing, entry]));
	const kept: [ThingId, AppliedEntry][] = [];
	let dropped = false;
	for (const [thing, done] of Object.entries(applied) as [ThingId, AppliedEntry][]) {
		const entry = now.get(thing);
		if (entry !== undefined && entry.layer === done.layer && sameValue(entry.raw, done.raw)) kept.push([thing, done]);
		else dropped = true;
	}
	return dropped ? Object.fromEntries(kept) : applied;
}

/** `applied` with `applies` added. */
function withApplied(applied: Applied, applies: readonly [ThingId, AppliedEntry][]): Applied {
	return { ...applied, ...Object.fromEntries(applies) };
}

/** Whether two wakes are the same, field by field. */
function sameWake(a: Wake, b: Wake): boolean {
	return (
		a.generation === b.generation &&
		a.restoring === b.restoring &&
		a.registered.length === b.registered.length &&
		a.registered.every((value, index) => value === b.registered[index]) &&
		a.dependencies.length === b.dependencies.length &&
		a.dependencies.every((value, index) => sameValue(value, b.dependencies[index]))
	);
}

/** Every key of state `s`'s read layers `held` (a restore under way): nothing written, each kept as it was. */
function heldAll<T, A>(s: ConfigState<T, A>, spec: KeepSpec<T, A>): ConfigEntryReport[] {
	const raw = rawLayers(s, spec.rawEntries);
	const reports: ConfigEntryReport[] = [];
	const seen = new Set<string>();
	for (const layer of LAYERS) {
		for (const key of Object.keys(raw[layer] ?? {})) {
			if (seen.has(key)) continue;
			seen.add(key);
			reports.push({ at: spec.pointer(key), layer, status: "held", text: "a restore is under way: kept as it was" });
		}
	}
	return reports;
}

/** `verdict`'s record `held` with `text`, for a verdict with a record. */
function heldOf(verdict: Verdict, text: string): ConfigEntryReport | undefined {
	return verdict.kind === "keep" || verdict.kind === "disabled"
		? { ...verdict.record, status: "held", text }
		: undefined;
}

/** `verdict`'s record `not-applied` with `reason`, for a verdict with a record. */
function notApplied(verdict: Verdict, reason: string): ConfigEntryReport | undefined {
	return verdict.kind === "keep" || verdict.kind === "disabled"
		? { ...verdict.record, status: "not-applied", text: reason }
		: undefined;
}

/** A keep's record `waiting` for kind `kind`'s plugin. */
function waitingFor(record: EntryRecord, kind: KindName): ConfigEntryReport {
	return { ...record, status: "waiting", text: `waiting for ${kind.slice(0, kind.lastIndexOf("."))}` };
}

/** Why a write failed, value-free: a refusal's message key, else the failure's kind. */
function reasonOf(error: unknown): string {
	const key = refusalKey(error);
	return typeof key === "string" ? `refused: ${key}` : "it failed; see the log";
}

/** Whether `context` was cancelled (read through a call: a check before an await doesn't hold after it). */
function cancelled(context: Context): boolean {
	return context.abortSignal?.aborted === true;
}
