// The sync of the owner's machines at Radius into Pi (`RadiusSync`, server code of this plugin only). While the Pi is
// connected it lists the owner's machines at Radius (at each connect, about once a minute, and right after an
// enrollment or a removal), keeping the last listing for the Radius thing's Settings; while the sync is on (it is
// until an owner turns it off) it also makes a Radius machine in Pi for a machine new at Radius (by the owner, named as
// Radius names it), deletes the thing of a machine gone from Radius, and renames the thing of a machine renamed at
// Radius unless it was renamed in Pi since. What it knows of each machine is kept, by Radius server id: the
// organization it was listed in (a connection to another one touches none of the first one's), its name at Radius as
// last synced (what tells a rename in Pi), and where it is in Pi: made (its thing), going (its thing being deleted), or
// deleted by hand (made again only when an owner adds it back). A machine's thing is made under its Radius server id as
// the key, so one made again (back in the listing, added back) has the same id and sessions working on it keep their
// location. Not connected, or with the sync off, nothing in Pi changes. Passes and adds run one after another.

import {
	bool,
	type Ctx,
	type FacetHost,
	type HandleOf,
	lit,
	map,
	method,
	type NativeWatchable,
	obj,
	type P4Principal,
	type Problem,
	type Reference,
	reportError,
	type Static,
	sleep,
	str,
	union,
	type Writable,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import {
	type InPi,
	type ListedMachine,
	MachineListing,
	RadiusMachine,
	RadiusMachineId,
	RadiusMachineInput,
	RadiusServerId,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, radiusError } from "./problems.ts";
import { RadiusApi } from "./radius-api.ts";

/**
 * The sync: whether it is `on`, the owner's `machines` as the Radius thing shows them, `setOn` (on: a pass at once),
 * `add` (machine `server`, listed now, made in Pi: one deleted by hand comes back), `wake` (a pass now, answered once
 * it ran), and what the machine kind's hooks tell it: `made` (after a make's commit) and `gone` (after a delete).
 */
export const RadiusSync = radiusPlugin.local("sync", {
	// 2: no `made`. 3: `made` again, told by the kind's `made` (after the commit) instead of its `making`.
	version: 3,
	params: {},
	members: {
		on: bool(),
		machines: MachineListing,
		setOn: method(obj({ on: bool() })),
		add: method(obj({ server: RadiusServerId })),
		wake: method(obj({})),
		made: method(obj({ thing: RadiusMachineId, input: RadiusMachineInput })),
		gone: method(obj({ thing: RadiusMachineId, server: RadiusServerId })),
	},
});

/** Where a synced machine is in Pi: its thing, its thing being deleted by the sync, or deleted by hand. */
const Place = union([
	obj({ kind: lit("made"), thing: RadiusMachineId }),
	obj({ kind: lit("going"), thing: RadiusMachineId }),
	obj({ kind: lit("deleted") }),
]);

/** What the sync knows of one machine: the organization Radius listed it in, its name there as last synced, its place. */
const Entry = obj({ organization: str(), name: str(), place: Place });

/** What the sync knows of one machine (see `Entry`). */
type Entry = Static<typeof Entry>;

/** The sync's switch, and what it knows of each machine, by Radius server id. */
const Synced = radiusPlugin.document("sync", {
	schema: obj({ on: bool(), machines: map(Entry) }),
	version: 1,
	initial: () => ({ on: true, machines: {} }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** Radius's last listing: none (not connected, or not listed yet), an organization's machines, or why it failed. */
type Listing =
	| { readonly kind: "none" }
	| { readonly kind: "listed"; readonly organization: string; readonly machines: readonly ListedMachine[] }
	| { readonly kind: "failed"; readonly problem: Problem };

/** Not listed. */
const NOT_LISTED: Listing = { kind: "none" };

/** How long the sync waits between two passes, unless woken. */
const PASS_MS = 60_000;

/** Serves `RadiusSync` on `host`. */
export function serveSync(host: FacetHost<P4Principal>): void {
	host.serve(RadiusSync, (_params, self) => {
		const synced = self.document(Synced);
		const listing = self.writable<Listing>(NOT_LISTED);
		const access = self.registry(RadiusAccess);
		const sync = new MachineSync({
			synced,
			listing,
			access,
			api: self.get(RadiusApi, {}),
			things: self.get(Things, {}),
		});
		self.onLive((ctx) => sync.run(ctx));
		// A sign-in, a sign-out or a sign-in to another account: a pass now. The first value is the one the first
		// pass reads.
		let seen: { readonly access: RadiusAccessValue | undefined } | undefined;
		self.on(access, ({ value }) => {
			if (seen !== undefined && seen.access !== value) void sync.wake().catch(() => {});
			seen = { access: value };
		});
		return {
			on: self.derive([synced], ([{ on }]) => on),
			machines: self.derive([listing, synced], ([last, { machines }]) => shown(last, machines)),
			setOn: async ({ on }, ctx) => {
				await synced.change((draft) => {
					draft.on = on;
				}, ctx);
				if (on) await sync.wake();
				return null;
			},
			add: async ({ server }, ctx) => {
				await sync.add(server, ctx);
				return null;
			},
			wake: async () => {
				await sync.wake();
				return null;
			},
			made: async ({ thing, input }, ctx) => {
				await sync.made(thing, input, ctx);
				return null;
			},
			gone: async ({ thing, server }, ctx) => {
				await sync.gone(thing, server, ctx);
				return null;
			},
		};
	});
}

/**
 * What a sync works with: the object's document, its listing, the Radius access, Radius's API, and the things layer
 * (the things it makes, renames and deletes wherever they live).
 */
type SyncParts = {
	readonly synced: HandleOf<typeof Synced>;
	readonly listing: Writable<Listing>;
	readonly access: NativeWatchable<RadiusAccessValue | undefined>;
	readonly api: Reference<typeof RadiusApi>;
	readonly things: Reference<typeof Things>;
};

/** What a failed listing that is no problem of the plugin's says. */
const FAILED = messages.message("radiusFailed");

/** Deleted by hand. */
const DELETED: Static<typeof Place> = { kind: "deleted" };

/** The sync's moves, one object per `RadiusSync` object: see the file's head. */
class MachineSync {
	readonly #parts: SyncParts;
	/** The wait between two passes: aborted to wake the sync (a pass under way is followed by another at once). */
	#round = new AbortController();
	/** Settled once the pass that starts next ran. */
	#next = nextPass();
	#line: Promise<unknown> = Promise.resolve();

	constructor(parts: SyncParts) {
		this.#parts = parts;
	}

	/** Passes until the object ends: one now, then one a minute or when woken. */
	async run(ctx: Ctx<P4Principal>): Promise<void> {
		try {
			for (;;) {
				const done = this.#next;
				this.#next = nextPass();
				this.#round = new AbortController();
				await this.#pass(ctx).catch((error: unknown) => {
					// A pass the object's end cut short is no failure.
					if (ctx.abortSignal?.aborted !== true) reportError("radius: a sync pass failed", error, ctx);
				});
				done.resolve();
				if (!this.#round.signal.aborted) await this.#rest(ctx);
			}
		} finally {
			this.#next.reject(new Error("radius: the sync ended"));
		}
	}

	/** A pass now, or right after the one under way: resolves once it ran. */
	wake(): Promise<void> {
		this.#round.abort();
		return this.#next.promise;
	}

	/** Waits until the next pass is due, or the sync is woken; rejects when the object ends. */
	async #rest(ctx: Ctx<P4Principal>): Promise<void> {
		try {
			await sleep(PASS_MS, withAbortSignal(this.#round.signal, ctx));
		} catch (error) {
			if (ctx.abortSignal?.aborted === true) throw error;
		}
	}

	/** Makes machine `server`, listed now, in Pi unless a thing of it is there: one deleted by hand comes back. */
	add(server: string, context: Ctx<P4Principal>): Promise<void> {
		return this.#inLine(async () => {
			const now = this.#parts.access.value;
			if (now === undefined) throw radiusError(messages.message("notSignedIn"), "");
			const machine = (await this.#parts.api.list(context)).find((one) => one.server === server);
			if (machine === undefined) throw radiusError(messages.message("notListed"), "");
			const entry = this.#entryOf(server);
			if (entry !== undefined && entry.place.kind !== "deleted") return;
			await this.write(server, undefined, context);
			await this.#makeInPi({ server, organization: now.organization, name: nameAt(machine) }, context);
		});
	}

	/**
	 * Thing `thing` of machine `input` stands (its kind's `made`, after the commit, rerun after a crash): its entry names
	 * it unless one does already (the make's answer wrote it, or a deletion by hand since marked it).
	 */
	async made(
		thing: RadiusMachineId,
		input: Static<typeof RadiusMachineInput>,
		context: Ctx<P4Principal>,
	): Promise<void> {
		if (this.#entryOf(input.server) !== undefined) return;
		const { server, organization, name } = input;
		await this.write(server, { organization, name, place: { kind: "made", thing } }, context);
	}

	/** Thing `thing` of machine `server` was deleted: forgotten when the sync deleted it, else remembered as by hand. */
	async gone(thing: RadiusMachineId, server: string, context: Ctx<P4Principal>): Promise<void> {
		const entry = this.#entryOf(server);
		if (entry === undefined || entry.place.kind === "deleted" || entry.place.thing !== thing) return;
		await this.write(server, entry.place.kind === "going" ? undefined : { ...entry, place: DELETED }, context);
	}

	/** Changes machine `server`'s entry to `entry` (`undefined`: forgotten). */
	write(server: string, entry: Entry | undefined, context: Ctx<P4Principal>): Promise<void> {
		return this.#parts.synced.change((draft) => {
			if (entry === undefined) delete draft.machines[server];
			else draft.machines[server] = entry;
		}, context);
	}

	/** One pass: the listing, then Pi following it while the sync is on. */
	#pass(context: Ctx<P4Principal>): Promise<void> {
		return this.#inLine(async () => {
			const now = this.#parts.access.value;
			if (now === undefined) return this.#parts.listing.set(NOT_LISTED);
			const machines = await this.#list(now, context);
			if (machines !== undefined && this.#parts.synced.value.on)
				await this.#follow(machines, now.organization, context);
		});
	}

	/**
	 * Lists the owner's machines with access `now`, keeping the listing (the one kept while Radius answers the same, so
	 * its readers see a change only); `undefined` when it failed.
	 */
	async #list(now: RadiusAccessValue, context: Ctx<P4Principal>): Promise<readonly ListedMachine[] | undefined> {
		try {
			const machines = await this.#parts.api.list(context);
			const last = this.#parts.listing.value;
			const same =
				last.kind === "listed" && last.organization === now.organization && sameMachines(last.machines, machines);
			if (!same) this.#parts.listing.set({ kind: "listed", organization: now.organization, machines });
			return machines;
		} catch (error) {
			this.#parts.listing.set({ kind: "failed", problem: problemOf(error, FAILED) });
			return undefined;
		}
	}

	/** Makes, renames and deletes what Radius's listing `machines` of `organization` asks. */
	async #follow(machines: readonly ListedMachine[], organization: string, context: Ctx<P4Principal>): Promise<void> {
		const listed = new Set<string>();
		for (const machine of machines) {
			listed.add(machine.server);
			const entry = this.#entryOf(machine.server);
			const name = nameAt(machine);
			if (entry === undefined) {
				await this.#make({ server: machine.server, organization, name }, context);
			} else if (entry.place.kind === "made" && entry.name !== name) {
				await this.#renamed(machine.server, entry, entry.place.thing, name, context);
			}
		}
		for (const [server, entry] of Object.entries(this.#parts.synced.value.machines)) {
			if (entry.organization !== organization || listed.has(server)) continue;
			// Gone from Radius: the memory of a hand delete goes with it; a thing goes (its `deleted` forgets it).
			if (entry.place.kind === "deleted") await this.write(server, undefined, context);
			else await this.#remove(server, entry, entry.place.thing, context);
		}
	}

	/** Makes machine `input` in Pi, keeping its entry; a failure is reported, the next pass tries again. */
	async #make(input: Static<typeof RadiusMachineInput>, context: Ctx<P4Principal>): Promise<void> {
		try {
			await this.#makeInPi(input, context);
		} catch (error) {
			reportError(`radius: machine ${input.server} was not made in Pi`, error, context);
		}
	}

	/**
	 * Makes a Radius machine of `input` in Pi, named as Radius names it, by the machine's owner (Admin of it), under its
	 * Radius server id as the key, then keeps its entry: the thing the make answers (one that stood already too). Only a
	 * committed make writes it, so a failed or cancelled one leaves none and the next pass makes it again (a failed
	 * make's undo runs `deleted`, which finds no entry to mark; a retry's make waits for that retirement). A make whose
	 * answer never came back (a crash right after its commit) gets its entry from the kind's `made`, rerun at the start.
	 */
	async #makeInPi(input: Static<typeof RadiusMachineInput>, context: Ctx<P4Principal>): Promise<void> {
		const { things } = this.#parts;
		const { server, organization, name } = input;
		const pi = await things.pi({}, context);
		const by = { kind: "person", person: await things.owner({}, context) } as const;
		const made = { workspace: pi, name, input, by, key: server };
		const { thing } = await makeThing(things, RadiusMachine, made, context);
		await this.write(server, { organization, name, place: { kind: "made", thing } }, context);
		// Deleted by hand before its entry named it: its `gone` found none, so it is marked here.
		if ((await things.nameOf({ thing }, context)) === null)
			await this.write(server, { organization, name, place: DELETED }, context);
	}

	/** Follows machine `server`'s rename at Radius to `name`: its thing's too, unless it was renamed in Pi since. */
	async #renamed(
		server: string,
		entry: Entry,
		thing: RadiusMachineId,
		name: string,
		context: Ctx<P4Principal>,
	): Promise<void> {
		const { things } = this.#parts;
		const now = await things.nameOf({ thing }, context);
		// Deleted meanwhile: its `deleted` says how.
		if (now === null) return;
		if (now === entry.name) await things.rename({ thing, name }, context);
		await this.write(server, { ...entry, name }, context);
	}

	/** Deletes thing `thing` of machine `server`, gone from Radius. */
	async #remove(server: string, entry: Entry, thing: RadiusMachineId, context: Ctx<P4Principal>): Promise<void> {
		await this.write(server, { ...entry, place: { kind: "going", thing } }, context);
		await this.#parts.things.remove({ thing }, context);
	}

	/** Machine `server`'s entry now. */
	#entryOf(server: string): Entry | undefined {
		const { machines } = this.#parts.synced.value;
		// `server` may be Radius's or a caller's text: an inherited property is no entry.
		return Object.hasOwn(machines, server) ? machines[server] : undefined;
	}

	/** Runs `fn` after every earlier pass and add settled. */
	#inLine<T>(fn: () => Promise<T>): Promise<T> {
		const run = this.#line.then(fn, fn);
		this.#line = run.catch(() => undefined);
		return run;
	}
}

/** A pass to come: rejected once the sync ends, which nobody need be waiting for. */
function nextPass(): PromiseWithResolvers<void> {
	const next = Promise.withResolvers<void>();
	next.promise.catch(() => {});
	return next;
}

/** Whether listings `a` and `b` name the same machines alike, in the same order (field by field). */
function sameMachines(a: readonly ListedMachine[], b: readonly ListedMachine[]): boolean {
	return (
		a.length === b.length &&
		a.every((one, at) => {
			const other = b[at]!;
			return (
				one.server === other.server &&
				one.name === other.name &&
				one.status === other.status &&
				one.lastSeenAt === other.lastSeenAt
			);
		})
	);
}

/** Machine `machine`'s name at Radius: its id when Radius names it nothing. */
function nameAt(machine: ListedMachine): string {
	return machine.name ?? machine.server;
}

/** The listing `last` as the Radius thing shows it, each machine with where it is in Pi by `machines`. */
function shown(last: Listing, machines: Readonly<Record<string, Entry>>): MachineListing {
	switch (last.kind) {
		case "none":
		case "failed":
			return last;
		case "listed":
			return {
				kind: "listed",
				machines: last.machines.map((machine) => ({ ...machine, inPi: inPiOf(machines, machine.server) })),
			};
	}
}

/** Where machine `server` is in Pi by `machines`. */
function inPiOf(machines: Readonly<Record<string, Entry>>, server: string): Static<typeof InPi> {
	const entry = Object.hasOwn(machines, server) ? machines[server] : undefined;
	if (entry === undefined) return "none";
	return entry.place.kind === "deleted" ? "deleted" : "made";
}
