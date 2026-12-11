// The coding tools' cards' words (`coding-words.ts`): bash's "Ran" and "Searched" (and their present tense, a command's
// first line), its description (a failure's first line, else its last output line, Durable's diagnostics left out), its
// exit code and input; read's, write's and edit's verbs over the file's name, their descriptions (a failure's first
// line, else a read's image or lines, else the path) and inputs (none, the content in its language, the edits as a diff); and
// each tool's summary.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonObject } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { CallStatus, ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { bashWords, editWords, readWords, writeWords } from "../coding-words.ts";

/** A call of `name` with `args`, done with `output` unless `status` says otherwise. */
function call(name: string, args: JsonObject, output = "", status: CallStatus = "done"): ToolCall {
	return {
		name,
		args: { kind: "object", value: args },
		status,
		session: ids.session("s"),
		toolCall: "c1",
		output,
		images: [],
		diagnostics: [],
	};
}

/** Durable's text for a command that exited with `code`: its output, then the diagnostic. */
function exited(output: string, code: number): string {
	return `${output}\n\n<harness>\n[error] Command exited with code ${code}\n</harness>`;
}

describe("bash's card", () => {
	it("says it ran a command, or searched with a search command", () => {
		const ran = bashWords.describe!(call("bash", { command: "npm test" })).label;
		assert.deepEqual([ran.kind, ran.verb.key, ran.object], ["command", "cardRan", "npm test"]);
		const searched = bashWords.describe!(call("bash", { command: "rg theme.css" })).label;
		assert.deepEqual([searched.kind, searched.verb.key, searched.object], ["search", "cardSearched", "rg theme.css"]);
		// A word that only starts like a search command is none.
		assert.equal(bashWords.describe!(call("bash", { command: "finder x" })).label.kind, "command");
	});

	it("while it runs: running or searching, the command's first line", () => {
		const running = bashWords.running!(call("bash", { command: "cd a\nnpm test" }, "", "running"));
		assert.deepEqual([running.verb.key, running.object], ["cardRunning", "cd a"]);
		const searching = bashWords.running!(call("bash", { command: "  grep -r x ." }, "", "running"));
		assert.deepEqual([searching.kind, searching.verb.key], ["search", "cardSearching"]);
	});

	it("describes a success by its last line, a failure by its first, without Durable's diagnostics", () => {
		assert.equal(bashWords.description!(call("bash", { command: "ls" }, "a\nb\n\n")), "b");
		const failed = call("bash", { command: "npm test" }, exited("Error: boom\nat x", 1), "error");
		assert.equal(bashWords.description!(failed), "Error: boom");
		// No output of its own: Durable's error says what went wrong.
		const silent = {
			...call("bash", { command: "false" }, exited("", 1), "error"),
			diagnostics: [{ severity: "error", code: "exit_code", message: "Command exited with code 1" }] as const,
		};
		assert.equal(bashWords.description!(silent), "Command exited with code 1");
		assert.equal(bashWords.description!(call("bash", { command: "true" })), undefined);
	});

	it("names a nonzero exit's code, from Durable's diagnostic or its text; nothing for another failure", () => {
		const failure = bashWords.failure!(call("bash", { command: "x" }, exited("no", 2), "error"));
		assert.deepEqual([failure?.key, failure?.params], ["exitCode", [2]]);
		const diagnosed = {
			...call("bash", { command: "x" }, "no", "error"),
			diagnostics: [{ severity: "error", code: "exit_code", message: "Command exited with code 3" }] as const,
		};
		assert.deepEqual(bashWords.failure!(diagnosed)?.params, [3]);
		assert.equal(bashWords.failure!(call("bash", { command: "x" }, "Command timed out", "error")), undefined);
	});

	it("shows the command in bash, and counts commands", () => {
		assert.deepEqual(bashWords.input!(call("bash", { command: "npm test" })), { code: "npm test", language: "bash" });
		const summary = bashWords.summary!(2);
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranCommands", [2], 2]);
	});
});

describe("read's card", () => {
	it("says it read the file's name, reading while it runs", () => {
		const read = readWords.describe!(call("read", { path: "src/build.mjs" })).label;
		assert.deepEqual([read.kind, read.verb.key, read.object], ["read", "cardRead", "build.mjs"]);
		assert.equal(readWords.running!(call("read", { path: "a.ts" }, "", "running")).verb.key, "cardReading");
	});

	it("describes it as an image, by the lines it read (1-based), else by its path, or a failure's first line", () => {
		assert.equal(readWords.description!(call("read", { path: "src/a.ts" })), "src/a.ts");
		const lines = (args: JsonObject) => {
			const said = readWords.description!(call("read", { path: "src/a.ts", ...args }));
			return typeof said === "string" ? said : [said?.key, said?.params];
		};
		assert.deepEqual(lines({ offset: 3, limit: 18 }), ["readLines", [3, 20]]);
		assert.deepEqual(lines({ limit: 10 }), ["readLines", [1, 10]]);
		assert.deepEqual(lines({ offset: 40 }), ["readFrom", [40]]);
		const picture = { kind: "entry", entry: ids.entry(1), message: 0, part: 0 } as const;
		const image: ToolCall = {
			...call("read", { path: "a.png" }),
			images: [{ type: "image", mimeType: "image/png", ref: picture, width: 1, height: 1 }],
		};
		assert.equal((readWords.description!(image) as { key: string }).key, "readImage");
		const failed = call("read", { path: "a.ts" }, "ENOENT: no such file\nmore", "error");
		assert.equal(readWords.description!(failed), "ENOENT: no such file");
	});

	it("shows no input, and counts files", () => {
		assert.equal(readWords.input!(call("read", { path: "a.ts" })), null);
		const summary = readWords.summary!(3);
		assert.deepEqual([summary.message.key, summary.message.params], ["readFiles", [3]]);
	});
});

describe("write's card", () => {
	it("says it wrote the file's name, described by its path", () => {
		const written = call("write", { path: "src/a.ts", content: "x" });
		const label = writeWords.describe!(written).label;
		assert.deepEqual([label.kind, label.verb.key, label.object], ["edit", "cardWrote", "a.ts"]);
		assert.equal(writeWords.running!({ ...written, status: "running" }).verb.key, "cardWriting");
		assert.equal(writeWords.description!(written), "src/a.ts");
		assert.equal(writeWords.summary!(1).message.key, "wroteFiles");
	});

	it("shows the content in the file's language, none for an unknown extension", () => {
		assert.deepEqual(writeWords.input!(call("write", { path: "src/A.TSX", content: "x" })), {
			code: "x",
			language: "typescript",
		});
		assert.deepEqual(writeWords.input!(call("write", { path: "notes.txt", content: "x" })), { code: "x" });
		assert.deepEqual(writeWords.input!(call("write", { path: ".env", content: "x" })), { code: "x" });
	});
});

describe("edit's card", () => {
	it("says it edited the file's name, described by its path or a failure's first line", () => {
		const edited = call("edit", { path: "src/a.ts", edits: [] });
		const label = editWords.describe!(edited).label;
		assert.deepEqual([label.verb.key, label.object], ["cardEdited", "a.ts"]);
		assert.equal(editWords.running!({ ...edited, status: "running" }).verb.key, "cardEditing");
		assert.equal(editWords.description!(edited), "src/a.ts");
		assert.equal(
			editWords.description!({ ...edited, status: "error", output: "Could not find x" }),
			"Could not find x",
		);
		assert.equal(editWords.summary!(2).message.key, "editedFiles");
	});

	it("shows its replacements as a diff, the single old and new text too", () => {
		const edits = [
			{ oldText: "a\nb", newText: "c" },
			{ oldText: "d", newText: "e\nf" },
		];
		assert.deepEqual(editWords.input!(call("edit", { path: "a.ts", edits })), {
			code: "@@\n-a\n-b\n+c\n@@\n-d\n+e\n+f",
			language: "diff",
		});
		assert.deepEqual(editWords.input!(call("edit", { path: "a.ts", oldText: "x", newText: "y" })), {
			code: "@@\n-x\n+y",
			language: "diff",
		});
		assert.equal(editWords.input!(call("edit", { path: "a.ts", edits: [{ oldText: 1 }] })), null);
	});
});
