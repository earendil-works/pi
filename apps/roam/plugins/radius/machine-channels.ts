// The server's channels to Radius machines (`RadiusChannels`): the one place every channel opens, the server's own and
// each worker's, all through the relay. Each opens with the owner's Radius access as it is at that moment, and only
// while its holder may still use the machine: an agent's Work is followed live, and the moment it goes its channels
// close, those still opening included, and its next ones are refused. A sign-out, or a sign-in to another account,
// closes every channel opened before.

import {
	bool,
	type Context,
	type Ctx,
	type FacetHost,
	lit,
	method,
	obj,
	type PiRoamPrincipal,
	type Reference,
	SessionId,
	union,
	until,
	untilAborted,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { givesTo, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { openChannel } from "./channel.ts";
import { RadiusAccess } from "./contract.server.ts";
import { RadiusMachineId } from "./contract.ts";
import { messages } from "./messages.ts";
import { RadiusTarget } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, radiusError } from "./problems.ts";
import { type OpenChannel, Relay, type Ticketed } from "./relay.ts";
import { RadiusStore } from "./store.ts";
import { works } from "./works.ts";

/** Who holds a machine's target: the server itself (its connector), or a session's agent working in a workspace. */
const Holder = union([
	obj({ kind: lit("server") }),
	obj({ kind: lit("agent"), workspace: WorkspaceId, session: SessionId }),
]);

/** The server's channels: a holder's target, and forgetting a machine. */
export const RadiusChannels = radiusPlugin.local("channels", {
	version: 1,
	params: {},
	members: {
		/** Machine `machine`'s target for `holder`. */
		target: method(obj({ machine: RadiusMachineId, holder: Holder }), RadiusTarget),
		/** Forgets machine `machine` (it is gone): its tickets revoked, its channels closed. */
		forget: method(obj({ machine: RadiusMachineId })),
	},
});

/** Whether session `session`'s agents may work on `machine` in `workspace` now, live. */
const RadiusHolder = radiusPlugin.local("holder", {
	version: 1,
	params: { workspace: WorkspaceId, machine: RadiusMachineId, session: SessionId },
	members: { works: bool() },
});

/** A ticket's holder: what the relay keeps for it, and an agent's live Work. */
type Ticket = Ticketed & {
	readonly server: string;
	readonly work: Reference<typeof RadiusHolder> | undefined;
};

/** What a failure to open a channel that is no problem of the plugin's says. */
const CONNECT_FAILED = messages.message("connectFailed");

/** Serves `RadiusChannels` and `RadiusHolder` on `host`. */
export function serveChannels(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RadiusHolder, ({ workspace, machine, session }, self) => {
		const caller = { kind: "agent", session } as const;
		const answers = givesTo(self, workspace, caller);
		return {
			works: self.derive([answers, self.registry(MachineRules)], ([now, rules]) =>
				works(now, machine, caller, rules),
			),
		};
	});
	host.serve(RadiusChannels, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const access = self.registry(RadiusAccess);
		const store = self.get(RadiusStore, {});
		// The object's own context while it is live: what channels open and agents' Work is followed under.
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();
		const tickets = new Map<string, Ticket>();
		// Each agent ticket's follow of its Work, ended when the ticket goes.
		const stops = new Map<string, AbortController>();
		const open: OpenChannel<Ticket> = async (ticket, token, events, signal) => {
			if (ticket.work !== undefined && !ticket.work.works.value) throw radiusError(messages.message("notAgent"), "");
			const ctx = await live.promise;
			try {
				const transport = await openChannel(
					access.value,
					ticket.server,
					token,
					events,
					withAbortSignal(signal, ctx),
				);
				await store.report({ thing: ticket.machine, problem: null }, ctx);
				return transport;
			} catch (error) {
				// An opening its holder left says nothing about the machine.
				if (!signal.aborted)
					await store.report({ thing: ticket.machine, problem: problemOf(error, CONNECT_FAILED) }, ctx);
				throw error;
			}
		};
		const relay = self.open(
			() => Relay.start(runtime.value.dataDir, open),
			(opened) => opened.end(),
		);
		/** Follows agent ticket `ticket`'s Work: its channels close each time it goes. */
		const follow = async (ticket: Ticket, work: Reference<typeof RadiusHolder>, context: Context) => {
			try {
				for (;;) {
					await until(work.works, (now) => !now, context);
					relay.value.close(ticket.key);
					await until(work.works, (now) => now, context);
				}
			} catch {
				// The ticket was revoked, or the object ended.
			}
		};
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			// A sign-out, or a sign-in to another account, ends the channels opened with the access before.
			let before = access.value;
			try {
				for (;;) {
					before = await until(access, (now) => now !== before, ctx);
					relay.value.closeAll();
				}
			} catch {
				// The object ended.
			}
			await untilAborted(ctx);
		});
		return {
			target: async ({ machine, holder }, ctx) => {
				const found = await store.machines.get(machine, ctx);
				if (found === undefined) throw new Error(`radius: no Radius machine ${machine}`);
				const key =
					holder.kind === "server" ? `${machine} server` : `${machine} ${holder.workspace} ${holder.session}`;
				let ticket = tickets.get(key);
				if (ticket === undefined) {
					const own = await live.promise;
					// Held for the ticket's life, under the object's own context (released when it is revoked).
					const work =
						holder.kind === "server"
							? undefined
							: await own.get(RadiusHolder, { workspace: holder.workspace, machine, session: holder.session });
					ticket = { key, machine, server: found.server, work };
					tickets.set(key, ticket);
					if (work !== undefined) {
						const stop = new AbortController();
						stops.set(key, stop);
						void follow(ticket, work, withAbortSignal(stop.signal, own));
					}
				}
				return relay.value.issue(ticket);
			},
			forget: async ({ machine }) => {
				relay.value.revokeMachine(machine);
				for (const [key, ticket] of [...tickets]) {
					if (ticket.machine !== machine) continue;
					tickets.delete(key);
					stops.get(key)?.abort();
					stops.delete(key);
					ticket.work?.release();
				}
				return null;
			},
		};
	});
}
