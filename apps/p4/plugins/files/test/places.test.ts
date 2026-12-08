// Where a path is (`places.ts`), on synthetic folders: a hidden folder covers itself and what is below it, never a
// sibling whose name only starts like it, and in either spelling of macOS's firmlinked folders (the Data volume's
// `/System/Volumes/Data/Users/…` is `/Users/…`), whichever spelling the hidden folder or the path takes; a name joins
// its folder, the root too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import type { MachineHost } from "@earendil-works/p4/v1/server";
import { hiddenIn, joined } from "../places.ts";

/** A host hiding `hidden`; its environment is never reached here. */
function hostHiding(hidden: readonly string[]): MachineHost {
	// `hiddenIn` reads only `hidden`.
	return {
		env: undefined as unknown as MachineHost["env"],
		hidden,
		platform: "posix",
		home: "/Users/ann" as MachineHost["home"],
	};
}

describe("a hidden folder", () => {
	it("covers itself and what is below it, never a sibling of a longer name", () => {
		const at = hostHiding(["/Users/ann/.pi"]);
		assert.equal(hiddenIn(at, "/Users/ann/.pi"), true);
		assert.equal(hiddenIn(at, "/Users/ann/.pi/sessions/a"), true);
		assert.equal(hiddenIn(at, "/Users/ann/.pix"), false);
		assert.equal(hiddenIn(at, "/Users/ann"), false);
	});

	it("covers the Data volume's spelling of a firmlinked folder, either way round", () => {
		assert.equal(
			hiddenIn(hostHiding(["/Users/ann/.pi"]), "/System/Volumes/Data/Users/ann/.pi/x"),
			true,
			"the Data-volume spelling is hidden",
		);
		assert.equal(hiddenIn(hostHiding(["/System/Volumes/Data/Users/ann/.pi"]), "/Users/ann/.pi/x"), true);
		assert.equal(hiddenIn(hostHiding(["/Users/ann/.pi"]), "/System/Volumes/Data/Users/ann"), false);
	});
});

describe("a name in a folder", () => {
	it("joins it, the root too", () => {
		assert.equal(joined("/", "a"), "/a");
		assert.equal(joined("/b", "a"), "/b/a");
	});
});
