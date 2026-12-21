// The back stack of the coding app's flows on page stand-ins (`coding-stand-ins.tsx`), with the exact history moves of
// each step (Mario: "really wonky interactions with pick and back button"): every visible step is one history entry,
// Back undoes exactly the last one, a replace adds none, and no two entries in a row show the same screen. A row of the
// screen shown makes no entry; a place's `/settings` address is the generic Settings face, while a link to a place's or
// a thing's Settings from the coding app shows them in the app, its arrival address replaced in place; a thing from
// above's "Edit where it lives" links to its Settings in the coding app at its place, one step, clicked as soon as the
// face shows (the link keeps its element while the face's lines settle; its click is the base listener's:
// test/follow-links.test.ts); a thing opened from Settings stays in Settings in the coding app below a place opening
// with another app; a session's side view added from a "+" menu and closed by its ×, or a view's × on a phone (which
// shows the view shown before it), leaves no entry to Back through. The flows across documents, a real removal and archive under the page in a browser:
// `back-stack.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { waitFor } from "@testing-library/dom";
import { addView, at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { CodingApp } from "../contract.ts";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Waits for the address `url`. */
function landed(url: string): Promise<void> {
	return waitFor(() => assert.equal(page!.history.url, url));
}

/** Pi's coding tools: a thing living in Pi. */
const tools = ids.thing("tools", CodingToolsKind);
const TOOLS = { thingsInPi: [{ thing: tools, kind: CodingToolsKind.name, name: "Tools", ticks: ["read"] }] };

/** A card (the chrome's test kind, with views), with the facet drawing it and its object. */
const card = ids.thing("card", CardKind);
/** The coding-side entry the cases add. */
const NOTES = "roam-test-coding-side.notes";

const CARDS = {
	facets: [
		{ name: "chrome-kinds", facet: chromeKinds },
		{ name: "coding-side", facet: codingSide },
	],
	serve: [standIn(CardKind, () => ({ size: constant("big") }))],
};

describe("the coding app's back stack", () => {
	it("a phone's × on the shown view shows the view shown before it, not Chat, in place", async () => {
		const plan = pathTo([PI, P3, DEPLOY_FIX], `/-/~thing/${card}?app=${CodingApp}`);
		page = await codingStandIns(
			{
				address: plan,
				viewport: PHONE,
				...CARDS,
				thingsInDeployFix: [{ thing: card, kind: CardKind.name, name: "Plan", ticks: ["use"] }],
			},
			context,
		);
		const before = page.history.index;
		// From one view to another on a phone: a replace.
		await addView(page, NOTES);
		await waitFor(() => assert.ok(page!.history.url.includes("/-/~side/"), page!.history.url));
		assert.equal(page.history.index, before, "a replace");
		await page.user.click(await present("[data-coding-chip-close^='side:']"));
		await waitFor(() => assert.ok(page!.history.url.includes(`/-/~thing/${card}`), "the plan again, not Chat"));
		assert.equal(page.history.index, before, "in place");
		assert.deepEqual(page.errors, []);
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	/** Opens the rail's drawer on a phone (a desktop's rail shows already). */
	const rail = async () => {
		if (!viewport.phone) return;
		await page!.user.click(await present("[data-coding-rail-open]"));
		await present("[data-coding-drawer] [data-coding-rail]");
	};

	describe(`the coding app's back stack (${form})`, () => {
		it(`a row of the screen shown makes no entry; its drawer closes (${form})`, async () => {
			const start = at([PI]);
			page = await codingStandIns({ address: start, viewport }, context);
			const before = page.history.index;
			await rail();
			await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
			await landed(at([PI, LOOSE]));
			await present(`[data-coding-session='${LOOSE}']`);
			assert.equal(page.history.index, before + 1);
			await rail();
			await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
			await waitFor(() => assert.ok(document.querySelector("[data-coding-drawer] [data-coding-rail]") === null));
			assert.equal(page.history.index, before + 1, "no second entry of the same screen");
			page.back();
			await landed(start);
			assert.deepEqual(page.errors, []);
		});

		it(`a /settings address is the generic face; a link to Settings from the app shows them in the app, in place (${form})`, async () => {
			// A typed `/settings` address: the generic face, no app drawing it.
			page = await codingStandIns({ address: pathTo([PI, P3], "/settings"), viewport, ...TOOLS }, context);
			await present("[data-things-settings]");
			assert.ok(document.querySelector("[data-coding-app]") === null, "no app");
			await page.close(context);
			// A link to its Settings from the coding app (its arrival address): the app's own Settings piece, in place.
			page = await codingStandIns(
				{ address: `/at/w/${P3}/settings?from=${CodingApp}`, viewport, ...TOOLS },
				context,
			);
			await landed(pathTo([PI, P3], `/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-things-settings]");
			assert.equal(page.history.index, 0, "replaced in place");
			await page.close(context);
			page = await codingStandIns(
				{ address: `/at/w/${PI}/t/${tools}/settings?from=${CodingApp}`, viewport, ...TOOLS },
				context,
			);
			await landed(pathTo([PI], `/t/${tools}/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-coding-hosted-settings]");
			assert.equal(page.history.index, 0, "replaced in place");
			assert.deepEqual(page.errors, []);
		});

		it(`a thing from above's "Edit where it lives" opens its Settings in the coding app where it lives, Back returning (${form})`, async () => {
			const above = pathTo([PI, P3], `/t/${tools}/-/~settings?app=${CodingApp}`);
			page = await codingStandIns({ address: above, viewport, kinds: [CodingToolsKind], ...TOOLS }, context);
			await present("[data-coding-app] [data-things-thing-settings='above']:not([data-drawing])");
			const before = page.history.index;
			// Clicked as soon as the face shows: the link keeps its element while the place's hold answers and its Hide
			// line appears (it was drawn again in another place of the line, and the click landed on the old one).
			const link = await present("[data-things-where-it-lives]");
			assert.equal(link.getAttribute("href"), `/at/w/${PI}/t/${tools}/settings?from=${CodingApp}`);
			await page.user.click(link);
			const there = pathTo([PI], `/t/${tools}/-/~settings?app=${CodingApp}`);
			await waitFor(() => assert.equal(page!.history.url, there, "the link's click landed"));
			await present("[data-coding-app] [data-things-thing-settings='here']");
			assert.equal(page.history.index, before + 1, "one step");
			page.back();
			await landed(above);
			await present("[data-coding-app] [data-things-thing-settings='above']");
			assert.deepEqual(page.errors, []);
		});

		it(`a thing opened from Settings stays in Settings in the coding app, below a place opening with another app (${form})`, async () => {
			const settings = pathTo([PI, P3], `/-/~settings?app=${CodingApp}`);
			page = await codingStandIns(
				{
					address: settings,
					viewport,
					...CARDS,
					facets: [...CARDS.facets, { name: "test-app", facet: testApp }],
					p3OpensWith: { kind: "app", app: ids.view("roam-test-app.app") },
					thingsInP3: [{ thing: card, kind: CardKind.name, name: "Plan", ticks: ["use"] }],
				},
				context,
			);
			await present("[data-coding-app] [data-things-settings]");
			const before = page.history.index;
			await page.user.click(await present(`[data-things-row='${card}']`));
			await landed(pathTo([PI, P3], `/t/${card}/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-things-thing-settings]");
			assert.equal(page.history.index, before + 1, "the row's one step");
			page.back();
			await landed(settings);
			assert.deepEqual(page.errors, []);
		});

		it(`a session's side view opened and closed leaves no entry to Back through (${form})`, async () => {
			const start = at([PI]);
			const session = at([PI, P3, DEPLOY_FIX]);
			page = await codingStandIns({ address: start, viewport, ...CARDS }, context);
			// To the session in one step, as from the rail.
			await rail();
			await page.user.click(await present(`[data-coding-fold='${P3}']`));
			await page.user.click(await present(`[data-coding-row='${DEPLOY_FIX}']`));
			await landed(session);
			const before = page.history.index;
			await addView(page, NOTES);
			await waitFor(() => assert.ok(page!.history.url.includes("/-/~side/"), page!.history.url));
			assert.equal(page.history.index, before + 1);
			// A desktop closes it with its tab's ×; a phone with the shown chip's ×, which shows Chat.
			await page.user.click(
				await present(viewport.phone ? "[data-coding-chip-close^='side:']" : `[data-pane-close='side:${NOTES}']`),
			);
			await landed(session);
			await waitFor(() => assert.equal(page!.history.index, before));
			page.back();
			await landed(start);
			assert.deepEqual(page.errors, []);
		});
	});
}
