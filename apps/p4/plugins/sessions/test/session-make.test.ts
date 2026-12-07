// The session kind's make form (`session-make.tsx`) through the add sheet, in a browser, on the real store, at both
// widths: the first-login sign-in's own submit sends only its answer (its sheet sits outside the session's form); the
// first-login ask while no model reaches a new session there; the model left out untouched; Private prefilled from the
// nearest defaults' `shared` (Pi's: shared, so unticked) and, ticked, the session made Private in its one commit (the
// making table's row 26), left out untouched. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	type PageWorld,
	pageWorld,
	releaseFrames,
} from "../../things/test/page-world.ts";

const SESSION = "p4.sessions.session";

/** The sessions right below Team, as the server: whether each is Private. */
async function sessions(w: PageWorld): Promise<readonly (boolean | undefined)[]> {
	const rows = await w.store(
		async (store, ctx) => (await store.workspaces.children.page({ parent: w.team }, 20, ctx)).items,
	);
	return Promise.all(
		rows.map(
			async ({ workspace }) =>
				(await w.store(async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items))[0]
					?.private,
		),
	);
}

describe("the session's make form", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`the first-login sign-in's submit sends only its answer, never the session's make (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.recordFrames();
				await w.probe("add-start", { start: SESSION });
				await browser.click("[data-sessions-sign-in]");
				await browser.click('[data-things-make="p4.providers.anthropic"]');
				await browser.click('[data-providers-method-item="api_key"]');
				await w.shows('[data-providers-prompt="secret"]');
				await browser.type("[data-providers-prompt]", "sk-test-no-network");
				await gateFrames(w.page, "");
				try {
					await browser.click("[data-providers-submit]");
					await gatedFrames(w.page);
					const calls = (await heldFrames(w.page)).filter((frame) => frame.kind === "call");
					assert.equal(calls.length, 1, "the sign-in's answer alone");
				} finally {
					await releaseFrames(w.page);
				}
				assert.deepEqual(await sessions(w), [], "no session made");
			} finally {
				await w.close();
			}
		});

		it(`asks for a first login, prefills Private from the nearest defaults, makes it Private when ticked (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("add-start", { start: SESSION });
				await w.shows("[data-sessions-make]");
				// No model provider reaches a new session here yet.
				await w.shows("[data-sessions-make] [data-sessions-first-login]");
				// Pi's defaults share new sessions: Private starts unticked.
				assert.equal(
					await browser.evaluate(
						`document.querySelector("[data-things-private-choice]").getAttribute("aria-checked")`,
					),
					"false",
				);
				await browser.click("[data-things-private-choice]");
				await w.shows("[data-sessions-make-go]:not([disabled])");
				await browser.click("[data-sessions-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				assert.deepEqual(await sessions(w), [true]);
				// Untouched, Private is left out: the nearest defaults' (shared).
				await browser.click("[data-open-dialog]");
				await w.shows("[data-sessions-make-go]:not([disabled])");
				await browser.click("[data-sessions-make-go]");
				const both = await eventually(
					() => sessions(w),
					(made) => made.length === 2,
				);
				assert.deepEqual(both.toSorted(), [false, true]);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
