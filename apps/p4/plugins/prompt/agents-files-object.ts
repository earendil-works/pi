// `AgentsFilesList` served on the server (`agents-files-list.ts`), and behind it one server-local object per location
// (`AgentsFilesAt`) that finds the location's files once for every holder (`agents-files-found.ts`), following the
// location as every list of the plugin does (`location-lists.ts`): the location's machine reached through the keeper,
// the server's own machine through the facet's environment, every candidate file watched on both before a look, a
// look again after each report and each change of the keeper's machines. The list admits a person with Use on the
// machine at the workspace (the machine rule, as `Files`), with the machine's kind as its admission: which connector
// reaches it, and whether it is the server's own machine.

import { type Admission, constant, deny, type FacetHost, KindName, type P4Principal } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, type ExecutionEnv } from "@earendil-works/p4/v1/server";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { foundFiles, type Where, watchTargets } from "./agents-files-found.ts";
import { AgentsFilesFound, AgentsFilesList } from "./agents-files-list.ts";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { admitByMachineRule, followLocation, LINGER_MS, type Look, READING, watchOn } from "./location-lists.ts";
import { promptPlugin } from "./plugin.ts";

/** The files at one location, found once for every holder (see the file's head). Server only. */
export const AgentsFilesAt = promptPlugin.local("agents-files-at", {
	version: 1,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder },
	members: { files: AgentsFilesFound },
});

/** Serves `AgentsFilesList` and `AgentsFilesAt` on `host`; `server` reads the server's own machine. */
export function serveAgentsFilesList(host: FacetHost<P4Principal>, server: ExecutionEnv): void {
	host.serve(
		AgentsFilesAt,
		({ machine, kind, folder }, self) => {
			const shown = self.writable<AgentsFilesFound>(READING);
			const keep = self.registry(MachineConnections);
			const look = filesLook(server, kind === ThisDevice.name);
			self.onLive((ctx) => followLocation({ machine, kind, folder, keep, shown }, look, ctx));
			// A writable is a native value: the member is its JSON derive.
			return { files: self.derive([shown], ([found]) => found) };
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		AgentsFilesList,
		({ machine, folder }, _principal, { kind }, self) => {
			const at = self.get(AgentsFilesAt, { machine, kind, folder });
			return { files: at.files };
		},
		{
			admit: (params, principal, self) => {
				const caller = callerOfPrincipal(principal);
				return caller.kind === "person" ? admitByMachineRule(params, caller, self) : constant(NOT_A_PERSON);
			},
		},
	);
}

/** A find of files at a location. */
type FoundFiles = Extract<AgentsFilesFound, { readonly kind: "found" }>;

/**
 * How the files at a location are looked at: on its machine and, for the server's global file, on the server's
 * (`server`; `ownMachine`: the location's machine is the server's).
 */
function filesLook(server: ExecutionEnv, ownMachine: boolean): Look<FoundFiles> {
	const where = (host: { readonly env: ExecutionEnv }, folder: string): Where => ({
		server,
		machine: host.env,
		ownMachine,
		folder,
	});
	return {
		watch: async (host, folder, poke, context) => {
			const targets = await watchTargets(where(host, folder), context);
			const started = await Promise.all([
				watchOn(server, targets.server, poke, context),
				watchOn(host.env, targets.machine, poke, context),
			]);
			return started.flat();
		},
		look: async (host, folder, context) => ({
			kind: "found",
			files: [...(await foundFiles(where(host, folder), context))],
		}),
		same: (a, b) =>
			a.files.length === b.files.length &&
			a.files.every((file, i) => file.path === b.files[i]!.path && file.source === b.files[i]!.source),
	};
}

/** The denial of anyone but a person: the list is for people's Settings. */
const NOT_A_PERSON: Admission<never> = deny("prompt: the AGENTS.md files list is for people");
