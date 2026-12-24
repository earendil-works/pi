// A real change gives a page hook its next answer (page.md, "Identity"), so a memo keyed on the answer reads the
// change, on the hooks probe's `fresh` probe (`test/plugins/hooks-probe/identity.tsx`): a role changed on a held thing
// (its reference stays one object, the hold's answer is new), a sheet opened (`useSheet`'s object), a thing made in a
// list (`useThings`' answer); and what a hook's stable answer must not hide: a sheet's `ended` after Back reads the
// sheets as they are then, page.md's grant recipe for raw references reads a tick lost while held, a preference written
// comes back. That they keep their identity while nothing changed: `hook-identity.test.ts`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { BROWSER_SKIP, ids } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";
import { Flag } from "./plugins/hooks-probe/contract.ts";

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
		// A Participant on it: Pull lets her in, so its row stays (a Viewer has no tick on a bell and isn't let in: its
		// row showed only until her Viewer row on it landed).
		const made = await w.bell({ role: "participant" });
		await w.shows(`[data-fresh][data-rows-memo~="${made}"]`);
		const after = Number(await w.value<string>(`document.querySelector("[data-fresh]").dataset.thingsAnswers`));
		assert.ok(after > before, "a row added gives useThings a new answer");
	});

	// Astra, round 1 (must 1): `isOpen` read the keys of the render that made the object, so an `ended` after Back read
	// a sheet closed with it as open.
	it("a sheet's ended, after Back closed the stack, reads the other sheets closed", async () => {
		await w.probe("fresh", { w: w.team, t: bell });
		await w.page.browser.click("[data-fresh-outer]");
		await w.shows(`[data-fresh][data-outer="true"]`);
		await w.page.browser.click("[data-fresh-inner]");
		await w.shows(`[data-fresh][data-inner="true"]`);
		await w.page.browser.back();
		await w.shows(`[data-fresh][data-outer="false"][data-inner="false"]`);
		await w.shows("body[data-outer-at-end]");
		assert.equal(
			await w.value<string>("document.body.dataset.outerAtEnd"),
			"false",
			"isOpen in ended reads the outer sheet closed",
		);
	});

	// Astra, round 1 (must 2): a raw reference keeps its identity across a grant change; page.md's recipe (useLive, a memo
	// keyed on the live reference and its grant, useHeldAll's references each in a child with useLive) reads the loss.
	it("page.md's grant recipe for raw references reads a tick lost while held", async () => {
		await w.probe("fresh", { w: w.team, t: bell });
		await w.shows(`[data-grants][data-grant-now="true"][data-grant-memo="true"] [data-grant-all-memo="true"]`);
		await w.role(bell, "viewer");
		await w.shows(`[data-grants][data-grant-now="false"]`);
		const read = await w.value<{ memo: string; all: string }>(
			`({ memo: document.querySelector("[data-grants]").dataset.grantMemo, all: document.querySelector("[data-grant-all-memo]").dataset.grantAllMemo })`,
		);
		assert.deepEqual(read, { memo: "false", all: "false" }, "the recipe's memos read the lost tick");
	});

	// Astra, round 1: a preference written by its holder comes back to it, each way.
	it("a preference written reaches its holder, each way", async () => {
		// Before the hold connects, the hook shows its default (false) but cannot write yet.
		await w.page.server.host.root(
			async (ctx) => {
				const flag = await ctx.get(MyPreferences, { key: Flag.name });
				await flag.set({ version: Flag.version, value: true }, ctx);
			},
			context,
			{ principal: w.page.as },
		);
		await w.probe("fresh", { w: w.team, t: bell });
		await w.shows(`[data-fresh][data-flag="true"]`);
		await w.page.browser.click("[data-fresh-flag]");
		await w.shows(`[data-fresh][data-flag="false"]`);
		await w.page.browser.click("[data-fresh-flag]");
		await w.shows(`[data-fresh][data-flag="true"]`);
	});
});
