// A thing's Settings face for a reader who manages it but isn't let in on it (`settings-view.tsx`, target §18, §21;
// things-decisions 228) on page stand-ins (`things-stand-ins.tsx`: the things probe's `settings-thing`), at a phone's
// width: exactly the reader's actions there, from the ticks the seed gives: Delete for a Move holder of a thing living
// here (its confirm calls the delete and closes), the Hide switch for a Hide holder of one from above (its presses
// switch it), Share for a Share holder of an agents-only kit from above, never Move, a kind's part or Rename; no page
// says "no access" or "Not let in". Move for one they are let in on: the dialog offers a place below, never where it
// lives, and moves it there. In a browser (`settings-face.test.ts`): the desktop's runs, the ticks the World gives an
// Editor and an owner and what the store keeps (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInAnswers, StandInPlace, StandInThing } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { KitKind } from "../../../test/plugins/agent-kit/contract.ts";
import agentKit from "../../../test/plugins/agent-kit/web.tsx";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

/** A kind of no plugin's: a thing of it is its row and its Settings face alone. */
const PLAIN = ids.kind("roam-test.plain");
const plan = ids.thing("plan");
const piPlan = ids.thing("pi-plan");
const kit = ids.thing("kit", KitKind);
const lab = ids.workspace("lab");

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Whether the page says "no access" or "Not let in" anywhere. */
const marksNoAccess = () => /no access|not let in/i.test(document.body.textContent ?? "");

/** Every call answered as done. */
const DONE: StandInAnswers = () => null;

/** Pi > Team (with `teamTicks`), `inTeam` living in Team and `inPi` in Pi. */
function tree(teamTicks: StandInPlace["ticks"], inTeam: StandInPlace["things"], inPi: StandInPlace["things"] = []) {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		things: inPi,
		children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: teamTicks, things: inTeam }],
	} satisfies StandInPlace;
}

describe("a managed thing's Settings face on stand-ins (phone)", () => {
	// An Editor of Team: Move and Hide there, no Share; Plan not let in on.
	it("offers a Move holder exactly Delete on a thing living here", async () => {
		page = await thingsProbe(
			"settings-thing",
			{ t: plan },
			{
				tree: tree(["move", "hide"], [{ thing: plan, kind: DocumentKind.name, name: "Plan", ticks: [] }]),
				kinds: [DocumentKind],
				// The document's page facet (its face shows Share), with the registries it contributes to.
				builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
				answers: DONE,
				viewport: PHONE,
			},
		);
		await present("[data-things-delete]");
		assert.match(document.querySelector("[data-things-head]")?.textContent ?? "", /Plan/, "its name");
		for (const absent of [
			"[data-things-hide]",
			"[data-things-move-open]",
			"[data-things-rename-open]",
			"[data-things-opens-with]",
			"[data-things-share]",
		])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.equal(marksNoAccess(), false, "no 'no access'");
		// Delete works: its confirm calls the delete, and the face's sheet closes.
		await page.user.click(await present("[data-things-delete]"));
		await page.user.click(await present("[data-things-confirm-go]"));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null, "closed"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[{ method: "removeThing", params: { workspace: TEAM }, args: { thing: plan } }],
			"the delete, called once",
		);
	});

	// An owner: Share at Pi; the kit lets no person in (its one tick is for agents).
	// The security review before the release: a move changes who gets a thing, so only who may share it moves it.
	it("offers an Editor let in on a thing living here Delete; Move only to who may share it", async () => {
		page = await thingsProbe(
			"settings-thing",
			{ t: plan },
			{
				tree: tree(["move", "hide"], [{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read", "edit"] }]),
				answers: DONE,
				viewport: PHONE,
			},
		);
		await present("[data-things-delete]");
		assert.ok(document.querySelector("[data-things-move-open]") === null, "no Move without Share's check");
	});

	it("offers a Share holder of an agents-only kit from above its Share, no Delete or Move", async () => {
		const owner = ["move", "rename", "hide", "share"] as const;
		page = await thingsProbe(
			"settings-thing",
			{ t: kit },
			{
				tree: {
					...tree(owner, [], [{ thing: kit, kind: KitKind.name, name: "Kit", ticks: [], shares: true }]),
					ticks: owner,
				},
				kinds: [KitKind],
				facets: [{ name: "agent-kit", facet: agentKit }],
				answers: DONE,
				viewport: PHONE,
			},
		);
		await present("[data-things-share-actions] [data-things-add-people]");
		// From above: no Delete or Move (Hide is offered: one of an override kind hides its kind from above here).
		for (const absent of ["[data-things-delete]", "[data-things-move-open]"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		assert.equal(marksNoAccess(), false, "no 'no access'");
	});

	// An Editor of Team: Hide there; Pi's plan not let in on. Hiding it here, as the things layer answers: its row
	// hidden or shown (its hiding is the store's, kept in the browser's run).
	it("offers a Hide holder exactly the Hide switch on a thing from above", async () => {
		const piPlanRow = (hidden: boolean) =>
			({ thing: piPlan, kind: DocumentKind.name, name: "Pi plan", ticks: [], hidden }) satisfies StandInThing;
		page = await thingsProbe(
			"settings-thing",
			{ t: piPlan },
			{
				tree: tree(["move", "hide"], [], [piPlanRow(false)]),
				kinds: [DocumentKind],
				answers: ({ method, args }) => {
					if (method !== "hideThing") return null;
					page!.behavior.setThings(PI, [piPlanRow(!(args as { readonly shown: boolean }).shown)]);
					return null;
				},
				viewport: PHONE,
			},
		);
		const hide = `[data-things-hide="${piPlan}"]`;
		await present(hide);
		await present('[data-things-from-line="hide"]');
		for (const absent of ["[data-things-delete]", "[data-things-move-open]", "[data-things-share]"])
			assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		const checked = () => document.querySelector(hide)?.getAttribute("aria-checked");
		assert.equal(checked(), "false", "shown here");
		// Pressing the visible label disables the thing. Pressing the switch enables it again.
		const label = await present('[data-things-from-line="hide"] label');
		assert.equal(label.textContent, "From Global · Disable here");
		await page.user.click(label);
		await waitFor(() => assert.equal(checked(), "true", "hidden here"));
		await page.user.click(await present(`${hide}:not([disabled])`));
		await waitFor(() => assert.equal(checked(), "false", "shown again"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "hideThing", params: { workspace: TEAM }, args: { thing: piPlan, shown: false } },
				{ method: "hideThing", params: { workspace: TEAM }, args: { thing: piPlan, shown: true } },
			],
			"hidden at Team, then shown",
		);
		assert.equal(marksNoAccess(), false, "no 'no access'");
	});
});

describe("moving a thing from its Settings on stand-ins (phone)", () => {
	it("moves a thing living here to a workspace below", async () => {
		page = await thingsProbe(
			"settings-thing",
			{ t: plan },
			{
				tree: {
					...tree(
						["move", "hide"],
						[{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read", "edit"], shares: true }],
					),
					children: [
						{
							workspace: TEAM,
							kind: PLACE,
							name: "Team",
							ticks: ["move", "hide"],
							makes: [PLACE],
							// Shares it: a move changes who gets it.
							things: [{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read", "edit"], shares: true }],
							children: [{ workspace: lab, kind: PLACE, name: "Lab", ticks: ["move", "hide"] }],
						},
					],
				},
				answers: DONE,
				viewport: PHONE,
			},
		);
		await page.user.click(await present("[data-things-move-open]"));
		// Where it lives now is no destination; Lab below is.
		await present(`[data-things-move-here="${TEAM}"][disabled]`);
		await page.user.click(await present(`[data-things-move-into="${lab}"]`));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLButtonElement>(`[data-things-move-here="${lab}"]`)?.disabled,
				false,
				"Lab a destination",
			),
		);
		await page.user.click(await present(`[data-things-move-here="${lab}"]`));
		await page.user.click(await present("[data-things-move-confirm]"));
		await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null, "closed"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[{ method: "moveThing", params: { workspace: lab }, args: { thing: plan, from: TEAM } }],
			"moved from Team into Lab, once",
		);
	});
});
