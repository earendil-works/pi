// A path an answer wrote as the file mention it names (`file-path.ts`), over a stand-in `Files`: placed as the tools
// place it (full; relative in the working folder, else home; `~/…` in home), a subject only once the machine answers;
// a refusal (not found) names nothing; any other failure rejects; a path no subject can hold is never asked; the home
// folder is asked once per read. On a Windows machine the same by its rules: `~\…` in home, `\` or `/` between names.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type FolderPath, invalid } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { FileEntry } from "../contract.ts";
import { filePathRead } from "../file-path.ts";

const MACHINE = "machine-1" as MachineId;

/**
 * A stand-in `Files` whose machine has the files `existing`, home `home` (`/home/anna` unless given); `failing` fails
 * every ask once.
 */
function files(existing: readonly string[], options: { failing?: boolean; home?: string } = {}) {
	const asked: string[] = [];
	let homes = 0;
	let failing = options.failing === true;
	return {
		asked,
		homes: () => homes,
		home: async () => {
			homes += 1;
			return (options.home ?? "/home/anna") as FolderPath;
		},
		info: async ({ path }: { path: string }): Promise<FileEntry> => {
			asked.push(path);
			if (failing) {
				failing = false;
				throw new Error("the link went down");
			}
			if (!existing.includes(path)) throw invalid("args", `files: ${path} not found`);
			return { name: path.split("/").at(-1)!, path, kind: "file", size: 1, modified: 0 } as FileEntry;
		},
	};
}

describe("a written path", () => {
	it("names a file once the machine has it: full, relative in the working folder, or in home", async () => {
		const held = files(["/work/src/app.ts", "/home/anna/notes.md", "/tmp/x.txt"]);
		const read = filePathRead(held, MACHINE, "/work");
		assert.deepEqual(await read("src/app.ts"), { machine: MACHINE, path: "/work/src/app.ts" });
		assert.deepEqual(await read("~/notes.md"), { machine: MACHINE, path: "/home/anna/notes.md" });
		assert.deepEqual(await read("/tmp/./x.txt"), { machine: MACHINE, path: "/tmp/x.txt" });
		assert.deepEqual(await filePathRead(held, MACHINE, undefined)("notes.md"), {
			machine: MACHINE,
			path: "/home/anna/notes.md",
		});
	});

	it("names a file on a Windows machine by its rules: full, relative, `~/` or `~\\` in home", async () => {
		const home = "C:\\Users\\anna";
		const held = files(["C:\\work\\src\\app.ts", "C:\\Users\\anna\\notes.md"], { home });
		const read = filePathRead(held, MACHINE, "C:\\work");
		const app = { machine: MACHINE, path: "C:\\work\\src\\app.ts" };
		assert.deepEqual(await read("src\\app.ts"), app);
		assert.deepEqual(await read("src/app.ts"), app);
		assert.deepEqual(await read("C:/work/src/app.ts"), app);
		assert.deepEqual(await read("~\\notes.md"), { machine: MACHINE, path: "C:\\Users\\anna\\notes.md" });
		assert.deepEqual(await read("~/notes.md"), { machine: MACHINE, path: "C:\\Users\\anna\\notes.md" });
	});

	it("asks for the home folder once per read", async () => {
		const held = files(["/home/anna/a.md", "/home/anna/b.md"]);
		const read = filePathRead(held, MACHINE, "/work");
		await read("~/a.md");
		await read("~/b.md");
		assert.equal(held.homes(), 1);
	});

	it("names nothing the machine refuses", async () => {
		const held = files([]);
		assert.equal(await filePathRead(held, MACHINE, "/work")("console.log"), undefined);
		assert.deepEqual(held.asked, ["/work/console.log"]);
	});

	it("rejects on another failure, so it is asked again later", async () => {
		const held = files(["/work/a.ts"], { failing: true });
		const read = filePathRead(held, MACHINE, "/work");
		await assert.rejects(read("a.ts"), /the link went down/);
		assert.deepEqual(await read("a.ts"), { machine: MACHINE, path: "/work/a.ts" });
	});

	it("never asks for a path no file mention holds", async () => {
		const held = files([]);
		const read = filePathRead(held, MACHINE, "/work");
		assert.equal(await read("~anna/x"), undefined);
		assert.equal(await read(`/${"a".repeat(5000)}`), undefined);
		assert.deepEqual(held.asked, []);
	});
});
