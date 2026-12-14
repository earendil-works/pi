// The sessions plugin's line in a move's dialog (target §8, "Moving a workspace"; `moveOption`): a session moved to
// another place works in that place's folder, the location its nearest session defaults there name, when it (its
// default, or its main conversation) works elsewhere now. Offered only where the mover may make that choice: Configure
// on the session's agent thing, and the machine usable there to the mover and to the agents (the machine rule, as
// `Machines` answers it at the destination); on at first. Its step after the move moves the session's default (new
// top-level conversations) and its main conversation (with the subagents that follow it), each checked by the agent
// thing as any move. Data only: the page registry's option, read without rendering (`useMoveDrop` asks it before it
// decides).

import {
	type Context,
	type Contract,
	forbidden,
	type Host,
	type KindName,
	type P4Principal,
	type ParamsOf,
	type Reference,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { Machines } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import type { MoveOfferArgs, MoveOption } from "@earendil-works/p4/v1/web";
import { AgentKind, SessionDefaultsKind, SessionWorkspace } from "./contract.ts";
import { messages } from "./messages.ts";

/** The folder option for moves of sessions (see the file's head). */
export const followFolder: MoveOption = {
	kinds: [SessionWorkspace.name],
	offer: async ({ workspace, to, host }: MoveOfferArgs, context: Context) => {
		// Independent lookups, side by side: one round trip, not two in a row.
		const [defaults, agent] = await Promise.all([
			nearest(host, to, SessionDefaultsKind.name, context),
			nearest(host, workspace, AgentKind.name, context),
		]);
		if (defaults === undefined || agent === undefined) return undefined;
		const location = await held(
			host,
			SessionDefaultsKind.contract,
			{ workspace: to, thing: defaults },
			// Read with Read: without it, nothing to offer.
			(ref) => withTicks(ref, "read")?.defaults.value.location ?? null,
			context,
		);
		if (location === null) return undefined;
		// Where the session's default and its main conversation work now (the main one's own location, else the default:
		// a cleared one follows it), both what the step moves; nothing without Configure on them.
		const now = await held(
			host,
			AgentKind.contract,
			{ workspace, thing: agent },
			async (ref) => {
				if (withTicks(ref, "configure") === undefined) return undefined;
				const own = ref.location.value;
				// A's own choices are sent only while followed: one look, then let go.
				const listed = await ref.settings.watch(context);
				// A's answer of its main conversation (it has one once its row is read).
				const key = await until(ref.main, (value) => value !== null, context);
				const main = listed.value.rows.find(({ conversation }) => conversation === key);
				await listed.stop();
				return [own, main?.location ?? own];
			},
			context,
		);
		if (now === undefined || now.every((at) => at !== null && sameLocation(at, location))) return undefined;
		const machine = await held(
			host,
			Machines,
			{ workspace: to },
			async (ref) => {
				// A list: followed for one look, then let go.
				const watch = await ref.machines.watch(context);
				await watch.stop();
				return watch.value.rows.find(({ machine }) => machine === location.machine);
			},
			context,
		);
		if (machine === undefined || !machine.usable || !machine.agentsWork) return undefined;
		return {
			label: messages.message("followFolder", machine.name, location.folder),
			byDefault: true,
			run: (ctx: Context) =>
				held(
					host,
					AgentKind.contract,
					{ workspace, thing: agent },
					async (ref) => {
						const configured = withTicks(ref, "configure");
						if (configured === undefined) {
							throw forbidden("sessions: no Configure on the moved session's agents", {
								message: messages.message("mayNotConfigure"),
							});
						}
						// A's answer of its main conversation (it has one once its row is read).
						const main = (await until(configured.main, (key) => key !== null, ctx))!;
						// The main conversation's move moves the session's default too (the store's rule).
						await configured.moveLocation({ conversation: main, location }, ctx);
					},
					ctx,
				),
		};
	},
};

/**
 * The nearest thing of kind `kind` at `workspace` the mover sees, when they are let in on it: the last row of their
 * `ThingsList` not hidden there (nearest last, as a new session's `making` takes its defaults).
 */
function nearest(
	host: Host<P4Principal>,
	workspace: WorkspaceId,
	kind: KindName,
	context: Context,
): Promise<ThingId | undefined> {
	return held(
		host,
		ThingsList,
		{ workspace, kind, from: "" },
		async (ref) => {
			// The list is sent only while followed: one look, then let go.
			const listed = await ref.list.watch(context);
			const row = listed.value.rows.findLast((found) => !found.hidden);
			await listed.stop();
			return row?.letIn === true ? row.thing : undefined;
		},
		context,
	);
}

/** What `read` makes of `Type` with `params`, held for the call. */
async function held<C extends Contract, T>(
	host: Host<P4Principal>,
	Type: C,
	params: ParamsOf<C>,
	read: (ref: Reference<C>) => T | Promise<T>,
	context: Context,
): Promise<T> {
	const ref = await host.get(Type, params, context);
	try {
		return await read(ref);
	} finally {
		ref.release();
	}
}

/** Whether two locations are the same folder on the same machine. */
function sameLocation(a: Location, b: Location): boolean {
	return a.machine === b.machine && a.folder === b.folder;
}
