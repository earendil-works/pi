// A stand-in session worker as a process of its own, for the cases that kill one hard (`file-kill.test.ts`): it runs
// the servers of the machine's `mcp.json` (its `HOME`'s) at the folder given as its one argument, through This
// device's programs as a worker makes them (`thisDeviceEnvs` in the mode the variables decide, `localMode`: on Node,
// or through pi-env's daemon), prints `connected` once every server there is connected, and runs until it is killed.
// Run by `node --conditions=source` with this file.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { conversationKey, type Location } from "@earendil-works/p4/v1/harness";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	Connection,
	LocalExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	piEnvDaemons,
	RemoteExecutionEnv,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/p4/v1/worker";
import type { MachineProcessStarter } from "@earendil-works/p4/v1/worker/environments";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { localMode, thisDeviceEnvs } from "../../environments/local-mode.ts";
import { FileServers } from "../file-servers.ts";

const location: Location = { machine: ids.thing("this-device", MachineV1), folder: ids.folder(process.argv[2]!) };
const envs = thisDeviceEnvs(localMode(piEnvDaemons().local), {
	Connection,
	NodeExecutionEnv,
	LocalExecutionEnv,
	RemoteExecutionEnv,
	openProcess,
});
await envs.ready(undefined);
const files = new FileServers();
files.attach({ env: async ({ folder }: Location) => envs.at(folder) } as unknown as OpenHarness);
const starter: MachineProcessStarter = { start: (env, options) => envs.process(env.cwd, options) };
files.attachStarter(() => starter);
files.want({ machineFile: true, projectFile: false });
files.sync({ [conversationKey(ROOT_CONVERSATION_ID)]: location });
await files.ready(context);
const told = () => {
	const runs = files.runs();
	if (runs.length > 0 && runs.every(({ run }) => run.status.kind === "connected")) {
		process.stdout.write("connected\n");
		stop();
	}
};
const stop = files.onStatus(told);
told();
// Runs until it is killed: the interval keeps it.
setInterval(() => {}, 1_000_000);
