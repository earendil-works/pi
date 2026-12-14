// A view's calls (`useAction`, `src/api/v1/web/action.ts`; its rules on page stand-ins: `test/action.test.tsx`). In a
// browser, on the hooks probe (`hooks-world.ts`): `pending` while a call runs,
// nothing failed after one that succeeded; a refused call's `error` is the refusal's message as the person reads it,
// and the next call clears it; with Refuse and Ring both out (`overlap`), Refuse's end leaves it pending until Ring's;
// `run` while a call is out sends nothing. Those cases are skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { eventually } from "../../../test/until.ts";

describe("useAction, in a browser", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	it("is pending while a call runs; a refusal's error is its message as text, cleared by the next call", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("action", { w: w.team, t: bell });
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		// Every frame from now on held back: the call is under way until they go.
		await w.gate("");
		await w.page.browser.click("[data-ring]");
		await w.gated();
		await w.shows(`[data-action][data-pending="true"]`);
		await w.release();
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		await w.page.browser.click("[data-refuse]");
		await w.shows(`[data-action][data-pending="false"][data-error="Too loud to ring"]`);
		await w.gate("");
		await w.page.browser.click("[data-ring]");
		await w.gated();
		await w.shows(`[data-action][data-pending="true"][data-error=""]`);
		await w.release();
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		assert.equal(await w.gone(`[data-thing]`), true);
	});

	it("stays pending while any overlapping call runs: Refuse ended, Ring still out", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("action", { w: w.team, t: bell });
		await w.shows(`[data-action][data-pending="false"]`);
		await w.gate("");
		await w.page.browser.click("[data-overlap-refuse]");
		await w.page.browser.click("[data-overlap-ring]");
		const calls = async () => (await w.held()).flatMap((frame, at) => (frame.kind === "call" ? [at] : []));
		await eventually(calls, (at) => at.length === 2);
		// Up to Refuse's call (and what came before it) goes; Ring's call and everything after it stay held.
		const [, ring] = await calls();
		await w.release(ring);
		await w.shows(`[data-action][data-error="Too loud to ring"]`);
		assert.equal(
			await w.value(`document.querySelector("[data-action]").dataset.pending`),
			"true",
			"Ring is still out",
		);
		await w.release();
		await w.shows(`[data-action][data-pending="false"]`);
	});

	// ERNDL-1793: `run` takes one call at a time.
	it("runs one call at a time: Refuse pressed while Ring is out sends nothing", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("action", { w: w.team, t: bell });
		await w.shows(`[data-action][data-pending="false"]`);
		await w.gate("");
		await w.page.browser.click("[data-ring]");
		const calls = async () => (await w.held()).flatMap((frame, at) => (frame.kind === "call" ? [at] : []));
		await eventually(calls, (at) => at.length === 1);
		await w.page.browser.click("[data-refuse]");
		await w.page.browser.click("[data-overlap-refuse]");
		// The overlapping one goes; the busy one never does.
		await eventually(calls, (at) => at.length === 2);
		await w.release();
		await w.shows(`[data-action][data-pending="false"][data-error="Too loud to ring"]`);
		assert.equal((await calls()).length, 0, "nothing else was sent");
	});
});
