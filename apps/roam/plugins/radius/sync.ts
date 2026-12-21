// The sync of the owner's machines at Radius into Pi (`RadiusSync`, server code of this plugin only).
// Per machine, by Radius server id, it keeps the organization it was listed in (a connection to another one touches
// none of the first one's), its name at Radius as last synced (what tells a rename in Pi), and whether its thing is
// made, going or deleted by hand (made again only when an owner adds it back).
//
// A machine's thing is keyed by its Radius server id, so one made again has the same id and sessions working on it
// keep their location. This device's own pi-env agent (`device-agent.ts`), read at each pass after the listing, is
// never a Radius machine: This device is in Pi already. Its row says so, and a thing made of it before (before the
// agent was known, or by an earlier Pi) goes as a machine gone from Radius does; sessions on it are left as they are.
// The sync is on until an owner turns it off; not connected, with it off, or while a lock on the account is being
// applied or held closed (`effectsOpen`), nothing in Pi changes (a pass runs once it opens). Passes and adds run one
// after another.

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
	ordered,
	type PiRoamPrincipal,
	type Problem,
	type Reference,
	reportError,
	type Static,
	sleep,
	sortedSplices,
	str,
	union,
	type Watchable,
	type Writable,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { effectsOpen, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { accountLock } from "./account-lock.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import {
	type InPi,
	type ListedMachine,
	Listing,
	RadiusAccount,
	RadiusMachine,
	RadiusMachineId,
	RadiusMachineInput,
	RadiusMachineRow,
	RadiusServerId,
} from "./contract.ts";
import { RadiusDeviceAgent } from "./device-agent.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, radiusError } from "./problems.ts";
import { Queue } from "./queue.ts";
import { RadiusApi } from "./radius-api.ts";

/**
 * The owner's machines as the Radius thing lists them, by name, then id, as Chord compares them (by UTF-16 code unit),
 * so `rowsOf`, sorted by it, and the lists over it agree.
 */
const MachineRows = ordered(RadiusMachineRow, { key: ["server"], order: ["name", "server"] });

/**
 * The sync: whether it is `on`, how Radius's listing stands (`listing`), the owner's machines as the Radius thing lists
 * them (`rows`, for its lists: each listing and each change of where a machine is in Pi told as splices, so an
 * unchanged row keeps its object; This device's agent's row says `thisDevice`), `setOn` (on: a pass at once, answered
 * once it ran), `writeSwitch` (the switch written and, on, a pass woken, answered without waiting for it: a `pi.json`
 * push, which must not wait on effects), `add` (machine `server`, listed now, made in Pi: one deleted by hand comes
 * back; never This device's agent), `wake` (a pass now, answered once it ran), and what the machine kind's hooks tell
 * it: `made` (after a make's commit) and `gone` (after a delete).
 */
export const RadiusSync = radiusPlugin.local("sync", {
	// 6: a row's `inPi` may be `thisDevice`.
	version: 6,
	params: {},
	members: {
		on: bool(),
		listing: Listing,
		rows: MachineRows,
		setOn: method(obj({ on: bool() })),
		writeSwitch: method(obj({ on: bool() })),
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
type LastListing =
	| { readonly kind: "none" }
	| { readonly kind: "listed"; readonly organization: string; readonly machines: readonly ListedMachine[] }
	| { readonly kind: "failed"; readonly problem: Problem };

/** Not listed. */
const NOT_LISTED: LastListing = { kind: "none" };

/** The state `listed` of the listing. */
const LISTED: Listing = { kind: "listed" };

/** How long the sync waits between two passes, unless woken. */
const PASS_MS = 60_000;

/** Serves `RadiusSync` on `host`. */
export function serveSync(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RadiusSync, (_params, self) => {
		const synced = self.document(Synced);
		const listing = self.writable<LastListing>(NOT_LISTED);
		const access = self.registry(RadiusAccess);
		const device = self.get(RadiusDeviceAgent, {});
		const sync = new MachineSync({
			synced,
			listing,
			access,
			api: self.get(RadiusApi, {}),
			things: self.get(Things, {}),
			open: effectsOpen(self, RadiusAccount.name),
			thisDevice: (ctx) => device.read({}, ctx),
			passMs: PASS_MS,
		});
		// The listing's rows, each with where its machine is in Pi, in the list's order.
		const shown = self.derive([listing, synced, device.server], ([last, { machines }, here]) =>
			rowsOf(last, machines, here),
		);
		self.onLive((ctx) => sync.run(ctx));
		const lock = accountLock(self);
		/** Writes the sync's switch, refused at its commit while device policy's lock keeps it as it is. */
		const writeOn = (on: boolean, ctx: Ctx<PiRoamPrincipal>) =>
			self.tx(async (tx) => {
				const draft = await tx.draft(synced);
				const from = draft.on;
				draft.on = on;
				tx.check(() => lock("sync", from, on, ctx));
			}, ctx);
		// A sign-in, a sign-out or a sign-in to another account: the listing of the access before goes at once (its rows
		// are another account's), and a pass now. The first value is the one the first pass reads.
		let seen: { readonly access: RadiusAccessValue | undefined } | undefined;
		self.on(access, ({ value }) => {
			if (seen !== undefined && seen.access !== value) {
				listing.set(NOT_LISTED);
				void sync.wake().catch(() => {});
			}
			seen = { access: value };
		});
		// A lock's push landed (or the lock went): a fresh pass follows the listing now, while the sync is on (a pass the
		// closing stopped never resumes).
		self.on(sync.open, ({ value }) => {
			if (value && synced.value.on) void sync.wake().catch(() => {});
		});
		return {
			on: self.derive([synced], ([{ on }]) => on),
			listing: self.derive([listing], ([last]) => (last.kind === "listed" ? LISTED : last)),
			// Attached only while a list reads it: the rows now, then each recompute told as the splices that make it.
			rows: self.ordered(async (observer, ctx) => {
				const watch = await shown.watch(ctx);
				let before = watch.value;
				watch.start(async (call, context) => {
					if (call.kind === "failed") return observer.advance(call, context);
					const after = call.value;
					const ops = sortedSplices(before, after, MachineRows);
					before = after;
					if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
				});
				return { value: before, detach: () => void watch.stop() };
			}),
			setOn: async ({ on }, ctx) => {
				await writeOn(on, ctx);
				if (on) await sync.wake();
				return null;
			},
			writeSwitch: async ({ on }, ctx) => {
				await writeOn(on, ctx);
				// The pass's own failures are reported by `run`; a wake the object's end refused needs no word.
				if (on) void sync.wake().catch(() => {});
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
export type SyncParts = {
	/** How long it waits between two passes, unless woken (`PASS_MS`; a test hands in a short one). */
	readonly passMs: number;
	readonly synced: HandleOf<typeof Synced>;
	readonly listing: Writable<LastListing>;
	readonly access: NativeWatchable<RadiusAccessValue | undefined>;
	readonly api: Reference<typeof RadiusApi>;
	readonly things: Reference<typeof Things>;
	/** Whether Pi may follow the listing: no lock on the account being applied or held closed (`effectsOpen`). */
	readonly open: Watchable<boolean>;
	/** The server id This device's agent is enrolled with, read now (`null`: none): never a Radius machine. */
	readonly thisDevice: (context: Ctx<PiRoamPrincipal>) => Promise<string | null>;
};

/** What a failed listing that is no problem of the plugin's says. */
const FAILED = messages.message("radiusFailed");

/** Deleted by hand. */
const DELETED: Static<typeof Place> = { kind: "deleted" };

/** A make nothing stops (an owner's add). */
const ALWAYS = () => true;

/** The sync's moves, one object per `RadiusSync` object: see the file's head. */
export class MachineSync {
	readonly #parts: SyncParts;
	/** The wait between two passes: aborted to wake the sync (a pass under way is followed by another at once). */
	#round = new AbortController();
	/** Settled once the pass that starts next ran. */
	#next = nextPass();
	// Passes and adds, one at a time.
	readonly #line = new Queue();

	constructor(parts: SyncParts) {
		this.#parts = parts;
	}

	/** Whether Pi may follow the listing now (see `SyncParts.open`). */
	get open(): Watchable<boolean> {
		return this.#parts.open;
	}

	/** Passes until the object ends: one now, then one a minute or when woken. */
	async run(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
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
	async #rest(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		try {
			await sleep(this.#parts.passMs, withAbortSignal(this.#round.signal, ctx));
		} catch (error) {
			if (ctx.abortSignal?.aborted === true) throw error;
		}
	}

	/** Makes machine `server`, listed now, in Pi unless a thing of it is there: one deleted by hand comes back. */
	add(server: string, context: Ctx<PiRoamPrincipal>): Promise<void> {
		return this.#line.run(async () => {
			const now = this.#parts.access.value;
			if (now === undefined) throw radiusError(messages.message("notSignedIn"), "");
			const listed = await this.#parts.api.list(context);
			// Signed in again while it listed: the answer is the account's before, and so would the machine be.
			if (this.#parts.access.value !== now) throw radiusError(messages.message("signedInAgain"), "");
			const machine = listed.find((one) => one.server === server);
			if (machine === undefined) throw radiusError(messages.message("notListed"), "");
			if (server === (await this.#parts.thisDevice(context)))
				throw radiusError(messages.message("isThisDevice"), "");
			const entry = this.#entryOf(server);
			if (entry !== undefined && entry.place.kind !== "deleted") return;
			await this.write(server, undefined, context);
			// An owner's add: no switch or lock of the sync's stops it.
			await this.#makeInPi({ server, organization: now.organization, name: nameAt(machine) }, ALWAYS, context);
		});
	}

	/**
	 * Thing `thing` of machine `input` stands (its kind's `made`, after the commit, rerun after a crash): its entry names
	 * it unless one does already (the make's answer wrote it, or a deletion by hand since marked it).
	 */
	async made(
		thing: RadiusMachineId,
		input: Static<typeof RadiusMachineInput>,
		context: Ctx<PiRoamPrincipal>,
	): Promise<void> {
		if (this.#entryOf(input.server) !== undefined) return;
		const { server, organization, name } = input;
		await this.write(server, { organization, name, place: { kind: "made", thing } }, context);
	}

	/** Thing `thing` of machine `server` was deleted: forgotten when the sync deleted it, else remembered as by hand. */
	async gone(thing: RadiusMachineId, server: string, context: Ctx<PiRoamPrincipal>): Promise<void> {
		const entry = this.#entryOf(server);
		if (entry === undefined || entry.place.kind === "deleted" || entry.place.thing !== thing) return;
		await this.write(server, entry.place.kind === "going" ? undefined : { ...entry, place: DELETED }, context);
	}

	/** Changes machine `server`'s entry to `entry` (`undefined`: forgotten). */
	write(server: string, entry: Entry | undefined, context: Ctx<PiRoamPrincipal>): Promise<void> {
		return this.#parts.synced.change((draft) => {
			if (entry === undefined) delete draft.machines[server];
			else draft.machines[server] = entry;
		}, context);
	}

	/**
	 * One pass: the listing, This device's agent (read after it: an agent enrolled while the listing was asked for is
	 * known by then, its install waited for), then Pi following the listing while the sync is on.
	 */
	#pass(context: Ctx<PiRoamPrincipal>): Promise<void> {
		return this.#line.run(async () => {
			const now = this.#parts.access.value;
			if (now === undefined) this.#parts.listing.set(NOT_LISTED);
			const machines = now === undefined ? undefined : await this.#list(now, context);
			const here = await this.#parts.thisDevice(context);
			if (now !== undefined && machines !== undefined && this.#following())
				await this.#follow(machines, now.organization, here, context);
		});
	}

	/**
	 * Lists the owner's machines with access `now`, keeping the listing (its readers see the rows that changed: `rows`
	 * tells splices); `undefined` when it failed, or when the Pi signed in again (or out) while it listed: that answer,
	 * or its failure, is the access before's, kept nowhere (the change's own pass lists again).
	 */
	async #list(now: RadiusAccessValue, context: Ctx<PiRoamPrincipal>): Promise<readonly ListedMachine[] | undefined> {
		const answered = await this.#parts.api.list(context).then(
			(machines) => ({ kind: "listed", organization: now.organization, machines }) as const,
			(error: unknown) => ({ kind: "failed", problem: problemOf(error, FAILED) }) as const,
		);
		if (this.#parts.access.value !== now) return undefined;
		this.#parts.listing.set(answered);
		return answered.kind === "listed" ? answered.machines : undefined;
	}

	/**
	 * Makes, renames and deletes what Radius's listing `machines` of `organization` asks; the machine of server id `here`
	 * (This device's agent) is never made, and its thing goes.
	 */
	async #follow(
		machines: readonly ListedMachine[],
		organization: string,
		here: string | null,
		context: Ctx<PiRoamPrincipal>,
	): Promise<void> {
		const listed = new Set<string>();
		for (const machine of machines) {
			listed.add(machine.server);
			// The sync turned off, or a lock on the account closed the effects, meanwhile: the pass stops here (a fresh
			// one follows once they open, the sync on).
			if (!this.#following()) return;
			const entry = this.#entryOf(machine.server);
			const name = nameAt(machine);
			if (machine.server === here) {
				if (entry !== undefined) await this.#forget(machine.server, entry, context);
			} else if (entry === undefined) {
				await this.#make({ server: machine.server, organization, name }, context);
			} else if (entry.place.kind === "made" && entry.name !== name) {
				await this.#renamed(machine.server, entry, entry.place.thing, name, context);
			}
		}
		for (const [server, entry] of Object.entries(this.#parts.synced.value.machines)) {
			if (entry.organization !== organization || listed.has(server)) continue;
			if (!this.#following()) return;
			await this.#forget(server, entry, context);
		}
	}

	/**
	 * Forgets machine `server`, gone from Radius or This device: the memory of a hand delete goes with it; a thing goes
	 * (its `deleted` forgets it).
	 */
	async #forget(server: string, entry: Entry, context: Ctx<PiRoamPrincipal>): Promise<void> {
		if (entry.place.kind === "deleted") await this.write(server, undefined, context);
		else await this.#remove(server, entry, entry.place.thing, context);
	}

	/**
	 * Whether a pass may change Pi now: the sync on and its effects open (no lock on the account being applied or held
	 * closed). Read again after every wait, right before each change.
	 */
	#following(): boolean {
		return this.#parts.synced.value.on && this.#parts.open.value;
	}

	/** Makes machine `input` in Pi, keeping its entry; a failure is reported, the next pass tries again. */
	async #make(input: Static<typeof RadiusMachineInput>, context: Ctx<PiRoamPrincipal>): Promise<void> {
		try {
			await this.#makeInPi(input, () => this.#following(), context);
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
	 * Nothing is made when `may` says no after the reads before the make (a pass the sync's switch or lock stopped).
	 */
	async #makeInPi(
		input: Static<typeof RadiusMachineInput>,
		may: () => boolean,
		context: Ctx<PiRoamPrincipal>,
	): Promise<void> {
		const { things } = this.#parts;
		const { server, organization, name } = input;
		const pi = await things.pi({}, context);
		const by = { kind: "person", person: await things.owner({}, context) } as const;
		if (!may()) return;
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
		context: Ctx<PiRoamPrincipal>,
	): Promise<void> {
		const { things } = this.#parts;
		const now = await things.nameOf({ thing }, context);
		// Deleted meanwhile: its `deleted` says how; stopped meanwhile: a later pass follows it.
		if (now === null || !this.#following()) return;
		if (now === entry.name) await things.rename({ thing, name }, context);
		await this.write(server, { ...entry, name }, context);
	}

	/**
	 * Deletes thing `thing` of machine `server`, gone from Radius; stopped while its going was written (see
	 * `#following`), its entry is put back as it was while it still says that going, and a later pass deletes it.
	 */
	async #remove(server: string, entry: Entry, thing: RadiusMachineId, context: Ctx<PiRoamPrincipal>): Promise<void> {
		await this.write(server, { ...entry, place: { kind: "going", thing } }, context);
		if (!this.#following()) {
			// Put back only the going this pass wrote: a hand deletion told meanwhile (`gone`) stands.
			await this.#parts.synced.change((draft) => {
				const now = Object.hasOwn(draft.machines, server) ? draft.machines[server] : undefined;
				if (now?.place.kind === "going" && now.place.thing === thing) draft.machines[server] = entry;
			}, context);
			return;
		}
		await this.#parts.things.remove({ thing }, context);
	}

	/** Machine `server`'s entry now. */
	#entryOf(server: string): Entry | undefined {
		const { machines } = this.#parts.synced.value;
		// `server` may be Radius's or a caller's text: an inherited property is no entry.
		return Object.hasOwn(machines, server) ? machines[server] : undefined;
	}
}

/** A pass to come: rejected once the sync ends, which nobody need be waiting for. */
function nextPass(): PromiseWithResolvers<void> {
	const next = Promise.withResolvers<void>();
	next.promise.catch(() => {});
	return next;
}

/** Machine `machine`'s name at Radius: its id when Radius names it nothing. */
function nameAt(machine: ListedMachine): string {
	return machine.name ?? machine.server;
}

/**
 * The rows of listing `last` (none unless listed), each machine with its name at Radius and where it is in Pi by
 * `machines` (This device for the machine of server id `here`), in `MachineRows`' order.
 */
function rowsOf(last: LastListing, machines: Readonly<Record<string, Entry>>, here: string | null): RadiusMachineRow[] {
	if (last.kind !== "listed") return [];
	return last.machines
		.map((machine) => ({
			server: machine.server,
			name: nameAt(machine),
			status: machine.status,
			lastSeenAt: machine.lastSeenAt,
			inPi: machine.server === here ? THIS_DEVICE : inPiOf(machines, machine.server),
		}))
		.sort(byNameThenServer);
}

/** `MachineRows`' order: by name, then id, by UTF-16 code unit (as Chord compares them). */
function byNameThenServer(a: RadiusMachineRow, b: RadiusMachineRow): number {
	if (a.name !== b.name) return a.name < b.name ? -1 : 1;
	return a.server < b.server ? -1 : a.server > b.server ? 1 : 0;
}

/** This device's own agent: in Pi as This device. */
const THIS_DEVICE: Static<typeof InPi> = "thisDevice";

/** Where machine `server` is in Pi by `machines`. */
function inPiOf(machines: Readonly<Record<string, Entry>>, server: string): Static<typeof InPi> {
	const entry = Object.hasOwn(machines, server) ? machines[server] : undefined;
	if (entry === undefined) return "none";
	return entry.place.kind === "deleted" ? "deleted" : "made";
}
