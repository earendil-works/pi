// One declaration's publisher (target §28): its observations one at a time (a request during one runs another after
// it; the overtaken result publishes nothing), its settle (a result that may be passing, bytes that fail, an empty file,
// a source gone or unreadable, waits `SETTLE_MS` and counts only when the next observation agrees; an unstable one is
// observed again until stable), and its publications: a state with a new generation from the process-wide sequence,
// only when what was seen differs from what was published. It keeps per source the last good value (dropped at a
// confirmed absence) and per layer the last read value (`held`), the reports of the current generation, and its
// followers, ended when it closes (a winner change, a withdrawn declaration, the server's close).

import { sep } from "node:path";
import type { FollowAttachment, FollowObserver } from "@earendil-works/chord";
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { WatchEnd } from "@earendil-works/chord/watch";
import type { ConfigLayer, ConfigProblem, ConfigSource } from "../api/v1/shared/config-layer.ts";
import { FollowedValue } from "../followed-value.ts";
import type {
	ConfigGeneration,
	ConfigReport,
	ConfigState,
	ErasedConfigFile,
	LayerRead,
	SourceRead,
} from "./config-file.ts";
import { schemaErrors } from "./display.ts";
import { type LayerSeen, type Observation, sameObservation } from "./observation.ts";

/** How long a result that may be passing waits for the next observation to agree. */
export const SETTLE_MS = 500;

/** The process-wide sequence of generations: never reused, also across declarations. */
let lastGeneration: ConfigGeneration = 0;

/** A state of any file: JSON, as the reader keeps it. */
export type AnyState = ConfigState<JsonValue, JsonValue>;

/** What a publisher needs of its reader. */
export type PublisherParts = {
	/** One observation of the file (the reader's watch plan is updated with what it looked at). */
	observe(file: ErasedConfigFile): Promise<{ readonly observation: Observation; readonly armed: boolean }>;
	/** A problem every state carries while set (watching stopped). */
	extraProblems(): readonly ConfigProblem[];
	/** Called after each publication. */
	published(publisher: Publisher): void;
	/** The Pi's own file of this declaration: what a problem about the whole file names. */
	readonly piSource: ConfigSource;
};

type Stable = Extract<Observation, { kind: "stable" }>;

/** One wait for a settled observation. */
type Waiter = { readonly resolve: () => void; readonly reject: (error: unknown) => void };

/** One declaration's observations, settle and states. */
export class Publisher {
	readonly file: ErasedConfigFile;
	readonly #parts: PublisherParts;
	#followed: FollowedValue<AnyState> | undefined;
	/** The last published observation, and the watching problems it was published with. */
	#published: { readonly seen: Stable; readonly problems: readonly ConfigProblem[] } | undefined;
	/** Per source (by layer and key), its last good value, under this publisher since its last confirmed absence. */
	readonly #lastGood = new Map<string, JsonValue>();
	/** Per layer, its last read value since its last confirmed absence. */
	readonly #held = new Map<ConfigLayer, { value: JsonValue; sources: readonly SourceRead<JsonValue>[] }>();
	/** The result waiting for its settle's confirmation. */
	#pending: Stable | undefined;
	/** Whether the state now says "the file keeps changing" over `#published`: the next stable result publishes. */
	#changing = false;
	#unstable = 0;
	#observing = false;
	#again = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#closed = false;
	/** Waiters for the end of an observation asked for after they came: published, unchanged or explicit. */
	#waiters = new Set<Waiter>();
	/** Waiters for any change (a publication, a report): `check`'s. */
	readonly #changes = new Set<() => void>();
	/** The first state's waiters; made again when an observation failed before it. */
	#first = Promise.withResolvers<void>();
	readonly #reports = new Map<string, ConfigReport>();
	/** Keys the base dropped from the Pi layer at the current generation (`pi.json`'s reporter). */
	#dropped: readonly { readonly at: string; readonly text: string }[] = [];

	constructor(file: ErasedConfigFile, parts: PublisherParts) {
		this.file = file;
		this.#parts = parts;
		// Nobody may be waiting when a publisher closes before its first state: no unhandled rejection.
		this.#first.promise.catch(() => {});
	}

	/** The state now; `undefined` before the first publication. */
	get state(): AnyState | undefined {
		return this.#followed?.value;
	}

	/** The observation the state now was published from (its sources as seen then). */
	get published(): Stable | undefined {
		return this.#published?.seen;
	}

	/** The keys dropped from the Pi layer at the current generation. */
	get dropped(): readonly { readonly at: string; readonly text: string }[] {
		return this.#dropped;
	}

	/** Resolves with the first state (observing if nothing did); rejects once closed before it, or its observation failed. */
	async first(): Promise<AnyState> {
		if (this.#followed !== undefined) return this.#followed.value;
		this.request();
		await this.#first.promise;
		return this.#followed!.value;
	}

	/**
	 * Whether nothing is under way: no observation running or asked for, no settle armed (a result waiting for its
	 * confirmation, or an unstable one observed again). Then the state is what the file shows now, as far as asked.
	 */
	get quiet(): boolean {
		return !this.#observing && !this.#again && this.#timer === undefined;
	}

	/** Follows the states: the one now (after the first observation) and every later one. */
	async attach(observer: FollowObserver<unknown>): Promise<FollowAttachment<AnyState>> {
		await this.first();
		return this.#followed!.attachNow(observer);
	}

	/** Whether `generation` is the current one (synchronous: a committing transaction's fence). */
	current(generation: ConfigGeneration): boolean {
		return !this.#closed && this.#followed?.value.generation === generation;
	}

	/** Keeps `report` for its generation; `false` when that isn't current. */
	report(report: ConfigReport): boolean {
		if (!this.current(report.generation)) return false;
		this.#reports.set(report.reporter, report);
		this.#changed();
		return true;
	}

	/** The reports of the current generation, by reporter. */
	get reports(): ReadonlyMap<string, ConfigReport> {
		return this.#reports;
	}

	/** Asks for an observation: now, after the one under way, or by the settle timer armed. */
	request(): void {
		if (this.#closed) return;
		if (this.#observing) {
			this.#again = true;
			return;
		}
		if (this.#timer !== undefined) return;
		void this.#run();
	}

	/** Asks for an observation and resolves once one asked after now ended settled (rejects at the context's end or the close). */
	settled(context: Context): Promise<void> {
		const signal = context.abortSignal;
		if (signal?.aborted === true) return Promise.reject(signal.reason);
		const done = Promise.withResolvers<void>();
		const waiter: Waiter = { resolve: done.resolve, reject: done.reject };
		this.#waiters.add(waiter);
		if (this.#observing) this.#again = true;
		else this.request();
		if (signal === undefined) return done.promise;
		// An abandoned wait leaves no waiter behind.
		const onAbort = () => {
			this.#waiters.delete(waiter);
			done.reject(signal.reason);
		};
		signal.addEventListener("abort", onAbort, { once: true });
		return done.promise.finally(() => signal.removeEventListener("abort", onAbort));
	}

	/** Calls `listener` at every publication and report until the returned function is called. */
	onChange(listener: () => void): () => void {
		this.#changes.add(listener);
		return () => void this.#changes.delete(listener);
	}

	/** Closes: its generation stops being current at once, its timer cleared, its followers ended. */
	close(end: WatchEnd = { kind: "ended" }): void {
		if (this.#closed) return;
		this.#closed = true;
		clearTimeout(this.#timer);
		this.#timer = undefined;
		this.#followed?.end(end);
		this.#first.reject(new Error(`config: ${this.file.name} is no longer read here`));
		this.#settle();
	}

	/** Observes until nothing more is asked, as the file's rules say (see the file's head). */
	async #run(): Promise<void> {
		this.#observing = true;
		let result: Awaited<ReturnType<PublisherParts["observe"]>>;
		try {
			result = await this.#parts.observe(this.file);
		} catch (error) {
			// A close cancels the observation under way: nothing to say. Another failure (a bug, the watcher gone) goes
			// to whoever waits for this observation, never out of this detached run.
			if (!this.#closed) this.#failed(error);
			return;
		} finally {
			this.#observing = false;
		}
		if (this.#closed) return;
		if (this.#again || result.armed) {
			this.#again = false;
			void this.#run();
			return;
		}
		const { observation } = result;
		if (observation.kind === "unstable") {
			this.#unstable++;
			// Unstable for a whole settle: the file keeps changing; the layers stay as they were.
			if (this.#unstable >= 2) this.#keepsChanging();
			this.#arm();
			return;
		}
		this.#unstable = 0;
		const problems = this.#parts.extraProblems();
		const published = this.#published;
		if (
			published !== undefined &&
			!this.#changing &&
			sameObservation(published.seen, observation) &&
			published.problems === problems
		) {
			// Nothing to publish (no new generation, its reports kept), but where each chain ends now is this one's: a
			// link re-pointed to the same bytes is shown at its new end.
			this.#published = { seen: rechained(published.seen, observation), problems };
			this.#pending = undefined;
			this.#settle();
			return;
		}
		if (
			this.#needsSettle(observation) &&
			!(this.#pending !== undefined && sameObservation(this.#pending, observation))
		) {
			this.#pending = observation;
			this.#arm();
			return;
		}
		this.#pending = undefined;
		this.#publish(observation, problems);
		this.#settle();
	}

	/** Arms the one-shot settle timer: an observation when it fires. */
	#arm(): void {
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			this.request();
		}, SETTLE_MS);
	}

	/** Whether `seen` may be passing: bytes that fail, an empty file, a source unreadable, or one gone since published. */
	#needsSettle(seen: Stable): boolean {
		for (const layer of ["admin", "pi"] as const) {
			for (const { outcome } of seen.layers[layer].sources) {
				if (outcome.kind !== "good" || outcome.empty) return true;
			}
			const before = this.#published?.seen.layers[layer].sources ?? [];
			const now = new Set(seen.layers[layer].sources.map(({ key }) => key));
			if (before.some(({ key }) => !now.has(key))) return true;
		}
		return false;
	}

	/** Publishes `seen` as a new state. */
	#publish(seen: Stable, extra: readonly ConfigProblem[]): void {
		const problems: ConfigProblem[] = [...extra];
		const admin = this.#layer("admin", seen.layers.admin, problems);
		const pi = this.#layer("pi", seen.layers.pi, problems);
		this.#published = { seen, problems: extra };
		this.#changing = false;
		// The Pi's file's dropped keys: a good read's, the last good one's while it is kept, none once it is gone.
		const piSource = seen.layers.pi.sources[0]?.outcome;
		if (piSource === undefined) this.#dropped = [];
		else if (piSource.kind === "good") this.#dropped = piSource.dropped;
		this.#set({ name: this.file.name, generation: ++lastGeneration, layers: { admin, pi }, problems });
	}

	/** Publishes "the file keeps changing" with the layers as they were (unreadable, held as they stand, before any). */
	#keepsChanging(): void {
		const before = this.#followed?.value;
		const text = "the file keeps changing";
		const problem: ConfigProblem = {
			layer: "pi",
			source: this.#parts.piSource,
			kind: "unreadable",
			text,
			applied: "held",
		};
		// Said already: nothing new to publish, but the waiters of this observation have their result.
		if (before?.problems.some((p) => p.text === text) === true) {
			this.#settle();
			return;
		}
		this.#changing = true;
		const layerAsWas = (layer: "admin" | "pi"): LayerRead<JsonValue> => {
			const was = before?.layers[layer];
			if (was !== undefined) return was;
			const held = this.#held.get(layer);
			return { kind: "unreadable", problems: [problem], ...(held === undefined ? {} : { held }) };
		};
		this.#set({
			name: this.file.name,
			generation: ++lastGeneration,
			layers: { admin: layerAsWas("admin"), pi: layerAsWas("pi") },
			problems: [...(before?.problems ?? []), problem],
		});
		this.#settle();
	}

	/** Gives `state` to the followers, drops the old generation's reports. */
	#set(state: AnyState): void {
		this.#reports.clear();
		if (this.#followed === undefined) this.#followed = new FollowedValue<AnyState>(state);
		else this.#followed.set(state);
		this.#first.resolve();
		this.#parts.published(this);
		this.#changed();
	}

	/** Layer `layer` as `seen` reads it, given what this publisher kept; its problems added to `problems`. */
	#layer(layer: ConfigLayer, seen: LayerSeen, problems: ConfigProblem[]): LayerRead<JsonValue> {
		const prefix = `${layer}\n`;
		const present = new Set(seen.sources.map(({ key }) => prefix + key));
		// A drop-in folder that can't be listed hides its entries: they are not known gone.
		const unlisted = seen.sources
			.filter(({ outcome }) => outcome.kind === "unreadable")
			.map(({ key }) => `${prefix}${key}${sep}`);
		// A source gone, confirmed (a publication is settled): its last good value goes.
		for (const key of [...this.#lastGood.keys()]) {
			if (!key.startsWith(prefix) || present.has(key) || unlisted.some((folder) => key.startsWith(folder))) continue;
			this.#lastGood.delete(key);
		}
		if (seen.sources.length === 0) {
			this.#held.delete(layer);
			return { kind: "absent" };
		}
		const reads: SourceRead<JsonValue>[] = [];
		const layerProblems: ConfigProblem[] = [];
		let missingGood = false;
		for (const { source, key, outcome } of seen.sources) {
			if (outcome.kind === "good") {
				this.#lastGood.set(prefix + key, outcome.value);
				reads.push({ source, value: outcome.value, kept: false });
				continue;
			}
			const last = outcome.kind === "bad" ? this.#lastGood.get(prefix + key) : undefined;
			if (last !== undefined) reads.push({ source, value: last, kept: true });
			else missingGood = true;
			const applied = last !== undefined ? "last-good" : this.#held.has(layer) ? "held" : "left-out";
			if (outcome.kind === "bad") {
				for (const problem of outcome.problems) layerProblems.push({ layer, source, ...problem, applied });
			} else {
				layerProblems.push({ layer, source, kind: outcome.cause, text: outcome.text, applied });
			}
		}
		problems.push(...layerProblems);
		if (missingGood) {
			const held = this.#held.get(layer);
			return { kind: "unreadable", problems: layerProblems, ...(held === undefined ? {} : { held }) };
		}
		const value = reads.map(({ value }) => value).reduce(merged);
		// Each source fits the schema; merged they may not (two branches of a union): a layer handed out as typed fits.
		const misfit =
			reads.length > 1 ? schemaErrors(layer === "admin" ? this.file.adminSchema : this.file.schema, value) : [];
		if (misfit.length > 0) {
			const source = reads.at(-1)!.source;
			const merging = misfit.map(
				({ at, text }): ConfigProblem => ({
					layer,
					source,
					at,
					kind: "schema",
					text: `the layer's files together: ${text}`,
					applied: this.#held.has(layer) ? "held" : "left-out",
				}),
			);
			problems.push(...merging);
			const held = this.#held.get(layer);
			return { kind: "unreadable", problems: merging, ...(held === undefined ? {} : { held }) };
		}
		this.#held.set(layer, { value, sources: reads });
		return { kind: "read", value, sources: reads };
	}

	/** Resolves the waiters of a settled observation, and tells the listeners (`check`'s) it ended. */
	#settle(): void {
		const waiters = this.#waiters;
		this.#waiters = new Set();
		for (const { resolve } of waiters) resolve();
		this.#changed();
	}

	/** An observation failed: its waiters (and the first state's, before it) get the failure; the next request tries again. */
	#failed(error: unknown): void {
		this.#again = false;
		const waiters = this.#waiters;
		this.#waiters = new Set();
		for (const { reject } of waiters) reject(error);
		if (this.#followed === undefined) {
			this.#first.reject(error);
			this.#first = Promise.withResolvers<void>();
			this.#first.promise.catch(() => {});
		}
		this.#changed();
	}

	#changed(): void {
		for (const listener of this.#changes) listener();
	}
}

/**
 * `now` (the same as `published`, `sameObservation`) with `published`'s source objects, which the state's reads are:
 * each source's chain end and what was looked at are `now`'s.
 */
function rechained(published: Stable, now: Stable): Stable {
	const layer = (was: LayerSeen, seen: LayerSeen): LayerSeen => ({
		looked: seen.looked,
		// The same sources in the same order (`sameObservation`): a source keeps the object the state names.
		sources: seen.sources.map((source, i) => ({ ...source, source: was.sources[i]!.source })),
	});
	return {
		...now,
		layers: { admin: layer(published.layers.admin, now.layers.admin), pi: layer(published.layers.pi, now.layers.pi) },
	};
}

/** `later` over `earlier`: objects merge key by key, recursively; arrays, scalars and `null` replace. */
export function merged(earlier: JsonValue, later: JsonValue): JsonValue {
	if (!isObject(earlier) || !isObject(later)) return later;
	const out: Record<string, JsonValue> = { ...earlier };
	for (const [key, value] of Object.entries(later))
		out[key] = Object.hasOwn(out, key) ? merged(out[key]!, value) : value;
	return out;
}

function isObject(value: JsonValue): value is { readonly [key: string]: JsonValue } {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
