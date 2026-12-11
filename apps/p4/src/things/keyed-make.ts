// Things server code keeps with a key (target §4, "Things kept by server code keep their id"): server code that keeps a
// thing mirroring something outside p4 (the Radius plugin's model provider, a Radius machine) makes it with `key`, and
// its id derives from that key (`derivedId`), so a thing deleted and made again comes back under the same id and
// everything naming it (a session's model choice, a conversation's location) works again. The id is a UUIDv5 whose
// namespace is Pi's id (stable within one Pi, another in every other Pi) and whose name is the kind's name and the key
// (one kind's keys never give another kind's ids); a random id is a v4, so the two never meet. Only `Things.make` takes
// a key, so no make over the wire takes a plugin's id first.
//
// The store's jobs are keyed by the thing's id (`pi.things.making`, `pi.things.made`, `pi.things.retire`), and Chord
// joins a start to an unsettled run of the same key. Reused at once, an id breaks both ways: the earlier thing's
// retirement (its kind's `deleted`, the records' cleanups) clears what the new thing's `making` wrote, and a delete of
// the new thing joins that retirement and loses its own. So a keyed make (`KeyedMakes.make`) runs one at a time per id
// (a second one waits, then finds the first one's thing) and, unless the id's thing stands, waits until no run keyed by
// the id is unsettled before anything of the make runs; cancelled with its `ctx`. Then the id's row on disk decides: a
// live thing is answered and nothing is made (keeping a thing is safe to repeat), an archived one refuses (restore it),
// none is made. A thing whose workspace a removal cut stands until the removal's sweep reaches it.
//
// Never await a keyed make of a thing inside its own kind's `deleted`: the make waits for that retirement, which waits
// for the hook (the Radius plugin's `gone` starts its pass without awaiting it). Known gap: a run whose `finish` failed
// five times (Chord's `blocked`) keeps its key, but `running` lists it without one, so the wait doesn't see it, and a
// later start of its job keyed by the id joins it. The store's `finish`es only start a run or do nothing, so it is left
// as it is.

import { createHash } from "node:crypto";
import {
	type Ctx,
	invalid,
	type KindName,
	type P4Principal,
	type ThingId,
	until,
	untilAborted,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";

/** A job's unsettled run as a keyed make reads it (`running`'s entries): its phase and key (none on a blocked run). */
export type KeyedRun = { readonly phase: "running" | "finishing" | "blocked"; readonly key?: string };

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

/** Counted each time a keyed make waits for runs keyed by its id: what a test (and an operator) sees of the wait. */
export const KEYED_WAITS = thingsPlugin.id("keyed-waits");

/** The keyed makes of one store object (the file's head). */
export class KeyedMakes {
	readonly #store: KeyedStore;
	/** The keyed makes under way, by id: each settles once its make and every one before it did. */
	readonly #claims = new Map<ThingId, Promise<void>>();

	constructor(store: KeyedStore) {
		this.#store = store;
	}

	/**
	 * Makes the thing of kind `kind` kept under `key` through `made` (the make path, given the derived id), one keyed
	 * make of an id at a time; answers its id, a live one's without making anything (the file's head).
	 */
	async make(
		kind: KindName,
		key: string,
		made: (thing: ThingId) => Promise<unknown>,
		ctx: Ctx<P4Principal>,
	): Promise<ThingId> {
		const thing = derivedId(this.#store.pi(), kind, key);
		const before = this.#claims.get(thing);
		const mine = Promise.withResolvers<void>();
		const claim = before === undefined ? mine.promise : before.then(() => mine.promise);
		this.#claims.set(thing, claim);
		// Forgotten once it and every claim before it settled: a make that gave up waiting still holds the next one back.
		void claim.then(() => {
			if (this.#claims.get(thing) === claim) this.#claims.delete(thing);
		});
		try {
			if (before !== undefined) {
				await Promise.race([before, untilAborted(ctx)]);
				ctx.abortSignal?.throwIfAborted();
			}
			return await this.#make(thing, made, ctx);
		} finally {
			mine.resolve();
		}
	}

	/** `make`'s work under the id's claim: the thing that stands, else made once no run keyed by it is unsettled. */
	async #make(thing: ThingId, made: (thing: ThingId) => Promise<unknown>, ctx: Ctx<P4Principal>): Promise<ThingId> {
		// A live thing is answered at once: its own `made` may still be running (keyed by the id), and need not end first.
		if ((await this.#store.standing(thing, ctx)) === "live") return thing;
		await this.#settled(thing, ctx);
		switch (await this.#store.standing(thing, ctx)) {
			case "live":
				return thing;
			case "archived":
				throw invalid("args", `things: ${thing} is archived: restore it`, {
					message: messages.message("keptArchived"),
				});
			case "none":
				await made(thing);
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
