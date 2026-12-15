// Runs a command, a test run, with a facet build cache of its own (`P4_FACET_CACHE`, read by
// `src/api/v1/testing/facet-cache.ts`): a new directory made for the run and removed when the command ends (also when
// it could not start), so every test process of the run takes the checkout's plugin facets another one built and
// nothing is kept past the run. A cache the caller named already (a runner's run of several commands) is used as it is
// and left to the caller. Exits as the command did.
//
//   node scripts/facet-cache-run.ts node --test ...

import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [command, ...args] = process.argv.slice(2);
if (command === undefined) throw new Error("usage: node scripts/facet-cache-run.ts <command> [args...]");
const named = process.env.P4_FACET_CACHE;
const dir = named ?? (await mkdtemp(join(tmpdir(), "p4-facet-cache-")));
try {
	const child = spawn(command, args, { stdio: "inherit", env: { ...process.env, P4_FACET_CACHE: dir } });
	// A stop of this script (a caller's timeout) stops the run too, then the cache goes.
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
	const [code] = (await once(child, "exit")) as [number | null, NodeJS.Signals | null];
	process.exitCode = code ?? 1;
} finally {
	if (named === undefined) await rm(dir, { recursive: true, force: true });
}
