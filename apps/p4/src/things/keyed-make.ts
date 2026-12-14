// Things server code keeps with a key (target §4, "Things kept by server code keep their id"): server code that keeps a
// thing mirroring something outside p4 (the Radius plugin's model provider, a Radius machine) makes it with `key`, and
// its id derives from that key (`derivedId`), so a thing deleted and made again comes back under the same id and
// everything naming it (a session's model choice, a conversation's location) works again. The id is a UUIDv5 whose
// namespace is Pi's id (stable within one Pi, another in every other Pi) and whose name is the kind's name and the key
// (one kind's keys never give another kind's ids); every other id is a UUIDv7 (an older one a v4), so the two never
// meet. Only `Things.make` takes a key, so no make over the wire takes a plugin's id first.
//
// The store's jobs are keyed by the thing's id (`pi.things.making`, `pi.things.made`, `pi.things.retire`), and Chord
// joins a start to an unsettled run of the same key. Reused at once, an id breaks both ways: the earlier thing's
// retirement (its kind's `deleted`, the records' cleanups) clears what the new thing's `making` wrote, and a delete of
// the new thing joins that retirement and loses its own. So a keyed make (`KeyedMakes.make`) runs one at a time per id
// (a second one waits, then finds the first one's thing), and the id's row on disk decides: a live thing is answered
// and nothing is made (keeping a thing is safe to repeat), an archived one refuses (restore it), and with none the make
// waits until no run keyed by the id is unsettled before anything of it runs; cancelled with its `ctx`. A thing whose
// workspace a removal cut stands until the removal's sweep reaches it.
//
// A key is the kind's, not the caller's plugin's: a plugin making a kind another plugin owns (the Radius plugin's MCP
// server, the mcp plugin's kind) qualifies its key with its own name (`<plugin>Plugin.id(...)`), so no other maker of
// the kind takes its thing.
//
// Never await a keyed make of a thing inside its own kind's `deleted`: the make waits for that retirement, which waits
// for the hook (the Radius plugin's `gone` starts its pass without awaiting it). Known gap: a blocked run (its `finish`
// failed five times, or it is of a version the code doesn't take) keeps its key, but `running` lists it without one, so
// the wait doesn't see it, and a later start of its job keyed by the id joins it. Left as it is (decided): both are
// rare, and Chord reports each.

import { createHash } from "node:crypto";
import {
	type Ctx,
	invalid,
	type KindName,
	type P4Principal,
	type ThingId,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A job's unsettled run as a keyed make reads it: an entry of `running` (`RunningEntry`) narrowed to its phase and key,
 * so the three jobs' entries, each of its own args and state, are read as one type. A blocked run shows no key.
 */
export type KeyedRun =
	| { readonly phase: "running" | "finishing"; readonly key?: string }
	| { readonly phase: "blocked" };

/** Where a keyed make finds its id's thing on disk: none, a live one, or one an archive took. */
export type Standing = "none" | "live" | "archived";

/** What keyed makes read of the store: Pi's id, the jobs keyed by a thing's id, and a thing's row on disk. */
export type KeyedStore = {
	pi(): WorkspaceId;
	/** The unsettled runs of each of the store's jobs keyed by a thing's id (`making`, `made`, `retire`). */
	readonly runs: readonly Watchable<readonly KeyedRun[]>[];
	/** Where thing `thing`'s row is on disk now (see `Standing`). */
	standing(thing: ThingId, ctx: Ctx<P4Principal>): Promise<Standing>;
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
	 * make of an id at a time; answers its id, a live one's without making anything (the file's head).
	 */
	async make(
		kind: KindName,
		key: string,
		makeAt: (thing: ThingId) => Promise<unknown>,
		ctx: Ctx<P4Principal>,
	): Promise<ThingId> {
		const thing = derivedId(this.#store.pi(), kind, key);
		await this.#claim(thing, ctx);
		try {
			return await this.#make(thing, makeAt, ctx);
		} finally {
			this.#release(thing);
		}
	}

	/**
	 * Takes the claim on `thing`: at once while none holds it, else once the makes before this one ended; a make whose
	 * `ctx` is cancelled while it waits leaves the line and holds nothing.
	 */
	async #claim(thing: ThingId, ctx: Ctx<P4Principal>): Promise<void> {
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
	 * `make`'s work under the id's claim. Live and archived are decided by the first read: a removal's sweep may take an
	 * archived row (and start its retirement) at any time, and only a keyed make under the claim writes the id's row.
	 * None: made once no run keyed by the id is unsettled, with no second read (no row of the id can appear meanwhile).
	 */
	async #make(thing: ThingId, makeAt: (thing: ThingId) => Promise<unknown>, ctx: Ctx<P4Principal>): Promise<ThingId> {
		switch (await this.#store.standing(thing, ctx)) {
			case "live":
				return thing;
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

	/** Resolves once no run of the store's jobs keyed by `thing` is unsettled. */
	async #settled(thing: ThingId, ctx: Ctx<P4Principal>): Promise<void> {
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
