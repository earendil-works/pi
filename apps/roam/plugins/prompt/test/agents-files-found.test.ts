// `foundFiles` (`agents-files-found.ts`) on this machine's files, through environments of the test's own. Pins: a folder
// that isn't there gives no file; a machine that fails a check otherwise (a lost connection) fails the whole look, so
// it never shows as a machine with fewer files.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { FileError, NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { foundFiles, type Where } from "../agents-files-found.ts";
import { applied } from "../agents-files-list.ts";

/** An environment whose `fileInfo` fails as a lost connection does, for every path. */
class LostEnv extends NodeExecutionEnv {
	override async fileInfo(path: string, _context: Context) {
		return { ok: false, error: new FileError("unknown", "connection lost", path) } as const;
	}
}

/**
 * The case's folder: a home with the global file, and a working folder with its AGENTS.md. The walk from `/` also finds
 * a file in a folder above it, outside the case (`~/AGENTS.md` when the temporary folder is under the home): a case
 * checks the files in its own folder.
 */
let folder: string | undefined;
/** `HOME` before the case, put back after it. */
let home: string | undefined;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-agents-files-found-")));
	home = process.env.HOME;
	// The global folder's `~` is Node's home, which reads `HOME`.
	process.env.HOME = join(folder, "home");
	await mkdir(join(folder, "home/.config/pi"), { recursive: true });
	await writeFile(join(folder, "home/.config/pi/AGENTS.md"), "Answer briefly.");
	await mkdir(join(folder, "work"));
	await writeFile(join(folder, "work/AGENTS.md"), "Use npm.");
});

afterEach(async () => {
	if (home === undefined) delete process.env.HOME;
	else process.env.HOME = home;
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	folder = undefined;
});

/** Where to look from `at`; `machine` reads the location (the server's own machine). */
function where(at: string, machine: NodeExecutionEnv = new NodeExecutionEnv({ cwd: "/" })): Where {
	return {
		server: new NodeExecutionEnv({ cwd: "/" }),
		machine,
		ownMachine: true,
		folder: at,
	};
}

describe("the files found at a location", () => {
	it("finds no file in a folder that isn't there", async () => {
		const files = await foundFiles(where(join(folder!, "work/gone")), context);
		assert.deepEqual(
			files.map((file) => file.path).filter((path) => path.startsWith(`${folder}${sep}`)),
			[join(folder!, "home/.config/pi/AGENTS.md"), join(folder!, "work/AGENTS.md")],
			"the global file and the existing folder's",
		);
	});

	it("fails the look when the machine can't answer, rather than show fewer files", async () => {
		await assert.rejects(
			foundFiles(where(join(folder!, "work"), new LostEnv({ cwd: "/" })), context),
			/connection lost/,
		);
	});

	it("lists a folder reached twice at each place, one file, so a switch off keeps the other place's", async () => {
		// The working folder is the machine's global folder: the global switch off, the walk still gives its file.
		const at = { ...where(join(folder!, "home/.config/pi")), ownMachine: false };
		const files = (await foundFiles(at, context)).filter((file) => file.path.startsWith(`${folder}${sep}`));
		const global = join(folder!, "home/.config/pi/AGENTS.md");
		const twice = files.filter((file) => file.path === global && file.source !== "serverGlobal");
		assert.deepEqual(
			twice.map((file) => file.source),
			["machineGlobal", "workingFolder"],
			"listed at both places",
		);
		assert.equal(twice[0]!.same, twice[1]!.same, "as one file");
		const on = { serverGlobal: false, machineGlobal: false, workingFolder: true };
		assert.ok(applied(files, on).includes(global), "the working folder's switch gives it");
	});
});
