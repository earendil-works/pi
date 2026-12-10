// The fake MCP server as a program (`fake-tools.ts` says what it answers), run by `node` with this file: one JSON-RPC
// message a line on its input and output. With `--pid <file>` it writes its process id there first; with `--pids
// <folder>` it creates a file named by its process id in that folder (one per start: a test counts them). With `--fail` it
// writes a line to its error output and ends at once, as a server missing its configuration does; `quit` writes one
// before it ends. With `--stuck` it refuses every request (`initialize` too), ignores SIGTERM and outlives its input's
// end by 2 s: a program slow to go.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type FakeState, FIRST_TOOLS, respond } from "./fake-tools.ts";

const pid = process.argv.indexOf("--pid");
if (pid !== -1) writeFileSync(process.argv[pid + 1]!, String(process.pid));
const pids = process.argv.indexOf("--pids");
if (pids !== -1) writeFileSync(join(process.argv[pids + 1]!, String(process.pid)), "");
if (process.argv.includes("--fail")) {
	process.stderr.write("fake: no configuration\n");
	process.exit(3);
}

if (process.argv.includes("--stuck")) {
	process.on("SIGTERM", () => {});
	for await (const line of createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })) {
		const { id } = JSON.parse(line);
		const error = { code: -32603, message: "stuck" };
		if (id !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error })}\n`);
	}
	setTimeout(() => process.exit(0), 2_000);
} else {
	await serve();
}

/** Answers each message on the input until it ends. */
async function serve(): Promise<void> {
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
}
