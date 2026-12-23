// A fixed thing's Settings (made in its workspace's own commit; target §8 "Things a workspace is made with") in a
// browser, on the real store (its face and its row's sheet at both widths in a component test,
// `settings-fixed.component.test.tsx`, ERNDL-1768): its face with Rename and no Move or Delete though linked
// only there, the line saying why right under its head (no Manage heading) worded by its workspace kind (or the things
// layer's), shown only once that kind is known; its row's sheet on the workspace's face saying the same, with no Move
// or Delete. One nobody is let in on (the fixed probe's Helpers seeded in Pi, an agents' tick alone): its row opens its
// face too, with its head and the 🔒 line alone, and has no ⋯ (its sheet would hold no action). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { KindName } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, ids, pageWorld, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { attributeValues, LOOKS, press, recordAttribute } from "../../../test/page-tools.ts";
import { FACE } from "./share-page.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The components probe the page tests load (`pageWorld`'s default). */
const THINGS_PROBE = ["test/plugins/things-probe"];

describe("a fixed thing's Settings", { skip: BROWSER_SKIP }, () => {
	// One run, the desktop's in light: the line never showing the generic words first (every value its marker took). The
	// face, its line and its row's sheet at both widths are in a component test (`settings-fixed.component.test.tsx`).
	for (const { viewport, colorScheme } of LOOKS.filter(
		(look) => !look.viewport.phone && look.colorScheme === "light",
	)) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`has Rename and no Move or Delete, its line worded by its workspace kind, its row's sheet saying it (${look})`, async () => {
			const w = await pageWorld({ plugins: [...THINGS_PROBE, "test/plugins/fixed-probe"], viewport, colorScheme });
			try {
				/** A workspace of `kind` in Pi, the page's person an Editor in it (Rename, Move, Hide); and its badge. */
				const made = (kind: KindName, name: string) =>
					w.store(async (store, ctx) => {
						const workspace = await store.makeWorkspace({ kind, workspace: w.pi, name, input: {}, by: BY }, ctx);
						await store.setRole({ workspace, party: w.party, role: "editor", source: BY, by: BY }, ctx);
						const [place] = await store.placesIn(workspace, ctx);
						return { workspace, badge: place!.thing };
					});
				/** Waits until the fixed line reads `text` (it shows once its workspace kind is known). */
				const lineReads = (text: string) =>
					w.page.browser.wait(
						`document.querySelector("[data-things-fixed-line]")?.textContent === ${JSON.stringify(text)}`,
					);
				const crew = await made(ids.kind("roam-test-fixed-probe.crew"), "Crew");
				// Every value the line's marker takes, from the document's start: the line shows only once its workspace
				// kind is known, never first with the generic words.
				await recordAttribute(w.page, "data-things-fixed-line");
				await w.probe("settings-thing", { w: crew.workspace, t: crew.badge });
				await w.shows("[data-things-head] [data-things-rename-open]");
				await lineReads("Part of this crew: it can't be removed or moved.");
				assert.deepEqual(await attributeValues(w.page, "data-things-fixed-line"), ["roam-test-fixed-probe.crew"]);
				for (const absent of ["[data-things-delete]", "[data-things-move-open]", "[data-things-manage]"])
					assert.ok(await w.gone(absent), absent);
				// The line right under the head, no Manage heading over it.
				assert.equal(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector("[data-things-head]").nextElementSibling?.hasAttribute("data-things-fixed-line") === true`,
					),
					true,
					"the 🔒 line right under the head",
				);
				assert.doesNotMatch(await w.page.browser.text("[data-things-thing-settings]"), /Manage/);
				await w.page.browser.screenshot(join(SHOTS, `settings-fixed-${look.replace(", ", "-")}.png`));
				// Its row's sheet (its ⋯'s) on the workspace's face: no Move or Delete, the same line saying why.
				await w.probe("settings", { w: crew.workspace });
				const sheet = `[data-things-thing-sheet="${crew.badge}"]`;
				await press(w, `${FACE} [data-things-row-more="${crew.badge}"]`);
				await w.page.browser.settled(sheet);
				await w.shows(`${sheet} [data-things-row-rename="${crew.badge}"]`);
				for (const absent of ["[data-things-row-move]", "[data-things-row-delete]"])
					assert.ok(await w.gone(`${sheet} ${absent}`), absent);
				assert.match(await w.page.browser.text(sheet), /Part of this crew: it can't be removed or moved\./);
				// A workspace kind that words no line: the things layer's.
				const bare = await made(ids.kind("roam-test-fixed-probe.bare"), "Bare");
				await w.probe("settings-thing", { w: bare.workspace, t: bare.badge });
				await lineReads("Part of this workspace: it can't be removed or moved.");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`one nobody is let in on (Global's Helpers): its row opens its face, the head and the 🔒 line alone; no ⋯ (${look})`, async () => {
			const w = await pageWorld({
				as: "owner",
				plugins: [...THINGS_PROBE, "test/plugins/fixed-probe"],
				viewport,
				colorScheme,
			});
			try {
				// The helpers: seeded in Pi, fixed, only an agents' tick, so no person is let in.
				const tools = await w.store(
					async (store, ctx) =>
						(await store.placesIn(w.pi, ctx)).find(({ kind }) => kind === "roam-test-fixed-probe.helpers")!.thing,
				);
				const row = `${FACE} [data-things-row="${tools}"]`;
				await w.probe("settings", { w: w.pi });
				await w.shows(row);
				// Its sheet would hold no action for the owner (no Open, no Rename, fixed): no ⋯.
				assert.ok(await w.gone(`[data-things-row-more="${tools}"]`), "no ⋯ over an empty sheet");
				await press(w, row);
				await w.page.browser.wait(`location.pathname.endsWith(${JSON.stringify(`/t/${tools}/settings`)})`);
				// Its face: the head (its name, where it lives) and the 🔒 line; no part, Share or Manage.
				await w.probe("settings-thing", { w: w.pi, t: tools });
				await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-fixed-line]");
				assert.equal(await w.page.browser.text("[data-things-head] [data-things-name]"), "Helpers");
				for (const absent of ["[data-things-share]", "[data-things-manage]", "[data-things-rename-open]"])
					assert.ok(await w.gone(absent), absent);
				await w.page.browser.screenshot(join(SHOTS, `settings-not-let-in-${look.replace(", ", "-")}.png`));
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
