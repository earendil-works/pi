// A launched `p4`'s home (`test/support.ts`: `launch` with `homeEnv`): the child runs with the case's own `HOME`, so
// what it writes into its home lands there, never in the test process's home. The launched command is a stand-in for
// `p4` (Node's `-e`): it writes a marker into its `os.homedir()` and prints the port line `launch` waits for. Run by
// `test/home-isolation.test.ts` too, under an empty `HOME`: a `launch` that dropped the case's `HOME` would write the
// marker there.

import assert from "node:assert/strict";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { homeEnv, launch } from "./support.ts";

/** The stand-in: the marker written into the child's home, then the line `launch` reads its port from. */
const WRITES_MARKER = [
	"-e",
	'require("node:fs").writeFileSync(require("node:path").join(require("node:os").homedir(), "launched"), "x"); console.log("port 0."); setInterval(() => {}, 100000);',
	"--",
];

it("runs a launched p4 with the case's own HOME: what it writes into its home lands there", async (t) => {
	const own = await mkdtemp(join(tmpdir(), "p4-launch-home-"));
	t.after(() => rm(own, { recursive: true, force: true }));
	const env = await homeEnv(t);
	const child = await launch(WRITES_MARKER, join(own, "data"), env);
	try {
		// `homeEnv` sets `HOME` (its one job).
		await access(join(env.HOME!, "launched"));
	} finally {
		await child.stop();
	}
	assert.ok(env.HOME !== process.env.HOME, "the case's own home, not the test process's");
});
