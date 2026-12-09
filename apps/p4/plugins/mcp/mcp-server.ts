// The MCP server kind on the server (`thingServer`): its object over the store (how it is reached, under Edit) and its
// connection (`McpConnection`, shared by every holder: status and tools under Read, `call` under Use, `reconnect` under
// Edit), and its hooks. A make and `setTransport` store the transport; a stdio one runs a program on This device, so
// a person (or an agent) must pass the machine rule there, in the place they make or change it, as the session they
// start would (`checkMachine`): Use of This device. Server code may. `deleted` drops the stored transport; the
// connection ends with its last holder.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	type P4Principal,
	ThisDevice,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerOf, machineAnswer, machineAvailable, OneThing, Things, thingServer } from "@earendil-works/p4/v1/server";
import { McpConnection } from "./connection.ts";
import { McpServer, type McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { McpStore } from "./store.ts";

/** Serves the MCP server kind on `host`. */
export function serveMcpServer(host: FacetHost<P4Principal>): void {
	thingServer(host, McpServer, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpStore, {});
			const connection = self.get(McpConnection, { server: thing });
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const stored = store.servers.at(thing);
			return {
				transport: () => self.derive([stored], ([value]) => value.transport),
				status: () => connection.status,
				tools: () => connection.tools,
				setTransport: async ({ transport }, ctx) => {
					await checkProgram(transport, workspace, caller, ctx);
					await store.setTransport({ server: thing, transport }, ctx);
					return null;
				},
				reconnect: (ctx) => connection.reconnect(ctx),
				call: (args, ctx) => connection.call(args, ctx),
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			await checkProgram(input.transport, workspace, callerOf(by), ctx);
			await (await ctx.get(McpStore, {})).setTransport({ server: thing, transport: input.transport }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpStore, {})).clear({ server: thing }, ctx);
		},
	});
}

/**
 * Refuses `caller` a stdio `transport` in `workspace` unless the machine rule lets them use This device there (a
 * person's Use, an agent's Work); server code always may, and an HTTP server runs nothing.
 */
async function checkProgram(
	transport: McpTransport,
	workspace: WorkspaceId,
	caller: Caller,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	if (transport.kind !== "stdio" || caller.kind === "server") return;
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	const answer =
		device === "" ? undefined : await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx);
	if (machineAvailable(caller, answer)) return;
	throw forbidden("mcp: a stdio server runs a program on This device, which the caller may not use here", {
		message: messages.message("stdioNeedsDevice"),
	});
}
