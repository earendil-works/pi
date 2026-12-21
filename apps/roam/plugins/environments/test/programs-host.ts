// A stand-in worker as a process of its own, for the case that kills one hard (`node-process.test.ts`): it starts the
// program given as its arguments through `NodeProcesses` (This device's programs without a daemon), forwards what the
// program prints, and runs until it is killed. Run by `node --conditions=source` with this file.

import { NodeProcesses } from "../node-process.ts";

const programs = new NodeProcesses();
await programs.start(process.cwd(), {
	argv: process.argv.slice(2),
	onStdout: (bytes) => process.stdout.write(bytes),
});
// Runs until it is killed: the interval keeps it.
setInterval(() => {}, 1_000_000);
