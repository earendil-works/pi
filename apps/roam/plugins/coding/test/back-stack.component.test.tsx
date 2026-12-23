// The back stack of the coding app's flows in a page (`test/coding-page.tsx`), with the exact history moves of
// each step (Mario: "really wonky interactions with pick and back button"): every visible step is one history entry,
// Back undoes exactly the last one, a replace adds none, and no two entries in a row show the same screen. A row of the
// screen shown makes no entry; a place's `/settings` address is the generic Settings face, while a link to a place's or
// a thing's Settings from the coding app shows them in the app, its arrival address replaced in place; a thing from
// above's "Edit where it lives" links to its Settings in the coding app at its place, one step (the link keeps its
// element as the face's Hide line comes; its click is the base listener's:
// test/follow-links.test.ts); a thing opened from Settings stays in Settings in the coding app below a place opening
// with another app; a session's side view added from a "+" menu and closed by its ×, or a view's × on a phone (which
// shows the view shown before it), leaves no entry to Back through. The flows across documents, a real removal and archive under the page in a browser:
// `back-stack.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { absent, BY, back, gone, here, present } from "../../../test/world-page.tsx";
import { CodingApp } from "../contract.ts";
import { addView, openRail, ownThing, pathTo, press, step } from "./app-page.ts";

/** Waits for the address `url`. */
const landed = (url: string, what?: string) => waitFor(() => assert.equal(here(), url, what));

/** The coding-side entry the cases add. */
const NOTES = "roam-test-coding-side.notes";

/** The cards' views (the chrome's test kind) and the side entries. */
const FACETS = [
	{ name: "chrome-kinds", facet: chromeKinds },
	{ name: "coding-side", facet: codingSide },
];

describe("the coding app's back stack", () => {
	it("a phone's × on the shown view shows the view shown before it, not Chat, in place", async () => {
		const { page, card } = await codingPage(
			{ viewport: PHONE, facets: FACETS },
			async ({ pi, p3, deployFix, thing }) => {
				const card = await thing(CardKind, "Plan", deployFix);
				return { card, address: pathTo([pi, p3, deployFix], `/-/~thing/${card}?app=${CodingApp}`) };
			},
		);
		const plan = here();
		const before = step();
		// From one view to another on a phone: a replace.
		await addView(page, NOTES);
		await waitFor(() => assert.ok(here().includes("/-/~side/"), here()));
		assert.equal(step(), before, "a replace");
		await press(page, "[data-coding-chip-close^='side:']");
		await landed(plan, "the plan again, not Chat");
		await present(`[data-coding-view='thing:${card}']`);
		assert.equal(step(), before, "in place");
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the coding app's back stack (${form})`, () => {
		it(`a row of the screen shown makes no entry; its drawer closes (${form})`, async () => {
			const { page, pi, loose } = await codingPage({ viewport }, ({ pi }) => ({ address: at([pi]) }));
			const before = step();
			await openRail(page, viewport);
			await press(page, `[data-coding-row='${loose}']`);
			await landed(at([pi, loose]));
			await present(`[data-coding-session='${loose}']`);
			assert.equal(step(), before + 1);
			await openRail(page, viewport);
			await press(page, `[data-coding-row='${loose}']`);
			await gone("[data-coding-drawer] [data-coding-rail]");
			await page.loaded();
			assert.equal(step(), before + 1, "no second entry of the same screen");
			await back();
			await landed(at([pi]));
		});

		it(`a /settings address is the generic face, no app drawing it (${form})`, async () => {
			const { page } = await codingPage({ viewport }, ({ pi, p3 }) => ({ address: pathTo([pi, p3], "/settings") }));
			await present("[data-things-settings]");
			await page.loaded();
			assert.ok(absent("[data-coding-app]"), "no app");
		});

		it(`a link to a place's Settings from the app shows them in the app, in place (${form})`, async () => {
			// Its arrival address: the app's own Settings piece, in place.
			const { page, pi, p3 } = await codingPage({ viewport }, ({ p3 }) => ({
				address: `/at/w/${p3}/settings?from=${CodingApp}`,
			}));
			await landed(pathTo([pi, p3], `/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-things-settings]");
			assert.deepEqual([...new Set(page.moves.map(({ kind }) => kind))], ["replace"], "replaced in place");
		});

		it(`a link to a thing's Settings from the app shows them in the app, in place (${form})`, async () => {
			const { page, pi, tools } = await codingPage({ viewport }, async ({ pi, things }) => {
				const tools = await ownThing(things, CodingToolsKind, pi);
				return { tools, address: `/at/w/${pi}/t/${tools}/settings?from=${CodingApp}` };
			});
			await landed(pathTo([pi], `/t/${tools}/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-coding-hosted-settings]");
			assert.deepEqual([...new Set(page.moves.map(({ kind }) => kind))], ["replace"], "replaced in place");
		});

		it(`a thing from above's "Edit where it lives" opens its Settings in the coding app where it lives, Back returning (${form})`, async () => {
			// A Viewer of Pi, who hides nothing in p3 yet.
			const { page, pi, p3, tools } = await codingPage(
				{ viewport, as: "outsider" },
				async ({ pi, p3, things, role }) => {
					await role(pi, "viewer");
					const tools = await ownThing(things, CodingToolsKind, pi);
					return { tools, address: pathTo([pi, p3], `/t/${tools}/-/~settings?app=${CodingApp}`) };
				},
			);
			const above = here();
			await present("[data-coding-app] [data-things-thing-settings='above']:not([data-drawing])");
			const before = step();
			const link = await present("[data-things-where-it-lives]");
			await page.loaded();
			assert.ok(absent("[data-things-from-line='hide']"), "no Hide for a Viewer");
			// An Editor of p3 from here on: the link keeps its element as the face's Hide line appears (it was drawn again
			// in another place of the line, and a click on its way landed on the old one).
			const party = { kind: "person", person: page.person } as const;
			await page.things.setRole({ workspace: p3, party, role: "editor", source: BY, by: BY });
			await present("[data-things-from-line='hide']");
			assert.ok(link.isConnected, "the link keeps its element");
			assert.equal(link.getAttribute("href"), `/at/w/${pi}/t/${tools}/settings?from=${CodingApp}`);
			await page.user.click(link);
			await landed(pathTo([pi], `/t/${tools}/-/~settings?app=${CodingApp}`), "the link's click landed");
			await present("[data-coding-app] [data-things-thing-settings='here']");
			assert.equal(step(), before + 1, "one step");
			await back();
			await landed(above);
			await present("[data-coding-app] [data-things-thing-settings='above']");
		});

		it(`a thing opened from Settings stays in Settings in the coding app, below a place opening with another app (${form})`, async () => {
			const { page, pi, p3, card } = await codingPage(
				{ viewport, facets: [...FACETS, { name: "test-app", facet: testApp }] },
				async ({ pi, p3, thing, things }) => {
					await things.setOpensWith({
						workspace: p3,
						opensWith: { kind: "app", app: ids.view("roam-test-app.app") },
					});
					return {
						card: await thing(CardKind, "Plan", p3),
						address: pathTo([pi, p3], `/-/~settings?app=${CodingApp}`),
					};
				},
			);
			const settings = here();
			await present("[data-coding-app] [data-things-settings]");
			const before = step();
			await press(page, `[data-things-row='${card}']`);
			await landed(pathTo([pi, p3], `/t/${card}/-/~settings?app=${CodingApp}`));
			await present("[data-coding-app] [data-things-thing-settings]");
			assert.equal(step(), before + 1, "the row's one step");
			await back();
			await landed(settings);
		});

		it(`a session's side view opened and closed leaves no entry to Back through (${form})`, async () => {
			const { page, pi, p3, deployFix } = await codingPage({ viewport, facets: FACETS }, ({ pi }) => ({
				address: at([pi]),
			}));
			const session = at([pi, p3, deployFix]);
			// To the session in one step, as from the rail.
			await openRail(page, viewport);
			await press(page, `[data-coding-fold='${p3}']`);
			await press(page, `[data-coding-row='${deployFix}']`);
			await landed(session);
			const before = step();
			await addView(page, NOTES);
			await waitFor(() => assert.ok(here().includes("/-/~side/"), here()));
			assert.equal(step(), before + 1);
			// A desktop closes it with its tab's ×; a phone with the shown chip's ×, which shows Chat.
			await press(page, viewport.phone ? "[data-coding-chip-close^='side:']" : `[data-pane-close='side:${NOTES}']`);
			await landed(session);
			await waitFor(() => assert.equal(step(), before));
			await back();
			await landed(at([pi]));
		});
	});
}
