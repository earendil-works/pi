// What a terminal tool's card reads from a call (`call-line.ts`): each tool's short line from its arguments (send's
// keys, a text with spaces quoted; a match wait as `until /…/`), from a cut argument text while it is whole JSON, else
// as with no arguments; the terminal a call's `details` or subject name, none for a value of another shape; and a
// terminal tool's subject, the terminal from the call's outcome, empty without one.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CALL_LINES, callLine, usedTerminal } from "../call-line.ts";
import { CAPTURE_TOOL, CLOSE_TOOL, LIST_TOOL, OPEN_TOOL, READ_TOOL, SEND_TOOL } from "../tool-names.ts";
import { terminalTools } from "../tools.ts";

describe("a call's line", () => {
	it("is each tool's verb, its window and what it does", () => {
		const line = (tool: keyof typeof CALL_LINES, value: Record<string, unknown>) =>
			callLine(CALL_LINES[tool], { kind: "object", value: value as never });
		assert.deepEqual(
			[
				line(OPEN_TOOL, { name: "dev", command: "npm run dev", match: "ready" }),
				line(OPEN_TOOL, {}),
				line(SEND_TOOL, { window: 1, keys: ["C-c"] }),
				line(SEND_TOOL, { window: "dev", keys: ["ls -la", "Enter", ""] }),
				line(READ_TOOL, { window: 2, match: "tick 6" }),
				line(CAPTURE_TOOL, { window: 2, scrollback: 10 }),
				line(LIST_TOOL, {}),
				line(CLOSE_TOOL, { window: 3 }),
			],
			[
				"open dev: npm run dev until /ready/",
				"open",
				"send 1: C-c",
				'send dev: "ls -la" Enter ""',
				"read 2 until /tick 6/",
				"capture 2",
				"list",
				"close 3",
			],
		);
	});

	it("reads a cut argument text while it is whole JSON, else names no window", () => {
		assert.equal(callLine(CALL_LINES[SEND_TOOL], { kind: "cut", text: '{"window":1,"keys":["q"]}' }), "send 1: q");
		assert.equal(callLine(CALL_LINES[SEND_TOOL], { kind: "cut", text: '{"window":1,"keys":["very lo' }), "send ?: ");
	});
});

describe("the terminal a call used", () => {
	it("is its details' terminal and window, none for details of another shape", () => {
		assert.deepEqual(usedTerminal({ terminal: "t1", window: 2 }), { terminal: "t1", window: 2 });
		assert.equal(usedTerminal(undefined), undefined);
		assert.equal(usedTerminal({ terminal: "t 1", window: 2 }), undefined);
		assert.equal(usedTerminal({ terminal: "t1" }), undefined);
		assert.equal(usedTerminal(["t1", 2]), undefined);
	});
});

describe("a terminal tool's subject, for a script's list of its calls", () => {
	const open = terminalTools(ids.session("s"), async () => undefined).find(({ name }) => name === OPEN_TOOL)!;

	it("is the terminal the call used, from its outcome: what the card links to after the script settled", () => {
		const outcome = { structuredOutput: undefined, details: { terminal: "t1", window: 2 } };
		assert.deepEqual(open.subject!({ name: "dev" } as never, outcome), { terminal: "t1", window: 2 });
		assert.deepEqual(usedTerminal(open.subject!({} as never, outcome)), { terminal: "t1", window: 2 });
	});

	it("is empty for a call without an outcome (it failed or was stopped): no terminal to link to", () => {
		assert.deepEqual(open.subject!({ name: "dev" } as never, undefined), {});
		assert.equal(usedTerminal({}), undefined);
	});
});
