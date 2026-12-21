// The desk plugin's contract: the desk, a place kind, and a note on a machine as a person reads it from a desk.
import { editor, method, obj, oneOf, Server, str, TypedPath, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { deskPlugin } from "./plugin.ts";

/** A desk: a place whose folder (on one machine) its people with Read on the machine reach. */
export const Desk = deskPlugin.workspace("desk", { leaf: false, make: { atLeast: editor }, input: obj({}) });

/**
 * A note at `path` on `machine`, as a person reads it from `workspace`: for one with Use on the machine there anywhere,
 * for one with Read alone only in the place's folders (`pi.files`' rule), else refused.
 */
export const Note = deskPlugin.remote("note", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId, path: TypedPath },
	hostAddress: () => Server(),
	// The caller's access to the machine at the place: the reach `read` checks the path against.
	admission: obj({ access: oneOf("use", "read") }),
	state: {},
	methods: {
		/** The note's text. */
		read: method(obj({}), obj({ text: str() })),
	},
});
