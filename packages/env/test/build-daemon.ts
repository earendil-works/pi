// Vitest global setup: builds the daemon the tests run, so they never run a stale build after its source changed.

import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * Builds ../daemon through `npm run build:daemon`'s script, unless `PI_ENV_DAEMON` names a built one: a build of the
 * same sources is reused from the user's cache (0.2 s), else cargo builds it.
 */
export default function setup(): void {
	if (process.env.PI_ENV_DAEMON !== undefined) return;
	execFileSync(process.execPath, [resolve(import.meta.dirname, "../scripts/build-daemon.mjs")], { stdio: "inherit" });
}
