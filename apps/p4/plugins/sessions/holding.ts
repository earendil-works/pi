// The holding on a session's worker (target §6, §7, §9): one reference per thing the session's agent party is given
// (`AgentThings`) and binding, held as the worker (the agent), for each part on this worker that takes it: its kind's
// part (`ThingHarnessParts`, at the kind's version here; also without a part for a kind held as such, `HeldKinds`:
// one a mention reads) and every interface-wide part of the interface its kind
// implements (`InterfaceHarnessParts`, at the binding selected for that part's interface version: the newest the server
// binds, `ThingKindsView`, that this worker knows and that implements exactly that version). Parts selecting the same
// binding share one reference, so a part built against an older interface copy gets a hold of its own and never sees
// newer data under its older type; a part that has no binding for a thing goes without it (reported once), the others
// keep theirs. It also holds the session's objects as the worker, its `Workspace` and its agent thing (the one row of
// `AgentThings` of the agent kind at depth 0), whether or not a part takes their kinds: the pair every part and kind
// tool gets (`SessionObjects`). Kinds with tools only (`thingTools`) are never held. Published as this facet's one
// contribution to `HeldThings`: `undefined` until the pair is live and every reference of the first sync settled (live,
// failed or ended; at most `FIRST_SET_MS` for the things, never for the pair), so the harness runs no step against a
// partial set; then a new `Holding` whenever a part's list changes, each part's list (by its slot: the kind's name, an
// interface part's `interfaceSlot`) nearest last, an unchanged one keeping its array. A thing is listed while its
// reference is live, published once none of its part's new references is still loading, and taken away at once. While
// a reference of the pair is not live nothing is published (the harness withdraws every part meanwhile); the latest
// lists are once it is live again. A reload of this plugin hands over: the old holding stops publishing and keeps its
// references a while, so calls under way finish; the new one publishes once its own pair is live.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Contract,
	contribute,
	type FacetHost,
	type P4Principal,
	type ParamsOf,
	type Reference,
	type RefState,
	type RegistryValue,
	reportError,
	type TableItem,
	type ThingId,
	untilAborted,
	Workspace,
	type Writable,
} from "@earendil-works/p4/v1";
import {
	type HeldKind,
	HeldKinds,
	type HeldThing,
	HeldThings,
	type Holding,
	type InterfaceHarness,
	InterfaceHarnessParts,
	interfaceSlot,
	type ThingHarness,
	ThingHarnessParts,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { type Advertised, advertisedKinds, pageBinding } from "../things/binding.ts";
import { ThingKindsView } from "../things/kinds-view.ts";
import { AgentKind, AgentThings, type GivenThing } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Serves the holding on `host`: it follows the agent's things, the parts and the server's bindings. */
export function serveHolding(host: FacetHost<P4Principal>): void {
	// Once per worker: it lives as long as the worker's host.
	contribute(host, sessionsPlugin.id("holding"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const kinds = self.registry(ThingHarnessParts);
		const heldKinds = self.registry(HeldKinds);
		const interfaces = self.registry(InterfaceHarnessParts);
		const held = self.writable<Holding | undefined>(undefined);
		// The server's objects are held in the opener, not declared: the contribution stands from the facet's load (the
		// harness waits on it), while what it follows comes over the link.
		const holding = self.open(
			async (context) => ({
				holdings: new Holdings(runtime.value, held, context),
				agent: runtime.value.host.hold(AgentThings, { session: runtime.value.session }, context),
				view: runtime.value.host.hold(ThingKindsView, {}, context),
			}),
			// A reload hands over (Chord's drain in the background): the next holding holds the same objects at once (they
			// are live here), and the harness keeps the old parts until it published.
			({ holdings, agent, view }, reason) => {
				agent.release();
				view.release();
				if (reason.kind === "reload") holdings.handOver();
				else holdings.release();
			},
		);
		/** The refusals reported, by thing, part and interface version: each once for this holding's life. */
		const told = new Set<string>();
		/** Syncs once the server's objects gave their values (the routine below starts it). */
		let following = false;
		const sync = (): void => {
			if (!following) return;
			const { holdings, agent, view } = holding.value;
			const advertised = { kinds: advertisedKinds(view.kinds.value), interfaces: view.interfaces.value };
			holdings.sync(agent.things.value, wantsOf(kinds, heldKinds, interfaces, advertised, told));
		};
		self.on(kinds, sync);
		self.on(heldKinds, sync);
		self.on(interfaces, sync);
		self.onLive(async (ctx) => {
			const { agent, view } = holding.value;
			const watches = [await agent.things.watch(ctx), await view.kinds.watch(ctx), await view.interfaces.watch(ctx)];
			try {
				following = true;
				sync();
				for (const watch of watches) watch.start(async () => sync());
				await untilAborted(ctx);
			} finally {
				following = false;
				await Promise.all(watches.map((watch) => watch.stop()));
			}
		});
		self.contribute(HeldThings, held);
	});
}

/**
 * What the parts here want of one thing: per binding (its version and fingerprint), the contract to hold it at and the
 * slots of the parts that take it there.
 */
type Wants = (thing: GivenThing) => readonly Want[];

/** One binding of a thing a part wants: its key, the contract at it, the slots that take it. */
type Want = { readonly key: string; readonly contract: Contract; readonly slots: readonly string[] };

/** The selection of each thing's bindings for the parts on this worker (see the file's head). */
function wantsOf(
	kinds: RegistryValue<ReadonlyMap<string, TableItem<ThingHarness>>>,
	heldKinds: RegistryValue<ReadonlyMap<string, TableItem<HeldKind>>>,
	interfaces: RegistryValue<ReadonlyMap<string, readonly TableItem<InterfaceHarness>[]>>,
	advertised: Advertised,
	told: Set<string>,
): Wants {
	const kindParts = kinds.value;
	const held = heldKinds.value;
	const interfaceParts = interfaces.value;
	return ({ thing, kind, implements: face }) => {
		const wants = new Map<string, { contract: Contract; slots: string[] }>();
		const want = (contract: Contract, slot: string) => {
			const key = `${contract.version}:${contract.fingerprint}`;
			const found = wants.get(key) ?? { contract, slots: [] };
			found.slots.push(slot);
			wants.set(key, found);
		};
		const own = kindParts.get(kind)?.value;
		// The kind's own part, at its version on this worker; without one, the kind held as such (a mention reads it).
		if (own?.part !== undefined) want(own.info.contract, kind);
		else {
			const alone = held.get(kind)?.value;
			if (alone !== undefined) want(alone.info.contract, kind);
		}
		for (const { value, plugin } of face === "" ? [] : (interfaceParts.get(face) ?? [])) {
			const chosen = pageBinding(value.interface, kind, own?.info.versions, advertised);
			if (chosen.kind === "bound") want(chosen.binding.contract, interfaceSlot(face, plugin));
			else {
				// Reported once per thing, part and interface version: the sync runs at every change.
				const key = `${thing}:${plugin}:${face}@${value.interface.version}`;
				if (!told.has(key)) {
					told.add(key);
					reportError(
						"sessions: a part on this worker has no binding for a held thing",
						chosen.error,
						BACKGROUND_CONTEXT,
					);
				}
			}
		}
		return [...wants].map(([key, { contract, slots }]) => ({ key, contract, slots }));
	};
}

/** How long a holding that was reloaded keeps its references: calls under way through them finish meanwhile. */
const HAND_OVER_MS = 5000;

/**
 * How long the first set may take to settle before the holding publishes what has (below the harness's wait for it,
 * 10 s): one thing whose object loads slowly keeps none of the others from the agent; it joins as a change later.
 */
const FIRST_SET_MS = 4000;

/**
 * One held reference: the thing as listed, the slots that take it, what `HeldThings` lists of it (a new object with
 * each grant seen live), the grant last seen live (`undefined`: not listed: not live yet, failed or ended), and whether
 * it settled once (live, failed or ended) and ended.
 */
type Entry = {
	readonly given: GivenThing;
	readonly key: string;
	slots: readonly string[];
	held: HeldThing;
	granted: ReadonlySet<string> | undefined;
	settled: boolean;
	ended: boolean;
};

/** The grant of a thing not seen live yet (it is not listed until then). */
const NOTHING: ReadonlySet<string> = new Set();

/** The session's agent thing as held: its id (from `AgentThings`) and the reference. */
type AgentHeld = { readonly thing: ThingId; readonly ref: Reference<typeof AgentKind.contract> };

/** The references the worker holds as its agent, published per slot in `held` with the session's objects. */
class Holdings {
	readonly #runtime: WorkerRuntime;
	readonly #held: Writable<Holding | undefined>;
	readonly #context: Context;
	/** The session's `Workspace`, held as the worker for the holding's life. */
	readonly #here: Reference<typeof Workspace>;
	/** The session's agent thing, once `AgentThings` named it. */
	#agent: AgentHeld | undefined;
	/** Whether it stopped publishing (handed over). */
	#over = false;
	/** By thing and binding (`<thing>@<key>`), in `AgentThings`' order: each slot's list keeps it. */
	#entries: ReadonlyMap<string, Entry> = new Map();
	/** The slots whose list changed since their last publication. */
	readonly #changed = new Set<string>();
	/** The slots that lost a listed thing since their last publication: published at once, loading or not. */
	readonly #lost = new Set<string>();
	/** Publishes the first set as far as it settled once `FIRST_SET_MS` passed; cleared by the holding's end. */
	readonly #bound: ReturnType<typeof setTimeout>;
	#bounded = false;

	constructor(runtime: WorkerRuntime, held: Writable<Holding | undefined>, context: Context) {
		this.#runtime = runtime;
		this.#held = held;
		this.#context = context;
		// The session's workspace is the session's id.
		this.#here = runtime.host.hold(Workspace, { workspace: runtime.session }, context);
		this.#follow(this.#here);
		this.#bound = setTimeout(() => {
			this.#bounded = true;
			this.#publish();
		}, FIRST_SET_MS).unref();
	}

	/** Holds what `given` names at the bindings `wants` selects, releases the rest, and publishes the change. */
	sync(given: readonly GivenThing[], wants: Wants): void {
		this.#holdAgent(given);
		const before = this.#entries;
		const entries = new Map<string, Entry>();
		for (const thing of given) {
			for (const { key, contract, slots } of wants(thing)) {
				const id = `${thing.thing}@${key}`;
				const entry = before.get(id);
				if (entry === undefined || entry.ended) {
					entries.set(id, this.#hold(thing, key, contract, slots));
					for (const slot of slots) this.#changed.add(slot);
					continue;
				}
				const moved = entry.held.depth !== thing.depth;
				const reslotted = !sameSlots(entry.slots, slots);
				if (moved || reslotted) {
					// The same reference (a part's plugin reloaded, a link moved): calls under way go on.
					for (const slot of [...entry.slots, ...slots]) this.#changed.add(slot);
					if (entry.granted !== undefined)
						for (const slot of entry.slots) if (!slots.includes(slot)) this.#lost.add(slot);
					entry.slots = slots;
					if (moved) entry.held = { ...entry.held, depth: thing.depth };
				}
				entries.set(id, entry);
			}
		}
		this.#entries = entries;
		for (const [id, entry] of before) {
			if (entries.get(id) === entry) continue;
			if (entry.granted !== undefined) {
				for (const slot of entry.slots) {
					this.#lost.add(slot);
					this.#changed.add(slot);
				}
			}
			entry.held.ref.release();
		}
		this.#publish();
	}

	/** Releases every reference: the holding's attempt ended. */
	release(): void {
		this.#over = true;
		clearTimeout(this.#bound);
		const entries = this.#entries;
		this.#entries = new Map();
		for (const entry of entries.values()) entry.held.ref.release();
		this.#here.release();
		this.#agent?.ref.release();
	}

	/** Stops publishing and releases every reference after `HAND_OVER_MS` (the plugin reloaded). */
	handOver(): void {
		this.#over = true;
		clearTimeout(this.#bound);
		const entries = this.#entries;
		const here = this.#here;
		const agent = this.#agent;
		this.#entries = new Map();
		setTimeout(() => {
			for (const entry of entries.values()) entry.held.ref.release();
			here.release();
			agent?.ref.release();
		}, HAND_OVER_MS).unref();
	}

	/**
	 * Holds the session's agent thing that `given` names (its kind's one row at depth 0: with ERNDL-1484 the session's
	 * id), releasing an earlier one it no longer names; a session without one holds none (and publishes nothing).
	 */
	#holdAgent(given: readonly GivenThing[]): void {
		const thing = given.find((row) => row.kind === AgentKind.name && row.depth === 0)?.thing;
		if (thing === this.#agent?.thing) return;
		this.#agent?.ref.release();
		this.#agent = undefined;
		if (thing === undefined) return;
		// A row of the agent kind names an agent thing; held as the worker where the session's workspace is its id.
		const ref = this.#runtime.host.hold(
			AgentKind.contract,
			{ workspace: this.#runtime.session, thing } as ParamsOf<typeof AgentKind.contract>,
			this.#context,
		);
		this.#agent = { thing, ref };
		this.#follow(ref);
	}

	/** Publishes again at each state change of `ref`, one of the pair (a publication needs both live). */
	#follow(ref: Reference<typeof Workspace> | Reference<typeof AgentKind.contract>): void {
		this.#watch(ref, "the session's objects", () => this.#publish());
	}

	/**
	 * Tells `seen` of `ref`'s state now and at each change, its watch's end included (a released reference ends its
	 * watch rather than sending a value), until the holding ends; a failure to watch is reported as `what`'s.
	 */
	#watch(ref: Pick<HeldThing["ref"], "state">, what: string, seen: (state: RefState) => void): void {
		const ended = () => this.#context.abortSignal?.aborted === true;
		ref.state.watch(this.#context).then(
			(watch) => {
				if (ended()) return void watch.stop();
				void watch.closed.then(() => {
					if (!ended()) seen(ref.state.value);
				});
				seen(watch.value);
				try {
					watch.start(async (call) => {
						if (call.kind === "value") seen(call.value);
					});
				} catch {
					// The watch ended already (the reference released while it attached): `closed` told it.
				}
			},
			// Only the holding's end aborts it (its context); anything else is a failure to see.
			(error: unknown) => {
				if (!ended()) reportError(`sessions: ${what}`, error, this.#context);
			},
		);
	}

	/** The pair, when both are live: what every publication carries. */
	#pair(): { readonly here: Holding["here"]; readonly agent: Holding["agent"] } | undefined {
		const agent = this.#agent?.ref;
		if (agent === undefined || this.#here.state.value.kind !== "live" || agent.state.value.kind !== "live")
			return undefined;
		return { here: this.#here, agent };
	}

	/** Holds `given` at `contract` (binding `key`) as the worker for `slots`, and follows its state. */
	#hold(given: GivenThing, key: string, contract: Contract, slots: readonly string[]): Entry {
		// The session's workspace is the session's id: the agent holds its things there.
		const workspace = this.#runtime.session;
		// Every kind's contract has the things' params (`defineThing` makes it with them); held as the worker's own.
		const params = { workspace, thing: given.thing } as unknown as ParamsOf<Contract>;
		const ref = this.#runtime.host.hold(contract, params, this.#context);
		const entry: Entry = {
			given,
			key,
			slots,
			held: {
				thing: given.thing,
				workspace,
				depth: given.depth,
				kind: given.kind,
				implements: given.implements,
				ref,
				granted: NOTHING,
			},
			granted: undefined,
			settled: false,
			ended: false,
		};
		const id = `${given.thing}@${key}`;
		// The watch ends with the reference. Its first value too: a thing another holder here has live is live at once.
		this.#watch(ref, `${given.thing}'s state`, (state) => this.#seen(id, ref, state));
		return entry;
	}

	/**
	 * Reference `ref` of entry `id` is in `state` now: listed while live (with its `granted`), else not. Loading before
	 * it first settled holds its slots back (the first set and a new thing wait for it); loading again later (its link
	 * lost, a reconnect) takes it away at once, until it is live again.
	 */
	#seen(id: string, ref: HeldThing["ref"], state: RefState): void {
		// The entry now: a released reference is no entry's.
		const entry = this.#entries.get(id);
		if (entry?.held.ref !== ref || (state.kind === "loading" && !entry.settled)) return;
		// The grant's names are the contract's own; the holding lists them as text, as every part reads them.
		const granted = state.kind === "live" ? (ref.granted as ReadonlySet<string>) : undefined;
		entry.settled = true;
		entry.ended = state.kind === "ended";
		if (granted !== entry.granted) {
			if (entry.granted !== undefined && granted === undefined) for (const slot of entry.slots) this.#lost.add(slot);
			entry.granted = granted;
			// The grant as published: a part deciding from an earlier value later reads that one, not the reference's now.
			if (granted !== undefined) entry.held = { ...entry.held, granted };
			for (const slot of entry.slots) this.#changed.add(slot);
		}
		this.#publish();
	}

	/**
	 * Publishes a new holding while the pair is live, once the first sync settled (or `FIRST_SET_MS` passed): each
	 * changed slot with no reference still loading, or one that lost a thing, gets a new list; the others keep the lists
	 * last published; a new pair is published too.
	 */
	#publish(): void {
		const pair = this.#pair();
		// Nothing while the pair is down (the harness withdraws meanwhile) or after a hand-over.
		if (pair === undefined || this.#over) return;
		const last = this.#held.value;
		const entries = [...this.#entries.values()];
		if (last === undefined && !this.#bounded && !entries.every((entry) => entry.settled)) return;
		const loading = new Set(entries.filter((entry) => !entry.settled).flatMap((entry) => entry.slots));
		const due = new Set(
			[...this.#changed].filter((slot) => last === undefined || this.#lost.has(slot) || !loading.has(slot)),
		);
		const samePair = last?.here === pair.here && last.agent === pair.agent;
		if (last !== undefined && samePair && due.size === 0) return;
		const lists = new Map<string, HeldThing[]>();
		for (const entry of entries) {
			for (const slot of entry.slots) {
				if (!due.has(slot) || entry.granted === undefined) continue;
				const list = lists.get(slot) ?? [];
				list.push(entry.held);
				lists.set(slot, list);
			}
		}
		const things = new Map<string, readonly HeldThing[]>();
		for (const slot of new Set([...(last?.things.keys() ?? []), ...lists.keys(), ...due])) {
			const list = due.has(slot) ? lists.get(slot) : last?.things.get(slot);
			if (list !== undefined && list.length > 0) things.set(slot, list);
		}
		for (const slot of due) {
			this.#changed.delete(slot);
			this.#lost.delete(slot);
		}
		this.#held.set({ ...pair, things });
	}
}

/** Whether two slot lists name the same slots in the same order. */
function sameSlots(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((slot, i) => slot === b[i]);
}
