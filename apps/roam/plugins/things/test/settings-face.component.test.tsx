// A thing's Settings face for a reader who manages it but isn't let in on it (`settings-view.tsx`, target §18, §21;
// things-decisions 228) in a page (`things-page.tsx`: the things probe's `settings-thing`), at a phone's
// width: exactly the reader's actions there, from their role: Delete for a Move holder of a thing living
// here (its confirm calls the delete and closes), the Hide switch for a Hide holder of one from above (its presses
// switch it), Share for a Share holder of an agents-only kit from above, never Move, a kind's part or Rename; no page
// says "no access" or "Not let in". Move for one they are let in on: the dialog offers a place below, never where it
// lives, and moves it there. The whole app's page (`settings-face.test.ts`): the desktop's runs (ERNDL-1768).
// roam-test: plugins test/plugins/agent-kit

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { KitKind } from "../../../test/plugins/agent-kit/contract.ts";
import agentKit from "../../../test/plugins/agent-kit/web.tsx";
import { absent, gone, present, thingsPage } from "./things-page.tsx";

/** The page of a case: a document's face draws as its plugin has it, with the registries that contributes to. */
const PAGE = {
	viewport: PHONE,
	builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
	facets: [{ name: "agent-kit", facet: agentKit }],
} as const;

/** Plan's face, living in Team, for an Editor of Team (Move and Hide there, no Share), `on` it as said. */
const planFor = (on: "let in" | "not let in") =>
	thingsPage({ ...PAGE, as: "editor" }, async ({ team, thing, role }) => {
		const plan = await thing(DocumentKind, "Plan");
		if (on === "not let in") await role(team, "none", { thing: plan });
		return { probe: "settings-thing", params: { t: plan }, plan };
	});

/** Whether the page says "no access" or "Not let in" anywhere. */
const marksNoAccess = () => /no access|not let in/i.test(document.body.textContent ?? "");

/** What `page` called: each call's method, on what, with what. */
const called = (page: ComponentPage) => page.calls.log.map(({ method, params, args }) => ({ method, params, args }));

describe("a managed thing's Settings face (phone)", () => {
	it("offers a Move holder exactly Delete on a thing living here", async () => {
		const { page, plan } = await planFor("not let in");
		await present("[data-things-delete]");
		assert.match(document.querySelector("[data-things-head]")?.textContent ?? "", /Plan/, "its name");
		for (const none of [
			"[data-things-hide]",
			"[data-things-move-open]",
			"[data-things-rename-open]",
			"[data-things-opens-with]",
			"[data-things-share]",
		])
			assert.ok(absent(none), `no ${none}`);
		assert.equal(marksNoAccess(), false, "no 'no access'");
		// Delete works: its confirm calls the delete, and its drawer closes (a phone's question is one, with no frame).
		await page.user.click(await present("[data-things-delete]"));
		await present("[data-things-confirm]");
		await page.user.click(await present("[data-things-confirm] [data-things-confirm-go]"));
		await gone("[data-things-confirm]");
		assert.deepEqual(
			called(page),
			[{ method: "removeThing", params: { workspace: page.team }, args: [{ thing: plan }] }],
			"the delete, called once",
		);
		assert.equal(await page.things.thing(plan), undefined, "Plan deleted");
	});

	// The security review before the release: a move changes who gets a thing, so only who may share it moves it.
	it("offers an Editor let in on a thing living here Delete; Move only to who may share it", async () => {
		await planFor("let in");
		await present("[data-things-delete]");
		assert.ok(absent("[data-things-move-open]"), "no Move without Share's check");
	});

	// An owner: Share at Pi; the kit lets no person in (its one tick is for agents).
	it("offers a Share holder of an agents-only kit from above its Share, no Delete or Move", async () => {
		await thingsPage({ ...PAGE, as: "owner" }, async ({ pi, thing }) => ({
			probe: "settings-thing",
			params: { t: await thing(KitKind, "Kit", pi) },
		}));
		await present("[data-things-share-actions] [data-things-add-people]");
		// From above: no Delete or Move (Hide is offered: one of an override kind hides its kind from above here).
		for (const none of ["[data-things-delete]", "[data-things-move-open]"]) assert.ok(absent(none), `no ${none}`);
		assert.equal(marksNoAccess(), false, "no 'no access'");
	});

	it("offers a Hide holder exactly the Hide switch on a thing from above", async () => {
		// An Editor of Team (Hide there), not let in on Pi's plan.
		const { page, piPlan } = await thingsPage({ ...PAGE, as: "editor" }, async ({ pi, thing, role }) => {
			const piPlan = await thing(DocumentKind, "Pi plan", pi);
			await role(pi, "none", { thing: piPlan });
			return { probe: "settings-thing", params: { t: piPlan }, piPlan };
		});
		const hide = `[data-things-hide="${piPlan}"]`;
		await present(hide);
		await present('[data-things-from-line="hide"]');
		for (const none of ["[data-things-delete]", "[data-things-move-open]", "[data-things-share]"])
			assert.ok(absent(none), `no ${none}`);
		const checked = () => document.querySelector(hide)?.getAttribute("aria-checked");
		assert.equal(checked(), "false", "shown here");
		// Pressing the visible label disables the thing. Pressing the switch enables it again.
		const label = await present('[data-things-from-line="hide"] label');
		assert.equal(label.textContent, "From Global · Disable here");
		await page.user.click(label);
		await waitFor(() => assert.equal(checked(), "true", "hidden here"));
		await page.user.click(await present(`${hide}:not([disabled])`));
		await waitFor(() => assert.equal(checked(), "false", "shown again"));
		const params = { workspace: page.team };
		assert.deepEqual(
			called(page),
			[
				{ method: "hideThing", params, args: [{ thing: piPlan, shown: false }] },
				{ method: "hideThing", params, args: [{ thing: piPlan, shown: true }] },
			],
			"hidden at Team, then shown",
		);
		assert.equal(marksNoAccess(), false, "no 'no access'");
	});
});

describe("moving a thing from its Settings (phone)", () => {
	it("moves a thing living here to a workspace below", async () => {
		// An Admin of Team, so of Lab below it: Share too, as a move changes who gets it.
		const { page, plan, lab } = await thingsPage({ ...PAGE, as: "admin" }, async ({ thing, place }) => {
			const plan = await thing(DocumentKind, "Plan");
			return { probe: "settings-thing", params: { t: plan }, plan, lab: await place("Lab") };
		});
		await page.user.click(await present("[data-things-move-open]"));
		// Where it lives now is no destination; Lab below is.
		await present(`[data-things-move-here="${page.team}"][disabled]`);
		await page.user.click(await present(`[data-things-move-into="${lab}"]`));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLButtonElement>(`[data-things-move-here="${lab}"]`)?.disabled,
				false,
				"Lab a destination",
			),
		);
		await page.user.click(await present(`[data-things-move-here="${lab}"]`));
		await page.user.click(
			await present(`[data-sheet-frame] [data-things-move="${plan}"] [data-things-move-confirm]`),
		);
		await gone("[data-sheet-frame]");
		assert.deepEqual(
			called(page),
			[{ method: "moveThing", params: { workspace: lab }, args: [{ thing: plan, from: page.team }] }],
			"moved from Team into Lab, once",
		);
		assert.equal((await page.things.placeOf(plan))?.workspace, lab, "Plan in Lab");
	});
});
