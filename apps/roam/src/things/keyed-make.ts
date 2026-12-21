// Things server code keeps with a key (target §4): the id derives from the key, so a thing made again keeps its id.
// The id is a UUIDv5 under Pi's id (stable within one Pi), named by the kind's name and the key (one kind's keys never
// give another kind's ids); every other id is a UUIDv7 (an older one a v4), so the two never meet. Only `Things.make`
// takes a key, so no make over the wire takes a plugin's id first.
//
// The store's jobs are keyed by the thing's id, and Chord joins a start to an unsettled run of the same key. Reused at
// once, an id breaks both ways: the earlier thing's retirement clears what the new thing's `making` wrote, and a delete
// of the new thing joins that retirement and loses its own. So keyed makes run one at a time per id, and the id's row
// decides: a live thing is answered, an archived one refuses, and with none the make waits until no run keyed by the
// id is unsettled. A thing whose workspace a removal cut stands until the removal's sweep reaches it.
//
// A keyed make of a live thing takes its live step under the claim (`LiveStep`): a plain one answers the thing as is;
// a kept one (`kept.ts`) checks the thing is its keeper's from its file and writes its layer when it changed. A live
// step that finds the thing gone meanwhile (a delete that won the race) has the id's row read again under the same
// claim, so the make ends in a fresh thing, never in a no-op.
//
// A key is the kind's, not the caller's plugin's: a plugin making another plugin's kind qualifies its key with its own
// name (`<plugin>Plugin.id(...)`), so no other maker of the kind takes its thing.
//
// Never await a keyed make of a thing inside its own kind's `deleted`: the make waits for that retirement, which waits
// for the hook. Known gap, left as decided: a blocked run keeps its key but `running` lists it without one, so the
// wait doesn't see it and a later start keyed by the id joins it; both are rare, and Chord reports each.

import { createHash } from "node:crypto";
import {
	type Ctx,
	invalid,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A job's unsettled run as a keyed make reads it: an entry of `running` (`RunningEntry`) narrowed to its phase and key,
 * so the three jobs' entries, each of its own args and state, are read as one type. A blocked run shows no key.
 */
export type KeyedRun =
	| { readonly phase: "running" | "finishing"; readonly key?: string }
	| { readonly phase: "blocked" };

/**
 * A keyed make's step on a live thing of its id, under the claim: answered (`"live"`, changed or not), or gone
 * meanwhile (`"gone"`: the id's row is read again).
 */
export type LiveStep = (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => Promise<"live" | "gone">;

/** A plain keyed make's live step: the live thing is answered as it is. */
export const ANSWER_LIVE: LiveStep = async () => "live";

/** Where a keyed make finds its id's thing on disk: none, a live one, or one an archive took. */
export type Standing = "none" | "live" | "archived";

/** What keyed makes read of the store. */
export type KeyedStore = {
	/** Pi's id. */
	pi(): WorkspaceId;
	/** The unsettled runs of each of the store's jobs keyed by a thing's id (`making`, `made`, `retire`). */
	readonly runs: readonly Watchable<readonly KeyedRun[]>[];
	/** Where thing `thing`'s row is on disk now (see `Standing`). */
	standing(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<Standing>;
};

/**
 * Counted each round a keyed make waits for runs keyed by its id (one more after a run's `finish` started another):
 * what a test (and an operator) sees of the wait.
 */
export const KEYED_WAITS = thingsPlugin.id("keyed-waits");

/** The keyed makes of one store object (the file's head). */
export class KeyedMakes {
	readonly #store: KeyedStore;
	/** The ids a keyed make holds, each with the makes waiting for it in order: the first one is handed the claim. */
	readonly #claims = new Map<ThingId, Set<() => void>>();

	constructor(store: KeyedStore) {
		this.#store = store;
	}

	/**
	 * Makes the thing of kind `kind` kept under `key` through `makeAt` (the make path, given the derived id), one keyed
	 * make of an id at a time; answers its id, a live one's after its `live` step, without making anything (the file's
	 * head).
	 */
	async make(
		kind: KindName,
		key: string,
		makeAt: (thing: ThingId) => Promise<unknown>,
		live: LiveStep,
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<ThingId> {
		const thing = derivedId(this.#store.pi(), kind, key);
		await this.#claim(thing, ctx);
		try {
			return await this.#make(thing, makeAt, live, ctx);
		} finally {
			this.#release(thing);
		}
	}

	/**
	 * Takes the claim on `thing`: at once while none holds it, else once the makes before this one ended; a make whose
	 * `ctx` is cancelled while it waits leaves the line and holds nothing.
	 */
	async #claim(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const waiting = this.#claims.get(thing);
		if (waiting === undefined) {
			this.#claims.set(thing, new Set());
			return;
		}
		ctx.abortSignal?.throwIfAborted();
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		const abandon = () => {
			waiting.delete(handed);
			reject(ctx.abortSignal!.reason);
		};
		const handed = () => {
			ctx.abortSignal?.removeEventListener("abort", abandon);
			resolve();
		};
		waiting.add(handed);
		ctx.abortSignal?.addEventListener("abort", abandon, { once: true });
		await promise;
	}

	/** Hands the claim on `thing` to the first make waiting for it, or drops it. */
	#release(thing: ThingId): void {
		const waiting = this.#claims.get(thing)!;
		const [next] = waiting;
		if (next === undefined) {
			this.#claims.delete(thing);
			return;
		}
		waiting.delete(next);
		next();
	}

	/**
	 * `make`'s work under the id's claim. Live and archived are decided by the read: a removal's sweep may take an
	 * archived row (and start its retirement) at any time, and only a keyed make under the claim writes the id's row.
	 * Live: its `live` step; one that found it gone has the row read again. None: made once no run keyed by the id is
	 * unsettled, with no second read (no row of the id can appear meanwhile).
	 */
	async #make(
		thing: ThingId,
		makeAt: (thing: ThingId) => Promise<unknown>,
		live: LiveStep,
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<ThingId> {
		for (;;) {
			switch (await this.#store.standing(thing, ctx)) {
				case "live":
					// Gone between the read and the step (a delete committed meanwhile): read again under the same claim.
					if ((await live(thing, ctx)) === "live") return thing;
					break;
				case "archived":
					throw invalid("args", `things: ${thing} is archived: restore it`, {
						message: messages.message("keptArchived"),
					});
				case "none":
					await this.#settled(thing, ctx);
					await makeAt(thing);
					return thing;
			}
		}
	}

	/** Resolves once no run of the store's jobs keyed by `thing` is unsettled. */
	async #settled(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		const keyed = (runs: readonly KeyedRun[]) => runs.some((run) => run.phase !== "blocked" && run.key === thing);
		// A run's `finish` may start another one keyed by the id in its commit (an abandoned `making` starts the
		// retirement): asked again until none is unsettled.
		while (this.#store.runs.some((runs) => keyed(runs.value))) {
			ctx.telemetry.metrics?.counter(KEYED_WAITS).add(1);
			for (const runs of this.#store.runs) await until(runs, (now) => !keyed(now), ctx);
		}
	}
}

/** The id of the thing of kind `kind` kept under `key` in the Pi whose id is `pi` (the file's head). */
export function derivedId(pi: WorkspaceId, kind: KindName, key: string): ThingId {
	return uuidV5(pi, [kind, key].join("\n")) as ThingId;
}

/** RFC 9562's UUIDv5 of `name` in namespace `namespace` (a UUID). */
function uuidV5(namespace: string, name: string): string {
	const hash = createHash("sha1")
		.update(Buffer.from(namespace.replaceAll("-", ""), "hex"))
		.update(name)
		.digest();
	hash[6] = (hash[6]! & 0x0f) | 0x50;
	hash[8] = (hash[8]! & 0x3f) | 0x80;
	const hex = hash.subarray(0, 16).toString("hex");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
