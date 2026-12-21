// Code mode's card: "Ran a script", "Running a script" while it runs, and its summary counting the scripts; its
// description why a failed script failed, else what it is for; its output without code mode's header (the script's own
// leading blank lines kept), also of a real script's result on a session's worker.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	ids,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { fauxAssistantMessage, fauxText, fauxToolCall, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { toolCallOf } from "../cards.ts";
import { codemodeWords, scriptOutput } from "../codemode-card.ts";
import type { CardCall, ToolCall } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";

/** A script's call as the card's words get it. */
const CALL: CardCall = {
	name: "codemode",
	args: { kind: "object", value: { code: "1" } },
	status: "done",
	session: ids.session("s"),
};

describe("code mode's card", () => {
	it("says it ran a script, is running one, and counts them", () => {
		assert.equal(codemodeWords.describe!(CALL).verb.key, "ranScript");
		assert.equal(codemodeWords.running!({ ...CALL, status: "running" }).verb.key, "runningScript");
		const summary = codemodeWords.summary!(3, "later");
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranScripts", [3, "later"], 3]);
	});

	it("shows the script's output without code mode's header", () => {
		const output = (text: string) => scriptOutput({ ...TOOL, output: text });
		assert.deepEqual(output(`${HEADER("completed")}\n{"port":8080}\n`), { code: '{"port":8080}' });
		assert.deepEqual(output(`${HEADER("failed")}\nScript error:\nboom`), { code: "Script error:\nboom" });
		assert.equal(output(`${HEADER("completed")}\n`), null, "nothing left: no output");
		assert.deepEqual(output("Wall time 1 seconds"), { code: "Wall time 1 seconds" }, "only a header at the start");
	});

	it("shows why a failed script without output failed, by its error diagnostics' words", () => {
		const cut: ToolCall = {
			...TOOL,
			status: "interrupted",
			diagnostics: [{ severity: "error", message: "A restart cut the call.", code: "interrupted" }],
		};
		assert.deepEqual(scriptOutput(cut), { code: "A restart cut the call." });
	});

	// Astra, round 1: the header's end took the script's own leading blank lines with it.
	it("keeps the script's own leading blank lines", () => {
		// `text("\n\nfirst line")`: the header, the newline joining the texts, then the script's own text.
		const output = scriptOutput({ ...TOOL, output: `${HEADER("completed")}\n\n\nfirst line` });
		assert.deepEqual(output, { code: "\n\nfirst line" });
	});
});

describe("code mode's card's description", () => {
	it("says why a failed script failed, else what a script is for", () => {
		const failed: ToolCall = {
			...TOOL,
			status: "error",
			output: `${HEADER("failed")}\npartial\nScript error:\nError: boom\n    at x\n\nNo tool calls were made.`,
		};
		assert.equal(codemodeWords.description!(failed), "Error: boom");
		const commented: ToolCall = { ...TOOL, args: { kind: "object", value: { code: "// Compare ports\nreturn 1" } } };
		assert.equal(codemodeWords.description!(commented), "Compare ports");
		assert.equal(codemodeWords.description!({ ...commented, status: "error", output: "" }), "Compare ports");
		assert.equal(codemodeWords.description!(TOOL), undefined);
	});
});

describe("a real script's result", () => {
	let t: TestServer;
	let h: TestHarness;

	beforeEach(async () => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [] }, context);
	});

	afterEach(async () => {
		try {
			await h?.close(context);
		} finally {
			await t?.close(context);
		}
	});

	/** Runs `code` as a script of the agents' next turn: its call as the page's card gets it from its result entry. */
	async function ran(code: string): Promise<ToolCall> {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await h.ask("go", context)).status, "done");
		const root = (await (await h.harness(context)).durable.conversation(ROOT_CONVERSATION_ID, context))!;
		const message = (await root.context(context)).messages.findLast((each) => each.role === "toolResult")!;
		const result = { model: [message], data: { diagnostics: [] } } as unknown as EntryRecord;
		const call: CallRef = {
			kind: "call",
			toolCall: "c1",
			name: "codemode",
			args: { code },
			entry: {} as EntryRecord,
			result,
		};
		return toolCallOf(call, undefined, undefined, message.isError ? "error" : "done", ids.session("s"));
	}

	// Opus, round 1: the header's strip is pinned to Durable's own text, not a copy of it.
	it("shows the script's own output, its leading blank lines too, without code mode's header", async () => {
		const tool = await ran('text("\\n\\nfirst line");');
		assert.match(tool.output, /^Script completed\n/, "Durable still writes its header");
		assert.deepEqual(scriptOutput(tool), { code: "\n\nfirst line" });
	});

	it("says why a failed script failed", async () => {
		const tool = await ran('text("partial"); throw new Error("boom");');
		assert.equal(tool.status, "error");
		assert.equal(codemodeWords.description!(tool), "Error: boom");
		assert.match(scriptOutput(tool)!.code, /^partial\nScript error:\nError: boom/);
	});
});

/** Code mode's header, as Durable writes it as the result's first text (the page joins the texts with a newline). */
const HEADER = (ended: "completed" | "failed") => `Script ${ended}\nWall time 0.1 seconds\nOutput:\n`;

/** A settled script call as its card's output gets it. */
const TOOL: ToolCall = { ...CALL, toolCall: "c1", output: "", images: [], diagnostics: [] };
