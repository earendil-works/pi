// `test/testing.test.ts`'s child process: three test servers in one process, two with the same plugins and `leaveOut`,
// one leaving out more; prints the roots of links found in the temporary directory (`TMPDIR`, the test's own) while
// they run, by prefix, as JSON. The roots go when this process exits.

import { readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { testServer } from "@earendil-works/p4/v1/testing";
import { PROBE } from "./support.ts";

const servers = [
	await testServer({ plugins: [PROBE], leaveOut: ["notes"] }, context),
	await testServer({ plugins: [PROBE], leaveOut: ["notes"] }, context),
	await testServer({ plugins: [PROBE], leaveOut: ["notes", "backup"] }, context),
];
const names = await readdir(tmpdir());
for (const server of servers) await server.close(context);
console.log(
	JSON.stringify({
		tested: names.filter((name) => name.startsWith("p4-tested-")).length,
		kept: names.filter((name) => name.startsWith("p4-built-in-")).length,
	}),
);
