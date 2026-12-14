// A hooks-world case that stops in a wait (`test/timed-out.test.ts` runs this file under a `node --test` of its own):
// the page logs an error, so the world's `closeChecked` fails as it does after a case whose page broke or whose frames
// the gate held, and the case times out waiting for what never shows.

import { afterEach, beforeEach, describe, it } from "node:test";
import { closeChecked, type HooksWorld, hooksWorld } from "../hooks-world.ts";

describe("a hooks-world case", () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	// The timeout is what the test is about: the case's steps before its wait take one DevTools call.
	it("stops in a wait", { timeout: 10_000 }, async () => {
		await w.value(`console.error("the case broke the page")`);
		await w.shows("[data-never]");
	});
});
