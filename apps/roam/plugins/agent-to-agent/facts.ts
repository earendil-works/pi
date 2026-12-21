// What the agent to agent rules read of the World, as the server (`rules.ts` decides from it): a session's thing in
// effect (the nearest agent to agent thing at it not hidden there, from the server's `ThingsList`, which lists every
// thing coming down to it, nearest last), and another session as a target (live, its thing in effect, its inbox, and
// whether the calling session's agents are Admin there: the Workspace's Share, Admin's alone, in their answer there,
// which counts their role rows and elevations as the things layer reads them). Every hold is released when its read is
// done: a `list` page reads up to a page of sessions in one call.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	forbidden,
	idOf,
	isChordError,
	type NativeWatchable,
	type PiRoamPrincipal,
	type Reference,
	type RefState,
	type SessionId,
	type ThingListRow,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type MessagesId, MessagesKind } from "./contract.ts";
import { inboxNow } from "./inbox.ts";
import type { Target } from "./rules.ts";

/** A session's thing in effect: its id and the place it lives at (the network's place). */
export type InEffect = { readonly thing: MessagesId; readonly place: WorkspaceId };

/** Session `session`'s agent to agent thing in effect, read in `root` (the server's); `undefined`: none. */
export async function inEffectAt(session: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<InEffect | undefined> {
	const things = await root.get(ThingsList, { workspace: session, kind: MessagesKind.name, from: "" });
	try {
		const rows = await whileLive(
			things,
			async (ctx) => {
				// The list is sent only while followed: one look, then let go.
				const listed = await things.list.watch(ctx);
				await listed.stop();
				return listed.value.rows;
			},
			root,
		);
		return inEffectIn(rows, session);
	} finally {
		things.release();
	}
}

/**
 * The thing in effect among `rows`, a things list of the kind at `workspace` (nearest last): the nearest not hidden
 * there, and the place it lives at; `undefined`: none.
 */
export function inEffectIn(rows: readonly ThingListRow[], workspace: WorkspaceId): InEffect | undefined {
	const nearest = rows.findLast((row) => !row.hidden);
	const thing = nearest === undefined ? undefined : idOf(MessagesKind, nearest);
	return thing === undefined ? undefined : { thing, place: nearest!.from ?? workspace };
}

/**
 * `read` of reference `ref`, run while it is live: refused `forbidden` once it is no longer (denied: its workspace
 * archived or removed after the hold answered), before or while `read` runs, whose watch would otherwise wait through
 * the failure for a first value that never comes. Its own failures are thrown as they come. Not `abortWhenLost`: that
 * aborts a controller for a stream, and a read here takes a context (`withCancel`'s, cancelled as the state leaves).
 */
async function whileLive<T>(
	ref: { readonly state: NativeWatchable<RefState> },
	read: (ctx: Context) => Promise<T>,
	root: Ctx<PiRoamPrincipal>,
): Promise<T> {
	const scope = withCancel(root);
	const states = await ref.state.watch(root);
	const left = () => states.value.kind !== "live";
	try {
		if (left()) throw notLive();
		states.start(async (call) => {
			if (call.kind === "value" && call.value.kind !== "live") scope.cancel(notLive());
		});
		const value = await read(scope.context);
		if (left()) throw notLive();
		return value;
	} catch (error) {
		throw left() ? notLive() : error;
	} finally {
		await states.stop();
	}
}

/** The refusal of a read whose reference left `live` (see `whileLive`). */
function notLive() {
	return forbidden("agent-to-agent: what was read went away meanwhile");
}

/** A live session as `sessionNow` reads it: its name and whether it is Private. */
export type LiveSession = { readonly name: string; readonly private: boolean };

/**
 * Session `session` as the server sees it now, read in `root`; `undefined`: no live session (archived, removed, none, or
 * a workspace of another kind). An archived or removed workspace gives nobody anything, the server neither: its hold is
 * denied, which is that answer; every other failure is thrown.
 */
export async function sessionNow(session: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<LiveSession | undefined> {
	let place: Reference<typeof Workspace>;
	try {
		place = await root.get(Workspace, { workspace: session });
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
	try {
		const info = await whileLive(place, (ctx) => until(place.info, () => true, ctx), root);
		if (info.kind !== SessionWorkspace.name) return undefined;
		// The server is present everywhere: its info carries Private.
		return { name: info.name, private: info.present && info.private };
	} catch (error) {
		// Archived or removed after its hold answered.
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	} finally {
		place.release();
	}
}

/** Whether session `from`'s agents are Admin at workspace `at` now (Share, Admin's alone, in their answer there). */
export async function agentsAdminAt(from: SessionId, at: WorkspaceId, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const things = await root.get(Things, {});
	const answer = await things.answerOf(
		{ workspace: at, thing: at, callerKey: callerKeyOf({ kind: "agent", session: from }) },
		root,
	);
	return answer?.ticks.includes("share") === true;
}

/**
 * Session `target` as a target of session `from`'s agents (see `Target`), read in `root`; gone also when it went while
 * it was read.
 */
export async function targetOf(from: SessionId, target: SessionId, root: Ctx<PiRoamPrincipal>): Promise<Target> {
	try {
		const live = await sessionNow(target, root);
		if (live === undefined) return GONE;
		const [network, inbox, admin] = await Promise.all([
			inEffectAt(target, root),
			inboxNow(target, live.private, root),
			agentsAdminAt(from, target, root),
		]);
		return { kind: "live", name: live.name, network: network?.thing, inbox: inbox.inbox, admin };
	} catch (error) {
		// Archived or removed between the reads (its things list's hold denied): gone, as it is now.
		if (isChordError(error, "forbidden")) return GONE;
		throw error;
	}
}

const GONE: Target = { kind: "gone" };
