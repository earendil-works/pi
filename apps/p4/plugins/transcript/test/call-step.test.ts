// A call's step (`call-step.ts`): its input, from arguments kept only cut (a settled script's long call) their cut
// text whatever its card would make of whole ones, else its card's, else its arguments as JSON; its output in its
// card's `outputLanguage` unless it failed; and the lines an opened
// step says after its parts (`stepLines`), every place, part, status and output against its table, a call's pictures
// counting as its output (`outputShown`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	outputShown,
	type StepLines,
	type StepOutputShown,
	type StepPart,
	type StepPlace,
	stepInput,
	stepLines,
	stepOutput,
} from "../call-step.ts";
import type { CallStatus, ToolCall, ToolCard } from "../contract.web.ts";

/** A bash call as its step gets it. */
const CALL: ToolCall = {
	name: "bash",
	args: { kind: "object", value: { command: "ls" } },
	status: "done",
	session: ids.session("s"),
	toolCall: "c1/c1",
	output: "",
	images: [],
	diagnostics: [],
};

/** A card's input as bash's: the `command` argument, in bash (empty when it can't read one). */
const BASH: ToolCard = {
	input: (call) => ({
		code: call.args.kind === "object" && typeof call.args.value.command === "string" ? call.args.value.command : "",
		language: "bash",
	}),
};

describe("a call's step input", () => {
	it("is its card's from whole arguments, else its arguments as JSON", () => {
		assert.deepEqual(stepInput(BASH, CALL), { code: "ls", language: "bash" });
		assert.deepEqual(stepInput(undefined, CALL), { code: '{\n  "command": "ls"\n}', language: "json" });
		assert.equal(stepInput(undefined, { ...CALL, args: { kind: "object", value: {} } }), null);
	});

	// Astra, round 1: a settled script's bash call longer than code mode's preview showed an empty Input.
	it("is the cut text of arguments kept only cut, whatever the card", () => {
		const text = `{"command":"echo ${"word ".repeat(40)}`;
		const cut: ToolCall = { ...CALL, args: { kind: "cut", text } };
		assert.deepEqual(stepInput(BASH, cut), { code: text });
		assert.deepEqual(stepInput(undefined, cut), { code: text });
	});
});

describe("a call's step output", () => {
	const READ: ToolCard = { outputLanguage: () => "ts" };
	const read: ToolCall = { ...CALL, name: "read", output: "export const a = 1;\n" };

	it("is its text in its card's output language, plain without one", () => {
		assert.deepEqual(stepOutput(READ, read), { code: "export const a = 1;", language: "ts" });
		assert.deepEqual(stepOutput(undefined, read), { code: "export const a = 1;" });
		assert.deepEqual(stepOutput({ outputLanguage: () => undefined }, read), { code: "export const a = 1;" });
	});

	it("is a failure's error in words, never in the language", () => {
		for (const status of ["error", "interrupted"] as const)
			assert.deepEqual(
				stepOutput(READ, { ...read, status, output: "ENOENT: no such file" }),
				{ code: "ENOENT: no such file" },
				"a failure's error in no language",
			);
	});

	it("is the card's own output as it gives it", () => {
		const own: ToolCard = { output: () => ({ code: "own" }), outputLanguage: () => "ts" };
		assert.deepEqual(stepOutput(own, read), { code: "own" });
	});
});

/** A row of `stepLines`' table: each of its cells the values it holds (`ANY`: every one), and the lines it says. */
type Row = {
	readonly place: readonly StepPlace[];
	readonly part: readonly StepPart[];
	readonly status: readonly CallStatus[];
	readonly output: readonly StepOutputShown[];
	readonly lines: StepLines;
};

const PLACES: readonly StepPlace[] = ["run", "script"];
const PARTS: readonly StepPart[] = ["none", "own", "reused"];
const STATUSES: readonly CallStatus[] = ["pending", "running", "parked", "done", "error", "interrupted", "cancelled"];
const OUTPUTS: readonly StepOutputShown[] = ["shown", "none", "declined"];
const OVER: readonly CallStatus[] = ["done", "error", "interrupted", "cancelled"];
const UNDER_WAY: readonly CallStatus[] = ["pending", "running"];

/** The lines a row says. */
const WAITING: StepLines = { status: "statusParked", note: undefined };
const RUNNING: StepLines = { status: "runningNow", note: undefined };
const QUIET: StepLines = { status: undefined, note: undefined };

/** `stepLines`' table, row by row as its doc comment writes it. */
const TABLE: readonly Row[] = [
	{ place: PLACES, part: PARTS, status: ["parked"], output: OUTPUTS, lines: WAITING },
	{ place: PLACES, part: ["none"], status: UNDER_WAY, output: ["none", "declined"], lines: RUNNING },
	{ place: PLACES, part: ["none"], status: UNDER_WAY, output: ["shown"], lines: QUIET },
	{ place: PLACES, part: ["own", "reused"], status: UNDER_WAY, output: OUTPUTS, lines: QUIET },
	{ place: PLACES, part: PARTS, status: OVER, output: ["shown"], lines: QUIET },
	{ place: PLACES, part: PARTS, status: OVER, output: ["declined"], lines: QUIET },
	{ place: PLACES, part: ["own"], status: OVER, output: ["none"], lines: QUIET },
	{ place: ["run"], part: ["none"], status: OVER, output: ["none"], lines: { status: undefined, note: "noOutput" } },
	{
		place: ["script"],
		part: ["none", "reused"],
		status: OVER,
		output: ["none"],
		lines: { status: undefined, note: "outputNotKept" },
	},
];

describe("an opened step's lines", () => {
	it("say what the table says for every place, part, status and output", () => {
		for (const place of PLACES)
			for (const part of PARTS)
				for (const status of STATUSES)
					for (const output of OUTPUTS) {
						// A call of the run draws no reused part: only a script's call reuses its card's `Detail`.
						if (place === "run" && part === "reused") continue;
						const at = `${place}, ${part}, ${status}, ${output}`;
						const rows = TABLE.filter(
							(row) =>
								row.place.includes(place) &&
								row.part.includes(part) &&
								row.status.includes(status) &&
								row.output.includes(output),
						);
						assert.equal(rows.length, 1, `one row of the table holds ${at}`);
						assert.deepEqual(stepLines(place, status, part, output), rows[0]!.lines, at);
					}
	});

	// Astra and Opus, merge recheck: a call of the run's own part was followed by "No output.", a parked script's call
	// drawn by a part said no "Waiting", and a script's call's own part was followed by the not-kept note.
	it("add nothing after a card's own part once over; Waiting whatever draws", () => {
		assert.deepEqual(stepLines("run", "interrupted", "own", "none"), QUIET, "nothing after a call of the run's part");
		assert.deepEqual(stepLines("run", "error", "own", "none"), QUIET);
		assert.deepEqual(stepLines("script", "done", "own", "none"), QUIET, "nothing after a script's call's part");
		assert.deepEqual(stepLines("script", "parked", "reused", "none"), WAITING, "a parked call waits");
		assert.deepEqual(stepLines("script", "done", "reused", "none").note, "outputNotKept");
	});

	// Astra and Opus, merge recheck: a read of a picture, its picture and no text, was taken for no output.
	it("count a call's pictures as its output, as its text", () => {
		const picture: ToolCall["images"][number] = {
			type: "image",
			mimeType: "image/png",
			ref: { kind: "entry", entry: ids.entry(9), message: 0, part: 0 },
			width: null,
			height: null,
		};
		const image: ToolCall = { ...CALL, name: "read", output: "", images: [picture] };
		assert.equal(outputShown(undefined, image, null), "shown", "a picture alone is the output");
		assert.deepEqual(stepLines("run", "done", "none", outputShown(undefined, image, null)), QUIET);
		assert.equal(outputShown(undefined, CALL, { code: "ls" }), "shown");
		assert.equal(outputShown(undefined, CALL, null), "none");
		assert.equal(outputShown({ output: () => null }, CALL, null), "declined");
	});
});
