// The MCP server kind on the server (`thingServer`): its object over the store (how it is reached, under Edit) and its
// connection (`McpConnection`, shared by every holder: status and tools under Read, input schemas and `call` under
// Use, `reconnect` under Edit), and its hooks. A make and `setTransport` store the transport: an address that parses;
// a stdio one runs a program on This device, so a person must pass the machine rule there, in the place they make or
// change it, as the session they start would (`checkMachine`): Use of This device. Server code may. `signIn` adopts the
// caller's finished sign-in of the MCP server flow (`sign-in-flow.ts`) at the server's address, puts its credential
// into Secrets and selects it in the store. `deleted` drops the stored data (Secrets drops the thing's secrets); the
// connection ends with its last holder.

import {
	type AttemptId,
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	ThisDevice,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	CredentialSignIns,
	callerOf,
	machineAnswer,
	machineAvailable,
	OneThing,
	Secrets,
	Things,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { McpConnection } from "./connection.ts";
import { MCP_FLOW, type McpServerId, McpServerKind, type McpTransport } from "./contract.ts";
import { encodeCredential, type McpCredential } from "./credential.ts";
import { messages } from "./messages.ts";
import { McpStore } from "./store.ts";

/** Serves the MCP server kind on `host`. */
export function serveMcpServer(host: FacetHost<P4Principal>): void {
	thingServer(host, McpServerKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpStore, {});
			const connection = self.get(McpConnection, { server: thing });
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const stored = store.servers.at(thing);
			return {
				transport: () => self.derive([stored], ([value]) => value.transport),
				status: () => connection.status,
				tools: () => connection.tools,
				inputSchemas: () => connection.inputSchemas,
				setTransport: async ({ transport }, ctx) => {
					await checkTransport(transport, workspace, caller, ctx);
					await store.setTransport({ server: thing, transport }, ctx);
					return null;
				},
				reconnect: (ctx) => connection.reconnect(ctx),
				signIn: async ({ attempt }, ctx) => {
					await keepSignIn(thing, caller, attempt, ctx);
					return null;
				},
				call: (args, ctx) => connection.call(args, ctx),
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			await checkTransport(input.transport, workspace, callerOf(by), ctx);
			await (await ctx.get(McpStore, {})).setTransport({ server: thing, transport: input.transport }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpStore, {})).clear({ server: thing }, ctx);
		},
	});
}

/**
 * Keeps `caller`'s finished sign-in `attempt` as MCP server `thing`'s: adopted (once, the person's own), its credential
 * put into Secrets and selected in the store while the server is still at the address it signed in at (else the secret
 * goes again and the sign-in is refused).
 */
async function keepSignIn(
	thing: McpServerId,
	caller: Caller,
	attempt: AttemptId,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	if (caller.kind !== "person") throw invalid("args", "mcp: only a person signs in at an MCP server");
	const adopted = await (await ctx.get(CredentialSignIns, { person: caller.person })).adopt({ attempt }, ctx);
	if (adopted.flow !== MCP_FLOW) {
		throw invalid("args", "mcp: that sign-in is not an MCP server's", { message: messages.message("notThisSignIn") });
	}
	// The MCP server flow's answer (its flow checked): `McpCredential`.
	const credential = adopted.credential as McpCredential;
	const secrets = await ctx.get(Secrets, {});
	const value = encodeCredential(credential.state);
	let secret: string;
	try {
		secret = await secrets.put({ thing, value }, ctx);
	} finally {
		value.fill(0);
	}
	const store = await ctx.get(McpStore, {});
	if (await store.setSecret({ server: thing, secret, url: credential.url }, ctx)) return;
	await secrets.remove({ thing, token: secret }, ctx);
	throw invalid("args", "mcp: the server's address changed during the sign-in", {
		message: messages.message("addressChanged"),
	});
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
