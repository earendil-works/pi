// The desk plugin on the server: the desk kind with its folders source, and a note read as far as its reader reaches.
import { type Admission, allow, constant, defineFacet, deny, invalid } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, Things, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import {
	foldersNow,
	PlaceFolders,
	PlaceFoldersOf,
	placeAccess,
	reachablePath,
} from "@earendil-works/pi-roam/v1/server/files";
import { Desk, Note } from "./contract.ts";
import { DeskFolders, serveDeskFolders } from "./place-folders.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	workspaceServer(host, Desk, {});
	serveStore(host);
	serveDeskFolders(host);
	// Its folders source, by its kind: what a person with Read reaches at a desk.
	self.contribute(PlaceFolders, { kind: Desk.name, source: DeskFolders });
	host.serve(
		Note,
		({ workspace, machine, path }, _principal, { access }, own) => {
			const things = own.get(Things, {});
			const keep = own.registry(MachineConnections);
			// For Read, the place's folders: read at each use, so a change of them takes effect at the next read.
			const place = access === "read" ? own.get(PlaceFoldersOf, { workspace, machine }) : undefined;
			return {
				read: async (_args, ctx) => {
					const reach =
						place === undefined ? USE : ({ kind: "read", folders: await foldersNow(place, ctx) } as const);
					const at = await reachMachine(things, keep.value, workspace, machine, ctx);
					if (at === undefined) throw invalid("args", `desk: machine ${machine} can't be reached`);
					// Links followed, then checked: for Read only in the place's folders or its uploads folder
					// (`outsideFolders` else), for Use anywhere.
					const real = await reachablePath(at, reach, workspace, path, ctx);
					const text = await at.env.readTextFile(real, ctx);
					if (!text.ok) throw invalid("args", `desk: ${path}: ${text.error.message}`);
					return { text: text.value };
				},
			};
		},
		{
			// The caller's access to the machine at the desk, from its ticks there alone.
			admit: (params, principal, own) => {
				const caller = callerOfPrincipal(principal);
				if (caller.kind !== "person") return constant(NOT_A_PERSON);
				return own.derive([placeAccess(params, caller, own)], ([access]) =>
					access.kind === "none"
						? deny(access.denial.text, access.denial.message)
						: allow({ access: access.kind }),
				);
			},
		},
	);
});

/** Use's reach: anywhere on the machine. */
const USE = { kind: "use" } as const;

/** The denial of anyone but a person: a note is read by people. */
const NOT_A_PERSON: Admission<never> = deny("desk: a note is read by people");
