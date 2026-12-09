// The fake MCP server as a program (`fake-tools.ts` says what it answers), run by `node` with this file: one JSON-RPC
// message a line on its input and output. With `--pid <file>` it writes its process id there first. With `--fail` it writes a line to its error output and ends at once, as a
// server missing its configuration does; `quit` writes one before it ends.

import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { type FakeState, FIRST_TOOLS, respond } from "./fake-tools.ts";

const pid = process.argv.indexOf("--pid");
if (pid !== -1) writeFileSync(process.argv[pid + 1]!, String(process.pid));
if (process.argv.includes("--fail")) {
	process.stderr.write("fake: no configuration\n");
	process.exit(3);
}

const state: FakeState = { tools: FIRST_TOOLS };
const send = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
for await (const line of createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })) {
	const { reply, after } = respond(JSON.parse(line), state);
	if (reply !== undefined) send(reply);
	if (after === "listChanged") send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
	if (after === "quit") {
		process.stderr.write("fake: quitting\n");
		process.exit(0);
	}
}
