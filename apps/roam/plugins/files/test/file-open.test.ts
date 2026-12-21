// Where a file mention goes (`file-open.ts`, `file-mention.ts`'s subject, ERNDL-710): a checked subject opens the File
// pane's pending tab at its own spot, the piece its machine then its path's names (a folder's chip, its label ending in a slash, the
// Files pane at that spot, the view's own conversation); a subject whose path has `.`, `..` or empty names, or whose machine isn't one plain segment of the
// address, is refused (stored, it shows as its words and opens nothing), so no address normalization moves a click to
// another machine's pane or another folder; a search's entry becomes a full path that checks; a query is a path when it
// starts with `/`, `~/` or `../` or holds a `/`, its step the folder it names (from the root, home or the working
// folder) and the name begun; a path is said relative in the working folder, `~/…` in home, else in full. A folder's
// chip adds its folder on its machine as a scope in the composer's workspace, a file's none; items are told apart
// across scopes by machine and path. A Windows path does the same by its own rules: a subject joined with `\`, a typed
// full path (`C:\…`, `C:/…`) a path query, a step from it, and a path said with `/` between its names.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { FilePane, FilesPane } from "../contract.web.ts";
import { FileSubject } from "../file-mention.ts";
import {
	fileKey,
	fileOpenAt,
	filePath,
	folderScope,
	isPathQuery,
	pathLabel,
	pathStep,
	stepLabel,
} from "../file-open.ts";
import { filesRoute } from "../spot.ts";

const M1 = "machine-1" as MachineId;

// Opus and Astra, ERNDL-710 review: a stored `..` or a machine id with a `/` went into the pane's address, whose
// normalization could move the click to another machine.
describe("a file mention's spot", () => {
	it("opens the File pane's pending tab at its own machine and path", () => {
		const at = fileOpenAt({ machine: M1, path: "/home/anna/deploy.md" }, "deploy.md");
		assert.equal(at.kind, "side");
		const opened: unknown[][] = [];
		if (at.kind === "side") at.show({ area: "area", open: (...args: unknown[]) => opened.push(args) } as SessionSide);
		assert.deepEqual(opened, [[FilePane, { machine: M1, path: "/home/anna/deploy.md" }, { pending: true }]]);
		assert.deepEqual(filesRoute.format({ machine: M1, path: "/home/anna/deploy.md" }), [
			M1,
			"home",
			"anna",
			"deploy.md",
		]);
	});

	it("opens a folder's chip, its label ending in a slash, in the Files pane at the folder", () => {
		const at = fileOpenAt({ machine: M1, path: "/home/anna/notes" }, "~/notes/");
		const opened: unknown[][] = [];
		if (at.kind === "side") at.show({ area: "area", open: (...args: unknown[]) => opened.push(args) } as SessionSide);
		assert.deepEqual(opened, [[FilesPane, { spot: { machine: M1, path: "/home/anna/notes" } }]]);
	});

	it("is refused with dot or empty names, or a machine that isn't one plain segment: a click stays where it names", () => {
		for (const path of ["/a/../b", "/a/./b", "/a//b", "/a/", "a/b", "/.."])
			assert.notEqual(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} refused`);
		for (const machine of ["..", ".", "m/1", "m?x", "m#x", "m%2F", "a b"])
			assert.notEqual(checkValue(FileSubject, { machine, path: "/a" }), undefined, `machine ${machine} refused`);
		for (const path of ["/", "/a", "/a/b.txt", "/a/.env", "/a/..b"])
			assert.equal(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} taken`);
	});

	it("takes a Windows path joined as its system joins one, and refuses another spelling of it", () => {
		for (const path of ["C:\\", "C:\\Users\\anna", "c:\\a\\.env", "\\\\server\\share\\", "\\\\server\\share\\docs"])
			assert.equal(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} taken`);
		for (const path of ["C:/Users", "C:\\a\\..\\b", "C:\\a\\\\b", "C:\\a\\", "C:", "\\\\server\\share"])
			assert.notEqual(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} refused`);
	});

	it("of a search's entry is a full path that checks", () => {
		assert.equal(filePath("/a/b/", "c/d.txt"), "/a/b/c/d.txt");
		assert.equal(filePath("/", "c.txt"), "/c.txt");
		assert.equal(checkValue(FileSubject, { machine: M1, path: filePath("/a/./b//", "c.txt") }), undefined);
		assert.equal(filePath("C:\\work", "src/app.ts"), "C:\\work\\src\\app.ts");
		assert.equal(checkValue(FileSubject, { machine: M1, path: filePath("C:/work/", "src/app.ts") }), undefined);
	});
});

describe("the path completion's reading of a query", () => {
	it("takes a query as a path when it starts with /, ~/ or ../, or holds a /", () => {
		for (const query of ["/", "/us", "~/", "~/Dev", "../", "src/ap", "a/"])
			assert.ok(isPathQuery(query), `${query} a path`);
		for (const query of ["", "app", "~", "..", "dev.md"]) assert.ok(!isPathQuery(query), query);
		for (const query of ["C:\\", "C:\\Us", "D:/work"]) assert.ok(isPathQuery(query), `${query} a Windows path`);
	});

	it("splits a typed Windows path at its last `\\` or `/`, and reads a relative one in a Windows folder", () => {
		const home = "C:\\Users\\anna";
		const start = "C:\\Users\\anna\\webshop";
		assert.deepEqual(pathStep("C:\\Us", home, start), { folder: "C:\\", prefix: "Us", typed: "C:\\" });
		assert.deepEqual(pathStep("C:/Users/an", home, start), { folder: "C:\\Users", prefix: "an", typed: "C:/Users/" });
		assert.deepEqual(pathStep("~/Dev", home, start), { folder: home, prefix: "Dev", typed: "~/" });
		assert.deepEqual(pathStep("src/ap", home, start), { folder: `${start}\\src`, prefix: "ap", typed: "src/" });
	});

	it("never cuts a typed share's root, continues it with one separator, and reads `~/` by home's rules", () => {
		const [home, start] = ["C:\\home", "C:\\work"];
		const root = "\\\\server\\share\\";
		assert.deepEqual(
			pathStep("\\\\server\\share", home, start),
			{ folder: root, prefix: "", typed: root },
			"a share's root read whole",
		);
		assert.deepEqual(pathStep("\\\\server/share/do", home, start), {
			folder: root,
			prefix: "do",
			typed: "\\\\server/share/",
		});
		assert.deepEqual(pathStep("~/src\\app", home, start), {
			folder: "C:\\home\\src",
			prefix: "app",
			typed: "~/src\\",
		});
		assert.deepEqual(pathStep("src\\app", home, start), { folder: "C:\\work\\src", prefix: "app", typed: "src\\" });
		// A POSIX folder's `\` is part of a name.
		assert.deepEqual(pathStep("src\\app", "/home/a", "/home/a/w"), {
			folder: "/home/a/w",
			prefix: "src\\app",
			typed: "",
		});
	});

	it("appends a listing's relative names by its folder's rules: in a POSIX folder `C:\\x` is a name", () => {
		for (const name of ["C:\\temp\\a.txt", "C:/tree", "\\\\host\\share", "a\\b:c"])
			assert.equal(filePath("/tmp/listing", name), `/tmp/listing/${name}`, name);
		assert.equal(filePath("C:\\work", "src/../app.ts"), "C:\\work\\app.ts");
	});

	it("says a Windows path with `/` between its names: relative, from home, or in full; case as placed", () => {
		const home = "C:\\Users\\anna";
		const start = "C:\\Users\\anna\\webshop";
		assert.equal(pathLabel("C:\\Users\\anna\\webshop\\src\\app.ts", start, home), "src/app.ts");
		// Placed paths compare exactly: another case is another folder's spelling (NTFS's table is not JavaScript's).
		assert.equal(pathLabel("c:\\users\\anna\\notes.md", start, home), "c:/users/anna/notes.md");
		assert.equal(pathLabel("C:\\Users\\anna", start, home), "~");
		assert.equal(pathLabel("D:\\data\\x.csv", start, home), "D:/data/x.csv");
		assert.equal(pathLabel("C:\\Windows", undefined, "C:\\"), "C:/Windows", "never ~ for a home at a root");
	});

	it("splits it at its last / into the folder it names and the name begun", () => {
		const home = "/Users/anna";
		const start = "/Users/anna/webshop";
		assert.deepEqual(pathStep("/", home, start), { folder: "/", prefix: "", typed: "/" });
		assert.deepEqual(pathStep("/usr/lo", home, start), { folder: "/usr", prefix: "lo", typed: "/usr/" });
		assert.deepEqual(pathStep("~/Dev", home, start), { folder: home, prefix: "Dev", typed: "~/" });
		assert.deepEqual(pathStep("../", home, start), { folder: home, prefix: "", typed: "../" });
		assert.deepEqual(pathStep("src/ap", home, start), { folder: `${start}/src`, prefix: "ap", typed: "src/" });
		assert.deepEqual(pathStep("../../../../x", home, start), { folder: "/", prefix: "x", typed: "../../../../" });
	});

	it("says a path relative in the working folder, ~/… in home, else in full", () => {
		const home = "/Users/anna";
		const start = "/Users/anna/webshop";
		assert.equal(pathLabel("/Users/anna/webshop/src/app.ts", start, home), "src/app.ts", "src/app.ts said relative");
		assert.equal(pathLabel("/Users/anna/webshop", start, home), "~/webshop");
		assert.equal(pathLabel("/Users/anna/notes.md", start, home), "~/notes.md");
		assert.equal(pathLabel("/Users/anna", start, home), "~");
		assert.equal(pathLabel("/etc/hosts", start, home), "/etc/hosts");
		assert.equal(pathLabel("/", start, home), "/");
		assert.equal(pathLabel("/Users/anna/notes.md", undefined, home), "~/notes.md");
	});

	it("says home ~ in a path's step only where the query was typed from ~/", () => {
		const home = "/Users/anna";
		const start = "/Users/anna/webshop";
		assert.equal(stepLabel("/Users/anna", "/Users/", start, home), "/Users/anna", "@/Users/ lists home in full");
		assert.equal(stepLabel("/Users/anna/notes.md", "../", start, home), "/Users/anna/notes.md");
		assert.equal(stepLabel("/Users/anna/notes.md", "~/", start, home), "~/notes.md");
		assert.equal(stepLabel("/Users/anna/webshop/src", "/Users/anna/webshop/", start, home), "src", "relative inside");
	});

	// Opus and Astra, ERNDL-710 path completion review: the roots weren't normalized, and a home of `/` said `~`.
	it("normalizes the working folder and home first, and never says ~ for a home at the root", () => {
		assert.equal(pathLabel("/work/src/app.ts", "/work/", "/Users/anna"), "src/app.ts", "a working folder with a /");
		assert.equal(pathLabel("/a/b/c.txt", "/a/./b", "/Users/anna"), "c.txt", "a working folder with a .");
		assert.equal(pathLabel("/", undefined, "/"), "/", "the root with home at the root");
		assert.equal(pathLabel("/etc/hosts", undefined, "/"), "/etc/hosts");
	});
});

describe("a file chip's scope", () => {
	it("is a folder's folder on its machine in the composer's workspace; a file adds none", () => {
		const where = { workspace: ids.workspace("w1") };
		assert.deepEqual(folderScope({ machine: M1, path: "/work/notes" }, "~/notes/", where), {
			workspace: where.workspace,
			location: { machine: M1, folder: "/work/notes" },
		});
		assert.equal(
			folderScope({ machine: M1, path: "/work/a.md" }, "a.md", where),
			undefined,
			"a file's chip without a scope",
		);
	});

	it("keys an item by its machine and path, so one path on two machines is two items", () => {
		const other = "machine-2" as MachineId;
		assert.notEqual(fileKey({ machine: M1, path: "/a" }), fileKey({ machine: other, path: "/a" }));
		assert.equal(fileKey({ machine: M1, path: "/a b" }), fileKey({ machine: M1, path: "/a b" }));
	});
});
