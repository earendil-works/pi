// Keeping things in step with a config file (target §4, "Kept things"): `keepThingsFrom`, the loop a plugin (the
// keeper) runs over its file's state to keep one kept thing per entry. One serialized routine on a JSON wake (the file's
// generation, its kinds' registrations (a kind replaced by a hot reload too), a restore under way, a change of device
// policy's part for its kinds, the keeper's own dependencies): a pass reads the keeper's rows, prepares every entry
// (`spec.entries`: its checks, its placement) and decides one verdict per key and row before it writes anything, then
// makes (with the value it prepared), updates and removes, each write fenced by the generation it decided from; one
// report per pass (`file.report`), one record per key.
//
// A wake different from the one a running pass read cancels it (its waits end: the maker's lookup, a placement, a keyed
// make's claim or its wait for a retirement, the store's line) and the routine's next call runs on the newest values;
// the same wake never cancels its own pass (the first value both routines get, one edit from idle).
//
// The declarations (what the keeper declares per thing: the winning entry's prepared value, for policy to judge) are
// bound to the file's state: every state, as the reader gives it (never folded), takes out of the prepared set each
// entry that no longer wins as it was prepared (changed, moved to a weaker layer, overridden, or made uncertain by an
// unreadable layer); an unrelated edit takes out nothing. Once out, only a new preparation brings an entry back, and a
// preparation a newer state overtook is never published. `settled` names the things whose entry is in force and whose
// writes for that very preparation succeeded.

import {
	CONFIG_LAYERS,
	type ConfigLayer,
	type Context,
	type Contract,
	type Ctx,
	type FollowAttach,
	type JsonValue,
	type KindName,
	type MessageData,
	type NativeWatchable,
	type PiRoamPrincipal,
	type PluginName,
	reportError,
	type Self,
	type ThingId,
	type Watchable,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	type ConfigEntryReport,
	type ConfigFileDef,
	type ConfigGeneration,
	type ConfigState,
	configFile,
} from "../config/config-file.ts";
import { KindHooks, ThingKinds, Things } from "./contract.server.ts";
import { type KeptRemoval, pluginOfName, type Source } from "./contract.ts";
import { isStaleConfig } from "./kept.ts";
import type { KeptDeclaration } from "./kept-declaration.ts";
import { derivedId } from "./keyed-make.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import { refusalKey } from "./messages.ts";
import { policySlice, sameSlice } from "./policy.ts";
import { policySnapshot } from "./policy-serve.ts";
import { readAll } from "./read-all.ts";
import { isRestoreRefusal } from "./restores.ts";
import { sameValue } from "./world-rows.ts";

/** One entry of a config file for a kind, as its keeper prepared it (`keptEntry` builds it typed). */
export type KeptEntry = {
	readonly thingKind: KindName;
	/** The entry's key in its file (`mcpServers.linear` → `linear`): the keyed make's key, its records' pointer's. */
	readonly key: string;
	/** The thing's name at its make (the file key for mcp; a provider's display name). */
	readonly name: string;
	/** The make's input, checked against the kind's `input` by the keeper's `entries` and again by the make path. */
	readonly input: JsonValue;
	/** The kind's prepared value: what the entry runs once placed (mcp: `{ transport, source? }`). */
	readonly prepared: JsonValue;
	readonly layer: ConfigLayer;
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
	| { readonly kind: "disabled" }
	/** Refused by the keeper's checks: why, value-free. */
	| { readonly kind: "refused"; readonly reason: string }
	/** Waiting for something not there yet (a kind's plugin, This device's seed): why, value-free. */
	| { readonly kind: "waiting"; readonly reason: string };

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
	/**
	 * Who makes a new thing, read once per pass: the plugin, or the Pi's owner. `ctx` for `ctx.get` only; `context`
	 * (cancelled by a newer wake) for every call that may wait.
	 */
	readonly by: (ctx: Ctx<PiRoamPrincipal>, context: Context) => Promise<Source>;
	/** Where key `key`'s entry is in a layer's value (`/mcpServers/<key>`, escaped): what every record names. */
	readonly pointer: (key: string) => string;
	/** A layer's raw entries by file key, pure and synchronous: what a preparation is bound to. */
	readonly rawEntries: (read: LayerValue<T, A>) => Readonly<Record<string, JsonValue>>;
	/**
	 * A layer's entries by file key, each prepared (placement, the input's check). Never rejects for one entry: each
	 * failure is that entry's `refused`, a dependency not there yet its `waiting`. Called only for `read` layers; `ctx`
	 * for `ctx.get` only, `context` (cancelled by a newer wake) for every call that may wait.
	 */
	readonly entries: (
		read: LayerValue<T, A>,
		ctx: Ctx<PiRoamPrincipal>,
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

/** A layer a file's state carries. */
type StateLayer = keyof ConfigState<unknown, unknown>["layers"];

/** Every layer a file's state carries: a layer the state gains and this misses fails to compile. */
const STATE_LAYERS: Readonly<Record<StateLayer, true>> = { admin: true, pi: true };

/** The layers a file's state carries, strongest first (`CONFIG_LAYERS`' order). */
const LAYERS: readonly StateLayer[] = CONFIG_LAYERS.filter((layer): layer is StateLayer =>
	Object.hasOwn(STATE_LAYERS, layer),
);

/** What a pass reads at its start: the file's generation, its kinds' registrations, a restore, the dependencies. */
type Wake = {
	readonly generation: ConfigGeneration;
	/**
	 * How many times one of the keeper's kinds was registered, replaced or unregistered: a kind loaded again (also hot,
	 * while a make of it ran) makes the entries it refused or kept waiting.
	 */
	readonly registrations: number;
	readonly restoring: boolean;
	/** How many times device policy's part for the keeper's kinds changed: a relaxed policy makes a refused entry. */
	readonly policy: number;
	// A mutable array: a derive's value is JSON.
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

/** The entries in force (JSON): published by a pass, each taken out once its entry no longer wins. */
type PreparedSet = { readonly entries: readonly PreparedEntry[] };

/**
 * What a thing's last successful keep applied, recorded for the prepared entry in force: its key (JSON). A record lives
 * only as long as that very entry object stays in force (`carriedApplied`), so it never needs the entry's values.
 */
type AppliedEntry = { readonly key: string };

/** The successful keeps by thing (JSON). */
type Applied = Readonly<Record<ThingId, AppliedEntry>>;

/** Each read layer's raw entries (JSON). */
type RawLayers = Partial<Readonly<Record<StateLayer, Readonly<Record<string, JsonValue>>>>>;

const NONE: PreparedSet = { entries: [] };
const NONE_APPLIED: Applied = {};

/** Keeps the things `spec` derives from config file `file` in step with it, from `self`'s object (the file's head). */
export function keepThingsFrom<T, A>(
	self: Self<PiRoamPrincipal>,
	file: ConfigFileDef<T, A>,
	spec: KeepSpec<T, A>,
): KeptState {
	const config = configFile(self, file);
	const prepared = self.writable<PreparedSet>(NONE);
	const applied = self.writable<Applied>(NONE_APPLIED);
	// Each state's raw entries, projected once (one `rawEntries` call per read layer), kept for the pass that reads it.
	let projected: { readonly state: ConfigState<T, A>; readonly raw: RawLayers } | undefined;
	const rawOf = (s: ConfigState<T, A>): RawLayers => {
		if (projected?.state !== s) projected = { state: s, raw: rawLayers(s, spec.rawEntries) };
		return projected.raw;
	};
	// Every state as it comes, in order: an entry it no longer lets win as prepared leaves the prepared set at once, so a
	// state that brings the entry back later finds it gone until a pass prepares it again.
	const attach: FollowAttach<ConfigState<T, A>> = (observer, context) =>
		config.attach(
			{
				advance: (call, at) => {
					// The reader's values for this file are its states.
					if (call.kind === "value") withdraw(call.value as ConfigState<T, A>);
					observer.advance(call, at);
				},
				end: (end) => observer.end(end),
			},
			context,
		);
	const withdraw = (s: ConfigState<T, A>) => {
		const raw = rawOf(s);
		const now = prepared.value.entries;
		const winning = now.filter((entry) => stillWinning(s, raw, entry));
		if (winning.length < now.length) prepared.set(winning.length === 0 ? NONE : { entries: winning });
	};
	const state = self.follow(attach);
	const things = self.get(Things, {});
	const kinds = self.registry(ThingKinds);
	// A registration is its hooks' contribution, made anew by every facet that registers the kind (`one.ts`): a hot
	// reload replaces it with the kind still registered.
	const hooks = self.registry(KindHooks);
	const registrations = changeCount(
		self,
		hooks,
		(table) => spec.kinds.map((kind) => table.get(kind)?.value),
		(a, b) => a === b,
	);
	const policy = changeCount(
		self,
		policySnapshot(self),
		(now) =>
			now === undefined
				? undefined
				: spec.kinds.map((kind) => {
						const facts = kinds.value.get(kind)?.value.policy;
						return facts === undefined ? undefined : policySlice(now, facts);
					}),
		sameSlice,
	);
	const wake = self.derive(
		[state, registrations, things.restoring, policy, ...spec.dependencies],
		([s, registered, restoring, changes, ...dependencies]): Wake => ({
			generation: s.generation,
			registrations: registered,
			restoring,
			policy: changes,
			dependencies,
		}),
	);
	const declarations = self.derive([prepared], ([p]) => p.entries.map((entry) => entry.declaration));
	const settled = self.derive([prepared, applied], ([p, a]) => settledIds(p, a));

	/** One pass over the newest values (see the file's head); `context` is cancelled by a newer wake. */
	const pass = async (ctx: Ctx<PiRoamPrincipal>, context: Context): Promise<void> => {
		const s = state.value;
		const raw = rawOf(s);
		if (things.restoring.value) {
			config.report({ generation: s.generation, reporter: spec.reporter, entries: heldAll(s, raw, spec.pointer) });
			return;
		}
		const by = await spec.by(ctx, context);
		const pi = await things.pi({}, context);
		const rows = await readAll(things.kept.ofKeeper, { keeper: spec.keeper, file: file.name }, context);
		const decided = await decide(s, raw, spec, pi, rows, applied.value, ctx, context);
		// A preparation a newer state overtook is never published: that state's pass prepares again.
		if (cancelled(context) || !config.current(s.generation)) return;
		const next = preparedOf(s.generation, spec.keeper, file.name, decided, prepared.value);
		const carried = carriedApplied(applied.value, next, prepared.value, decided.verdicts);
		if (carried !== applied.value) applied.set(carried);
		if (next !== prepared.value) prepared.set(next);
		const reports: ConfigEntryReport[] = [...decided.reports];
		// Each keep's outcome: what it applied, or `null` (failed or waiting: not applied now).
		const outcomes = new Map<ThingId, AppliedEntry | null>();
		// The outcomes so far, also when a newer state ends the pass early: a keep that failed loses its record.
		const record = () => {
			const after = withOutcomes(applied.value, outcomes);
			if (after !== applied.value) applied.set(after);
		};
		const { verdicts } = decided;
		for (let at = 0; at < verdicts.length; at++) {
			const verdict = verdicts[at]!;
			try {
				const done = await act(verdict, by, pi, s.generation, context);
				if (done.report !== undefined) reports.push(done.report);
				if (verdict.kind === "keep") outcomes.set(verdict.thing, done.applied ?? null);
			} catch (error) {
				// Superseded: the newer pass reports. A newer generation: its pass reports.
				if (cancelled(context) || isStaleConfig(error)) {
					record();
					return;
				}
				if (isRestoreRefusal(error)) {
					// The rest waits for the restore's end (its end is a wake).
					for (const rest of verdicts.slice(at)) reports.push(withStatus(rest.record, "held", RESTORE_HOLDS));
					break;
				}
				reports.push(withStatus(verdict.record, "not-applied", failure(error, context)));
				if (verdict.kind === "keep") outcomes.set(verdict.thing, null);
			}
		}
		record();
		config.report({ generation: s.generation, reporter: spec.reporter, entries: reports });
	};

	/** Why `error` failed a write, value-free; reported as a failure unless it is a refusal (see `reasonOf`). */
	const failure = (error: unknown, context: Context): string => {
		const reason = reasonOf(error);
		if (reason === undefined) reportError(`${spec.keeper}: keeping ${file.name}`, error, context);
		return reason ?? "it failed (in the server's log)";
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

	/** A keeper's removal of `thing`, fenced by `generation`. */
	const removal = (thing: ThingId, generation: ConfigGeneration, context: Context) =>
		things.remove(
			{ thing, kept: { keeper: spec.keeper, file: file.name, generation } satisfies KeptRemoval },
			context,
		);

	/**
	 * Removes `removed` (a key's things), each fenced by `generation`; answers why the first one couldn't be removed
	 * (`undefined`: every one went). A cancelled, stale or restore-refused removal ends the pass as any write does.
	 */
	const removeAll = async (
		removed: readonly ThingId[],
		generation: ConfigGeneration,
		context: Context,
	): Promise<string | undefined> => {
		for (const thing of removed) {
			try {
				await removal(thing, generation, context);
			} catch (error) {
				if (cancelled(context) || isStaleConfig(error) || isRestoreRefusal(error)) throw error;
				return failure(error, context);
			}
		}
		return undefined;
	};

	/** What `verdict` writes, in order, each fenced by `generation`: its record, and what a keep applied. */
	const act = async (
		verdict: Verdict,
		by: Source,
		pi: WorkspaceId,
		generation: ConfigGeneration,
		context: Context,
	): Promise<{ readonly report?: ConfigEntryReport; readonly applied?: AppliedEntry }> => {
		switch (verdict.kind) {
			case "keep": {
				const { entry } = verdict;
				// A kind that left meanwhile starts no wait on its retirement: the entry waits for it, nothing removed.
				if (!kinds.value.has(entry.thingKind))
					return {
						report: withStatus(verdict.record, "waiting", `waiting for ${pluginOfName(entry.thingKind)}`),
					};
				if (verdict.live && entry.update !== undefined) await entry.update(verdict.thing, generation, context);
				await things.make(
					{
						kind: entry.thingKind,
						workspace: pi,
						name: entry.name,
						input: entry.input,
						// What the keeper prepared (placed) is what the make commits: the kind prepares nothing again.
						prepared: entry.prepared,
						by,
						key: entry.key,
						kept: { keeper: spec.keeper, layer: entry.layer, file: file.name, generation },
					},
					context,
				);
				const done: AppliedEntry = { key: entry.key };
				// The key's things of another kind (its entry's kind changed), once the new one stands. A failed removal
				// of one is the key's record's (not applied), never the new thing's: it is what its declaration is
				// about, so it stays applied (and settled).
				const failed = await removeAll(verdict.others, generation, context);
				const kept = [
					"kept",
					...(verdict.note === undefined ? [] : [verdict.note]),
					...(verdict.heldOthers === undefined
						? []
						: [`its thing of another kind kept as it was (${layerName(verdict.heldOthers)} can't be read)`]),
				].join("; ");
				return failed === undefined
					? { report: withStatus(verdict.record, "applied", kept), applied: done }
					: {
							report: withStatus(
								verdict.record,
								"not-applied",
								`kept, but its thing of another kind couldn't be removed: ${failed}`,
							),
							applied: done,
						};
			}
			case "disabled": {
				const failed = await removeAll(verdict.things, generation, context);
				return {
					report:
						failed === undefined
							? withStatus(verdict.record, "applied", "off in its file")
							: withStatus(verdict.record, "not-applied", `off in its file, but couldn't be removed: ${failed}`),
				};
			}
			case "remove": {
				// A key gone from the file: silent once removed, its failure reported (where the key is known).
				const failed = await removeAll([verdict.thing], generation, context);
				return failed === undefined
					? {}
					: { report: withStatus(verdict.record, "not-applied", `couldn't be removed: ${failed}`) };
			}
		}
	};

	return { declarations, settled };
}

/**
 * Where a record is and how it reads besides its outcome: its pointer (a key's, or `/` for a kept thing whose key the
 * loop doesn't know, named by `subject`), the winning layer, and the weaker layers it overrides (named in its text).
 */
type KeyRecord = {
	readonly at: string;
	readonly layer?: ConfigLayer;
	readonly overrides: string;
	/** What it is about when its pointer doesn't say (`/`: the kept thing, by id); else `undefined`. */
	readonly subject?: string;
};

/** `record` with `status` and its outcome's `text`, the overridden layers after it. */
function withStatus(record: KeyRecord, status: ConfigEntryReport["status"], text: string): ConfigEntryReport {
	const said = record.subject === undefined ? text : `${record.subject}: ${text}`;
	return {
		at: record.at,
		...(record.layer === undefined ? {} : { layer: record.layer, rule: "strongest" as const }),
		status,
		text: record.overrides === "" ? said : `${said}; ${record.overrides}`,
	};
}

/** What a pass writes for one key or thing, decided before any write; each with its record. */
type Verdict =
	/** Keep `thing` from `entry` (live: it exists now; its `update` runs first), then remove `others` of its key. */
	| {
			readonly kind: "keep";
			readonly entry: KeptEntry;
			readonly note: string | undefined;
			readonly raw: JsonValue;
			readonly thing: ThingId;
			readonly live: boolean;
			readonly others: readonly ThingId[];
			/** The unreadable layer holding the key's things of another kind (`undefined`: none held). */
			readonly heldOthers: StateLayer | undefined;
			readonly record: KeyRecord;
	  }
	/** Off in its file: the things of its key removed. */
	| { readonly kind: "disabled"; readonly things: readonly ThingId[]; readonly record: KeyRecord }
	/** No layer names it, every layer read whole or absent: removed. */
	| { readonly kind: "remove"; readonly thing: ThingId; readonly record: KeyRecord };

/** What `decide` answers: the verdicts, in order, and the records of the keys and things nothing is written for. */
type Decided = {
	readonly verdicts: readonly Verdict[];
	readonly reports: readonly ConfigEntryReport[];
};

/**
 * One verdict per file key and per row the keeper keeps from the file (`rows`), before any write: a key's strongest
 * layer that names it decides it (an unreadable layer holds, an entry keeps, a refused or waiting entry holds, a disabled
 * one removes); a thing of the key of another kind than its entry's, and a row no layer names, are removed only when
 * every layer was read whole or is absent, else held. A row's key, where it is known, is its last keep's (`applied`).
 */
async function decide<T, A>(
	s: ConfigState<T, A>,
	raw: RawLayers,
	spec: KeepSpec<T, A>,
	pi: WorkspaceId,
	rows: readonly { readonly thing: ThingId; readonly kind: KindName }[],
	applied: Applied,
	ctx: Ctx<PiRoamPrincipal>,
	context: Context,
): Promise<Decided> {
	const layers = new Map<StateLayer, ReadonlyMap<string, LayerEntry>>();
	const { admin, pi: piLayer } = s.layers;
	if (admin.kind === "read")
		layers.set("admin", await spec.entries({ layer: "admin", value: admin.value }, ctx, context));
	if (piLayer.kind === "read")
		layers.set("pi", await spec.entries({ layer: "pi", value: piLayer.value }, ctx, context));
	const unreadable = LAYERS.find((layer) => s.layers[layer].kind === "unreadable");
	const fileKeys = new Set<string>();
	for (const entries of layers.values()) for (const key of entries.keys()) fileKeys.add(key);
	// Each key's rows: a row's id derives from its kind and its key.
	const rowKinds = new Set(rows.map((row) => row.kind));
	const ids = new Set(rows.map((row) => row.thing));
	const matched = new Set<ThingId>();
	const verdicts: Verdict[] = [];
	const reports: ConfigEntryReport[] = [];
	for (const key of fileKeys) {
		const ofKey: ThingId[] = [];
		for (const kind of rowKinds) {
			const thing = derivedId(pi, kind, key);
			if (ids.has(thing)) ofKey.push(thing);
		}
		for (const thing of ofKey) matched.add(thing);
		const decision = decideKey(key, s, raw, layers, ofKey, unreadable, pi, spec.pointer);
		if (decision.kind === "verdict") verdicts.push(decision.verdict);
		else reports.push(decision.report);
	}
	// A row no read layer names: removed when every layer was read whole or is absent, else held.
	for (const row of rows) {
		if (matched.has(row.thing)) continue;
		const known = applied[row.thing]?.key;
		const record: KeyRecord =
			known === undefined
				? { at: "/", overrides: "", subject: `a kept thing (${row.thing})` }
				: { at: spec.pointer(known), overrides: "" };
		if (unreadable === undefined) verdicts.push({ kind: "remove", thing: row.thing, record });
		else reports.push(withStatus(record, "held", `${layerName(unreadable)} can't be read: kept as it was`));
	}
	return { verdicts, reports };
}

/** One file key's verdict, or its record when nothing is written for it (held, refused, waiting). */
function decideKey<T, A>(
	key: string,
	s: ConfigState<T, A>,
	raw: RawLayers,
	layers: ReadonlyMap<StateLayer, ReadonlyMap<string, LayerEntry>>,
	ofKey: readonly ThingId[],
	unreadable: StateLayer | undefined,
	pi: WorkspaceId,
	pointer: (key: string) => string,
):
	| { readonly kind: "verdict"; readonly verdict: Verdict }
	| { readonly kind: "report"; readonly report: ConfigEntryReport } {
	for (let index = 0; index < LAYERS.length; index++) {
		const layer = LAYERS[index]!;
		if (s.layers[layer].kind === "unreadable") {
			// No takeover while a stronger claim is unknown: the key's things stay as they are.
			const record = { at: pointer(key), layer, overrides: overridden(key, raw, LAYERS.slice(index + 1)) };
			return {
				kind: "report",
				report: withStatus(record, "held", `${layerName(layer)} can't be read: kept as it was`),
			};
		}
		const entry = layers.get(layer)?.get(key);
		if (entry === undefined) continue;
		const record: KeyRecord = { at: pointer(key), layer, overrides: overridden(key, raw, LAYERS.slice(index + 1)) };
		switch (entry.kind) {
			case "entry": {
				const thing = derivedId(pi, entry.entry.thingKind, key);
				// Its things of another kind (the entry's kind changed) go only once nothing is uncertain.
				const othersOfKey = ofKey.filter((other) => other !== thing);
				const others = unreadable === undefined ? othersOfKey : [];
				const verdict: Verdict = {
					kind: "keep",
					entry: entry.entry,
					note: entry.note,
					raw: raw[layer]![key]!,
					thing,
					live: ofKey.includes(thing),
					others,
					heldOthers: unreadable !== undefined && othersOfKey.length > 0 ? unreadable : undefined,
					record,
				};
				return { kind: "verdict", verdict };
			}
			case "disabled":
				return { kind: "verdict", verdict: { kind: "disabled", things: ofKey, record } };
			case "refused":
				return { kind: "report", report: withStatus(record, "not-applied", entry.reason) };
			case "waiting":
				return { kind: "report", report: withStatus(record, "waiting", entry.reason) };
		}
	}
	// Every key comes from a read layer's entries: one of them names it.
	throw new Error(`keepThingsFrom: no layer names ${key}`);
}

/** The weaker layers in `weaker` naming `key`, as a record's text says they are overridden (`""`: none). */
function overridden(key: string, raw: RawLayers, weaker: readonly StateLayer[]): string {
	const naming = weaker.filter((layer) => {
		const entries = raw[layer];
		return entries !== undefined && Object.hasOwn(entries, key);
	});
	return naming.length === 0 ? "" : `${naming.map(layerName).join(" and ")} overridden`;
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
	const { admin, pi } = s.layers;
	return {
		...(admin.kind === "read" ? { admin: rawEntries({ layer: "admin", value: admin.value }) } : {}),
		...(pi.kind === "read" ? { pi: rawEntries({ layer: "pi", value: pi.value }) } : {}),
	};
}

/**
 * Whether `entry` still wins in state `s` (its raw layers `r`) as it was prepared: every stronger layer read or absent
 * without its key, its own layer read with its key holding the same raw entry. Own keys only: a server named
 * `constructor` is an entry, an inherited property is none.
 */
function stillWinning<T, A>(s: ConfigState<T, A>, r: RawLayers, entry: PreparedEntry): boolean {
	for (const layer of LAYERS) {
		const own = r[layer];
		if (layer === entry.layer)
			return own !== undefined && Object.hasOwn(own, entry.key) && sameValue(own[entry.key], entry.raw);
		if (s.layers[layer].kind === "unreadable") return false;
		if (own !== undefined && Object.hasOwn(own, entry.key)) return false;
	}
	return false;
}

/**
 * A counter raised each time one of `source`'s parts (`partsOf`: one per kept kind, `undefined` while there is nothing
 * to compare yet) changes (`same`), against the last parts followed, so a change folded with others is never lost; the
 * first parts are the baseline (the first pass reads them anyway). A change of another kind's part raises nothing.
 */
function changeCount<V, P>(
	self: Self<PiRoamPrincipal>,
	source: NativeWatchable<V>,
	partsOf: (value: V) => readonly P[] | undefined,
	same: (a: P, b: P) => boolean,
): NativeWatchable<number> {
	const count = self.writable(0);
	let followed: readonly P[] | undefined;
	self.on(source, ({ value }) => {
		const parts = partsOf(value);
		if (parts === undefined) return;
		const before = followed;
		followed = parts;
		if (before !== undefined && parts.some((part, at) => !same(before[at]!, part))) count.set(count.value + 1);
	});
	return count;
}

/** The things whose prepared entry is in force and applied: a record is only ever that very entry's. */
function settledIds(p: PreparedSet, a: Applied): ThingId[] {
	return p.entries.filter((entry) => a[entry.thing] !== undefined).map((entry) => entry.thing);
}

/**
 * The entries `decided` keeps, as published for generation `generation`: an entry prepared as one in force (`previous`)
 * keeps its object (its declaration's generation the first preparation's), so a reader comparing by identity sees no
 * change for an edit elsewhere in the file; `previous` itself when nothing changed.
 */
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
		const { entry, thing, raw } = verdict;
		const earlier = before.get(thing);
		if (earlier !== undefined && samePreparation(earlier, entry, raw)) {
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
			raw,
			layer: entry.layer,
			key: entry.key,
			thing,
		});
	}
	if (entries.length === previous.entries.length && entries.every((entry, at) => entry === previous.entries[at]))
		return previous;
	return entries.length === 0 ? NONE : { entries };
}

/** Whether `entry` (from `raw`) is prepared as `earlier` was: its kind, key, layer, raw entry and prepared value. */
function samePreparation(earlier: PreparedEntry, entry: KeptEntry, raw: JsonValue): boolean {
	return (
		earlier.declaration.kind === entry.thingKind &&
		earlier.key === entry.key &&
		earlier.layer === entry.layer &&
		sameValue(earlier.raw, raw) &&
		sameValue(earlier.declaration.prepared, entry.prepared)
	);
}

/**
 * The successful keeps a pass carries into its writes (published with its preparation): a record stays only for an
 * entry that was in force and stays so unchanged (its prepared object reused: the same kind, key, layer, raw entry and
 * prepared value) and whose thing still stands (`live`); every other record goes (a changed or withdrawn entry, a thing
 * removed meanwhile), so only this pass's success settles it again. The same object when nothing goes.
 */
function carriedApplied(
	applied: Applied,
	next: PreparedSet,
	previous: PreparedSet,
	verdicts: readonly Verdict[],
): Applied {
	const inForce = new Set(previous.entries);
	const now = new Map(next.entries.map((entry) => [entry.thing, entry]));
	const live = new Set(
		verdicts.flatMap((verdict) => (verdict.kind === "keep" && verdict.live ? [verdict.thing] : [])),
	);
	const kept: [ThingId, AppliedEntry][] = [];
	let dropped = false;
	// The record's keys are the things' ids it was built from (`withOutcomes`).
	for (const [thing, done] of Object.entries(applied) as [ThingId, AppliedEntry][]) {
		const entry = now.get(thing);
		if (entry !== undefined && inForce.has(entry) && live.has(thing)) kept.push([thing, done]);
		else dropped = true;
	}
	return dropped ? Object.fromEntries(kept) : applied;
}

/**
 * `applied` after a pass's keeps (`outcomes`): each success recorded, each failed or waiting keep's record gone; the
 * same object when nothing changes (no new settlement to compute). A record still there is this pass's entry's (carried
 * only for an entry reused unchanged), so a success over it changes nothing.
 */
function withOutcomes(applied: Applied, outcomes: ReadonlyMap<ThingId, AppliedEntry | null>): Applied {
	let next: Record<ThingId, AppliedEntry> | undefined;
	for (const [thing, done] of outcomes) {
		if ((done === null) === (applied[thing] === undefined)) continue;
		next ??= { ...applied };
		if (done === null) delete next[thing];
		else next[thing] = done;
	}
	return next ?? applied;
}

/** Whether two wakes are the same, field by field. */
function sameWake(a: Wake, b: Wake): boolean {
	return (
		a.generation === b.generation &&
		a.registrations === b.registrations &&
		a.restoring === b.restoring &&
		a.policy === b.policy &&
		a.dependencies.length === b.dependencies.length &&
		a.dependencies.every((value, index) => sameValue(value, b.dependencies[index]))
	);
}

/** What a key's record says while a restore is under way. */
const RESTORE_HOLDS = "a restore is under way: kept as it was";

/**
 * Every key of state `s`'s read layers (`raw`) `held` (a restore under way): nothing written, each kept as it was, its
 * record at its winning layer with the layers it overrides.
 */
function heldAll<T, A>(s: ConfigState<T, A>, raw: RawLayers, pointer: (key: string) => string): ConfigEntryReport[] {
	const reports: ConfigEntryReport[] = [];
	const seen = new Set<string>();
	for (let index = 0; index < LAYERS.length; index++) {
		const layer = LAYERS[index]!;
		if (s.layers[layer].kind !== "read") continue;
		for (const key of Object.keys(raw[layer] ?? {})) {
			if (seen.has(key)) continue;
			seen.add(key);
			const record = { at: pointer(key), layer, overrides: overridden(key, raw, LAYERS.slice(index + 1)) };
			reports.push(withStatus(record, "held", RESTORE_HOLDS));
		}
	}
	return reports;
}

/** Why a write was refused, value-free (`refused (<its message key>)`); `undefined` for a failure that isn't a refusal. */
function reasonOf(error: unknown): string | undefined {
	const key = refusalKey(error);
	if (typeof key !== "string") return undefined;
	const by = policyLayerOf(error);
	return by === undefined ? `refused (${key})` : `refused (${key}) by device policy in ${layerName(by)}`;
}

/**
 * The config layer device policy's refusal names as its source (its message's parameter, `policyRefusal`): one of the
 * fixed layer names, never a value; `undefined` for any other refusal.
 */
function policyLayerOf(error: unknown): ConfigLayer | undefined {
	// Any thrown value: a policy refusal carries its message as its details.
	const message = (error as { readonly details?: { readonly message?: MessageData } } | undefined)?.details?.message;
	if (message === undefined || !message.key.startsWith("policy")) return undefined;
	const by = message.params[0];
	return CONFIG_LAYERS.find((layer) => layer === by);
}

/** Whether `context` was cancelled (read through a call: a check before an await doesn't hold after it). */
function cancelled(context: Context): boolean {
	return context.abortSignal?.aborted === true;
}
