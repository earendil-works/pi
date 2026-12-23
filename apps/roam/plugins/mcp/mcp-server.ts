// The MCP server kind on the server (`thingServer`): its object over the store, its connection and its hooks. A stdio
// transport runs a program on This device, so making or changing one passes the machine rule there, as the session it
// starts would (`checkMachine`): Use of This device (server code may), and its folder placed there (This device's
// spelling is stored; a missing folder refuses). `setAlias` stores the alias, which names its tools only: the sign-in
// stays the thing's. `signIn` adopts only the caller's finished sign-in that `startSignIn` started for this server. The
// secret of the person's own client goes into Secrets, for the address and client ID it was entered for alone: a
// person's make hands it over by the handle their page staged it under (`staged-secrets.ts`), `setClientSecret` as
// typed. A server kept from this Pi's or its administrator's mcp.json (`pi-file.ts`) takes no transport over the wire
// (`keptField`): its file says it; its sign-in, client's secret, alias and reconnect work as for any server. The
// connection is shared by every holder and ends with its last holder. Device policy may restrict what its servers
// reach: a make's input is prepared (its transport placed) once, judged, and handed to `making`.

import {
	type Ctx,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Source,
} from "@earendil-works/pi-roam/v1";
import { callerOf, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { McpConnection } from "./connection.ts";
import { McpSignInSources } from "./contract.server.ts";
import { type McpServerInput, McpServerKind, type McpTransport } from "./contract.ts";
import { messages } from "./messages.ts";
import { placedTransport } from "./own.server.ts";
import { clientIdOf, MCP_FLOW, McpPrepared, personOf, runsOfTransport } from "./own.ts";
import { McpSignIns } from "./sign-ins.ts";
import { McpStagedSecrets, staleSecret } from "./staged-secrets.ts";
import { McpStore } from "./store.ts";

/** Serves the MCP server kind on `host`. */
export function serveMcpServer(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, McpServerKind, {
		// Device policy may restrict what its servers reach (`allow`, `deny`): a server's prepared input is its transport
		// placed, which runs its URL or its program; the store recovers a thing's fact from its document.
		policy: {
			restrict: {
				runs: {
					prepared: McpPrepared,
					prepare: async ({ transport, source }, { workspace, by }, ctx) => ({
						transport: await placedTransport(transport, workspace, callerOf(by), ctx),
						...(source === undefined ? {} : { source }),
					}),
					runsOf: ({ transport }) => runsOfTransport(transport),
					recover: async (thing, ctx) => {
						await (await ctx.get(McpStore, {})).recover({ server: thing }, ctx);
					},
				},
			},
		},
		// Holders of version 1 know no client of the person's own: their transport shows without it, so one they write
		// back would drop it with its secret and the sign-in. Refused while the server has one.
		accepts: {
			1: {
				state: { transport: (current) => withoutClient(current) },
				methods: {
					setTransport: {
						call: async (args, ctx, current) => {
							const saved = current.transport?.value;
							if (
								current.setTransport === undefined ||
								(saved !== undefined && saved !== null && clientIdOf(saved) !== "")
							)
								throw invalid(
									"args",
									"mcp: a holder of version 1 can't change a server with its own OAuth client",
								);
							return current.setTransport(args, ctx);
						},
					},
				},
			},
		},
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpStore, {});
			const signIns = self.get(McpSignIns, {});
			const things = self.get(Things, {});
			const connection = self.get(McpConnection, { server: thing });
			const sources = self.registry(McpSignInSources);
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const stored = store.servers.at(thing);
			/** Refuses a change of a server whose address and sign-in its source keeps. */
			const unsourced = async (_ctx: Ctx<PiRoamPrincipal>) => {
				if (stored.value.source === "") return;
				throw invalid("args", `mcp: ${thing}'s address and sign-in are its sign-in source's`, {
					message: messages.message("sourceFixed"),
				});
			};
			return {
				transport: () => self.derive([stored], ([value]) => value.transport),
				alias: () => self.derive([stored], ([value]) => value.alias),
				source: () =>
					self.derive([stored, sources], ([{ source }, byName]) =>
						source === "" ? null : { label: byName.get(source)?.label ?? messages.message("sourceGoneLabel") },
					),
				signedIn: () => self.derive([stored], ([value]) => value.token !== ""),
				clientSecretSet: () => self.derive([stored], ([value]) => value.clientSecretToken !== ""),
				status: () => connection.status,
				tools: () => connection.tools,
				inputSchemas: () => connection.inputSchemas,
				outputSchemas: () => connection.outputSchemas,
				instructions: () => connection.instructions,
				setTransport: async ({ transport }, ctx) => {
					await unsourced(ctx);
					// Kept from its first commit and never marked later: nothing marks it between this read and the write.
					const kept = await things.keptOf({ thing }, ctx);
					if (kept !== null) {
						throw invalid("args", `mcp: ${thing}'s address is set in the ${kept.layer} layer's ${kept.file}`, {
							message: messages.message("keptField", kept.file),
						});
					}
					const placed = await placedTransport(transport, workspace, caller, ctx);
					await signIns.setTransport({ server: thing, transport: placed, writer: { kind: "caller" } }, ctx);
					return null;
				},
				setAlias: async ({ alias }, ctx) => {
					await signIns.setAlias({ server: thing, alias }, ctx);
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
				setClientSecret: async (args, ctx) => {
					await unsourced(ctx);
					await signIns.setClientSecret({ server: thing, ...args }, ctx);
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
		// Its input placed once before (`prepare`, or the keeper of this Pi's mcp.json), and judged by device policy.
		making: async ({ thing, input, prepared, by }, ctx) => {
			const signIns = await ctx.get(McpSignIns, {});
			// The kind says what its things run: every make of it is prepared.
			const { transport, source } = prepared!;
			if (source !== undefined) {
				// Only the source's plugin makes one (its server code: `by` names it), at the source's address.
				if (by.kind !== "plugin") {
					throw forbidden(`mcp: only a plugin's server code makes a server signed in through ${source}`, {
						message: messages.message("sourceFixed"),
					});
				}
				await signIns.makeWithSource({ server: thing, transport, source, by: by.plugin }, ctx);
				return;
			}
			// A new server's document, its transport in it: from Settings, or from this Pi's mcp.json.
			const clientSecret = await stagedSecret(input, transport, by, ctx);
			await signIns.make({ server: thing, transport, ...(clientSecret === undefined ? {} : { clientSecret }) }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpSignIns, {})).deleted({ server: thing }, ctx);
		},
	});
}

/**
 * The client secret a make's `input` names by its handle (`undefined`: none), taken from what the person making it
 * staged; refused for anyone else's make (agents, plugins) and for a server without a client of the person's own.
 */
async function stagedSecret(
	{ clientSecretHandle: handle }: McpServerInput,
	transport: McpTransport,
	by: Source,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<string | undefined> {
	if (handle === undefined) return undefined;
	if (by.kind !== "person" || clientIdOf(transport) === "") throw staleSecret();
	return (await ctx.get(McpStagedSecrets, {})).take({ person: by.person, handle }, ctx);
}

/** `transport` as version 1 of the kind had it: no client of the person's own. */
function withoutClient(transport: McpTransport | null) {
	return transport?.kind === "http" ? { kind: transport.kind, url: transport.url } : transport;
}
