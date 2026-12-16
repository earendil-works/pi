// The supervisor process for command.test.ts's five retries: the same starts and exits, 5 ms doubled instead of 1 s.

import { supervise } from "../src/supervisor.ts";

const [dataDir, ...command] = process.argv.slice(2);
if (dataDir === undefined) throw new Error("quick-supervisor: missing data directory");
await supervise(dataDir, dataDir, command, 5);
