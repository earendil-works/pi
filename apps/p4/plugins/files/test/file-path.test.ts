// A path an answer wrote as the file mention it names (`file-path.ts`), over a stand-in `Files`: placed as the tools
// place it (full; relative in the working folder, else home; `~/…` in home), a subject only once the machine answers;
// the machine's "not there" names nothing; any other failure rejects, a machine unreachable for a moment too (page audit
// P3: it was a miss for good); a path no subject can hold is never asked.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { FileEntry } from "../contract.ts";
import { filePathRead } from "../file-path.ts";
import { messages } from "../messages.ts";

const MACHINE = "machine-1" as MachineId;

/** The machine's home in every case. */
const HOME = "/home/anna";

/**
 * A stand-in `Files` whose machine has the files `existing`; `failing` fails the first ask with that error (a lost
 * link, or the server's refusal of an unreachable machine).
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
			if (!existing.includes(path))
				throw invalid("args", `files: ${path} not found`, { message: messages.message("notFound") });
			return { name: path.split("/").at(-1)!, path, kind: "file", size: 1, modified: 0 } as FileEntry;
		},
	};
}

describe("a written path", () => {
	it("names a file once the machine has it: full, relative in the working folder, or in home", async () => {
		const held = files(["/work/src/app.ts", "/home/anna/notes.md", "/tmp/x.txt"]);
		const read = filePathRead(held, MACHINE, "/work", HOME);
		assert.deepEqual(await read("src/app.ts"), { machine: MACHINE, path: "/work/src/app.ts" });
		assert.deepEqual(await read("~/notes.md"), { machine: MACHINE, path: "/home/anna/notes.md" });
		assert.deepEqual(await read("/tmp/./x.txt"), { machine: MACHINE, path: "/tmp/x.txt" });
		assert.deepEqual(await filePathRead(held, MACHINE, undefined, HOME)("notes.md"), {
			machine: MACHINE,
			path: "/home/anna/notes.md",
		});
	});

	it("names nothing the machine says isn't there", async () => {
		const held = files([]);
		assert.equal(await filePathRead(held, MACHINE, "/work", HOME)("console.log"), undefined);
		assert.deepEqual(held.asked, ["/work/console.log"]);
	});

	it("rejects on another failure, so it is asked again later", async () => {
		const held = files(["/work/a.ts"], { failing: new Error("the link went down") });
		const read = filePathRead(held, MACHINE, "/work", HOME);
		await assert.rejects(read("a.ts"), /the link went down/);
		assert.deepEqual(await read("a.ts"), { machine: MACHINE, path: "/work/a.ts" });
	});

	it("rejects while the machine is out of reach, never naming nothing for good", async () => {
		// The server's refusal of a machine it can't reach is an `invalid` too: a passing failure, not an answer.
		const away = invalid("args", "files: machine machine-1 can't be reached", {
			message: messages.message("unreachable"),
		});
		const held = files(["/work/a.ts"], { failing: away });
		const read = filePathRead(held, MACHINE, "/work", HOME);
		await assert.rejects(read("a.ts"), /can't be reached/);
		assert.deepEqual(await read("a.ts"), { machine: MACHINE, path: "/work/a.ts" });
	});

	it("never asks for a path no file mention holds", async () => {
		const held = files([]);
		const read = filePathRead(held, MACHINE, "/work", HOME);
		assert.equal(await read("~anna/x"), undefined);
		assert.equal(await read(`/${"a".repeat(5000)}`), undefined);
		assert.deepEqual(held.asked, []);
	});
});
