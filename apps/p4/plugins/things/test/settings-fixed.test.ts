// A fixed thing's Settings (made in its workspace's own commit; target §8 "Things a workspace is made with") in a
// browser, on the real store, at both widths, light and dark: its face with Rename and no Move or Delete though linked
// only there, the line saying why right under its head (no Manage heading) worded by its workspace kind (or the things layer's), shown only once that kind is
// known; its row's sheet on the workspace's face saying the same, with no Move or Delete. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { KindName } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, pageWorld, SHOTS } from "@earendil-works/p4/v1/testing";
import { attributeValues, LOOKS, press, recordAttribute } from "../../../test/page-tools.ts";
import { FACE } from "./share-page.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The components probe the page tests load (`pageWorld`'s default). */
const THINGS_PROBE = ["test/plugins/things-probe"];

describe("a fixed thing's Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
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
				const crew = await made(ids.kind("p4-test-fixed-probe.crew"), "Crew");
				// Every value the line's marker takes, from the document's start: the line shows only once its workspace
				// kind is known, never first with the generic words.
				await recordAttribute(w.page, "data-things-fixed-line");
				await w.probe("settings-thing", { w: crew.workspace, t: crew.badge });
				await w.shows("[data-things-head] [data-things-rename-open]");
				await lineReads("Part of this crew: it can't be removed or moved.");
				assert.deepEqual(await attributeValues(w.page, "data-things-fixed-line"), ["p4-test-fixed-probe.crew"]);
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
				const bare = await made(ids.kind("p4-test-fixed-probe.bare"), "Bare");
				await w.probe("settings-thing", { w: bare.workspace, t: bare.badge });
				await lineReads("Part of this workspace: it can't be removed or moved.");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
