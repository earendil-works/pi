// The Files pane's piece (`spot.ts`): a spot round-trips as `<machine>/<path…>` (the machine alone: its root), none is
// the start, a piece with an empty, `.` or `..` name or a name holding `/` (a pasted `tmp%2F.`) is malformed, so every
// spot it takes formats again; a tool card's path is full as it is, else placed in
// the session's folder with `.` and `..` resolved, as the coding tools write it (a leading `@` and Unicode spaces kept,
// a file URL's path), and none without a folder or from `~`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { homePath } from "@earendil-works/p4/v1/web";
import { filesRoute, fullPath } from "../spot.ts";

const MACHINE = ids.thing("m1", MachineV1);

describe("the pane's piece", () => {
	it("round-trips a spot as the machine, then the path's names", () => {
		const spot = { machine: MACHINE, path: "/home/anna/webshop" };
		assert.deepEqual(filesRoute.format(spot), [MACHINE, "home", "anna", "webshop"]);
		assert.deepEqual(filesRoute.parse([MACHINE, "home", "anna", "webshop"]), { value: spot, inner: [] });
		assert.deepEqual(filesRoute.parse([MACHINE]), { value: { machine: MACHINE, path: "/" }, inner: [] });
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
		assert.equal(fullPath("file:///etc/my%20hosts", undefined), "/etc/my hosts", "a file URL's path");
	});

	it("is none without a folder, or from the home folder", () => {
		assert.equal(fullPath("src/app.ts", undefined), undefined);
		assert.equal(fullPath("~/notes.md", "/home/anna"), undefined);
	});
});
