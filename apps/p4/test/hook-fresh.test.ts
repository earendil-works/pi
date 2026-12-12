// A real change gives a page hook its next answer (page.md, "Identity"), so a memo keyed on the answer reads the
// change, on the hooks probe's `fresh` probe (`test/plugins/hooks-probe/identity.tsx`): a role changed on a held thing
// (its reference stays one object, the hold's answer is new), a sheet opened (`useSheet`'s object), a thing made in a
// list (`useThings`' answer). That they keep their identity while nothing changed: `hook-identity.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";

describe("a page hook's next answer", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	let bell: ThingId;

	beforeEach(async () => {
		w = await hooksWorld();
		// Editor on the bell: Hear and Pull, so `useThing` holds it ready.
		bell = ids.thing(await w.bell({ role: "editor" }));
	});

	afterEach(() => closeChecked(w));

	it("a role changed on a held thing gives useThing a new answer, so a memo keyed on it reads the new ticks", async () => {
		await w.probe("fresh", { w: w.team, t: bell });
		await w.shows(`[data-fresh][data-hear-now="true"][data-hear-memo="true"]`);
		const before = Number(await w.value<string>(`document.querySelector("[data-fresh]").dataset.thingAnswers`));
		await w.role(bell, "viewer");
		await w.shows(`[data-fresh][data-hear-now="false"]`);
		const fresh = await w.value<{ memo: string; answers: string }>(
			`({ memo: document.querySelector("[data-fresh]").dataset.hearMemo, answers: document.querySelector("[data-fresh]").dataset.thingAnswers })`,
		);
		assert.equal(fresh.memo, "false", "a grant change gives useThing a new answer");
		assert.ok(Number(fresh.answers) > before);
	});

	it("a sheet opened gives useSheet a new object, so a memo keyed on it reads it open", async () => {
		await w.probe("fresh", { w: w.team, t: bell });
		await w.shows(`[data-fresh][data-open-memo="false"]`);
		await w.page.browser.click("[data-fresh-open]");
		await w.shows(`[data-fresh][data-open-now="true"]`);
		const memo = await w.value<string>(`document.querySelector("[data-fresh]").dataset.openMemo`);
		assert.equal(memo, "true", "a memo keyed on useSheet reads its sheet open");
	});

	it("a thing made gives useThings a new answer, so a memo keyed on it lists the new row", async () => {
		await w.probe("fresh", { w: w.team, t: bell });
		await w.shows(`[data-fresh][data-rows-memo~="${bell}"]`);
		const before = Number(await w.value<string>(`document.querySelector("[data-fresh]").dataset.thingsAnswers`));
		const made = await w.bell();
		await w.shows(`[data-fresh][data-rows-memo~="${made}"]`);
		const after = Number(await w.value<string>(`document.querySelector("[data-fresh]").dataset.thingsAnswers`));
		assert.ok(after > before, "a row added gives useThings a new answer");
	});
});
