// `AgentsFilesList` served on the server, and behind it one server-local object per location (`AgentsFilesAt`) that
// finds the location's files once for every holder. Every candidate file is watched, on the location's machine and on
// the server's own, before a look. The list admits by the machine rule, with the machine's kind as its admission: which
// connector reaches it, and whether it is the server's own machine.

import {
	type Admission,
	constant,
	deny,
	type FacetHost,
	KindName,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, type ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders } from "@earendil-works/pi-roam/v1/server/files";
import { foundFiles, type Where, watchTargets } from "./agents-files-found.ts";
import { AgentsFilesList, FileOrder, type FoundFiles } from "./agents-files-list.ts";
import { ListedFolder, ListedMachine, ListedPlace } from "./listed-location.ts";
import {
	admitByMachineRule,
	followLocation,
	LINGER_MS,
	type Look,
	type Looked,
	listedPlace,
	lookBound,
	orderedRows,
	READING,
	statusOf,
	watchOn,
} from "./location-lists.ts";
import { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";

/** The files at one location, found once for every holder (see the file's head). Server only. */
export const AgentsFilesAt = promptPlugin.local("agents-files-at", {
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too); 4: `within`; 5: `place` (a look bound to a place).
	version: 5,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder, place: ListedPlace },
	members: { status: LookStatus, files: FileOrder },
});

/** Serves `AgentsFilesList` and `AgentsFilesAt` on `host`; `server` reads the server's own machine. */
export function serveAgentsFilesList(host: FacetHost<PiRoamPrincipal>, server: ExecutionEnv): void {
	host.serve(
		AgentsFilesAt,
		({ machine, kind, folder, place }, self) => {
			const bound = lookBound(place, machine, self);
			const shown = self.writable<Looked<FoundFiles>>(READING);
			const keep = self.registry(MachineConnections);
			const look = filesLook(server, kind === ThisDevice.name);
			self.onLive((ctx) => followLocation({ machine, kind, folder, bound, keep, shown }, look, ctx));
			return {
				status: self.derive([shown], ([looked]) => statusOf(looked)),
				files: self.ordered(orderedRows(shown, FileOrder, (found) => found.files)),
			};
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		AgentsFilesList,
		({ workspace, machine, folder }, _principal, { kind, within }, self) => {
			const at = self.get(AgentsFilesAt, { machine, kind, folder, place: listedPlace(within, workspace) });
			// Read whole: a location has a few candidate files, every one shown.
			return { status: at.status, files: self.list("files", at.files).value };
		},
		{
			admit: (params, principal, self) => {
				const caller = callerOfPrincipal(principal);
				return caller.kind === "person" ? admitByMachineRule(params, caller, self) : constant(NOT_A_PERSON);
			},
		},
	);
}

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
		watch: async (host, folder, _found, poke, context) => {
			const targets = await watchTargets(where(host, folder), context);
			const started = await Promise.all([
				watchOn(server, targets.server, poke, context),
				watchOn(host.env, targets.machine, poke, context),
			]);
			return started.flat();
		},
		look: async (host, folder, context) => ({ kind: "found", files: await foundFiles(where(host, folder), context) }),
		inside: (found, folders) => ({ ...found, files: found.files.filter((file) => inFolders(folders, file.path)) }),
	};
}

/** The denial of anyone but a person: the list is for people's Settings. */
const NOT_A_PERSON: Admission<never> = deny("prompt: the AGENTS.md files list is for people");
