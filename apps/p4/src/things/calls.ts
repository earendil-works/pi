// The calls running on each thing and in each workspace (target §22, step 3): every method of a kind's object runs
// counted under its thing and under the workspace it is held in (`thingServer`), and so does each `made` hook the
// things store runs. A removed thing's retirement and a gone workspace's telling run through `untilQuiet`: a call under
// the id that ran beside a run may have written after it, so the run runs again once no call runs, until a run had
// none beside it. One set per server process: the things facet creates it and serves it base-internal (`ThingCalls`);
// a restart starts it empty, and nothing from before the restart still runs.

import { awaitWithContext, type Ctx, type P4Principal } from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** What a cleanup watching an id keeps of it: how many calls started since it watched, its watchers and idle waiters. */
type Watched = { starts: number; watchers: number; idle: PromiseWithResolvers<void> | undefined };

/** What a watch reads of its id's calls when a cleanup run starts (`CallWatch.mark`). */
type CallMark = { readonly running: number; readonly starts: number };

/** The calls running under each id (a thing's or a workspace's), in memory (see the file's head). */
export class RunningCalls {
	/** How many calls run under each id: a number per id while one runs (no object), gone once none does. */
	readonly #running = new Map<string, number>();
	/** The ids a cleanup watches, with the calls started since: an entry only while one watches. */
	readonly #watched = new Map<string, Watched>();

	/**
	 * Calls `call(first, second)` counted under `thing` and under `workspace` (once when they are one id): counted from
	 * now until its answer settles, whatever it ends in; returns that answer. Takes the method and its two arguments
	 * (Chord calls a method with `(args, ctx)`, one without arguments with `(ctx)`), so a call allocates no argument
	 * array or entry object: the reaction to its answer that ends the count, and each id's map entry while calls run
	 * under it (`bench/deletion.ts` measures both).
	 */
	run<A, B, R>(
		thing: string,
		workspace: string,
		call: (first: A, second: B) => Promise<R>,
		first: A,
		second: B,
	): Promise<R> {
		this.#enter(thing);
		if (workspace !== thing) this.#enter(workspace);
		let answer: Promise<R>;
		try {
			// A plugin's method in plain JavaScript may answer a value, not a promise: Chord takes either.
			answer = Promise.resolve(call(first, second));
		} catch (error) {
			this.#settled(thing, workspace);
			return Promise.reject(error);
		}
		const settled = () => this.#settled(thing, workspace);
		answer.then(settled, settled);
		return answer;
	}

	/** Watches `id` while a cleanup runs for it, so a call that starts and ends meanwhile is still seen. */
	watch(id: string): CallWatch {
		let watched = this.#watched.get(id);
		if (watched === undefined) {
			watched = { starts: 0, watchers: 0, idle: undefined };
			this.#watched.set(id, watched);
		}
		watched.watchers++;
		return new CallWatch(id, watched, this.#running, () => this.#unwatch(id, watched));
	}

	/** How many ids have a call running under them or a cleanup watching them now. */
	get size(): number {
		let size = this.#running.size;
		for (const id of this.#watched.keys()) if (!this.#running.has(id)) size++;
		return size;
	}

	/** A call starts under `id`. */
	#enter(id: string): void {
		this.#running.set(id, (this.#running.get(id) ?? 0) + 1);
		const watched = this.#watched.get(id);
		if (watched !== undefined) watched.starts++;
	}

	/** A call counted under `thing` and `workspace` settled. */
	#settled(thing: string, workspace: string): void {
		this.#leave(thing);
		if (workspace !== thing) this.#leave(workspace);
	}

	/** A call under `id` settled: once none runs, its count goes and a cleanup waiting for it goes on. */
	#leave(id: string): void {
		const running = this.#running.get(id)! - 1;
		if (running > 0) {
			this.#running.set(id, running);
			return;
		}
		this.#running.delete(id);
		const watched = this.#watched.get(id);
		if (watched?.idle === undefined) return;
		watched.idle.resolve();
		watched.idle = undefined;
	}

	/** A cleanup's watch of `id` ended: its entry goes once nobody else watches. */
	#unwatch(id: string, watched: Watched): void {
		watched.watchers--;
		if (watched.watchers === 0) this.#watched.delete(id);
	}
}

/** A cleanup's view of one id's calls while it runs (`RunningCalls.watch`), until `release`. */
class CallWatch {
	readonly #id: string;
	readonly #watched: Watched;
	readonly #running: ReadonlyMap<string, number>;
	readonly #release: () => void;

	/** The watch of `id`: its entry `watched`, the calls running per id, and what ends the watch. */
	constructor(id: string, watched: Watched, running: ReadonlyMap<string, number>, release: () => void) {
		this.#id = id;
		this.#watched = watched;
		this.#running = running;
		this.#release = release;
	}

	/** The id's calls now: what a run's start is compared with after it (`quietSince`). */
	mark(): CallMark {
		return { running: this.#runningNow(), starts: this.#watched.starts };
	}

	/** Whether no call ran beside the run since `mark`: none ran then, none runs now and none started since. */
	quietSince(mark: CallMark): boolean {
		return mark.running === 0 && this.#runningNow() === 0 && this.#watched.starts === mark.starts;
	}

	/** Resolves once no call runs under the id (at once when none does); `ctx`'s abort rejects it. */
	idle(ctx: Ctx<P4Principal>): Promise<void> {
		if (this.#runningNow() === 0) return Promise.resolve();
		this.#watched.idle ??= Promise.withResolvers<void>();
		return awaitWithContext(this.#watched.idle.promise, ctx);
	}

	/** Ends the watch (the entry goes once no other cleanup watches the id). */
	release(): void {
		this.#release();
	}

	/** How many calls run under the id now. */
	#runningNow(): number {
		return this.#running.get(this.#id) ?? 0;
	}
}

/** The things layer's one `RunningCalls` for the process, served by its facet; no plugin reads it (target §19). */
export const ThingCalls = thingsPlugin.registry<never, RunningCalls>("calls", { version: 1 });

/** The telemetry name of a cleanup run again because a call ran beside the one before (target §2, "Names"). */
export const CLEANUP_RERUNS = thingsPlugin.id("cleanup-reruns");

/**
 * Runs `cleanup` until one run had no call under `id` beside it (the file's head): after a run beside a call, waits
 * until no call runs, counts a rerun, and runs it again. `ctx`'s abort ends it before any run, the first too (rethrown:
 * a job's run resumes and waits again); a throw of `cleanup` ends it too.
 */
export async function untilQuiet(
	calls: RunningCalls,
	id: string,
	cleanup: () => Promise<void>,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const watch = calls.watch(id);
	try {
		for (let run = 0; ; run++) {
			// A stopped job starts no run, also when it was stopped before the first or its calls had ended already.
			ctx.abortSignal?.throwIfAborted();
			if (run > 0) ctx.telemetry.metrics?.counter(CLEANUP_RERUNS).add(1);
			const mark = watch.mark();
			await cleanup();
			if (watch.quietSince(mark)) return;
			await watch.idle(ctx);
		}
	} finally {
		watch.release();
	}
}
