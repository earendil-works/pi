// The desk store: each desk's folder on a machine, keyed by the desk, which server code sets.
import {
	eq,
	type FacetHost,
	FolderColumn,
	FolderPath,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { deskPlugin } from "./plugin.ts";

/** Every desk's folder, its named query and its write. */
export const DeskStore = deskPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		folders: queries(obj({ machine: MachineId, folder: FolderPath }), { of: obj({ desk: WorkspaceId }) }),
		/** Sets desk `desk`'s folder: `folder` on `machine`, placed by the server code that sets it. */
		setFolder: method(obj({ desk: WorkspaceId, machine: MachineId, folder: FolderPath })),
	},
});

const Folders = deskPlugin.table("folders", {
	version: 1,
	columns: { desk: WorkspaceId, machine: str<MachineId>(), folder: FolderColumn },
	key: ["desk"],
});

/** Serves `DeskStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DeskStore, (_params, self) => {
		const folders = self.table(Folders);
		return {
			// The key.
			folders: self.queries(
				folders,
				{ map: ({ machine, folder }) => ({ machine, folder }) },
				{ of: ({ desk }: { desk: WorkspaceId }) => query(Folders).where((row) => eq(row.desk, desk)) },
			),
			setFolder: ({ desk, machine, folder }, ctx) =>
				self.tx(async (tx) => {
					tx.put(folders, { desk, machine, folder });
					return null;
				}, ctx),
		};
	});
}
