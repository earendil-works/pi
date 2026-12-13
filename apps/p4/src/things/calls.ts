// The calls running on each thing and in each workspace (target §22, step 3): every method of a kind's object runs
// counted under its thing and under the workspace it is held in (`thingServer`), and so does each `made` hook the
// things store runs. A removed thing's retirement and a gone workspace's telling run through `untilQuiet`: a call under
// the id that ran beside a run may have written after it, so the run runs again once no call runs, until a run had
// none beside it. One set per server process: the things facet creates it and serves it base-internal (`ThingCalls`);
// a restart starts it empty, and nothing from before the restart still runs.

import { awaitWithContext, type Ctx, type P4Principal } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** One id's calls: how many run now, how many started, the cleanups watching it, and who waits for it to go idle. */
type Entry = { running: number; starts: number; watchers: number; idle: PromiseWithResolvers<void> | undefined };

/** What a watch reads of its id's calls when a cleanup run starts (`CallWatch.mark`). */
export type CallMark = { readonly running: number; readonly starts: number };

/** The calls running under each id (a thing's or a workspace's), in memory (see the file's head). */
export class RunningCalls {
	/** An entry only while a call runs under its id or a cleanup watches it. */
	readonly #entries = new Map<string, Entry>();

	/**
	 * Calls `call(first, second)` counted under `thing` and under `workspace` (once when they are one id): counted from
	 * now until it settles, whatever it ends in. Takes the method and its two arguments (Chord calls a method with
	 * `(args, ctx)`, one without arguments with `(ctx)`), so a call allocates nothing beyond its own promise.
	 */
	async run<A, B, R>(
		thing: string,
		workspace: string,
		call: (first: A, second: B) => Promise<R>,
		first: A,
		second: B,
	): Promise<R> {
		const own = this.#enter(thing);
		const held = workspace === thing ? undefined : this.#enter(workspace);
		try {
			return await call(first, second);
		} finally {
			this.#leave(thing, own);
			if (held !== undefined) this.#leave(workspace, held);
		}
	}

	/** Pins `id`'s entry while a cleanup runs for it, so a call that starts and ends meanwhile is still seen. */
	watch(id: string): CallWatch {
		const entry = this.#entryOf(id);
		entry.watchers++;
		return new CallWatch(entry, () => this.#unwatch(id, entry));
	}

	/** How many ids have an entry now (a call running under it, or a cleanup watching it). */
	get size(): number {
		return this.#entries.size;
	}

	/** `id`'s entry, made if it has none. */
	#entryOf(id: string): Entry {
		let entry = this.#entries.get(id);
		if (entry === undefined) {
			entry = { running: 0, starts: 0, watchers: 0, idle: undefined };
			this.#entries.set(id, entry);
		}
		return entry;
	}

	/** A call starts under `id`. */
	#enter(id: string): Entry {
		const entry = this.#entryOf(id);
		entry.running++;
		entry.starts++;
		return entry;
	}

	/** A call under `id` settled: once none runs, its waiters go on, and the entry goes unless a cleanup watches it. */
	#leave(id: string, entry: Entry): void {
		entry.running--;
		if (entry.running > 0) return;
		entry.idle?.resolve();
		entry.idle = undefined;
		if (entry.watchers === 0) this.#entries.delete(id);
	}

	/** A cleanup's watch of `id` ended: the entry goes once no call runs and nobody else watches. */
	#unwatch(id: string, entry: Entry): void {
		entry.watchers--;
		if (entry.watchers === 0 && entry.running === 0) this.#entries.delete(id);
	}
}

/** A cleanup's view of one id's calls while it runs (`RunningCalls.watch`): its entry pinned until `release`. */
export class CallWatch {
	readonly #entry: Entry;
	readonly #release: () => void;

	/** A watch of `entry`, pinned by the caller; `release` unpins it. */
	constructor(entry: Entry, release: () => void) {
		this.#entry = entry;
		this.#release = release;
	}

	/** The id's calls now: what a run's start is compared with after it (`quietSince`). */
	mark(): CallMark {
		return { running: this.#entry.running, starts: this.#entry.starts };
	}

	/** Whether no call ran beside the run since `mark`: none ran then, none runs now and none started since. */
	quietSince(mark: CallMark): boolean {
		return mark.running === 0 && this.#entry.running === 0 && this.#entry.starts === mark.starts;
	}

	/** Resolves once no call runs under the id (at once when none does); `ctx`'s abort rejects it. */
	idle(ctx: Ctx<P4Principal>): Promise<void> {
		if (this.#entry.running === 0) return Promise.resolve();
		this.#entry.idle ??= Promise.withResolvers<void>();
		return awaitWithContext(this.#entry.idle.promise, ctx);
	}

	/** Ends the watch (the entry goes once no call runs and no other cleanup watches it). */
	release(): void {
		this.#release();
	}
}

/** The things layer's one `RunningCalls` for the process, served by its facet; no plugin reads it (target §19). */
export const ThingCalls = thingsPlugin.registry<never, RunningCalls>("calls", { version: 1 });

/** The telemetry name of a cleanup run again because a call ran beside the one before (target §2, "Names"). */
export const CLEANUP_RERUNS = thingsPlugin.id("cleanup-reruns");

/**
 * Runs `cleanup` until one run had no call under `id` beside it (the file's head): after a run beside a call, waits
 * until no call runs, counts a rerun, and runs it again. `ctx`'s abort ends the wait (rethrown: a job's run resumes and
 * waits again); a throw of `cleanup` ends it too.
 */
export async function untilQuiet(
	calls: RunningCalls,
	id: string,
	cleanup: () => Promise<void>,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const watch = calls.watch(id);
	try {
		for (;;) {
			const mark = watch.mark();
			await cleanup();
			if (watch.quietSince(mark)) return;
			await watch.idle(ctx);
			ctx.telemetry.metrics?.counter(CLEANUP_RERUNS).add(1);
		}
	} finally {
		watch.release();
	}
}
