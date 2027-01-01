// The MCP files kind on the server (`thingServer`: the things layer admits every caller), over its store's documents: a
// caller's object pins its thing's switches and sign-ins and reads them live, `set` writes the switches given, a make's
// input the first ones, gone with the thing (the plugin's one thing in Pi is fixed; nearer ones people make can go).
// The sign-ins of the servers its files name by URL (`file-credentials.ts`): `startSignIn` starts the caller's sign-in
// of the MCP files flow (`sign-in-flow.ts`) for the server named, once the machine rule lets them use the machine whose
// requests it sends in the place shown (`checkMachine`: a person's Use there, as Files and Terminals ask); `signIn`
// keeps their finished one, under the key its own target gives; `signOut` drops one by its key. Pi's switches may come
// from the files, and a lock there withholds Edit (`policy`, target §4 "Policy").

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { manageValue } from "@earendil-works/pi-roam/v1/harness";
import { type Applied, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { serveManage } from "@earendil-works/pi-roam/v1/server/harness";
import { type FileTarget, targetKey } from "./credential.ts";
import { McpFileCredentials } from "./file-credentials.ts";
import { FIRST_SWITCHES, McpFilesKind, SWITCHES } from "./files-kind.ts";
import { McpFilesStore } from "./files-store.ts";
import { MCP_FILES_FLOW, personOf } from "./own.ts";
import { mcpPlugin } from "./plugin.ts";

/** Whether agents in an MCP files thing's place can change it, a value per thing. */
const FilesManage = mcpPlugin.thingValue(McpFilesKind, "files-manage", manageValue);

/** Serves the MCP files kind on `host`. */
export function serveMcpFiles(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, McpFilesKind, {
		values: [FilesManage],
		// Version 2 only added the switch whether agents here can change it: nothing to map.
		accepts: { 1: {} },
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(McpFilesStore, {});
			const credentials = self.get(McpFileCredentials, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.switches.at(thing);
			const signIns = store.signIns.at(thing);
			return {
				machineFile: () => self.derive([value], ([switches]) => switches.machineFile),
				projectFile: () => self.derive([value], ([switches]) => switches.projectFile),
				signIns: () =>
					self.derive([signIns], ([kept]) =>
						Object.fromEntries(Object.entries(kept.signIns).map(([key, { revision }]) => [key, revision])),
					),
				set: (switches, ctx) => store.set({ thing, switches }, ctx),
				...serveManage(FilesManage.at(self, thing)),
				startSignIn: async ({ method, alias, url, machine }, ctx) => {
					const person = personOf(caller);
					const answer = await machineAnswer(await ctx.get(Things, {}), workspace, machine, caller, ctx);
					checkMachine(machine, caller, answer);
					const target: FileTarget = { alias, url, machine, workspace };
					const sign = await ctx.get(CredentialSignIns, { person });
					// The page's origin is Chord's admission of its link, never the page's input.
					const { admittedOrigin } = ctx;
					return sign.start(
						{
							flow: MCP_FILES_FLOW,
							method,
							thing,
							// The attempt resumes in this server's own row: by its key.
							target: { key: targetKey(target), value: target },
							...(admittedOrigin === undefined ? {} : { browserOrigin: admittedOrigin }),
						},
						ctx,
					);
				},
				signIn: async ({ attempt }, ctx) => {
					await credentials.keep({ files: thing, person: personOf(caller), attempt }, ctx);
					return null;
				},
				signOut: async ({ key }, ctx) => {
					personOf(caller);
					await credentials.drop({ files: thing, key }, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const { disabled, ...switches } = input;
			if (disabled !== undefined) await FilesManage.start(thing, disabled, ctx);
			if (switches.machineFile === undefined && switches.projectFile === undefined) return;
			await (await ctx.get(McpFilesStore, {})).set({ thing, switches }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(McpFilesStore, {})).clear({ thing }, ctx);
		},
		// Pi's switches from the files: booleans, as stored; one store write sets those given.
		policy: {
			value: {
				fields: SWITCHES,
				read: async (thing, ctx) =>
					(await (await ctx.get(McpFilesStore, {})).switches.get(thing, ctx)) ?? FIRST_SWITCHES,
				apply: async (thing, switches, ctx) => {
					await (await ctx.get(McpFilesStore, {})).set({ thing, switches }, ctx);
					return {
						...(switches.machineFile === undefined ? {} : { machineFile: WRITTEN }),
						...(switches.projectFile === undefined ? {} : { projectFile: WRITTEN }),
					};
				},
			},
			lock: { withholds: ["edit"] },
		},
	});
}

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };
