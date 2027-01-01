import { method, obj, Server, Session, SessionId, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { helpersPlugin } from "./plugin.ts";

/** Who may use a machine and what of its files they reach, by the helpers this release had for it. */
export const Reached = helpersPlugin.remote("reached", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	hostAddress: () => Server(),
	admission: obj({ access: str() }),
	state: { access: str() },
	methods: {
		/** What the rules answer now, and the path with its links followed. */
		real: method(obj({ path: str() }), str()),
	},
});

/** The helpers that reach other plugins' own objects, by name, each with what it answered. */
export const Called = helpersPlugin.remote("called", {
	version: 1,
	params: { session: SessionId, machine: MachineId },
	hostAddress: () => Server(),
	state: {},
	methods: {
		inbox: method(obj({}), str()),
		defaults: method(obj({}), str()),
		work: method(obj({}), str()),
		folders: method(obj({ folder: str() }), str()),
		device: method(obj({}), str()),
	},
});

/** A session's main conversation stopped by this release's own Stop, on its worker. */
export const Stopper = helpersPlugin.remote("stopper", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: {},
	methods: { stop: method(obj({}), str()) },
});
