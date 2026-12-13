// The Files pane's piece (`spot.ts`): a spot round-trips as `<machine>/<path…>` (the machine alone: its root), none is
// the start, a piece with an empty, `.` or `..` name is malformed; a tool card's path is full as it is, else placed in
// the session's folder with `.` and `..` resolved, spelled as the coding tools read it (`@src/app.ts`), and none
// without a folder or from `~`. A Windows path does the same by its own rules: its root a segment of its own (`C:`),
// its names split by `\` or `/`, a file URL's drive without the slash before it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { filesRoute, fullPath } from "../spot.ts";

const MACHINE = ids.thing("m1", MachineV1);

describe("the pane's piece", () => {
	it("round-trips a spot as the machine, then the path's names", () => {
		const spot = { machine: MACHINE, path: "/home/anna/webshop" };
		assert.deepEqual(filesRoute.format(spot), [MACHINE, "home", "anna", "webshop"]);
		assert.deepEqual(filesRoute.parse([MACHINE, "home", "anna", "webshop"]), { value: spot, inner: [] });
		assert.deepEqual(filesRoute.parse([MACHINE]), { value: { machine: MACHINE, path: "/" }, inner: [] });
	});

	it("round-trips a Windows spot with its drive's or share's root as the first segment", () => {
		const spot = { machine: MACHINE, path: "C:\\Users\\anna" };
		assert.deepEqual(filesRoute.format(spot), [MACHINE, "C:", "Users", "anna"]);
		assert.deepEqual(filesRoute.parse([MACHINE, "C:", "Users", "anna"]), { value: spot, inner: [] });
		assert.deepEqual(filesRoute.parse([MACHINE, "C:"]), { value: { machine: MACHINE, path: "C:\\" }, inner: [] });
		const share = { machine: MACHINE, path: "\\\\server\\share\\docs" };
		assert.deepEqual(filesRoute.parse(filesRoute.format(share)), { value: share, inner: [] });
		assert.equal(filesRoute.parse([MACHINE, "C:", "a\\b"]), undefined, "a separator in a name");
	});

	it("is the start without segments, and malformed with a name no path holds", () => {
		assert.deepEqual(filesRoute.parse([]), { value: undefined, inner: [] });
		assert.deepEqual(filesRoute.format(undefined), []);
		assert.equal(filesRoute.parse([MACHINE, ".."]), undefined);
		assert.equal(filesRoute.parse([MACHINE, ""]), undefined);
		assert.equal(filesRoute.parse([""]), undefined);
	});
});

describe("a tool card's path", () => {
	it("is full as it is, else in the session's folder, its dots resolved", () => {
		assert.equal(fullPath("/etc/hosts", undefined), "/etc/hosts");
		assert.equal(fullPath("src/app.ts", "/home/anna/webshop"), "/home/anna/webshop/src/app.ts");
		assert.equal(fullPath("../x/./y", "/home/anna"), "/home/x/y");
	});

	it("is spelled as the coding tools read it: `@` dropped, Unicode spaces plain, a file URL's path", () => {
		assert.equal(fullPath("@src/app.ts", "/home/anna/webshop"), "/home/anna/webshop/src/app.ts", "a tool's `@` path");
		assert.equal(fullPath("my\u00A0notes.md", "/home/anna"), "/home/anna/my notes.md");
		assert.equal(fullPath("file:///etc/my%20hosts", undefined), "/etc/my hosts");
	});

	it("reads a Windows path by its own rules: names split by `\\` or `/`, a file URL's drive", () => {
		assert.equal(fullPath("C:/Users/anna/notes.md", undefined), "C:\\Users\\anna\\notes.md");
		assert.equal(fullPath("src\\app.ts", "C:\\work\\webshop"), "C:\\work\\webshop\\src\\app.ts");
		assert.equal(fullPath("../x/./y", "C:\\Users\\anna"), "C:\\Users\\x\\y");
		assert.equal(fullPath("file:///C:/Users/my%20notes.md", undefined), "C:\\Users\\my notes.md");
	});

	it("is none without a folder, or from the home folder", () => {
		assert.equal(fullPath("src/app.ts", undefined), undefined);
		assert.equal(fullPath("~/notes.md", "/home/anna"), undefined);
	});
});
