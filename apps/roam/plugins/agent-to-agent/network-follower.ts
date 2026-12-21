// How `NetworkInEffect` follows the agent network in effect (`network-object.ts`): its caller's things list of the kind
// at the workspace to the thing in effect there and the place it lives at (`inEffectIn`, the rule the broker reads by),
// and that pair to its `AgentNetwork`, held until another pair or none is in effect (a thing made or removed nearer, a
// hide, a move of the thing or of its place), then let go of. A failure is said until what failed recovers: one of the
// list lets go of the network held, and its next value selects anew; one of the network held (its object can't be
// made, or its member fails) is said until that network gives a value again or another one is in effect.

import {
	type Context,
	type FollowAttachment,
	type FollowObserver,
	type JsonValue,
	type Reference,
	type ThingListRow,
	type ThingsList,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { type InEffect, inEffectIn } from "./facts.ts";
import type { AgentNetwork } from "./network-object.ts";
import type { NetworkShown } from "./own.ts";

/** What the follower reads of a network it holds: its reference's state and its value, and its release. */
export type HeldNetwork = Pick<Reference<typeof AgentNetwork>, "state" | "network" | "release">;

/** Holds the network of a thing in effect and its place until released. */
export type HoldNetwork = (params: InEffect, context: Context) => HeldNetwork;

/** A things list of the kind as a caller's `ThingsList` gives it (its `list` member). */
export type ThingsListed = Reference<typeof ThingsList>["list"];

/**
 * Attaches `observer` to the network in effect at `workspace` by `listed`, its caller's things list of the kind there
 * (see the file's head): resolves with its first value (a failure before it fails the attachment), then gives each
 * change and failure; its detach lets go of the list and the network held.
 */
export async function attachNetwork(
	listed: ThingsListed,
	workspace: WorkspaceId,
	hold: HoldNetwork,
	observer: FollowObserver<unknown>,
	context: Context,
): Promise<FollowAttachment<NetworkShown>> {
	const scope = withCancel(context);
	const follower = new NetworkFollower(workspace, hold, observer, scope.context);
	let list: Awaited<ReturnType<ThingsListed["watch"]>> | undefined;
	const detach = () => {
		follower.stop();
		scope.cancel();
		void list?.stop();
	};
	try {
		list = await listed.watch(scope.context);
		follower.follow(list.value.rows);
		list.start(async (call) => {
			if (call.kind === "value") follower.follow(call.value.rows);
			else follower.listFailed(call.error);
		});
		return { value: await follower.first, detach };
	} catch (error) {
		detach();
		throw error;
	}
}

/**
 * What a follower follows: nothing (not yet, or since the list failed), no network (none in effect), or the network
 * held for the thing in effect and its place: its reference and the context its reads run in.
 */
type Following =
	| { readonly kind: "nothing" }
	| { readonly kind: "none" }
	| (InEffect & {
			readonly kind: "held";
			readonly ref: HeldNetwork;
			readonly cancel: () => void;
			readonly context: Context;
	  });

type Held = Extract<Following, { readonly kind: "held" }>;

const NOTHING: Following = { kind: "nothing" };

const NO_NETWORK: Following = { kind: "none" };

const NONE: NetworkShown = { kind: "none" };

/**
 * Follows the thing in effect of a things list to its network (see the file's head), giving `observer` the values and
 * failures of what it follows now.
 */
class NetworkFollower {
	/** The first value given (or failure): what the attachment starts at. */
	readonly first: Promise<NetworkShown>;
	readonly #workspace: WorkspaceId;
	readonly #hold: HoldNetwork;
	readonly #observer: FollowObserver<unknown>;
	readonly #context: Context;
	readonly #settleFirst: PromiseWithResolvers<NetworkShown>;
	#following: Following = NOTHING;
	#stopped = false;

	constructor(workspace: WorkspaceId, hold: HoldNetwork, observer: FollowObserver<unknown>, context: Context) {
		this.#workspace = workspace;
		this.#hold = hold;
		this.#observer = observer;
		this.#context = context;
		this.#settleFirst = Promise.withResolvers<NetworkShown>();
		this.first = this.#settleFirst.promise;
	}

	/** Follows the thing in effect among `rows` (the list's, nearest last): its network, or none. */
	follow(rows: readonly ThingListRow[]): void {
		if (this.#stopped) return;
		const now = inEffectIn(rows, this.#workspace);
		const was = this.#following;
		if (
			now === undefined
				? was.kind === "none"
				: was.kind === "held" && was.thing === now.thing && was.place === now.place
		)
			return;
		this.#letGo();
		if (now === undefined) {
			this.#following = NO_NETWORK;
			this.#give(NONE);
			return;
		}
		const { context, cancel } = withCancel(this.#context);
		const held: Held = { kind: "held", ...now, ref: this.#hold(now, context), cancel, context };
		this.#following = held;
		void this.#watch(held);
	}

	/** Says the list's failure, letting go of the network held: the list's next value selects anew. */
	listFailed(error: unknown): void {
		this.#letGo();
		this.#fail(error);
	}

	/** Lets go of the network held, and follows nothing any more. */
	stop(): void {
		this.#stopped = true;
		this.#letGo();
	}

	/** Watches `held`'s network while it is the one held, giving each of its values and failures. */
	async #watch(held: Held): Promise<void> {
		// A member is waited for through failures until its first value: a network whose object can't be made is said
		// by its reference's state meanwhile, and the member's first value (on a retry) is given after.
		const opening = withCancel(held.context);
		void until(held.ref.state, (state) => state.kind === "failed", opening.context).then(
			(state) => {
				const current = this.#following === held && opening.context.abortSignal?.aborted !== true;
				if (current && state.kind === "failed") this.#fail(state.cause.error);
			},
			// The hold was let go of, or its first value came.
			() => {},
		);
		try {
			const watch = await held.ref.network.watch(held.context).finally(opening.cancel);
			if (this.#following !== held) {
				await watch.stop();
				return;
			}
			this.#give(watch.value);
			watch.start(async (call) => {
				if (this.#following !== held) return;
				if (call.kind === "failed") this.#fail(call.error);
				else this.#give(call.value);
			});
		} catch (error) {
			// A watch let go of ends with its context: what is followed now gives the values.
			if (this.#following === held) this.#fail(error);
		}
	}

	/** Gives `value` (the first one also starts the attachment). */
	#give(value: NetworkShown): void {
		this.#settleFirst.resolve(value);
		// A network is JSON (its schema's).
		const json = value as unknown as JsonValue;
		this.#observer.advance({ kind: "value", value: json, ops: [["r", json]], retired: false }, this.#context);
	}

	/** Gives `error` as a failed call (the first failure, before any value, fails the attachment). */
	#fail(error: unknown): void {
		this.#settleFirst.reject(error);
		this.#observer.advance({ kind: "failed", error }, this.#context);
	}

	/** Lets go of the network held: its reads end with its context, its reference released. */
	#letGo(): void {
		const was = this.#following;
		this.#following = NOTHING;
		if (was.kind !== "held") return;
		was.cancel();
		was.ref.release();
	}
}
