// A stand-in session worker as a process of its own, for the cases that kill one hard (`file-kill.test.ts`): it runs
// the servers of the machine's `mcp.json` (its `HOME`'s) at the folder given as its one argument, through This
// device's programs as the environments plugin gives them on a worker (`test/this-device.ts`: its worker facet, built
// as a Pi builds it, in the mode the variables decide: on Node, or through pi-env's daemon), prints `connected` once
// every server there is connected, and runs until it is killed. Building that facet and its test worker first costs
// its start about a quarter of a second. Run by `node --conditions=source` with this file.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { conversationKey, type Location } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { thisDevicePrograms } from "../../../test/this-device.ts";
import { FileServers } from "../file-servers.ts";
import { McpFilesKind } from "../files-kind.ts";

/** The MCP files thing the agents hold. */
const FILES = ids.thing("files", McpFilesKind);

const location: Location = { machine: ids.thing("this-device", MachineV1), folder: ids.folder(process.argv[2]!) };
const programs = await thisDevicePrograms(context);
const files = new FileServers();
files.attach({ env: ({ folder }: Location) => programs.env(folder, context) } as unknown as OpenHarness);
files.attachStarter(() => programs.starter);
files.want({ thing: FILES, switches: { machineFile: true, projectFile: false }, signIns: {} });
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
