// The session's elevations in its dock (`session-elevated.tsx`) in a page (`test/coding-page.tsx`), each given on its
// server: no button while the agents hold none; with some, a bolt and their count beside
// Share, the list in a popover on a desktop (each place by name, the one the reader can't see last, who gave it and
// until when, Take back where the reader holds Share there, Take back all for two or more) and in a sheet on a phone,
// which stays open as its last row goes; Take back all finishes across leaving the session and a plugin apply. The list on the real server: `test/things/session-elevations.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { epochNow, epochPlus, NO_TIME, SessionElevations } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { applying } from "../../../test/applying.ts";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { heldProbe } from "../../../test/held-probe.ts";
import { absent, gone, present } from "../../../test/world-page.tsx";
import { SessionElevated } from "../session-elevated.tsx";
import { press } from "./app-page.ts";

/** Where the agents are Admin: at Webshop until taken back, at Ops until a time, at a place out of the reader's sight. */
type Place = "Webshop" | "Ops" | "Hidden";

/**
 * Deploy fix's page at `viewport` for an Admin of its project, of Webshop and of Ops, in no place else, the session's
 * agents elevated at `places`: Webshop by Mario, Ops by Anna.
 */
async function open(viewport: Viewport, places: readonly Place[]) {
	const made = await codingPage(
		{ viewport, as: "outsider", conversations: true },
		async ({ pi, p3, deployFix, place, role, someone, things }) => {
			await role(p3, "admin");
			const [webshop, ops, hidden] = [await place("Webshop", pi), await place("Ops", pi), await place("Hidden", pi)];
			await role(webshop, "admin");
			await role(ops, "admin");
			const party = { kind: "agent", session: deployFix } as const;
			const by = async (name: string) => ({ kind: "person", person: await someone(name) }) as const;
			const given = {
				Webshop: { workspace: webshop, until: NO_TIME, by: await by("Mario") },
				Ops: { workspace: ops, until: epochPlus(epochNow(), 3_600_000), by: await by("Anna") },
				// By no person: nobody to name.
				Hidden: {
					workspace: hidden,
					until: NO_TIME,
					by: { kind: "plugin", plugin: ids.plugin("acme.tools") } as const,
				},
			};
			for (const each of places) await things.elevate({ ...given[each], party });
			return { webshop, ops, hidden, address: at([pi, p3, deployFix]) };
		},
	);
	await present(`[data-coding-session='${made.deployFix}'] [data-composer]`);
	return made;
}

/** The places Take back was called for. */
const takenBack = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract, method }) => contract === SessionElevations.name && method === "takeBack")
		.map(({ args }) => (args[0] as { workspace: string }).workspace);

describe("the session's elevations in its dock", () => {
	it("shows no button while the agents hold none", async () => {
		const { page } = await open(DESKTOP, []);
		await present("[data-coding-here]");
		await page.loaded();
		assert.ok(
			page.frames.holds().some(({ contract }) => contract === SessionElevations.name),
			"asked for them",
		);
		assert.ok(absent("[data-coding-elevated]"), "the dock without the bolt");
	});

	it("lists them in a popover on a desktop, by place, Take back where the reader shares, and Take back all", async () => {
		const { page, webshop, hidden } = await open(DESKTOP, ["Webshop", "Hidden", "Ops"]);
		const button = await present("[data-coding-elevated='3']");
		assert.equal(button.getAttribute("aria-label"), "The agents are Admin at 3 places");
		await press(page, "[data-coding-elevated='3']");
		await present("[data-coding-elevated-popup]");
		const rows = [...document.querySelectorAll("[data-coding-elevated-row]")].map((row) => row.textContent);
		assert.equal(rows.length, 3);
		assert.match(rows[0]!, /^Ops.*Given by Anna until /, "Ops first, by name, until its end");
		assert.match(rows[1]!, /^Webshop.*Given by Mario until taken back/, "Webshop until taken back");
		assert.match(rows[2]!, /^A place you can't see.*Until taken back/, "the one out of sight last, nameless");
		assert.ok(absent(`[data-coding-elevated-take-back='${hidden}']`), "no Share there");
		await present("[data-coding-elevated-take-back-all]");
		await press(page, `[data-coding-elevated-take-back='${webshop}']`);
		await waitFor(() => assert.deepEqual(takenBack(page), [webshop], "Webshop taken back"));
		await present("[data-coding-elevated='2']");
		await gone("[data-coding-elevated-take-back-all]");
	});

	it("takes back every one the reader shares at with Take back all", async () => {
		const { page, webshop, ops } = await open(DESKTOP, ["Webshop", "Hidden", "Ops"]);
		await press(page, "[data-coding-elevated='3']");
		await press(page, "[data-coding-elevated-take-back-all]");
		await waitFor(() => assert.deepEqual(takenBack(page).toSorted(), [ops, webshop].toSorted(), "both taken back"));
		await present("[data-coding-elevated='1']");
	});

	// Astra, ERNDL-1551 step 4: the action kept no hold of the access, so a plugin apply after leaving the session let it
	// go between two Take backs.
	it("finishes Take back all across leaving the session and a plugin apply while its first call is out", async () => {
		const { page, deployFix, webshop, ops, hidden } = await open(DESKTOP, ["Webshop", "Hidden", "Ops"]);
		const holds = heldProbe(page.host);
		await press(page, "[data-coding-elevated='3']");
		const first = page.calls.hold(SessionElevations, "takeBack");
		await press(page, "[data-coding-elevated-take-back-all]");
		let held: string | undefined;
		try {
			await first.made;
			assert.deepEqual(takenBack(page), [ops]);
			page.render(null);
			await gone("[data-coding-elevated]");
			// Its effects' ends run after the frame that took it away.
			await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
			await applying(page.host, async () => {});
			held = holds.state(SessionElevations, { workspace: deployFix });
		} finally {
			first.release();
		}
		assert.equal(held, "live", "the action keeps its access across an apply");
		await waitFor(() => assert.deepEqual(takenBack(page), [ops, webshop], "both taken back"));
		await page.loaded();
		// Shown again: the one out of sight is left.
		page.render(<SessionElevated session={deployFix} />);
		await press(page, "[data-coding-elevated='1']");
		await present("[data-coding-elevated-row]");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-coding-elevated-row]")].map(
				({ dataset }) => dataset.codingElevatedRow,
			),
			[hidden],
		);
	});

	it("lists them in a sheet on a phone, kept open as its last row goes", async () => {
		const { page, webshop } = await open(PHONE, ["Webshop"]);
		await press(page, "[data-coding-elevated='1']");
		await present("[data-sheet-frame] [data-coding-elevated-list]");
		await press(page, `[data-coding-elevated-take-back='${webshop}']`);
		await waitFor(() => assert.deepEqual(takenBack(page), [webshop]));
		await gone("[data-coding-elevated-row]");
		await page.loaded();
		assert.ok(!absent("[data-sheet-frame]"), "the sheet still open");
		assert.ok(absent("[data-coding-elevated]"), "the button gone");
	});
});
