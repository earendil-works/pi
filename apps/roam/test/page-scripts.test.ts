// Whether a page's plugin code is behind what the server published (`src/api/v1/web/page-scripts.ts`), told the sets its
// client is shown and the client's applies in the client's order: from a set's word on, through its download however
// long, until its apply ended; the newest set after the one in hand; for good once one didn't load.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { ScriptSet, ScriptsState } from "@earendil-works/chord";
import { PageScripts } from "../src/api/v1/web/page-scripts.ts";

const set = (digest: string): ScriptSet => ({
	base: "b",
	combined: `/${digest}.js`,
	plugins: [{ name: "voice", digest, url: `/${digest}` }],
});

let state: ScriptsState;
let moves: Set<() => void>;
let applying: boolean;
let scripts: PageScripts;

/** The scripts object shows `digest`'s set. */
const shows = (digest: string) => {
	state = { kind: "built", set: set(digest) };
	scripts.look();
};
/** The client applies what it loaded, then is done. */
const applies = () => {
	for (const now of [true, false]) {
		applying = now;
		for (const moved of moves) moved();
		if (now) assert.equal(scripts.behind(), true);
	}
};

beforeEach(() => {
	moves = new Set();
	applying = false;
	state = { kind: "built", set: set("one") };
	scripts = started("/one.js");
});

/** The scripts of a page whose document named the file `document`. */
function started(document: string): PageScripts {
	const made = new PageScripts({
		read: () => ({ revision: 0, applying }),
		subscribe: (changed) => {
			moves.add(changed);
			return () => moves.delete(changed);
		},
	});
	made.follow(
		() => state,
		(combined) => combined === document,
	);
	return made;
}

describe("a page's scripts", () => {
	it("are behind from a new set's word on, while they download, until they are applied", () => {
		assert.equal(scripts.behind(), false);
		let told = 0;
		scripts.subscribe(() => told++);
		shows("two");
		assert.ok(scripts.behind() && told === 1);
		applies();
		assert.equal(scripts.behind(), false);
		shows("two");
		assert.equal(scripts.behind(), false, "a reconnect's word of the same");
	});

	it("are behind at the start of a page whose document is older than what is published", () => {
		scripts = started("/older.js");
		assert.equal(scripts.behind(), true);
		applies();
		assert.equal(scripts.behind(), false);
	});

	it("are behind over a set shown while another loads: the client takes it next, or not when it went again", () => {
		shows("two");
		shows("three");
		applies();
		assert.equal(scripts.behind(), true, "three is next");
		applies();
		assert.equal(scripts.behind(), false);
		shows("four");
		shows("five");
		shows("four");
		applies();
		assert.equal(scripts.behind(), false);
	});

	// Astra: of a set tried again and a newer one, the page took the first one's apply for the other's.
	it("are behind for good once a set didn't load, whatever is applied after it", () => {
		shows("two");
		scripts.failed();
		shows("three");
		applies();
		assert.equal(scripts.behind(), true, "the apply may have been of two");
		applies();
		assert.equal(scripts.behind(), true);
	});

	it("know a set by what is shown when its apply comes before its word", () => {
		state = { kind: "built", set: set("two") };
		applies();
		scripts.look();
		assert.equal(scripts.behind(), false);
	});
});
