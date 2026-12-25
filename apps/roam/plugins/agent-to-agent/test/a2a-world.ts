// The agent to agent plugin's server tests' world: the sessions plugin on a kind server (`sessionsServer`) with this
// plugin's server facet beside it, so its seeded thing is in Pi and real sessions, places, overrides, hides, roles and
// Private make the networks; and the calls as a session's agents make them (holding the thing in effect as the
// session's worker), or as a person; a session's inbox as either holds it.

import {
	type Context,
	type Ctx,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type ServerInput, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { builtInPlugin, Place, pluginFacet, within } from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer, sessionsServer, type WorkerStandIn } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { type MessagesId, MessagesKind } from "../contract.ts";
import { SessionInbox } from "../own.ts";

/** A thing of the kind as a caller holds it. */
export type Messages = Reference<(typeof MessagesKind)["contract"]>;

/** The test world (see the file's head). */
export type A2AWorld = {
	readonly s: SessionsServer;
	/** The seeded thing in Pi: the outer network. */
	readonly global: MessagesId;
	/** Makes place `name` below `parent` (Pi by default). */
	place(name: string, parent?: WorkspaceId): Promise<WorkspaceId>;
	/** Makes session `name` below `parent` (Pi by default), Private when `private`. */
	session(name: string, parent?: WorkspaceId, options?: { readonly private?: boolean }): Promise<SessionId>;
	/** Makes an agent to agent thing at `place` (Override here), its switches in `disabled` off. */
	override(place: WorkspaceId, disabled?: readonly string[]): Promise<MessagesId>;
	/** Hides `thing` at `place` (Disable here). */
	hide(place: WorkspaceId, thing: ThingId): Promise<void>;
	/** Gives session `session`'s agents `role` at `place` (or takes it with `undefined`). */
	role(place: WorkspaceId, session: SessionId, role: "admin" | "editor" | undefined): Promise<void>;
	/** Runs `fn` as session `session`'s agents holding thing `thing` there. */
	asAgents<T>(
		session: SessionId,
		thing: ThingId,
		fn: (ref: Messages, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T>;
	/** Runs `fn` as `principal` holding thing `thing` at `where`. */
	as<T>(
		principal: PiRoamPrincipal,
		where: WorkspaceId,
		thing: ThingId,
		fn: (ref: Messages, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T>;
	/** Runs `fn` as `principal` holding session `session`'s inbox (`SessionInbox`). */
	inbox<T>(
		principal: PiRoamPrincipal,
		session: SessionId,
		fn: (inbox: SessionInboxRef, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T>;
	close(): Promise<void>;
};

/** A session's inbox as a caller holds it. */
export type SessionInboxRef = Reference<typeof SessionInbox>;

/**
 * How a stand-in `SessionControl` answers a send: placed, refused (the call acted on nothing), its answer lost, or its
 * hold failing before anything is sent (`unreachable`).
 */
export type Outcome = "placed" | "refused" | "lost" | "unreachable";

/** A send a stand-in `SessionControl` took: the session it was held for and its input. */
export type ControlSend = { readonly session: SessionId; readonly input: ServerInput };

/**
 * Stand-ins for every session's `SessionControl`, as the broker holds it through the server's roots: each send
 * recorded, `during` run, then answered as `outcome` says now; an answer and a stop answered at once (nothing ran).
 */
export type Controls = {
	readonly sends: ControlSend[];
	outcome: Outcome;
	/** Runs while a send is under way, before it is answered (a removal racing it). */
	during: ((session: SessionId) => Promise<void>) | undefined;
	readonly standIn: WorkerStandIn;
};

/** Stand-ins for the sessions' `SessionControl` (see `Controls`). */
export function controls(): Controls {
	const made: Controls = {
		sends: [],
		outcome: "placed",
		during: undefined,
		standIn: (contract, session) => {
			if (contract !== SessionControl.name) return undefined;
			if (made.outcome === "unreachable") throw new Error("test: the session's worker could not be reached");
			return {
				send: async (input: ServerInput) => {
					made.sends.push({ session, input });
					await made.during?.(session);
					if (made.outcome === "refused") throw forbidden("test: the session refused the input");
					if (made.outcome === "lost") throw new Error("test: the answer was lost on its way back");
					return null;
				},
				answer: async () => ({ state: "idle", answers: [] }),
				stop: async () => ({ stopped: false }),
				release: () => {},
			};
		},
	};
	return made;
}

/** Starts the world (see the file's head), the sessions' `SessionControl` stood in by `control` when given. */
export async function a2aWorld(context: Context, control?: Controls): Promise<A2AWorld> {
	const facet = await pluginFacet(builtInPlugin("agent-to-agent"), "server", context);
	const workers = control === undefined ? undefined : control.standIn;
	const s = await sessionsServer(context, [facet], "recorded", undefined, workers);
	try {
		const one = await s.n.host.get(OneThing, { kind: MessagesKind.name }, context);
		// The seed's id, as the things layer made it for the kind.
		const global = (await until(one.thing, (id) => id !== "", within("the seeded thing", context))) as MessagesId;
		const as: A2AWorld["as"] = (principal, where, thing, fn) =>
			s.n.host.root(
				async (ctx) => {
					const ref = await ctx.get(MessagesKind.contract, { workspace: where, thing: thing as MessagesId });
					try {
						return await fn(ref, ctx);
					} finally {
						ref.release();
					}
				},
				context,
				{ principal },
			);
		return {
			s,
			global,
			place: (name, parent = s.n.pi) =>
				s.n.things.makeWorkspace({ kind: Place.name, workspace: parent, name, input: {}, by: BY }, context),
			session: (name, parent, options) =>
				s.session(name, options?.private === true ? { shared: false } : {}, parent ?? s.n.pi),
			override: async (place, disabled = []) =>
				// Made as the kind's: its id is one of the kind's.
				(await s.n.things.make(
					{ kind: MessagesKind.name, workspace: place, name: "Agent to agent tools", input: { disabled }, by: BY },
					context,
				)) as MessagesId,
			hide: async (place, thing) => {
				await s.n.things.setSwitch({ workspace: place, item: { kind: "thing", thing }, shown: false }, context);
			},
			role: async (place, session, role) => {
				const party = { kind: "agent", session } as const;
				if (role === undefined) await s.n.things.unsetRole({ workspace: place, party }, context);
				else await s.n.things.setRole({ workspace: place, party, role, source: BY, by: BY }, context);
			},
			asAgents: (session, thing, fn) => as({ kind: "worker", session }, session, thing, fn),
			as,
			inbox: (principal, session, fn) =>
				s.n.host.root(
					async (ctx) => {
						const inbox = await ctx.get(SessionInbox, { session });
						try {
							return await fn(inbox, ctx);
						} finally {
							inbox.release();
						}
					},
					context,
					{ principal },
				),
			close: () => s.close(),
		};
	} catch (error) {
		await s.close();
		throw error;
	}
}
