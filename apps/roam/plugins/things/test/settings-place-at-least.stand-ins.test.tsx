// A kind asking a rung at a place (`placeAtLeast`, target §3) on a place's Settings, on page stand-ins (the things
// probe) at the desktop's width: Team with a guard (Admin at a place to hide, show, move or remove one there) living
// there, or one from Pi, each row saying whether the reader reaches its kind's rung there (`places`, the World's). An
// Editor of Team (`places: false`) is offered no Delete on the one living there, no Disable here on the one from above,
// no Hide switch on its face, no Delete on the face of the one living there and no Enable for one disabled here; once
// Admin there (`places: true`), each is offered. A Delete or Move dialog open when the offer goes (a demotion) closes,
// and stays closed when the offer comes back.
// The move dialog asks the chosen destination (`PlaceNeeds`): one where the reader lacks the rung disables Move and says
// which. The things layer's rule and refusals are `workspace-object.test.ts`'s.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Rung } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace, StandInThing } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Guard } from "../../../test/things/kinds.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const above = ids.thing("above", Guard);
const here = ids.thing("here", Guard);
const other = ids.workspace("other");

/** Which guard a case's tree has: one from Pi (hidden at Team or not), or one of Team's own. */
type One = "above" | "hidden" | "here";

/** The reader at Team: an Editor (lacking the guard's Admin there) or an Admin. */
type Standing = "editor" | "admin";

/** An Editor's ticks at a place, and an Admin's. */
const TICKS = { editor: ["move", "rename", "hide"], admin: ["move", "rename", "hide", "share"] } as const;

/** The guard of `one`, as the reader at Team at `standing` sees it. */
function guardOf(one: One, standing: Standing): StandInThing {
	return {
		thing: one === "here" ? here : above,
		kind: Guard.name,
		name: one === "here" ? "Here" : "Above",
		ticks: ["use"],
		hidden: one === "hidden",
		// Its Admin (Share on it): what its Move also asks.
		shares: standing === "admin",
		places: standing === "admin",
	};
}

/**
 * Pi > Team and Other, with the guard of `one`: one at a time, so Settings lists it as a row of its own, not a group
 * of two; the reader at Team at `standing`, Editor at Other, where placing a guard asks `needs` of them.
 */
const treeOf = (one: One, standing: Standing, needs?: Rung): StandInPlace => ({
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	things: one === "here" ? [] : [guardOf(one, standing)],
	children: [
		{
			workspace: TEAM,
			kind: PLACE,
			name: "Team",
			ticks: TICKS[standing],
			things: one === "here" ? [guardOf(one, standing)] : [],
		},
		{
			workspace: other,
			kind: PLACE,
			name: "Other",
			ticks: TICKS.editor,
			...(needs === undefined ? {} : { needs: { [Guard.name]: needs } }),
		},
	],
});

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

/** Whether `selector` finds nothing now. */
const absent = (selector: string) => document.querySelector(selector) === null;

/** Waits until `selector` finds nothing. */
const gone = (selector: string) => waitFor(() => assert.ok(absent(selector), `${selector} gone`));

/** The probe `probe` at Team with `params`, over the tree with `one` guard, the reader at `standing`. */
async function opened(probe: string, params: Readonly<Record<string, string>>, one: One, standing: Standing) {
	page = await thingsProbe(probe, params, { tree: treeOf(one, standing), kinds: [Guard] });
	return page;
}

/** The reader's standing at Team changes to `standing`: their ticks there and the guard's row (`places`) with it. */
function stand(p: PageStandIns, one: One, standing: Standing): void {
	p.behavior.setTicks(TEAM, TICKS[standing]);
	if (one === "here") p.behavior.setThings(TEAM, [guardOf(one, standing)]);
	else p.behavior.setThings(PI, [guardOf(one, standing)]);
}

describe("a kind asking Admin at a place, on its Settings (`placeAtLeast`)", () => {
	it("offers an Editor no Delete on one living here, an Admin one", async () => {
		const p = await opened("settings", {}, "here", "editor");
		await p.user.click(await present(`[data-things-row-more="${here}"]`));
		await present(`[data-things-thing-sheet="${here}"]`);
		assert.ok(absent(`[data-things-row-delete="${here}"]`), "no Delete for an Editor");
		stand(p, "here", "admin");
		await present(`[data-things-row-delete="${here}"]`);
	});

	it("offers an Editor no Disable here on one from above, an Admin one", async () => {
		const p = await opened("settings", {}, "above", "editor");
		await p.user.click(await present(`[data-things-row-more="${above}"]`));
		await present(`[data-things-thing-sheet="${above}"]`);
		assert.ok(absent(`[data-things-row-hide="${above}"]`), "no Disable here for an Editor");
		stand(p, "above", "admin");
		await present(`[data-things-row-hide="${above}"]`);
	});

	it("offers an Editor no Hide switch on the face of one from above, an Admin one", async () => {
		const p = await opened("settings-thing", { t: above }, "above", "editor");
		await present("[data-things-where-it-lives]");
		assert.ok(absent(`[data-things-hide="${above}"]`), "no switch for an Editor");
		stand(p, "above", "admin");
		await present(`[data-things-hide="${above}"]`);
	});

	it("offers an Editor no Delete on the face of one living here, an Admin one", async () => {
		const p = await opened("settings-thing", { t: here }, "here", "editor");
		await present("[data-things-head]");
		assert.ok(absent("[data-things-delete]"), "no Delete for an Editor");
		stand(p, "here", "admin");
		await present("[data-things-delete]");
	});

	it("offers an Editor no Enable for one disabled here, an Admin one", async () => {
		const p = await opened("settings", {}, "hidden", "editor");
		await p.user.click(await present("[data-things-hidden-open]"));
		await present("[data-things-hidden-sheet]");
		assert.ok(absent(`[data-things-show="${above}"]`), "no Enable for an Editor");
		stand(p, "hidden", "admin");
		await present(`[data-things-show="${above}"]`);
	});
});

describe("a dialog whose offer goes while it is open", () => {
	it("closes the face's Delete confirmation once a demotion takes Delete", async () => {
		const p = await opened("settings-thing", { t: here }, "here", "admin");
		await p.user.click(await present("[data-things-delete]"));
		await present(`[data-things-confirm-delete], [role="dialog"]`);
		stand(p, "here", "editor");
		await gone("[data-things-delete]");
		await gone('[role="dialog"]');
		// Admin again: Delete is offered, its confirmation not opened by itself.
		stand(p, "here", "admin");
		await present("[data-things-delete]");
		assert.ok(absent('[role="dialog"]'), "closed for good");
	});

	it("closes the row sheet's Delete confirmation once a demotion takes Delete", async () => {
		const p = await opened("settings", {}, "here", "admin");
		await p.user.click(await present(`[data-things-row-more="${here}"]`));
		await p.user.click(await present(`[data-things-row-delete="${here}"]`));
		await present(`[data-things-confirm-delete="${here}"]`);
		stand(p, "here", "editor");
		await gone(`[data-things-confirm-delete="${here}"]`);
		// Admin again: Delete is offered in the sheet, its confirmation not opened by itself.
		stand(p, "here", "admin");
		await present(`[data-things-row-delete="${here}"]`);
		assert.ok(absent(`[data-things-confirm-delete="${here}"]`), "closed for good");
	});

	it("closes the row sheet's Move dialog once a demotion takes Move", async () => {
		const p = await opened("settings", {}, "here", "admin");
		await p.user.click(await present(`[data-things-row-more="${here}"]`));
		await p.user.click(await present(`[data-things-row-move="${here}"]`));
		await present(`[data-things-move="${here}"]`);
		stand(p, "here", "editor");
		await gone(`[data-things-move="${here}"]`);
	});

	it("closes the face's Move dialog once a demotion takes Move", async () => {
		const p = await opened("settings-thing", { t: here }, "here", "admin");
		await p.user.click(await present("[data-things-move-open]"));
		await present(`[data-things-move="${here}"]`);
		stand(p, "here", "editor");
		await gone(`[data-things-move="${here}"]`);
	});
});

describe("the move dialog's destination (`PlaceNeeds`)", () => {
	it("disables Move to a place where the reader lacks the rung its kind asks, saying which", async () => {
		page = await thingsProbe(
			"settings-thing",
			{ t: here },
			{ tree: treeOf("here", "admin", "admin"), kinds: [Guard] },
		);
		const p = page;
		await p.user.click(await present("[data-things-move-open]"));
		await p.user.click(await present("[data-things-move-up]"));
		await p.user.click(await present(`[data-things-move-into="${other}"]`));
		await p.user.click(await present(`[data-things-move-here="${other}"]`));
		await p.screen.findByText("This needs Admin here.");
		assert.ok(document.querySelector("[data-things-move-confirm]")?.hasAttribute("disabled"), "Move disabled");
	});
});
