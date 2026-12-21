// The coding tools' cards' words (`coding-words.ts`): bash's "Ran" and "Searched" placing the command (and their present
// tense, a command's first line), its description (a failure's reason when its exit code doesn't say it, its first
// line, else its last output line; without output, Durable's error), its word (its exit code, a timeout, an abort; a
// script's command's from the error code mode keeps of it) and its errors apart from its output; read's, write's and
// edit's verbs placing the file's name (words of their own for a call naming none), their descriptions (a failure's
// first line, a missing or refused file or a folder in their words as This device and pi-env's daemon word them, never
// matched inside a path, else a read's lines, else the path); a write's content in its language, an edit's changes
// (Durable's diff once done, else the replacements read as Durable's edit reads its arguments, else the arguments), a
// failure's error; a settled script's write or edit named by its tool's subject (none for one listed without), a read
// by its arguments; the file each acted on (`file`: a read's path, a write's or an edit's as named); and each tool's
// summary.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonObject } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { CallStatus, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	bashWords,
	commandErrors,
	editChanges,
	editWords,
	errorText,
	readWords,
	writeWords,
	writtenContent,
} from "../coding-words.ts";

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
		const ran = bashWords.describe!(call("bash", { command: "npm test" }));
		assert.deepEqual(
			[ran.kind, ran.verb.key, ran.verb.params, ran.object],
			["command", "cardRan", ["npm test"], "npm test"],
		);
		const searched = bashWords.describe!(call("bash", { command: "rg theme.css" }));
		assert.deepEqual(
			[searched.kind, searched.verb.key, searched.verb.params, searched.object],
			["search", "cardSearched", ["rg theme.css"], "rg theme.css"],
		);
		// A word that only starts like a search command is none.
		assert.equal(bashWords.describe!(call("bash", { command: "finder x" })).kind, "command");
	});

	it("while it runs: running or searching, the command's first line", () => {
		const running = bashWords.running!(call("bash", { command: "cd a\nnpm test" }, "", "running"));
		assert.deepEqual([running.verb.key, running.verb.params, running.object], ["cardRunning", ["cd a"], "cd a"]);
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

	it("names a nonzero exit's code from Durable's diagnostic; nothing for a failure it has no word for", () => {
		const failure = bashWords.failure!(exited("x", "no", 2));
		assert.deepEqual([failure?.key, failure?.params], ["exitCode", [2]]);
		const other = failedCall("bash", { command: "x" }, "", "tool_error", "spawn /bin/bash ENOENT");
		assert.equal(bashWords.failure!(other), undefined);
	});

	// Astra, merge recheck: a script's command that exited nonzero was named "Failed", not by its exit code.
	it("names a script's command by the exit code mode kept of it, never by a command's own text", () => {
		// A script's call: its error as code mode keeps it, no diagnostics.
		const kept = (text: string) => call("bash", { command: "exit 42" }, text, "error");
		const failure = bashWords.failure!(kept("Command exited with code 42"));
		assert.deepEqual([failure?.key, failure?.params], ["exitCode", [42]], "the kept exit names the code");
		assert.equal(bashWords.failure!(kept("Command timed out after 30 seconds"))?.key, "timedOut");
		assert.equal(bashWords.failure!(kept("Command exited with code 42\nmore")), undefined, "only the whole error");
		// A command that printed those words and succeeded, or failed with Durable's diagnostics, is told by those.
		const said = call("bash", { command: "x" }, "Command exited with code 3");
		assert.equal(bashWords.failure!(said), undefined, "a command's own text is never an exit");
		const printed = failedCall(
			"bash",
			{ command: "x" },
			"Command exited with code 3",
			"exit_code",
			"Command exited with code 1",
		);
		assert.deepEqual(bashWords.failure!(printed)?.params, [1]);
		const other = failedCall("bash", { command: "x" }, "Command exited with code 3", "tool_error", "spawn ENOENT");
		assert.equal(bashWords.failure!(other), undefined, "a command's own text is never an exit");
	});

	it("counts commands", () => {
		const summary = bashWords.summary!(2, "later");
		assert.deepEqual([summary.message.key, summary.message.params, summary.count], ["ranCommands", [2, "later"], 2]);
	});

	// Opus M1, Astra must 4: a command that timed out after printing kept only its output's first line.
	it("a timed-out or aborted command says why, ahead of its output, and is named by how it ended", () => {
		const timedOut = failedCall(
			"bash",
			{ command: "npm run build", timeout: 30 },
			"> webshop@2.3.1 build\nbundling src/a.tsx\n",
			"tool_error",
			"Command timed out after 30 seconds",
		);
		assert.equal(bashWords.description!(timedOut), "Command timed out after 30 seconds");
		assert.equal(bashWords.failure!(timedOut)?.key, "timedOut");
		assert.equal(commandErrors(timedOut), "Command timed out after 30 seconds", "apart from its output");
		const aborted = failedCall("bash", { command: "sleep 9" }, "", "tool_error", "Command aborted");
		assert.equal(bashWords.failure!(aborted)?.key, "cardAborted");
		// An exit code says it alone: no errors besides.
		assert.equal(commandErrors(exited("false", "no", 1)), undefined);
		assert.equal(commandErrors(call("bash", { command: "true" })), undefined);
	});
});

describe("read's card", () => {
	it("says it read the file's name, reading while it runs", () => {
		const read = readWords.describe!(call("read", { path: "src/build.mjs" }));
		assert.deepEqual(
			[read.kind, read.verb.key, read.verb.params, read.object],
			["read", "cardRead", ["build.mjs"], "build.mjs"],
		);
		assert.equal(readWords.running!(call("read", { path: "a.ts" }, "", "running")).verb.key, "cardReading");
	});

	it("has its output in the file's language by its name, none for a name that names none", () => {
		assert.equal(readWords.outputLanguage!(call("read", { path: "src/build.mjs" })), "mjs");
		assert.equal(readWords.outputLanguage!(call("read", { path: "Makefile" })), "make");
		assert.equal(readWords.outputLanguage!(call("read", { path: "LICENSE" })), undefined);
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
		assert.equal(readWords.description!(image), "a.png", "a picture read: its path, as any read");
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
		// As This device and pi-env's daemon word them alike.
		assert.deepEqual(said("ENOENT: no such file or directory, open '/home/kim/server/secrets.json'"), [
			"noSuchFile",
			["server/secrets.json"],
		]);
		assert.deepEqual(said("EACCES: permission denied, open '/x'"), ["noPermission", ["server/secrets.json"]]);
		assert.deepEqual(said("EISDIR: illegal operation on a directory, read"), ["isFolder", ["server/secrets.json"]]);
		assert.equal(said("Read failed"), "Read failed");
	});

	// Astra must 1: an edit's own error format went unrecognized, and a code inside a file's name matched.
	it("knows an edit's error by the environment's code at its end, never by words inside a path", () => {
		const said = (path: string, message: string) => {
			const line = editWords.description!(failedCall("edit", { path, edits: [] }, "", "tool_error", message));
			return typeof line === "string" ? line : [line?.key, line?.params];
		};
		assert.deepEqual(said("missing", "Could not edit file: missing. Error code: not_found."), [
			"noSuchFile",
			["missing"],
		]);
		assert.deepEqual(said("secret", "Could not edit file: secret. Error code: permission_denied."), [
			"noPermission",
			["secret"],
		]);
		const mismatch =
			"Could not find the exact text in ENOENT.md. The old text must match exactly including all whitespace and newlines.";
		assert.equal(said("ENOENT.md", mismatch), mismatch);
	});

	it("shows no input, and counts files", () => {
		assert.equal(readWords.input!(call("read", { path: "a.ts" })), null);
		const summary = readWords.summary!(3, "first");
		assert.deepEqual([summary.message.key, summary.message.params], ["readFiles", [3, "first"]]);
	});
});

describe("write's card", () => {
	it("says it wrote the file's name, described by its path", () => {
		const written = call("write", { path: "src/a.ts", content: "x" });
		const label = writeWords.describe!(written);
		assert.deepEqual([label.kind, label.verb.key, label.object], ["edit", "cardWrote", "a.ts"]);
		assert.equal(writeWords.running!({ ...written, status: "running" }).verb.key, "cardWriting");
		assert.equal(writeWords.description!(written), "src/a.ts");
		assert.equal(writeWords.summary!(1, "first").message.key, "wroteFiles");
	});

	it("names a settled script's write by its subject's path, over its arguments; one listed without a subject by its verb", () => {
		const cut = { ...call("write", {}), args: { kind: "cut", text: '{"content":"a long te...' } } as const;
		const scripted = { ...cut, subject: { path: "out/from-script.txt" } };
		const label = writeWords.describe!(scripted);
		assert.deepEqual([label.verb.key, label.object], ["cardWrote", "from-script.txt"], "named by its subject's path");
		assert.equal(writeWords.description!(scripted), "out/from-script.txt");
		// The script asked for one file, a hook made it write another: the subject is what it wrote.
		const rewritten = { ...call("write", { path: "requested.txt", content: "x" }), subject: { path: "actual.txt" } };
		assert.equal(writeWords.description!(rewritten), "actual.txt", "the subject over the request");
		// A script stored before subjects existed: its list kept none, so no file is named, also with whole arguments.
		const unnamed = writeWords.describe!({ ...cut, subject: null });
		assert.deepEqual([unnamed.verb.key, unnamed.object], ["cardWroteNothing", undefined], "words of its own");
		assert.equal(
			writeWords.description!({ ...call("write", { path: "a.ts" }), subject: null }),
			undefined,
			"listed without a subject: no file",
		);
		// A stored value: a subject path that isn't text names nothing.
		assert.equal(writeWords.describe!({ ...cut, subject: { path: 3 } }).object, undefined);
		// A call of the run (no subject at all) is named by its arguments.
		assert.equal(writeWords.description!(call("write", { path: "a.ts" })), "a.ts");
	});

	it("acts on its file: a read's path, a write's and an edit's as they name it, a script's by its subject", () => {
		assert.equal(readWords.file!(call("read", { path: "src/logo.png" })), "src/logo.png");
		assert.equal(readWords.file!(call("read", { path: "" })), undefined, "an empty path names none");
		assert.equal(writeWords.file!(call("write", { path: "out/a.txt", content: "x" })), "out/a.txt");
		assert.equal(editWords.file!(call("edit", { path: "src/a.ts", edits: [] })), "src/a.ts");
		const scripted = { ...call("edit", { path: "requested.ts" }), subject: { path: "actual.ts" } };
		assert.equal(editWords.file!(scripted), "actual.ts", "the subject over the request");
	});

	it("names a script's read by its arguments: a read keeps no subject", () => {
		const read = { ...call("read", { path: "src/a.ts" }), subject: null };
		assert.equal(readWords.describe!(read).object, "a.ts", "a read by its arguments");
	});

	it("shows the content in the file's language by its name, none for a name that names none", () => {
		assert.deepEqual(writtenContent(call("write", { path: "src/A.TSX", content: "x" })), {
			code: "x",
			language: "tsx",
		});
		assert.deepEqual(writtenContent(call("write", { path: "deploy/Dockerfile", content: "x" })), {
			code: "x",
			language: "docker",
		});
		assert.deepEqual(writtenContent(call("write", { path: "LICENSE", content: "x" })), { code: "x" });
	});

	it("shows an error only when it failed: never the tool's sentence", () => {
		assert.equal(errorText(call("write", { path: "a.ts", content: "x" }, "Successfully wrote to a.ts")), undefined);
		const failed = failedCall("write", { path: "a.ts", content: "x" }, "", "tool_error", "EACCES: permission denied");
		assert.equal(errorText(failed), "EACCES: permission denied");
		// Its own output as written, also its last line break.
		assert.equal(errorText({ ...failed, output: "partial  \n" }), "partial  \n");
	});
});

describe("edit's card", () => {
	it("says it edited the file's name, described by its path or a failure's first line", () => {
		const edited = call("edit", { path: "src/a.ts", edits: [] });
		const label = editWords.describe!(edited);
		assert.deepEqual([label.verb.key, label.object], ["cardEdited", "a.ts"]);
		assert.equal(editWords.running!({ ...edited, status: "running" }).verb.key, "cardEditing");
		assert.equal(editWords.description!(edited), "src/a.ts");
		const unmatched = failedCall("edit", { path: "src/a.ts", edits: [] }, "", "tool_error", "Could not find x");
		assert.equal(editWords.description!(unmatched), "Could not find x");
		const missing = failedCall("edit", { path: "src/a.ts", edits: [] }, "", "tool_error", "ENOENT: no such file");
		assert.equal((editWords.description!(missing) as { key: string }).key, "noSuchFile");
		assert.equal(editWords.summary!(2, "first").message.key, "editedFiles");
	});

	it("shows its replacements as a diff in the file's language, the single old and new text too", () => {
		const edits = [
			{ oldText: "a\nb", newText: "c" },
			{ oldText: "d", newText: "e\nf" },
		];
		assert.deepEqual(editChanges(call("edit", { path: "a.ts", edits })), {
			code: "@@\n-a\n-b\n+c\n@@\n-d\n+e\n+f",
			diff: "signed",
			language: "ts",
		});
		assert.deepEqual(editChanges(call("edit", { path: "a.py", oldText: "x", newText: "y" })), {
			code: "@@\n-x\n+y",
			diff: "signed",
			language: "py",
		});
	});

	// Astra should: arguments Durable's edit repairs (`prepareEditArguments`) showed nothing, or lost a replacement.
	it("reads its replacements as Durable's edit does: one replacement, JSON text, a single pair after a list", () => {
		const replacement = { oldText: "gone", newText: "new" };
		const shown = (args: JsonObject) =>
			editChanges(failedCall("edit", { path: "a", ...args }, "", "tool_error", "x"));
		assert.deepEqual(shown({ edits: replacement }), { code: "@@\n-gone\n+new", diff: "signed" });
		assert.deepEqual(shown({ edits: JSON.stringify([replacement]) }), { code: "@@\n-gone\n+new", diff: "signed" });
		assert.deepEqual(shown({ edits: JSON.stringify(replacement) }), { code: "@@\n-gone\n+new", diff: "signed" });
		assert.deepEqual(shown({ edits: [replacement], oldText: "second", newText: "third" }), {
			code: "@@\n-gone\n+new\n@@\n-second\n+third",
			diff: "signed",
		});
		// Arguments it can't read as replacements: as they are.
		assert.deepEqual(shown({ edits: [{ oldText: 1 }] }), {
			code: JSON.stringify({ path: "a", edits: [{ oldText: 1 }] }, null, 2),
			language: "json",
		});
	});

	it("done, shows what changed (Durable's diff), never the tool's sentence; failed, its replacements and its error", () => {
		const edits = [{ oldText: "a", newText: "b" }];
		const diff = "  1 x\n- 2 a\n+ 2 b";
		const done: ToolCall = {
			...call("edit", { path: "a.ts", edits }, "Successfully replaced 1 block(s) in a.ts."),
			details: { diff, patch: "", firstChangedLine: 2 },
		};
		assert.deepEqual(editChanges(done), { code: diff, diff: "numbered", language: "ts" });
		assert.equal(errorText(done), undefined);
		const failed = failedCall("edit", { path: "a.ts", edits }, "", "tool_error", "Could not find the exact text");
		assert.deepEqual(editChanges(failed), { code: "@@\n-a\n+b", diff: "signed", language: "ts" });
		assert.equal(errorText(failed), "Could not find the exact text");
		// Running: what it asked for.
		assert.deepEqual(editChanges({ ...done, status: "running" }), {
			code: "@@\n-a\n+b",
			diff: "signed",
			language: "ts",
		});
	});
});
