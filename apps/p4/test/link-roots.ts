// `test/testing.test.ts`'s child process: a test server with a `leaveOut`, closed, then three starts with a `leaveOut`
// naming no built-in plugin, each refused; prints the roots of links left in the temporary directory (`TMPDIR`, the
// test's own: no other process makes roots there) as JSON.

import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { onlyBuiltIns, PROBE } from "./support.ts";

await (await testServer({ plugins: [PROBE], leaveOut: onlyBuiltIns("runner") }, context)).close(context);
for (let attempt = 0; attempt < 3; attempt++) {
	await testServer({ leaveOut: ["not-a-plugin"] }, context).then(
		() => console.error("a leaveOut naming no plugin started"),
		() => {},
	);
}
const left = (await readdir(tmpdir())).filter((name) => /^p4-(tested|built-in)-/.test(name));
console.log(JSON.stringify({ left }));
