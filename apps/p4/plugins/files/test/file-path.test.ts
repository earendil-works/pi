// A path an answer wrote as the file mention it names (`file-path.ts`), over a stand-in `Files`: placed from its form
// alone, asking nothing (a folder's by its slash at its end); checked as the tools place it (full; relative in the
// working folder, else home; `~/…` in home), a subject only once the machine answers;
// the machine's "not there" names nothing; any other failure rejects, a machine unreachable for a moment too (page audit
// P3: it was a miss for good); a path no subject can hold is never asked; a subject is the path the machine answered,
// none for one no subject can hold. On a Windows machine the same by its rules: `~\…` in home, `\` or `/` between names.
// Each ask goes through the reader's run, here one answering a refusal's message as its words. A folder's chip is
// labelled as a folder's mention, a file's as written.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { actionOverlap } from "../../../test/action-overlap.ts";
import type { FileEntry } from "../contract.ts";
import { filePathReading } from "../file-path.ts";
import { messages } from "../messages.ts";

const MACHINE = "machine-1" as MachineId;

/** The machine's home in every case. */
const HOME = "/home/anna";

/** The reader's latest run: a refusal's words are its message. */
const RUN = () => actionOverlap;

/**
 * A stand-in `Files` whose machine has the files `existing` (a path ending in a slash: a folder); `failing` fails the
 * first ask with that error (a lost link, or the server's refusal of an unreachable machine).
 */
function files(existing: readonly string[], options: { failing?: unknown } = {}) {
	const asked: string[] = [];
	let failing = options.failing;
	return {
		asked,
		info: async ({ path }: { path: string }): Promise<FileEntry> => {
			asked.push(path);
			if (failing !== undefined) {
				const error = failing;
				failing = undefined;
				throw error;
			}
			const folder = existing.includes(`${path}/`);
			if (!existing.includes(path) && !folder)
				throw invalid("args", `files: ${path} not found`, { message: messages.message("notFound") });
			const kind = folder ? "directory" : "file";
			return { name: path.split("/").at(-1)!, path, kind, size: 1, modified: 0 } as FileEntry;
		},
	};
}

/** The reading's check: what a press asks of the machine. */
function filePathRead(...args: Parameters<typeof filePathReading>) {
	return filePathReading(...args).check;
}

/** The subject a check found, without its label. */
function subjectOf(found: Awaited<ReturnType<ReturnType<typeof filePathRead>>>) {
	return found?.subject;
}

describe("a written path", () => {
	it("names a file once the machine has it: full, relative in the working folder, or in home", async () => {
		const held = files(["/work/src/app.ts", "/home/anna/notes.md", "/tmp/x.txt"]);
		const read = filePathRead(held, MACHINE, "/work", HOME, RUN);
		assert.deepEqual(subjectOf(await read("src/app.ts")), { machine: MACHINE, path: "/work/src/app.ts" });
		assert.deepEqual(subjectOf(await read("~/notes.md")), { machine: MACHINE, path: "/home/anna/notes.md" });
		assert.deepEqual(subjectOf(await read("/tmp/./x.txt")), { machine: MACHINE, path: "/tmp/x.txt" });
		assert.deepEqual(subjectOf(await filePathRead(held, MACHINE, undefined, HOME, RUN)("notes.md")), {
			machine: MACHINE,
			path: "/home/anna/notes.md",
		});
	});

	it("names the file as the machine answered it, its spelling, whatever the case written", async () => {
		// Astra B, round 1: the subject kept the written `c:\work\a.md` where the machine spells `C:\Work\A.md`.
		const held = {
			info: async () => ({ name: "A.md", path: "C:\\Work\\A.md", kind: "file", size: 1, modified: 0 }) as FileEntry,
		};
		assert.deepEqual(
			subjectOf(await filePathRead(held, MACHINE, "C:\\Work", "C:\\Users\\anna", RUN)("c:/work/a.md")),
			{ machine: MACHINE, path: "C:\\Work\\A.md" },
			"the machine's spelling",
		);
	});

	it("names nothing for a file the machine answers past what a mention carries", async () => {
		// Astra A and B, round 2: a short link's 4,511-character target became an invalid subject.
		const long = `C:\\${"projects\\".repeat(500)}file.txt`;
		const held = {
			info: async () => ({ name: "file.txt", path: long, kind: "file", size: 1, modified: 0 }) as FileEntry,
		};
		assert.equal(await filePathRead(held, MACHINE, "C:\\", "C:\\", RUN)("C:/link"), undefined, "no invalid subject");
	});

	it("names a file on a Windows machine by its rules: full, relative, `~/` or `~\\` in home", async () => {
		const home = "C:\\Users\\anna";
		const held = files(["C:\\work\\src\\app.ts", "C:\\Users\\anna\\notes.md"]);
		const read = filePathRead(held, MACHINE, "C:\\work", home, RUN);
		const app = { machine: MACHINE, path: "C:\\work\\src\\app.ts" };
		assert.deepEqual(subjectOf(await read("src\\app.ts")), app);
		assert.deepEqual(subjectOf(await read("src/app.ts")), app);
		assert.deepEqual(subjectOf(await read("C:/work/src/app.ts")), app);
		assert.deepEqual(subjectOf(await read("~\\notes.md")), { machine: MACHINE, path: "C:\\Users\\anna\\notes.md" });
		assert.deepEqual(subjectOf(await read("~/notes.md")), { machine: MACHINE, path: "C:\\Users\\anna\\notes.md" });
	});

	it("names the file as the machine answered it, its spelling, whatever the case written", async () => {
		// Astra B, ERNDL-1769 round 1: the subject kept the written `c:\work\a.md` where the machine spells `C:\Work\A.md`.
		const held = {
			info: async () => ({ name: "A.md", path: "C:\\Work\\A.md", kind: "file", size: 1, modified: 0 }) as FileEntry,
		};
		assert.deepEqual(
			subjectOf(await filePathRead(held, MACHINE, "C:\\Work", "C:\\Users\\anna", RUN)("c:/work/a.md")),
			{ machine: MACHINE, path: "C:\\Work\\A.md" },
			"the machine's spelling",
		);
	});

	it("names nothing for a file the machine answers past what a mention carries", async () => {
		// Astra A and B, ERNDL-1769 round 2: a short link's 4,511-character target became an invalid subject.
		const long = `C:\\${"projects\\".repeat(500)}file.txt`;
		const held = {
			info: async () => ({ name: "file.txt", path: long, kind: "file", size: 1, modified: 0 }) as FileEntry,
		};
		assert.equal(await filePathRead(held, MACHINE, "C:\\", "C:\\", RUN)("C:/link"), undefined, "no invalid subject");
	});

	it("names nothing the machine says isn't there", async () => {
		const held = files([]);
		assert.equal(await filePathRead(held, MACHINE, "/work", HOME, RUN)("console.log"), undefined);
		assert.deepEqual(held.asked, ["/work/console.log"]);
	});

	it("rejects on another failure, so it is asked again later", async () => {
		const held = files(["/work/a.ts"], { failing: new Error("the link went down") });
		const read = filePathRead(held, MACHINE, "/work", HOME, RUN);
		await assert.rejects(read("a.ts"), /the link went down/);
		assert.deepEqual(subjectOf(await read("a.ts")), { machine: MACHINE, path: "/work/a.ts" });
	});

	it("rejects while the machine is out of reach, never naming nothing for good", async () => {
		// The server's refusal of a machine it can't reach is an `invalid` too: a passing failure, not an answer.
		const away = invalid("args", "files: machine machine-1 can't be reached", {
			message: messages.message("unreachable"),
		});
		const held = files(["/work/a.ts"], { failing: away });
		const read = filePathRead(held, MACHINE, "/work", HOME, RUN);
		await assert.rejects(read("a.ts"), /can't be reached/);
		assert.deepEqual(subjectOf(await read("a.ts")), { machine: MACHINE, path: "/work/a.ts" });
	});

	it("never asks for a path no file mention holds", async () => {
		const held = files([]);
		const read = filePathRead(held, MACHINE, "/work", HOME, RUN);
		assert.equal(await read("~anna/x"), undefined);
		assert.equal(await read(`/${"a".repeat(5000)}`), undefined);
		assert.deepEqual(held.asked, []);
	});

	it("labels a folder's chip as a folder's mention, a file's as written", async () => {
		const held = files(["/work/src/", "/work/a.ts"]);
		const read = filePathRead(held, MACHINE, "/work", HOME, RUN);
		const folder = await read("src");
		assert.deepEqual(subjectOf(folder), { machine: MACHINE, path: "/work/src" });
		assert.equal(folder?.label("src"), "src/");
		assert.equal((await read("a.ts"))?.label("a.ts"), "a.ts");
	});

	it("is placed from its form alone, asking nothing: a file's labelled as written, a folder's by its slash", () => {
		const held = files([]);
		const { place } = filePathReading(held, MACHINE, "/work", HOME, RUN);
		const file = place("src/app.ts");
		assert.deepEqual(file?.subject, { machine: MACHINE, path: "/work/src/app.ts" });
		assert.equal(file?.label("src/app.ts"), "src/app.ts");
		const folder = place("src/lib/");
		assert.deepEqual(folder?.subject, { machine: MACHINE, path: "/work/src/lib" });
		assert.equal(folder?.label("src/lib/"), "src/lib/");
		assert.deepEqual(place("~/notes.md")?.subject, { machine: MACHINE, path: "/home/anna/notes.md" });
		assert.equal(place("~anna/notes.md"), undefined, "another person's home only the shell knows");
		assert.deepEqual(held.asked, [], "nothing asked of the machine");
	});
});
