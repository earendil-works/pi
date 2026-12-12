// The coding tools' cards' words (`coding-words.ts`): bash's "Ran" and "Searched" (and their present tense, a command's
// first line), its description (a failure's first line, else its last output line; without output, Durable's error),
// its exit code and no input (its terminal block shows the command); read's, write's and edit's verbs over the file's
// name, their descriptions (a failure's first line, a missing or refused file or a folder in their words, else a read's
// image or lines, else the path), inputs (none, the content in its language, the edits as a diff) and outputs (a done
// edit's changes as Durable's diff, else a write's and an edit's error only, never their sentence); and each tool's
// summary.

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

/** A failed call of `name` with `args`: its own `output` and Durable's error `diagnostic` (`code`, `message`). */
function failedCall(name: string, args: JsonObject, output: string, code: string, message: string): ToolCall {
	return { ...call(name, args, output, "error"), diagnostics: [{ severity: "error", code, message }] };
}

/** bash's call of `command` that exited with `code` after its `output`. */
function exited(command: string, output: string, code: number): ToolCall {
	return failedCall("bash", { command }, output, "exit_code", `Command exited with code ${code}`);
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

	it("describes a success by its last line, a failure by its first, else by Durable's error", () => {
		assert.equal(bashWords.description!(call("bash", { command: "ls" }, "a\nb\n\n")), "b");
		assert.equal(bashWords.description!(exited("npm test", "Error: boom\nat x", 1)), "Error: boom");
		// No output of its own: Durable's error says what went wrong.
		assert.equal(bashWords.description!(exited("false", "", 1)), "Command exited with code 1");
		assert.equal(bashWords.description!(call("bash", { command: "true" })), undefined);
	});

	it("names a nonzero exit's code from Durable's diagnostic; nothing for another failure", () => {
		const failure = bashWords.failure!(exited("x", "no", 2));
		assert.deepEqual([failure?.key, failure?.params], ["exitCode", [2]]);
		const timedOut = failedCall("bash", { command: "x" }, "", "tool_error", "Command timed out after 5 seconds");
		assert.equal(bashWords.failure!(timedOut), undefined);
	});

	it("shows no input of its own (its terminal block shows the command), and counts commands", () => {
		assert.equal(bashWords.input!(call("bash", { command: "npm test" })), null);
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
		const failed = failedCall("read", { path: "a.ts" }, "", "tool_error", "Offset 40 is beyond end of file\nmore");
		assert.equal(readWords.description!(failed), "Offset 40 is beyond end of file");
	});

	it("says a missing file, a refused one and a folder in its words, with the path the call named", () => {
		const said = (message: string) => {
			const line = readWords.description!(
				failedCall("read", { path: "server/secrets.json" }, "", "tool_error", message),
			);
			return typeof line === "string" ? line : [line?.key, line?.params];
		};
		const missing = ["noSuchFile", ["server/secrets.json"]];
		assert.deepEqual(said("ENOENT: no such file or directory, open '/home/kim/server/secrets.json'"), missing);
		assert.deepEqual(said("No such file or directory (os error 2)"), missing);
		assert.deepEqual(said("EACCES: permission denied, open '/x'"), ["noPermission", ["server/secrets.json"]]);
		assert.deepEqual(said("EISDIR: illegal operation on a directory, read"), ["isFolder", ["server/secrets.json"]]);
		assert.equal(said("Read failed"), "Read failed");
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

	it("shows no output but an error: never the tool's sentence", () => {
		assert.equal(
			writeWords.output!(call("write", { path: "a.ts", content: "x" }, "Successfully wrote to a.ts")),
			null,
		);
		const failed = failedCall("write", { path: "a.ts", content: "x" }, "", "tool_error", "EACCES: permission denied");
		assert.deepEqual(writeWords.output!(failed), { code: "EACCES: permission denied" });
	});
});

describe("edit's card", () => {
	it("says it edited the file's name, described by its path or a failure's first line", () => {
		const edited = call("edit", { path: "src/a.ts", edits: [] });
		const label = editWords.describe!(edited).label;
		assert.deepEqual([label.verb.key, label.object], ["cardEdited", "a.ts"]);
		assert.equal(editWords.running!({ ...edited, status: "running" }).verb.key, "cardEditing");
		assert.equal(editWords.description!(edited), "src/a.ts");
		const unmatched = failedCall("edit", { path: "src/a.ts", edits: [] }, "", "tool_error", "Could not find x");
		assert.equal(editWords.description!(unmatched), "Could not find x");
		const missing = failedCall("edit", { path: "src/a.ts", edits: [] }, "", "tool_error", "ENOENT: no such file");
		assert.equal((editWords.description!(missing) as { key: string }).key, "noSuchFile");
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

	it("done, shows what changed (Durable's diff) as its output and no input; failed, its replacements and its error", () => {
		const edits = [{ oldText: "a", newText: "b" }];
		const diff = "  1 x\n- 2 a\n+ 2 b";
		const done: ToolCall = {
			...call("edit", { path: "a.ts", edits }, "Successfully replaced 1 block(s) in a.ts."),
			details: { diff, patch: "", firstChangedLine: 2 },
		};
		assert.equal(editWords.input!(done), null);
		assert.deepEqual(editWords.output!(done), { code: diff, language: "diff" });
		// Without Durable's diff: nothing, never the tool's sentence.
		assert.equal(
			editWords.output!(call("edit", { path: "a.ts", edits }, "Successfully replaced 1 block(s) in a.ts.")),
			null,
		);
		const failed = failedCall("edit", { path: "a.ts", edits }, "", "tool_error", "Could not find the exact text");
		assert.deepEqual(editWords.input!(failed), { code: "@@\n-a\n+b", language: "diff" });
		assert.deepEqual(editWords.output!(failed), { code: "Could not find the exact text" });
		assert.equal(editWords.output!({ ...done, status: "running" }), null, "running: nothing yet");
	});
});
