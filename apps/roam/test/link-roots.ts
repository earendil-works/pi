// `test/testing.test.ts`'s child process: a test server with a `leaveOut`, closed, then three starts with a `leaveOut`
// naming no built-in plugin, each refused. No built-in root of links even while running, no tested root left after
// (`TMPDIR`, the test's own: no other process makes roots there).

import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns, PROBE } from "./support.ts";

const server = await testServer({ plugins: [PROBE], leaveOut: onlyBuiltIns("runner") }, context);
const builtIn = (await readdir(tmpdir())).filter((name) => name.startsWith("pi-roam-built-in-"));
await server.close(context);
for (let attempt = 0; attempt < 3; attempt++) {
	await testServer({ leaveOut: ["not-a-plugin"] }, context).then(
		() => console.error("a leaveOut naming no plugin started"),
		() => {},
	);
}
const left = (await readdir(tmpdir())).filter((name) => /^pi-roam-(tested|built-in)-/.test(name));
console.log(JSON.stringify({ builtIn, left }));
