// The MCP server kind on the server (`thingServer`): its object over the store (how it is reached, under Edit) and its
// connection (`McpConnection`, shared by every holder: status and tools under Read, input schemas and `call` under
// Use, `reconnect` under Edit), and its hooks. A make and `setTransport` store the transport: an address that parses;
// a stdio one runs a program on This device, so a person must pass the machine rule there, in the place they make or
// change it, as the session they start would (`checkMachine`): Use of This device. Server code may. `signIn` adopts the
// caller's finished sign-in of the MCP server flow (`sign-in-flow.ts`) that `startSignIn` started for this server, and
// keeps it (`McpSignIns`, the store's one writer, with Secrets); `signOut` drops it. `deleted` drops the stored data
// (Secrets drops the thing's secrets); the connection ends with its last holder.

import {
	type AttemptId,
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	type PersonId,
	ThisDevice,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	CredentialSignIns,
	callerOf,
	machineAnswer,
	machineAvailable,
	OneThing,
	Things,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { McpConnection } from "./connection.ts";
import { MCP_FLOW, type McpServerId, McpServerKind, type McpTransport } from "./contract.ts";
import type { McpCredential } from "./credential.ts";
import { messages } from "./messages.ts";
import { McpSignIns } from "./sign-ins.ts";
import { McpStore } from "./store.ts";

/** Serves the MCP server kind on `host`. */
export function serveMcpServer(host: FacetHost<P4Principal>): void {
	thingServer(host, McpServerKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpStore, {});
			const signIns = self.get(McpSignIns, {});
			const connection = self.get(McpConnection, { server: thing });
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const stored = store.servers.at(thing);
			return {
				transport: () => self.derive([stored], ([value]) => value.transport),
				signedIn: () => self.derive([stored], ([value]) => value.token !== ""),
				status: () => connection.status,
				tools: () => connection.tools,
				inputSchemas: () => connection.inputSchemas,
				outputSchemas: () => connection.outputSchemas,
				instructions: () => connection.instructions,
				setTransport: async ({ transport }, ctx) => {
					await checkTransport(transport, workspace, caller, ctx);
					await signIns.setTransport({ server: thing, transport }, ctx);
					return null;
				},
				reconnect: (ctx) => connection.reconnect(ctx),
				startSignIn: async ({ method }, ctx) => {
					// The flow is started for this server here, behind Edit: a page can't name a thing to sign in for.
					const sign = await ctx.get(CredentialSignIns, { person: personOf(caller) });
					return sign.start({ flow: MCP_FLOW, method, thing }, ctx);
				},
				signIn: async ({ attempt }, ctx) => {
					await keepSignIn(thing, personOf(caller), attempt, ctx);
					return null;
				},
				signOut: async (_args, ctx) => {
					await signIns.drop({ server: thing }, ctx);
					return null;
				},
				call: (args, ctx) => connection.call(args, ctx),
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			await checkTransport(input.transport, workspace, callerOf(by), ctx);
			await (await ctx.get(McpSignIns, {})).setTransport({ server: thing, transport: input.transport }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpStore, {})).clear({ server: thing }, ctx);
		},
	});
}

/** The person `caller` is: Edit, which gives the sign-in, is people's (server code signs in nowhere). */
function personOf(caller: Caller): PersonId {
	if (caller.kind !== "person") throw invalid("args", "mcp: only a person signs in at an MCP server");
	return caller.person;
}

/**
 * Keeps `person`'s finished sign-in `attempt` as MCP server `thing`'s: adopted (once; only one `startSignIn` started for
 * this server), then kept while the server is still at the address it signed in at (`McpSignIns.keep`).
 */
async function keepSignIn(thing: McpServerId, person: PersonId, attempt: AttemptId, ctx: Ctx<P4Principal>) {
	const sign = await ctx.get(CredentialSignIns, { person });
	const adopted = await sign.adopt({ attempt, flow: MCP_FLOW, thing }, ctx);
	// The MCP server flow's answer (its flow checked by the adopt).
	const { url, state } = adopted.credential as McpCredential;
	await (await ctx.get(McpSignIns, {})).keep({ server: thing, url, state }, ctx);
}

/**
 * Refuses an HTTP `transport` whose address doesn't parse (the schema checks its shape only), and `caller` a stdio one
 * in `workspace` unless the machine rule lets them use This device there; server code always may.
 */
async function checkTransport(
	transport: McpTransport,
	workspace: WorkspaceId,
	caller: Caller,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	if (transport.kind === "http") {
		if (URL.canParse(transport.url)) return;
		throw invalid("args", "mcp: the server's address is no web address", { message: messages.message("missingUrl") });
	}
	if (caller.kind === "server") return;
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	const answer =
		device === "" ? undefined : await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx);
	if (machineAvailable(caller, answer)) return;
	throw forbidden("mcp: a stdio server runs a program on This device, which the caller may not use here", {
		message: messages.message("stdioNeedsDevice"),
	});
}
