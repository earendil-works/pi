// The agent network in effect at a workspace on the server, for the note atop its Share (`network-note.tsx`) in one
// hold beside Share's others. `NetworkInEffect { workspace }`, for whoever is present there, follows the caller's own
// things list of the kind there (what they are let in on, nearest last) to its row in effect (the nearest not hidden
// there), and that row's thing and the place it lives at to `AgentNetwork { thing, place }`: one per network for every
// caller, whether messaging, reading answers or stopping is on (the thing's switches) and the place named. That one is
// read as the server: a row in the caller's list is theirs to read (every tick of the kind gives Read), and its place is
// above the workspace they are present at, on their way there, so theirs to name. Another row coming into effect, or a
// move of the thing or of its place, holds the new network and lets go of the old; the object's end lets go of all.

import {
	type Admission,
	type Admit,
	allow,
	type Context,
	deny,
	type FacetHost,
	type FollowAttachment,
	type FollowObserver,
	idOf,
	type JsonValue,
	type P4Principal,
	type Reference,
	type ThingListRow,
	ThingsList,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, givesTo, ServerRuntime } from "@earendil-works/p4/v1/server";
import { type MessagesId, MessagesKind } from "./contract.ts";
import { AgentNetwork } from "./own.server.ts";
import { NetworkInEffect, type NetworkShown } from "./own.ts";
import { Switches } from "./switches.ts";

/** Serves `AgentNetwork` and `NetworkInEffect` on `host` (see the file's head). */
export function serveNetwork(host: FacetHost<P4Principal>): void {
	host.serve(AgentNetwork, ({ thing, place }, self) => {
		const off = Switches.at(self, thing).value;
		// The server is present everywhere: the place's info names it.
		const info = self.get(Workspace, { workspace: place }).info;
		return {
			network: self.derive([off, info], ([disabled, { workspace, kind, name }]) =>
				ACTING.every((tool) => disabled.includes(tool))
					? NONE
					: { kind: "network" as const, thing, place: { workspace, kind, name } },
			),
		};
	});
	host.serve(
		NetworkInEffect,
		({ workspace }, _principal, _admitted, self) => {
			// Held as the caller (the object's references act as its principal): their list, their rows.
			const listed = self.get(ThingsList, { workspace, kind: MessagesKind.name, from: "" });
			const runtime = self.registry(ServerRuntime);
			// The server's host, read at the hold: a network is the server's to read (see the file's head).
			const hold: HoldNetwork = (params, context) => runtime.value.host.hold(AgentNetwork, params, context);
			return {
				network: self.follow<NetworkShown>((observer, context) =>
					attachNetwork(listed, workspace, hold, observer, context),
				),
			};
		},
		{ admit: admitPresent },
	);
}

/** The tools whose being on lets people act on the network's other sessions. */
const ACTING = ["send", "answer", "stop"] as const;

const NONE: NetworkShown = { kind: "none" };

/** Holds the network of `params` until released. */
type HoldNetwork = (
	params: { readonly thing: MessagesId; readonly place: WorkspaceId },
	context: Context,
) => Reference<typeof AgentNetwork>;

/**
 * Attaches `observer` to the network in effect at `workspace` for the caller whose things list `listed` is (see the
 * file's head): resolves with its first value, then gives each change, and a failure of the list or of a network as a
 * failed call; its detach lets go of the list and the network held.
 */
async function attachNetwork(
	listed: Reference<typeof ThingsList>,
	workspace: WorkspaceId,
	hold: HoldNetwork,
	observer: FollowObserver<unknown>,
	context: Context,
): Promise<FollowAttachment<NetworkShown>> {
	const scope = withCancel(context);
	const follower = new NetworkFollower(workspace, hold, observer, scope.context);
	let list: Awaited<ReturnType<typeof listed.list.watch>> | undefined;
	const detach = () => {
		follower.stop();
		scope.cancel();
		void list?.stop();
	};
	try {
		list = await listed.list.watch(scope.context);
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
 * What a follower shows: nothing yet, no network (none in effect), or the network held for the row in effect: its
 * thing and place, its reference, the context its watch runs in and the last value it gave.
 */
type Following =
	| { readonly kind: "nothing" }
	| { readonly kind: "none" }
	| {
			readonly kind: "held";
			readonly thing: MessagesId;
			readonly place: WorkspaceId;
			readonly ref: Reference<typeof AgentNetwork>;
			readonly cancel: () => void;
			readonly context: Context;
			last: NetworkShown | undefined;
	  };

type Held = Extract<Following, { readonly kind: "held" }>;

const NOTHING: Following = { kind: "nothing" };

const NO_NETWORK: Following = { kind: "none" };

/**
 * Follows the row in effect of a things list to its network: holds the network of its thing and place, keeps it while
 * they stay, and lets go of it for another one or none; gives `observer` each value of the one held now.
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
	/** Whether the list's last call was a failure: its next value gives the network's value again. */
	#listFailing = false;
	#stopped = false;

	constructor(workspace: WorkspaceId, hold: HoldNetwork, observer: FollowObserver<unknown>, context: Context) {
		this.#workspace = workspace;
		this.#hold = hold;
		this.#observer = observer;
		this.#context = context;
		this.#settleFirst = Promise.withResolvers<NetworkShown>();
		this.first = this.#settleFirst.promise;
	}

	/** Follows the row in effect among `rows` (the list's, nearest last): its network, or none. */
	follow(rows: readonly ThingListRow[]): void {
		if (this.#stopped) return;
		const recovered = this.#listFailing;
		this.#listFailing = false;
		const row = rows.findLast((each) => !each.hidden);
		const thing = row === undefined ? undefined : idOf(MessagesKind, row);
		const place = row?.from ?? this.#workspace;
		const now = this.#following;
		if (
			thing === undefined ? now.kind === "none" : now.kind === "held" && now.thing === thing && now.place === place
		) {
			// The same as before the list's failure: its value again, which the failure replaced.
			const last = now.kind === "held" ? now.last : NONE;
			if (recovered && last !== undefined) this.#give(last);
			return;
		}
		this.#letGo();
		if (thing === undefined) {
			this.#following = NO_NETWORK;
			this.#give(NONE);
			return;
		}
		const { context, cancel } = withCancel(this.#context);
		const held: Held = {
			kind: "held",
			thing,
			place,
			ref: this.#hold({ thing, place }, context),
			cancel,
			context,
			last: undefined,
		};
		this.#following = held;
		void this.#watch(held);
	}

	/** Gives the list's failure as a failed call (before any value, it fails the attachment). */
	listFailed(error: unknown): void {
		this.#listFailing = true;
		this.#fail(error);
	}

	/** Lets go of the network held, and holds none any more. */
	stop(): void {
		this.#stopped = true;
		this.#letGo();
	}

	/** Watches `held`'s network while it is the one held, giving each of its values. */
	async #watch(held: Held): Promise<void> {
		try {
			// Waits through its failures for a first value; let go of meanwhile, its context is cancelled.
			const watch = await held.ref.network.watch(held.context);
			if (this.#following !== held) {
				await watch.stop();
				return;
			}
			held.last = watch.value;
			this.#give(watch.value);
			watch.start(async (call) => {
				if (this.#following !== held) return;
				if (call.kind === "failed") return this.#fail(call.error);
				held.last = call.value;
				this.#give(call.value);
			});
		} catch (error) {
			// A watch let go of ends with its context: the network followed now (or none) gives the values.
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

	/** Lets go of the network held: its watch ends with its context, its reference released. */
	#letGo(): void {
		const now = this.#following;
		this.#following = NOTHING;
		if (now.kind !== "held") return;
		now.cancel();
		now.ref.release();
	}
}

const PRESENT = allow({});
const NOT_PRESENT: Admission<never> = deny("agent-to-agent: not present there");

/** `NetworkInEffect`'s admission: the caller present at the workspace (their answer there), live. */
const admitPresent: Admit<typeof NetworkInEffect, P4Principal> = ({ workspace }, principal, self) =>
	self.derive([givesTo(self, workspace, callerOfPrincipal(principal))], ([answers]) =>
		// `workspace` is the caller's text (an inherited property of the answers object is no row).
		Object.hasOwn(answers, workspace) ? PRESENT : NOT_PRESENT,
	);
