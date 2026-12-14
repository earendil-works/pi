// Port forwards on the server (`PortsKind`, `thingServer`): each method reaches its machine's carrier as the caller
// where the thing is held (`machine-carrier.ts`). Manage's (people) are an owner's only (`owner.ts`) and record the
// person as the opener; Use's (the agents) record the session and the conversation the worker names. The agents close
// by port: the forward of that port, none answered `null`. The kind keeps no data: the forwards are their carriers'.

import {
	type Caller,
	type Context,
	type FacetHost,
	forbidden,
	type P4Principal,
	type SessionId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { Things, thingServer } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "./contract.server.ts";
import { PortsKind } from "./contract.ts";
import { carrierFor } from "./machine-carrier.ts";
import { ownerOf } from "./owner.ts";

/** Serves `PortsKind` on `host`. */
export function servePortsKind(host: FacetHost<P4Principal>): void {
	thingServer(host, PortsKind, {
		implement: ({ workspace, caller, self }) => {
			const things = self.get(Things, {});
			const carriers = self.registry(ForwardCarriers);
			const on = (machine: MachineId, context: Context) =>
				carrierFor(things, carriers.value, workspace, machine, caller, context);
			return {
				open: async ({ machine, port, ...change }, ctx) => {
					const person = await ownerOf(caller, ctx);
					return (await on(machine, ctx)).open(
						machine,
						{ port, ...change, opened: { kind: "person", person } },
						ctx,
					);
				},
				setPublic: async ({ machine, ...request }, ctx) => {
					await ownerOf(caller, ctx);
					return (await on(machine, ctx)).setPublic(machine, request, ctx);
				},
				close: async ({ machine, forward }, ctx) => {
					await ownerOf(caller, ctx);
					await (await on(machine, ctx)).close(machine, forward, ctx);
					return null;
				},
				forwardsOn: async ({ machine }, ctx) => (await on(machine, ctx)).read(machine, ctx),
				forwardPort: async ({ machine, conversation, port, ...change }, ctx) => {
					const opened = { kind: "agent", session: sessionOf(caller), conversation } as const;
					return (await on(machine, ctx)).open(machine, { port, ...change, opened }, ctx);
				},
				closePort: async ({ machine, port }, ctx) => {
					const carrier = await on(machine, ctx);
					const found = (await carrier.read(machine, ctx)).forwards.find((forward) => forward.port === port);
					if (found === undefined) return null;
					await carrier.close(machine, found.forward, ctx);
					return found;
				},
			};
		},
	});
}

/** The session whose agents `caller` is: Use is the agents' alone, so any other caller is refused. */
function sessionOf(caller: Caller): SessionId {
	if (caller.kind === "agent") return caller.session;
	throw forbidden("ports: only a session's agents forward ports with the tools");
}
