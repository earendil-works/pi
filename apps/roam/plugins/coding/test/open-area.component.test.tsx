// The agents' `open` in the session's area (ERNDL-1314) in a page (`test/coding-page.tsx`), at a phone's
// width and a desktop's, over a real session: a script's `open`
// for the reader, written as Durable writes it and shown as the tool shows it (`ShownThings`' event), opens every
// thing it showed without the focus (no history move), whether the page saw its calls only ended or only in the
// script's result; on a phone a thing in the + sheet opens a view, focused
// (a step), and returns to the sheet when closed. A placed frame still opens a row from its header without navigating.
// The open as the call ends, its unseen tab
// or its pane shown at once, and the card's Open in a browser: `open-area.test.ts` (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId } from "@earendil-works/pi-roam/v1";
import { ShownThings } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import { absent, back, gone, here, present } from "../../../test/world-page.tsx";
import { pathTo, press, step } from "./app-page.ts";

const KINDS = { name: "chrome-kinds", facet: chromeKinds };

/**
 * Deploy fix's page at `viewport` with cards (the chrome's test kind, with views) named `names` in it, for its owner or a
 * viewer of Pi.
 */
async function deployFix(
	viewport: Viewport,
	names: readonly string[],
	{ conversations = false, viewer = false }: { readonly conversations?: boolean; readonly viewer?: boolean },
) {
	return codingPage(
		// The harness plugin's page facet draws the `open` card; the frame opens what the agents show.
		{ viewport, conversations, facets: [KINDS], builtIns: ["harness"], as: viewer ? "outsider" : "owner" },
		async ({ pi, p3, deployFix, thing, role }) => {
			if (viewer) await role(pi, "viewer");
			const cards: ThingId[] = [];
			for (const name of names) cards.push(await thing(CardKind, name, deployFix));
			return { cards, address: at([pi, p3, deployFix]) };
		},
	);
}

it("opens a thing from a placed frame's Things list without navigating the host app", async () => {
	const { page, plan } = await codingPage(
		{ viewport: PHONE, facets: [{ name: "coding-frame-probe", facet: codingFrameProbe }, KINDS] },
		async ({ pi, p3, deployFix, thing }) => ({
			plan: await thing(CardKind, "Plan", deployFix),
			address: pathTo([pi, p3], "?app=roam-coding-frame-probe.app"),
		}),
	);
	const host = here();
	await press(page, "[data-coding-session-header] [data-coding-things]");
	await press(page, `[data-coding-things-list] [data-things-row='${plan}']`);
	await gone("[data-coding-things-list]");
	assert.ok(!absent(`[data-coding-view='thing:${plan}']`), "opened in the placed frame");
	assert.equal(here(), host);
});

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	/** Whether every one of `things` has its tab in the session's area (a phone's strip tab, a desktop's pane tab). */
	const tabs = (things: readonly ThingId[]) =>
		things.every(
			(thing) =>
				!absent(viewport.phone ? `[data-coding-chip='thing:${thing}']` : `[data-pane-tab='thing:${thing}']`),
		);

	describe(`the agents' open in the session's area (${form})`, () => {
		it(`opens every thing a script showed, its calls seen only ended or only in its result (${form})`, async () => {
			const names = ["One", "Two", "Three", "Four", "Five"];
			const { page, cards, deployFix: session } = await deployFix(viewport, names, { conversations: true });
			const writes = await written(page, session);
			const reader = { kind: "person", person: page.person, name: page.name } as const;
			const [first, more] = [cards.slice(0, 3), cards.slice(3)];
			await present("[data-transcript]");
			// The page holds what the agents show (an event reaches the holders there when it is emitted).
			await page.loaded();
			assert.equal(page.frames.holds().filter(({ contract }) => contract === ShownThings.name).length, 1, "held");
			const moves = page.moves.length;
			// The calls ended before the page saw them run: they come ended (shown then), then the script settles.
			await writes.shown({ call: "s1", things: first, to: reader, step: "quick" }, context);
			await waitFor(() => assert.ok(tabs(first), "the first script's things open"));
			await writes.shown({ call: "s1", things: first, to: reader, step: "settle" }, context);
			// A second script whose calls the page sees only in its result (shown, as the tool did while they ran).
			await writes.shown({ call: "s2", things: [], to: reader, step: "start" }, context);
			// Its run's line, as a reader finds it: the second, on the script.
			await waitFor(() => {
				const lines = document.querySelectorAll("[data-transcript-activity]");
				assert.equal(lines.length, 2, "two runs' lines");
				assert.ok(lines[1]!.querySelector("[data-current]")?.textContent?.includes("script"), "on the script");
			});
			await writes.shown({ call: "s2", things: more, to: reader, step: "settle" }, context);
			await waitFor(() => assert.ok(tabs(more), "the second script's things open"));
			await page.loaded();
			assert.deepEqual(page.moves.slice(moves), [], "no focus taken: no history move");
		});

		if (viewport.phone)
			it("opens a thing from the phone's + sheet, one step from Chat", async () => {
				// A viewer: the + offers the things to open alone, nothing to make.
				const { page, cards } = await deployFix(viewport, ["Plan"], { viewer: true });
				const chat = here();
				const thing = cards[0]!;
				const start = step();
				const item = `[data-coding-add-thing='${thing}']`;
				async function list() {
					await press(page, "[data-coding-add]");
					await present(item);
				}
				await list();
				assert.equal(step(), start + 1);
				await back();
				await gone(item);
				assert.equal(step(), start);
				await list();
				await press(page, item);
				await waitFor(() => assert.ok(here().includes(`/-/~thing/${thing}`), here()));
				await present(`[data-coding-view='thing:${thing}']`);
				assert.equal(step(), start + 1, "no sheet left behind");
				await gone("[data-coding-add]");
				await press(page, `[data-coding-chip-close='thing:${thing}']`);
				await present("[data-coding-add]");
				await waitFor(() => assert.equal(step(), start));
				assert.equal(here(), chat);
			});
	});
}
