// The panes' pieces (`spot.ts`): a spot round-trips as `<machine>/<path…>` (the machine alone: its root), none is
// the start; the Files pane's puts the conversation it shows first, either left out, and reads an address from before
// it named one as its spot; a piece with an empty, `.` or `..` name or a name holding `/` (a pasted `tmp%2F.`) is malformed, so every
// spot it takes formats again; a tool card's path is full as it is, else placed in
// the session's folder with `.` and `..` resolved, as the coding tools write it (a leading `@` and Unicode spaces kept,
// a file URL's path), and none without a folder or from `~`. A Windows path does the same by its own rules: its root a
// segment of its own (`C:`), its names split by `\` or `/`, a file URL's drive without the slash before it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import { filesPaneRoute, filesRoute, fullPath } from "../spot.ts";

const MACHINE = ids.thing("m1", MachineV1);
const SUB = ids.conversation("7");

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

	// Astra, round 1 of the API sweep: a pasted `…/<machine>/tmp%2F.` decodes to the name `tmp/.`, and Open folder
	// formatted the spot it gave (`/tmp/.`) into the segments `tmp` and `.`, which the address refuses.
	it("is malformed with a name holding `/`, so a spot it takes always formats into an address", () => {
		assert.equal(filesRoute.parse([MACHINE, "tmp/."]), undefined);
		assert.equal(filesRoute.parse([MACHINE, "a/b"]), undefined);
		const taken = filesRoute.parse([MACHINE, "tmp", "..."]);
		assert.ok(taken?.value !== undefined);
		assert.equal(homePath(filesRoute.format(taken.value)), `/-/${MACHINE}/tmp/...`);
	});
});

describe("the Files pane's piece", () => {
	it("round-trips a conversation, then a spot, either left out", () => {
		const spot = { machine: MACHINE, path: "/home/anna/wt" };
		assert.deepEqual(filesPaneRoute.format({ conversation: SUB, spot }), [SUB, MACHINE, "home", "anna", "wt"]);
		assert.deepEqual(filesPaneRoute.parse([SUB, MACHINE, "home", "anna", "wt"]), {
			value: { conversation: SUB, spot },
			inner: [],
		});
		assert.deepEqual(filesPaneRoute.format({ conversation: SUB }), [SUB]);
		assert.deepEqual(filesPaneRoute.parse([SUB]), { value: { conversation: SUB }, inner: [] });
		assert.deepEqual(filesPaneRoute.format({ spot }), [MACHINE, "home", "anna", "wt"]);
		assert.deepEqual(filesPaneRoute.parse([]), { value: undefined, inner: [] });
		assert.deepEqual(filesPaneRoute.format(undefined), []);
	});

	it("reads an address from before it named a conversation as its spot", () => {
		assert.deepEqual(filesPaneRoute.parse([MACHINE, "home", "anna"]), {
			value: { spot: { machine: MACHINE, path: "/home/anna" } },
			inner: [],
		});
	});

	it("is malformed where its spot is", () => {
		assert.equal(filesPaneRoute.parse([SUB, MACHINE, ".."]), undefined);
		assert.equal(filesPaneRoute.parse([SUB, ""]), undefined);
		assert.equal(filesPaneRoute.parse([MACHINE, "a/b"]), undefined);
	});
});

describe("a tool card's path", () => {
	it("is full as it is, else in the session's folder, its dots resolved", () => {
		assert.equal(fullPath("/etc/hosts", undefined), "/etc/hosts");
		assert.equal(fullPath("src/app.ts", "/home/anna/webshop"), "/home/anna/webshop/src/app.ts");
		assert.equal(fullPath("../x/./y", "/home/anna"), "/home/x/y");
	});

	// A write card links to the file the write made, whose name is never rewritten.
	it("is as the coding tools write it: `@` and Unicode spaces kept, a file URL's path", () => {
		assert.equal(fullPath("@types/global.d.ts", "/home/anna/webshop"), "/home/anna/webshop/@types/global.d.ts");
		assert.equal(fullPath("会議\u3000メモ.md", "/home/anna"), "/home/anna/会議\u3000メモ.md");
		assert.equal(fullPath("my\u00A0notes.md", "/home/anna"), "/home/anna/my\u00A0notes.md");
		assert.equal(
			fullPath("Screenshot 2024-01-01 at 10.00.00\u202FAM.png", "/home/anna"),
			"/home/anna/Screenshot 2024-01-01 at 10.00.00\u202FAM.png",
		);
		assert.equal(fullPath("file:///etc/my%20hosts", undefined), "/etc/my hosts", "a file URL names its path");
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
