// A launched `pi-roam`'s home (`test/support.ts`: `launch` with `homeEnv`): the child runs with the case's own `HOME`
// and no `XDG_*` variables, so what it writes into its home lands there, never in the test process's home or XDG
// folders. The launched command is a stand-in for `pi-roam` (Node's `-e`): it writes a marker into its `os.homedir()`
// and, when set, its `XDG_DATA_HOME`, and prints the port line `launch` waits for. Run by `test/home-isolation.test.ts`
// too, under an empty `HOME` and `XDG_*` variables naming empty folders: a `launch` that kept the test process's would
// write there.

import assert from "node:assert/strict";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { XDG_VARIABLES } from "../src/files.ts";
import { homeEnv, launch } from "./support.ts";

/** The stand-in: the marker written into the child's home, then the line `launch` reads its port from. */
const WRITES_MARKER = [
	"-e",
	'const fs = require("node:fs"), { join } = require("node:path"); fs.writeFileSync(join(require("node:os").homedir(), "launched"), "x"); const data = process.env.XDG_DATA_HOME; if (data) { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(join(data, "launched"), "x"); } console.log("port 0."); setInterval(() => {}, 100000);',
	"--",
];

it("runs a launched Pi Roam with the case's own HOME: what it writes into its home lands there", async (t) => {
	const own = await mkdtemp(join(tmpdir(), "pi-roam-launch-home-"));
	t.after(() => rm(own, { recursive: true, force: true }));
	const env = await homeEnv(t);
	const child = await launch(WRITES_MARKER, join(own, "data"), env);
	try {
		// `homeEnv` sets `HOME` and drops the `XDG_*` variables.
		await access(join(env.HOME!, "launched"));
		for (const name of Object.values(XDG_VARIABLES)) assert.equal(env[name], undefined, `the child sees no ${name}`);
	} finally {
		await child.stop();
	}
	assert.ok(env.HOME !== process.env.HOME, "the case's own home, not the test process's");
});
