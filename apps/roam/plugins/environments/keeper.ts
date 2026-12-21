// The keeper (target §7): one connection per machine on the server, made at the first reach, shared by every caller.
// It connects under a context no caller cancels. A failed connect, also a connector that throws at once, is dropped, so
// the next reach tries again. A connection is dropped and closed when the machine is deleted, when its kind's data or
// connector changes, and at the keeper's end.
//
// Each composition of `MachineHosts` is compared by identity, in order, inside the batch that made it, so a connector
// replaced and put back before anyone looked still drops what the replaced one made; another kind's change keeps it.
//
// A machine the policy blocks (`ThingBlocks`, target §4 "Policy") is never reached: each reach holds the machine's
// judgement (through the host's root, for as long as its connection is kept: a caller's own reference would end before
// it) and checks it before connecting and again before handing out a finished connect; a block appearing drops the
// connection, a connect under way included. A relaxed policy lets the next reach connect.
//
// Entries are compared by identity: a connect that resolves for an entry no longer kept closes its connection, and the
// callers still waiting on it are refused at the drop (after a `forget` the machine is gone, so connecting again would
// be wrong; one rule for every drop). A caller waits as a waiter it removes when its context is cancelled, so a connect
// that hangs keeps nothing of the callers that gave up on it. A new `MachineKeep` value is published at each status
// change, so `machineStatus` follows it through the registry.

import {
	appendedPath,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type ComposeContext,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	type Host,
	invalid,
	type KindName,
	type MessageData,
	type NativeObserver,
	type PiRoamPrincipal,
	type RegistryTable,
	type RegistryValue,
	reportError,
	type Self,
	type Static,
	untilAborted,
	type Writable,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	bindsServer,
	type FileError,
	type Judged,
	placedFolder,
	policyRefusal,
	ServerRuntime,
	ThingBlocks,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	type MachineConnection,
	MachineConnections,
	type MachineConnector,
	type MachineHost,
	MachineHosts,
	type MachineKeep,
	reachMachine,
	scratchRootOf,
} from "./contract.server.ts";
import type { MachineId, MachineStatus } from "./contract.ts";
import { messages } from "./messages.ts";
import { MachineKeeper } from "./own.server.ts";
import { environmentsPlugin } from "./plugin.ts";

/** Serves the keeper on `host`, `MachineConnections` with it, and holds the keeper for the plugin's life. */
export function serveKeeper(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MachineConnections, { compose: theKeeper });
	host.serve(MachineKeeper, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const keeper = new Keeper(self.registry(MachineHosts), () => runtime.value.host, self);
		self.open(
			async (context) => {
				keeper.follow(context);
				return keeper;
			},
			(opened) => opened.close(),
		);
		self.contribute(MachineConnections, keeper.published);
		return {
			forget: async ({ machine }) => {
				keeper.forget(machine);
				return null;
			},
			reconnect: async ({ machine }) => {
				keeper.drop(machine);
				return null;
			},
			// The things layer held per call: a hold kept for the keeper's life would tie its connections to its reloads.
			home: async ({ workspace, machine }, ctx) =>
				(await reachMachine(await ctx.get(Things, {}), keeper.published.value, workspace, machine, ctx))?.home ??
				null,
			scratch: async ({ workspace, machine, name }, ctx) => {
				const at = await reachMachine(await ctx.get(Things, {}), keeper.published.value, workspace, machine, ctx);
				if (at === undefined) return null;
				// A session's id is one name: no separator or `..` in it.
				const path = appendedPath(scratchRootOf(at), name)!;
				const made = await at.env.createDir(path, { recursive: true }, ctx);
				if (!made.ok)
					throw invalid("args", `environments: the scratch folder ${path} can't be made: ${made.error.message}`, {
						message: messages.message("scratchUnmade", path, made.error.message),
					});
				const placed = await placedFolder(at.env, path, ctx);
				if (!placed.ok) throw unplaced(path, placed.error.message, messageOf(placed.error, path));
				return placed.value;
			},
			place: async ({ workspace, machine, path }, ctx) => {
				let at: MachineHost | undefined;
				try {
					at = await reachMachine(await ctx.get(Things, {}), keeper.published.value, workspace, machine, ctx);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					const why = error instanceof Error ? error.message : String(error);
					throw unplaced(path, `the machine can't be reached: ${why}`, messages.message("folderUnreachable"));
				}
				if (at === undefined) throw unplaced(path, "isn't there", messages.message("notHere"));
				const placed = await placedFolder(at.env, path, ctx);
				if (placed.ok) return placed.value;
				throw unplaced(path, placed.error.message, messageOf(placed.error, path));
			},
		};
	});
	contribute(host, environmentsPlugin.id("keeper-held"), (self) => void self.get(MachineKeeper, {}));
}

/**
 * `MachineConnections`' value: the keeper's one contribution, or `NO_KEEPER` while it is not live (a reload). The
 * registry is public, so another plugin's contribution is reported and the first by plugin name kept.
 */
function theKeeper(table: RegistryTable<MachineKeep>, { report }: ComposeContext): MachineKeep {
	const [first, ...more] = table;
	if (more.length > 0) {
		report({
			message: "only the environments plugin's keeper gives this",
			plugins: table.map(({ plugin }) => plugin),
		});
	}
	return first?.value ?? NO_KEEPER;
}

/**
 * The keeper's side while it is not live (the environments plugin reloading): a reach is refused, so its caller tries
 * again; a status reads `ready`, as the next keeper's does before its first connect.
 */
const NO_KEEPER: MachineKeep = {
	reach: (machine) => Promise.reject(notLive(machine)),
	status: () => "ready",
};

/** The refusal of a reach while no keeper is live. */
function notLive(machine: MachineId): Error {
	return new Error(`environments: machine ${machine} can't be reached while its keeper restarts`);
}

/** The connectors by kind, as the keeper reads and follows them. */
type Connectors = RegistryValue<ReadonlyMap<KindName, MachineConnector>>;

/**
 * A kept connection: the connector it was made by, its connect, its host once connected, and the callers waiting
 * until then. Compared by identity.
 */
type Entry = {
	readonly connector: MachineConnector;
	readonly connection: Promise<MachineConnection>;
	host: MachineHost | undefined;
	readonly waiters: Set<Waiter>;
	/** Why it was dropped, once it is: what a caller still holding it is refused with. */
	refusal: unknown;
};

/** A caller waiting for an entry's connect: given the host or refused once, or removed when it leaves. */
type Waiter = { readonly resolve: (host: MachineHost) => void; readonly reject: (error: unknown) => void };

/**
 * A hold of a machine's judgement (`ThingBlocks`), kept from its first reach while the machine is connected: where it
 * stands, `first` resolving once it stands anywhere but `waiting`, how many reaches wait for that (`waiting`), why it
 * was let go (`refusal`, once it is), and `release`, which lets go of it.
 */
type Gate = {
	state: GateState;
	readonly first: Promise<void>;
	waiting: number;
	refusal: unknown;
	readonly release: (refusal: unknown) => void;
};

/** A gate's standing: no value yet; the machine's judgement now; its hold failed or ended (refused: fail closed). */
type GateState =
	| { readonly kind: "waiting" }
	| { readonly kind: "judged"; readonly judged: Judged }
	| { readonly kind: "failed"; readonly error: unknown };

/** The machines' kept connections and statuses, for one life of the keeper object. */
class Keeper {
	readonly #connectors: Connectors;
	/** The host whose root holds the machines' judgements. */
	readonly #host: () => Pick<Host<PiRoamPrincipal>, "root">;
	readonly #entries = new Map<MachineId, Entry>();
	/** Each machine's judgement held, from its first reach until its connection is dropped. */
	readonly #gates = new Map<MachineId, Gate>();
	#statuses: ReadonlyMap<MachineId, Static<typeof MachineStatus>> = new Map();
	/**
	 * Ends the following of the connectors. Only that: the observation's `value` is the composition at the keeper's
	 * open, whose connectors are other plugins' code, which a reload of theirs would then never let go.
	 */
	#unfollow: (() => void) | undefined;
	#closed = false;
	/** What `MachineConnections` gets: a new value at each status change. */
	readonly published: Writable<MachineKeep>;

	constructor(connectors: Connectors, host: () => Pick<Host<PiRoamPrincipal>, "root">, self: Pick<Self, "writable">) {
		this.#connectors = connectors;
		this.#host = host;
		this.published = self.writable(this.#keep());
	}

	/**
	 * Follows the connectors for the keeper's life: each composition is applied inside its batch, before any reach
	 * reads the next (a routine would fold a change undone meanwhile into nothing).
	 */
	follow(context: Context): void {
		const observer: NativeObserver<ReadonlyMap<KindName, MachineConnector>> = {
			advance: (call) => {
				if (call.kind === "value") this.#connectorsChanged(call.value);
			},
			end: () => {},
		};
		this.#unfollow = this.#connectors.observe(observer, context).detach;
	}

	/**
	 * Machine `machine`'s kept host, connected through `kind`'s connector if none is kept (`MachineKeep.reach`), while
	 * the policy doesn't block it: checked before connecting and again before the host is handed out.
	 */
	async reach(machine: MachineId, kind: KindName, context: Context): Promise<MachineHost | undefined> {
		// A caller holding this keeper's value past its end (a reload) makes nothing nobody would close.
		if (this.#closed) throw notLive(machine);
		if (this.#connectors.value.get(kind) === undefined) return undefined;
		// What this reach joins: the machine's gate, which every drop of its connection lets go of. A drop while it waits
		// for the judgement refuses it as it refuses the connection's waiters, never starting a connect nobody holds.
		const gate = this.#gateOf(machine, kind);
		await this.#judgedFirst(machine, gate, context);
		// Counted as waiting until here, resumed: with no await before it claims or lets go of the gate, so reaches
		// resuming together each see the others still counted.
		gate.waiting--;
		// A judgement that refuses (a block, its hold ended) let go of the gate as it stood: refused with its reason.
		if (this.#gates.get(machine) !== gate) throw gate.refusal ?? dropped(machine);
		let entry = this.#entries.get(machine);
		let host: MachineHost;
		if (entry === undefined) {
			// The connector now: one replaced while the judgement came is never started; one withdrawn meanwhile leaves
			// nothing to reach, and the gate held for it goes unless another reach still waits on it.
			const connector = this.#connectors.value.get(kind);
			if (connector === undefined) {
				this.#releaseUnclaimed(machine, gate);
				return undefined;
			}
			const connecting = this.#connect(machine, connector, context);
			entry = connecting.entry;
			host = await connecting.waiting;
		} else host = entry.host ?? (await waitFor(entry, context));
		// A drop coming after the connect resolved and before this caller resumed (a block, a replaced connector): the
		// host it gave is no longer the kept one.
		if (this.#entries.get(machine) !== entry) throw entry.refusal ?? dropped(machine);
		return host;
	}

	/**
	 * Waits under `context` for `gate`'s first standing, counted among its waiters (the caller uncounts itself once it
	 * resumes); a reach that leaves first is let go of it, and the last one to leave a gate no connection claims lets go
	 * of the gate too (nobody would release its hold).
	 */
	async #judgedFirst(machine: MachineId, gate: Gate, context: Context): Promise<void> {
		gate.waiting++;
		try {
			await awaitWithContext(gate.first, context);
		} catch (error) {
			gate.waiting--;
			this.#releaseUnclaimed(machine, gate);
			throw error;
		}
	}

	/** Lets go of machine `machine`'s gate `gate` when it is still kept, no connection claims it and no reach waits on it. */
	#releaseUnclaimed(machine: MachineId, gate: Gate): void {
		if (gate.waiting === 0 && this.#gates.get(machine) === gate && !this.#entries.has(machine))
			this.#release(machine, gate, dropped(machine));
	}

	/**
	 * Machine `machine`'s gate, held from now through the host's root, under a context only its release ends (a caller's
	 * reference would end before the kept host): a standing that refuses drops the machine's connection and the gate.
	 */
	#gateOf(machine: MachineId, kind: KindName): Gate {
		const kept = this.#gates.get(machine);
		if (kept !== undefined) return kept;
		const held = withCancel(BACKGROUND_CONTEXT);
		const { promise: first, resolve } = Promise.withResolvers<void>();
		const gate: Gate = {
			state: { kind: "waiting" },
			first,
			waiting: 0,
			refusal: undefined,
			release: (refusal) => {
				gate.refusal = refusal;
				// A reach still waiting for the first value is refused, never left waiting on a hold that ended.
				if (gate.state.kind === "waiting") {
					gate.state = { kind: "failed", error: refusal };
					resolve();
				}
				// A drop may run inside a batch (the connectors' observer), where a reference is not let go: the hold ends
				// right after it.
				queueMicrotask(() => held.cancel());
			},
		};
		this.#gates.set(machine, gate);
		const stand = (state: GateState): void => {
			gate.state = state;
			resolve();
			const refusal = refusalOf(machine, kind, state);
			if (refusal !== undefined && this.#gates.get(machine) === gate) this.#drop(machine, refusal);
		};
		const hold = async (root: Ctx<PiRoamPrincipal>): Promise<void> => {
			const blocks = await root.get(ThingBlocks, { thing: machine, kind });
			const watch = await blocks.judged.watch(held.context);
			try {
				stand({ kind: "judged", judged: watch.value });
				watch.start(async (call) =>
					stand(
						call.kind === "value"
							? { kind: "judged", judged: call.value }
							: { kind: "failed", error: call.error },
					),
				);
				await untilAborted(held.context);
			} finally {
				await watch.stop();
			}
		};
		this.#host()
			.root(hold, held.context)
			.catch((error: unknown) => {
				if (held.context.abortSignal?.aborted !== true) stand({ kind: "failed", error });
			});
		return gate;
	}

	/** Lets go of machine `machine`'s gate `gate` (when it is still the one kept), for `refusal`. */
	#release(machine: MachineId, gate: Gate, refusal: unknown): void {
		gate.release(refusal);
		if (this.#gates.get(machine) === gate) this.#gates.delete(machine);
	}

	/**
	 * Drops machine `machine`'s kept connection: its waiting callers are refused, and it closes once it connected (a
	 * connect still under way closes when it resolves); its status stays.
	 */
	drop(machine: MachineId): void {
		this.#drop(machine, dropped(machine));
	}

	/** `drop`, its waiting callers refused with `refusal`; the machine's gate let go. */
	#drop(machine: MachineId, refusal: unknown): void {
		const gate = this.#gates.get(machine);
		if (gate !== undefined) this.#release(machine, gate, refusal);
		const entry = this.#entries.get(machine);
		if (entry === undefined) return;
		this.#entries.delete(machine);
		entry.refusal = refusal;
		settle(entry, (waiter) => waiter.reject(refusal));
		void entry.connection.then(closeConnection, () => {});
	}

	/** Drops machine `machine`'s connection and forgets its status (the machine was deleted). */
	forget(machine: MachineId): void {
		this.drop(machine);
		if (!this.#statuses.has(machine)) return;
		const statuses = new Map(this.#statuses);
		statuses.delete(machine);
		this.#statuses = statuses;
		this.#publish();
	}

	/** The keeper's end: every connection dropped and closed; nothing is kept or published after it. */
	close(): void {
		this.#closed = true;
		this.#unfollow?.();
		for (const machine of [...this.#entries.keys()]) this.drop(machine);
		for (const [machine, gate] of [...this.#gates]) this.#release(machine, gate, notLive(machine));
	}

	/** Drops every connection whose kind's connector in `connectors` is no longer the one it was made by. */
	#connectorsChanged(connectors: ReadonlyMap<KindName, MachineConnector>): void {
		for (const [machine, entry] of this.#entries) {
			if (connectors.get(entry.connector.kind) !== entry.connector) this.drop(machine);
		}
	}

	/**
	 * Connects machine `machine` through `connector` for every caller: its entry, and the first caller's wait (under
	 * `context`) for its host.
	 */
	#connect(
		machine: MachineId,
		connector: MachineConnector,
		context: Context,
	): { readonly entry: Entry; readonly waiting: Promise<MachineHost> } {
		const { promise: connection, resolve } = Promise.withResolvers<MachineConnection>();
		const entry: Entry = { connector, connection, host: undefined, waiters: new Set(), refusal: undefined };
		// A connect resolving after its entry was dropped is closed by the drop (`drop`), once; its callers were refused.
		void connection.then(
			({ host }) => {
				if (this.#entries.get(machine) !== entry) return;
				entry.host = host;
				this.#setStatus(machine, "ready");
				settle(entry, (waiter) => waiter.resolve(host));
			},
			(error: unknown) => {
				if (this.#entries.get(machine) !== entry) return;
				// A failed connect is not kept (nor its gate): the next reach tries again.
				this.#entries.delete(machine);
				entry.refusal = error;
				const gate = this.#gates.get(machine);
				if (gate !== undefined) this.#release(machine, gate, error);
				this.#setStatus(machine, "unavailable");
				settle(entry, (waiter) => waiter.reject(error));
			},
		);
		// Kept, its first caller waiting, before the connector runs: plugin code it calls may change the connectors at
		// once, and the drop must find the entry. Shared by every caller after this one: no caller's cancel ends it; a
		// connector that throws at once fails as one that rejects.
		this.#entries.set(machine, entry);
		const waiting = waitFor(entry, context);
		resolve((async () => connector.connect(machine, BACKGROUND_CONTEXT))());
		return { entry, waiting };
	}

	#setStatus(machine: MachineId, status: Static<typeof MachineStatus>): void {
		if (this.#closed || (this.#statuses.get(machine) ?? "ready") === status) return;
		const statuses = new Map(this.#statuses);
		if (status === "ready") statuses.delete(machine);
		else statuses.set(machine, status);
		this.#statuses = statuses;
		this.#publish();
	}

	#publish(): void {
		if (!this.#closed) this.published.set(this.#keep());
	}

	/** The keeper's side as `MachineConnections` gives it, with the statuses as they are now. */
	#keep(): MachineKeep {
		const statuses = this.#statuses;
		return {
			reach: (machine, kind, context) => this.reach(machine, kind, context),
			status: (machine) => statuses.get(machine) ?? "ready",
		};
	}
}

/**
 * Waits for `entry`'s host as one of its waiters: rejects with `context`'s abort reason once that is cancelled, removed
 * from the waiters at once, so the connect going on for the others holds nothing of this caller.
 */
function waitFor(entry: Entry, context: Context): Promise<MachineHost> {
	const signal = context.abortSignal;
	if (signal?.aborted === true) return Promise.reject(signal.reason);
	const { promise, resolve, reject } = Promise.withResolvers<MachineHost>();
	const leave = (): void => {
		entry.waiters.delete(waiter);
		reject(signal?.reason);
	};
	const waiter: Waiter = {
		resolve: (host) => {
			signal?.removeEventListener("abort", leave);
			resolve(host);
		},
		reject: (error) => {
			signal?.removeEventListener("abort", leave);
			reject(error);
		},
	};
	entry.waiters.add(waiter);
	signal?.addEventListener("abort", leave, { once: true });
	return promise;
}

/**
 * Why a gate standing at `state` refuses a reach of machine `machine` (of kind `kind`), or `undefined`: a judgement
 * with no block binding server code. Not known yet or not known any more refuses (fail closed).
 */
function refusalOf(machine: MachineId, kind: KindName, state: GateState): unknown {
	switch (state.kind) {
		case "waiting":
			return new Error(`environments: machine ${machine}'s judgement isn't known yet`);
		case "failed":
			return state.error;
		case "judged": {
			const { block } = state.judged;
			if (block === null || !bindsServer(block)) return undefined;
			// Removed, or its place archived: no policy refused it.
			return block.reason === "gone" ? gone(machine) : policyRefusal(kind, block);
		}
	}
}

/** Settles every caller waiting on `entry` with `outcome`, once: none waits on it after. */
function settle(entry: Entry, outcome: (waiter: Waiter) => void): void {
	for (const waiter of entry.waiters) outcome(waiter);
	entry.waiters.clear();
}

/** Closes a connection the keeper dropped; a failure to close is reported, nobody awaits it. */
function closeConnection(connection: MachineConnection): void {
	try {
		connection.close();
	} catch (error) {
		reportError("environments: closing a machine's connection", error, BACKGROUND_CONTEXT);
	}
}

/** The refusal of a reach of a machine removed, or whose place is archived. */
function gone(machine: MachineId): Error {
	return new Error(`environments: machine ${machine} is gone`);
}

/** The refusal of a caller whose connect was dropped while it waited. */
function dropped(machine: MachineId): Error {
	return new Error(`environments: machine ${machine}'s connection was closed while it was made`);
}

/** The refusal of a folder `path` the machine can't place (`why`: what it answered, `message` in words). */
function unplaced(path: string, why: string, message: MessageData) {
	return invalid("args", `environments: the folder ${path} can't be placed: ${why}`, { message });
}

/** A machine's refusal of a folder in words: the common ones, the rest in the machine's. */
function messageOf(error: FileError, path: string): MessageData {
	switch (error.code) {
		case "not_found":
			return messages.message("folderMissing", path);
		case "not_directory":
			return messages.message("notAFolder", path);
		default:
			return messages.message("folderUnreadable", path, error.message);
	}
}
