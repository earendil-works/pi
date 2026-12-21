// The next file of a grouped run (see `grouped-first.tsx`): it lets B go on, draws what A, B and C wait for, and finds
// that none of them went on, C's wait ended with its case.

import assert from "node:assert/strict";
import { it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { grouped } from "./grouped.ts";

it("draws what the first file's cases waited for, and none goes on", async () => {
	const drawn = waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "drawn"));
	grouped.letB?.();
	// B's code runs on to its wait first: every task it queued runs before the next turn.
	await new Promise(setImmediate);
	const next = document.createElement("div");
	next.dataset.next = "";
	document.body.append(next);
	await drawn;
	// A wait still polling would have answered the element at the same mutation, its code queued before this case's.
	await new Promise(setImmediate);
	next.remove();
	assert.deepEqual(grouped.went, [], "no case of the first file went on past its wait");
	assert.match((await grouped.left) ?? "", /the case ended/, "C's wait ended with C");
});
