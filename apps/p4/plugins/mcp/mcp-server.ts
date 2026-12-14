// The MCP server kind on the server (`thingServer`): its object over the store (how it is reached, under Edit) and its
// connection (`McpConnection`, shared by every holder: status and tools under Read, input schemas and `call` under
// Use, `reconnect` under Edit), and its hooks. A make and `setTransport` store the transport: an address that parses;
// a stdio one runs a program on This device, so a person must pass the machine rule there, in the place they make or
// change it, as the session they start would (`checkMachine`): Use of This device (server code may), and its folder is
// placed there (`placedLocation`: This device's spelling is what is stored; a missing folder refuses). `signIn` adopts the
// caller's finished sign-in of the MCP server flow (`sign-in-flow.ts`) that `startSignIn` started for this server, and
// keeps it (`McpSignIns`, the store's one writer, with Secrets); `signOut` drops it. `deleted` drops the stored data
// (Secrets drops the thing's secrets); the connection ends with its last holder.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type P4Principal,
	type PersonId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { callerOf, OneThing, Things, thingServer } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { machineAnswer, machineAvailable, placedLocation } from "@earendil-works/p4/v1/server/environments";
import { McpConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { McpServerKind, type McpTransport, type McpTransportInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { MCP_FLOW } from "./own.ts";
import { McpSignIns } from "./sign-ins.ts";
import { McpStore } from "./store.ts";

/** Serves the MCP server kind on `host`. */
export function serveMcpServer(host: FacetHost<P4Principal>): void {
	thingServer(host, McpServerKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpStore, {});
			const signIns = self.get(McpSignIns, {});
			const connection = self.get(McpConnection, { server: thing });
			const sources = self.registry(McpSignInSources);
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const stored = store.servers.at(thing);
			/** Refuses a change of a server whose address and sign-in its source keeps. */
			const unsourced = async (_ctx: Ctx<P4Principal>) => {
				if (stored.value.source === "") return;
				throw invalid("args", `mcp: ${thing}'s address and sign-in are its sign-in source's`, {
					message: messages.message("sourceFixed"),
				});
			};
			return {
				transport: () => self.derive([stored], ([value]) => value.transport),
				source: () =>
					self.derive([stored, sources], ([{ source }, byName]) =>
						source === "" ? null : { label: byName.get(source)?.label ?? messages.message("sourceGoneLabel") },
					),
				signedIn: () => self.derive([stored], ([value]) => value.token !== ""),
				status: () => connection.status,
				tools: () => connection.tools,
				inputSchemas: () => connection.inputSchemas,
				outputSchemas: () => connection.outputSchemas,
				instructions: () => connection.instructions,
				setTransport: async ({ transport }, ctx) => {
					await unsourced(ctx);
					const placed = await placedTransport(transport, workspace, caller, ctx);
					await signIns.setTransport({ server: thing, transport: placed }, ctx);
					return null;
				},
				reconnect: (ctx) => connection.reconnect(ctx),
				startSignIn: async ({ method }, ctx) => {
					await unsourced(ctx);
					const sign = await ctx.get(CredentialSignIns, { person: personOf(caller) });
					// The page's origin is Chord's admission of its link, never the page's input.
					const { admittedOrigin } = ctx;
					return sign.start(
						{
							flow: MCP_FLOW,
							method,
							thing,
							...(admittedOrigin === undefined ? {} : { browserOrigin: admittedOrigin }),
						},
						ctx,
					);
				},
				signIn: async ({ attempt }, ctx) => {
					await unsourced(ctx);
					await signIns.keep({ server: thing, person: personOf(caller), attempt }, ctx);
					return null;
				},
				signOut: async (_args, ctx) => {
					await unsourced(ctx);
					await signIns.drop({ server: thing }, ctx);
					return null;
				},
				call: (args, ctx) => connection.call(args, ctx),
			};
		},
		making: async ({ thing, workspace, input, by }, ctx) => {
			const signIns = await ctx.get(McpSignIns, {});
			const { transport, source } = input;
			if (source !== undefined) {
				// Only the source's plugin makes one (its server code: `by` names it), at the source's address.
				if (by.kind !== "plugin") {
					throw forbidden(`mcp: only a plugin's server code makes a server signed in through ${source}`, {
						message: messages.message("sourceFixed"),
					});
				}
				const placed = await placedTransport(transport, workspace, callerOf(by), ctx);
				await signIns.makeWithSource({ server: thing, transport: placed, source, by: by.plugin }, ctx);
				return;
			}
			const placed = await placedTransport(transport, workspace, callerOf(by), ctx);
			await signIns.setTransport({ server: thing, transport: placed }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpSignIns, {})).deleted({ server: thing }, ctx);
		},
	});
}

/** The person `caller` is: Edit, which gives the sign-in, is people's (server code signs in nowhere). */
function personOf(caller: Caller): PersonId {
	if (caller.kind !== "person") throw invalid("args", "mcp: only a person signs in at an MCP server");
	return caller.person;
}

/**
 * `transport` as stored: refused when an HTTP one's address doesn't parse (the schema checks its shape only), and for
 * `caller` a stdio one in `workspace` unless the machine rule lets them use This device there (server code always
 * may); a stdio one's folder placed on This device (`placedLocation`: its spelling there, refused when missing).
 */
async function placedTransport(
	transport: McpTransportInput,
	workspace: WorkspaceId,
	caller: Caller,
	ctx: Ctx<P4Principal>,
): Promise<McpTransport> {
	if (transport.kind === "http") {
		if (URL.canParse(transport.url)) return transport;
		throw invalid("args", "mcp: the server's address is no web address", { message: messages.message("missingUrl") });
	}
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (caller.kind !== "server") {
		const answer =
			device === "" ? undefined : await machineAnswer(await ctx.get(Things, {}), workspace, device, caller, ctx);
		if (!machineAvailable(caller, answer)) throw needsDevice();
	}
	const { folder, ...rest } = transport;
	if (folder === undefined) return rest;
	if (device === "") throw needsDevice();
	// This device's one thing implements the machine interface.
	const at = await placedLocation(workspace, { machine: device as MachineId, folder }, ctx);
	return { ...rest, folder: at.folder };
}

/** The refusal of a stdio server whose caller may not use This device here, or where there is none. */
function needsDevice() {
	return forbidden("mcp: a stdio server runs a program on This device, which the caller may not use here", {
		message: messages.message("stdioNeedsDevice"),
	});
}
