// How `NetworkInEffect` follows the agent network in effect (`network-follower.ts`), on stand-in sources that watch as
// Chord's do (a watch of a member waits through failures for its first value): a network whose object can't be made
// is said, never the one before it left showing, and its value is given once a retry makes it; a failure of the list
// lets go of the network held and is said until the list recovers (a change of that network meanwhile says nothing),
// whose next value selects the network anew. Its real World is `network-object.test.ts`'s.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	type RefState,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { type MessagesId, MessagesKind } from "../contract.ts";
import type { InEffect } from "../facts.ts";
import { attachNetwork, type HeldNetwork, type ThingsListed } from "../network-follower.ts";
import type { NetworkShown } from "../own.ts";

/** One call a stand-in watch gives: a value, or a failure. */
type Call<T> = { readonly kind: "value"; readonly value: T } | { readonly kind: "failed"; readonly error: unknown };

/**
 * A source a case sets, watched as Chord's sources are: a watch opens at its value, or waits through failures for its
 * first one; each later value or failure is one call, in order, until the watch stops or its context aborts.
 */
class StandInSource<T> {
	#value: { readonly is: T } | undefined;
	readonly #watches = new Set<StandInWatch<T>>();
	readonly #waiting = new Set<() => void>();

	constructor(value?: T) {
		this.#value = value === undefined ? undefined : { is: value };
	}

	get value(): T {
		if (this.#value === undefined) throw new Error("test: no value yet");
		return this.#value.is;
	}

	/** How many watches are open now. */
	get watched(): number {
		return this.#watches.size;
	}

	set(value: T): void {
		this.#value = { is: value };
		for (const wake of this.#waiting) wake();
		for (const watch of this.#watches) watch.give({ kind: "value", value });
	}

	fail(error: unknown): void {
		for (const watch of this.#watches) watch.give({ kind: "failed", error });
	}

	async watch(watchContext: Context): Promise<StandInWatch<T>> {
		const signal = watchContext.abortSignal;
		while (this.#value === undefined) {
			signal?.throwIfAborted();
			await new Promise<void>((resolve, reject) => {
				const wake = () => {
					this.#waiting.delete(wake);
					resolve();
				};
				this.#waiting.add(wake);
				signal?.addEventListener("abort", () => {
					this.#waiting.delete(wake);
					reject(signal.reason);
				});
			});
		}
		const watch = new StandInWatch(this.#value.is, () => this.#watches.delete(watch));
		this.#watches.add(watch);
		signal?.addEventListener("abort", () => void watch.stop(), { once: true });
		return watch;
	}
}

/** A stand-in source's watch (see `StandInSource`). */
class StandInWatch<T> {
	value: T;
	readonly closed: Promise<{ readonly kind: "stopped" }>;
	readonly #close: () => void;
	readonly #ended: PromiseWithResolvers<{ readonly kind: "stopped" }>;
	#listener: ((call: Call<T>, context: Context) => Promise<void>) | undefined;
	#pending: Call<T>[] = [];
	#chain: Promise<void> = Promise.resolve();
	#stopped = false;

	constructor(value: T, close: () => void) {
		this.value = value;
		this.#close = close;
		this.#ended = Promise.withResolvers();
		this.closed = this.#ended.promise;
	}

	start(listener: (call: Call<T>, context: Context) => Promise<void>): void {
		this.#listener = listener;
		for (const call of this.#pending.splice(0)) this.give(call);
	}

	give(call: Call<T>): void {
		if (this.#stopped) return;
		if (call.kind === "value") this.value = call.value;
		const listener = this.#listener;
		if (listener === undefined) {
			this.#pending.push(call);
			return;
		}
		this.#chain = this.#chain.then(() => (this.#stopped ? undefined : listener(call, context)));
	}

	async stop(): Promise<{ readonly kind: "stopped" }> {
		this.#stopped = true;
		this.#close();
		this.#ended.resolve({ kind: "stopped" });
		return this.closed;
	}
}

/** A network the follower holds, standing in for its reference: its state, its value and its releases. */
type StandInNetwork = {
	readonly state: StandInSource<RefState>;
	readonly network: StandInSource<NetworkShown>;
	released: number;
};

const place = ids.workspace("place");
const below = ids.workspace("below");
const outer = ids.thing("outer", MessagesKind) as MessagesId;
const inner = ids.thing("inner", MessagesKind) as MessagesId;

/** A things list's row of the kind: `thing`, living at `from` (`null`: at the list's workspace). */
const row = (thing: MessagesId, from: WorkspaceId | null): ThingListRow => ({
	thing,
	kind: MessagesKind.name,
	implements: "" as ThingListRow["implements"],
	name: "Agent to agent tools",
	view: null,
	from,
	level: from === null ? 2 : 1,
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: ["read"],
	places: true,
});

/** The network of `thing` at `at` as the note shows it. */
const shown = (thing: MessagesId, at: WorkspaceId): NetworkShown => ({
	kind: "network",
	thing,
	place: { workspace: at, kind: ids.kind("roam-test.place"), name: "Place" },
});

const LIVE: RefState = { kind: "live" };

/**
 * The follower attached at `below` over a stand-in list starting at `rows`, its networks made by `make` per thing in
 * effect: the list, the networks it held (in order), the calls it gave, and a wait for a call.
 */
async function following(rows: ThingListRow[], make: (inEffect: InEffect) => StandInNetwork) {
	const list = new StandInSource<{ rows: ThingListRow[] }>({ rows });
	const held: { readonly inEffect: InEffect; readonly network: StandInNetwork }[] = [];
	const calls: Call<NetworkShown>[] = [];
	const waits = new Set<() => void>();
	const observer: FollowObserver<unknown> = {
		advance: (call) => {
			calls.push(call as Call<NetworkShown>);
			for (const wake of waits) wake();
		},
		end: () => {},
	};
	const hold = (inEffect: InEffect): HeldNetwork => {
		const network = make(inEffect);
		held.push({ inEffect, network });
		return {
			state: network.state,
			network: network.network,
			release: () => {
				network.released++;
			},
		} as unknown as HeldNetwork;
	};
	const attached = await attachNetwork(list as unknown as ThingsListed, below, hold, observer, context);
	/** Waits until the last call given passes `done`. */
	const last = (done: (call: Call<NetworkShown>) => boolean, what: string) => {
		const wait = within(what, context);
		return new Promise<Call<NetworkShown>>((resolve, reject) => {
			const look = () => {
				const call = calls.at(-1);
				if (call === undefined || !done(call)) return;
				waits.delete(look);
				resolve(call);
			};
			waits.add(look);
			wait.abortSignal?.addEventListener("abort", () => reject(wait.abortSignal?.reason));
			look();
		});
	};
	return { list, held, calls, attached, last };
}

/** A network whose object is live with `value`. */
const liveNetwork = (value: NetworkShown): StandInNetwork => ({
	state: new StandInSource<RefState>(LIVE),
	network: new StandInSource<NetworkShown>(value),
	released: 0,
});

/** Whether a call gives `value`. */
const isValue = (value: NetworkShown) => (call: Call<NetworkShown>) =>
	call.kind === "value" && isDeepStrictEqual(call.value, value);

describe("a network whose object can't be made", () => {
	it("is said, never the one before it left showing, and given once a retry makes it", async () => {
		const pending: StandInNetwork = {
			state: new StandInSource<RefState>({ kind: "loading" }),
			network: new StandInSource<NetworkShown>(),
			released: 0,
		};
		const f = await following([row(outer, place)], ({ thing }) =>
			thing === outer ? liveNetwork(shown(outer, place)) : pending,
		);
		assert.deepEqual(f.attached.value, shown(outer, place));
		// The override comes into effect, and its object fails to activate.
		const error = new Error("switches unavailable");
		pending.state.set({ kind: "failed", cause: { kind: "broken", error }, retryAt: undefined } as RefState);
		f.list.set({ rows: [row(outer, place), row(inner, null)] });
		const failed = await f.last((call) => call.kind === "failed", "its failure said");
		assert.equal(failed.kind === "failed" && failed.error, error);
		assert.equal(f.held.length, 2, "the override held");
		assert.equal(f.held[0]!.network.released, 1, "the one before let go of");
		// A retry makes it: its first value is given.
		pending.state.set(LIVE);
		pending.network.set(shown(inner, below));
		await f.last(isValue(shown(inner, below)), "its value once made");
		f.attached.detach();
		assert.equal(pending.released, 1, "let go of with the object");
	});
});

describe("a failure of the list", () => {
	it("lets go of the network, is said until the list recovers, whose next value selects it anew", async () => {
		const f = await following([row(outer, place)], () => liveNetwork(shown(outer, place)));
		const first = f.held[0]!.network;
		const error = new Error("list failed");
		f.list.fail(error);
		const failed = await f.last((call) => call.kind === "failed", "the list's failure said");
		assert.equal(failed.kind === "failed" && failed.error, error);
		assert.equal(first.released, 1, "the network let go of");
		assert.equal(first.network.watched, 0, "and its watch");
		// A change of the network let go of (its last acting switch off) says nothing: the list's failure stands.
		const calls = f.calls.length;
		first.network.set({ kind: "none" });
		assert.equal(f.calls.length, calls, "no call after the failure");
		f.list.set({ rows: [row(outer, place)] });
		await f.last(isValue(shown(outer, place)), "selected anew");
		assert.equal(f.held.length, 2, "held again");
		f.attached.detach();
	});
});
