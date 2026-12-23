// A kind asking a rung at a place (`placeAtLeast`, target §3) on a place's Settings, in a page (the things probe) at the
// desktop's width: Team with a guard (its kind asks Admin at a place to hide, show, move or remove one there:
// `test/plugins/guard-probe`) living there, or one from Pi. An Editor of Team is offered no Delete on the one living
// there, no Disable here on the one from above, no Hide switch on its face, no Delete on the face of the one living there
// and no Enable for one disabled here; once Admin there, each is offered. A Delete or Move dialog open when the offer
// goes (a demotion) closes, and stays closed when the offer comes back. The move dialog asks the chosen destination
// (`PlaceNeeds`): one where the reader lacks the rung disables Move and says which. The things layer's rule and refusals
// are `workspace-object.test.ts`'s.
// roam-test: plugins test/plugins/guard-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { GuardKind } from "../../../test/plugins/guard-probe/contract.ts";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";
import { ProbeRoot } from "./things-page.tsx";

/** Which guard a case has: one from Pi (hidden at Team or not), or one of Team's own. */
type One = "above" | "hidden" | "here";

/** The reader at Team: an Editor (lacking the guard's Admin there) or an Admin. */
type Standing = "editor" | "admin";

const BY = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;

/**
 * The probe `probe` at Team, its thing the case's guard where `ofGuard`: one guard at a time, so Settings lists it as a
 * row of its own, not a group of two; the reader at Team at `standing`, Viewer at Pi, Editor at Other beside Team.
 */
async function opened(probe: string, one: One, standing: Standing) {
	let guard!: ThingId;
	let other!: WorkspaceId;
	const page = await componentPage({
		as: standing,
		builtIns: ["things"],
		facets: [{ name: "things-probe", facet: probeWeb }],
		address: async ({ pi, team, person }, things) => {
			const reader = { kind: "person", person } as const;
			const workspace = one === "here" ? team : pi;
			const name = one === "here" ? "Here" : "Above";
			guard = await things.make({ kind: GuardKind.name, workspace, name, input: {}, by: BY });
			if (one === "hidden")
				await things.setSwitch({ workspace: team, item: { kind: "thing", thing: guard }, shown: false });
			other = await things.makeWorkspace({ kind: Place.name, workspace: pi, name: "Other", input: {}, by: BY });
			await things.setRole({ workspace: pi, party: reader, role: "viewer", source: BY, by: BY });
			await things.setRole({ workspace: other, party: reader, role: "editor", source: BY, by: BY });
			return `/w/${team}?${new URLSearchParams({ probe, w: team, t: guard })}`;
		},
	});
	page.render(<ProbeRoot />);
	await page.loaded();
	return { page, guard, other };
}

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

describe("a kind asking Admin at a place, on its Settings (`placeAtLeast`)", () => {
	it("offers an Editor no Delete on one living here, an Admin one", async () => {
		const { page, guard } = await opened("settings", "here", "editor");
		await page.user.click(await present(`[data-things-row-more="${guard}"]`));
		await present(`[data-things-thing-sheet="${guard}"]`);
		assert.ok(absent(`[data-things-row-delete="${guard}"]`), "no Delete for an Editor");
		await page.setRole("admin");
		await present(`[data-things-row-delete="${guard}"]`);
	});

	it("offers an Editor no Disable here on one from above, an Admin one", async () => {
		const { page, guard } = await opened("settings", "above", "editor");
		await page.user.click(await present(`[data-things-row-more="${guard}"]`));
		await present(`[data-things-thing-sheet="${guard}"]`);
		assert.ok(absent(`[data-things-row-hide="${guard}"]`), "no Disable here for an Editor");
		await page.setRole("admin");
		await present(`[data-things-row-hide="${guard}"]`);
	});

	it("offers an Editor no Hide switch on the face of one from above, an Admin one", async () => {
		const { page, guard } = await opened("settings-thing", "above", "editor");
		await present("[data-things-where-it-lives]");
		assert.ok(absent(`[data-things-hide="${guard}"]`), "no switch for an Editor");
		await page.setRole("admin");
		await present(`[data-things-hide="${guard}"]`);
	});

	it("offers an Editor no Delete on the face of one living here, an Admin one", async () => {
		const { page } = await opened("settings-thing", "here", "editor");
		await present("[data-things-head]");
		assert.ok(absent("[data-things-delete]"), "no Delete for an Editor");
		await page.setRole("admin");
		await present("[data-things-delete]");
	});

	it("offers an Editor no Enable for one disabled here, an Admin one", async () => {
		const { page, guard } = await opened("settings", "hidden", "editor");
		await page.user.click(await present("[data-things-hidden-open]"));
		await present("[data-things-hidden-sheet]");
		assert.ok(absent(`[data-things-show="${guard}"]`), "no Enable for an Editor");
		await page.setRole("admin");
		await present(`[data-things-show="${guard}"]`);
	});
});

describe("a dialog whose offer goes while it is open", () => {
	it("closes the face's Delete confirmation once a demotion takes Delete", async () => {
		const { page } = await opened("settings-thing", "here", "admin");
		await page.user.click(await present("[data-things-delete]"));
		await present(`[data-things-confirm-delete], [role="dialog"]`);
		await page.setRole("editor");
		await gone("[data-things-delete]");
		await gone('[role="dialog"]');
		// Admin again: Delete is offered, its confirmation not opened by itself.
		await page.setRole("admin");
		await present("[data-things-delete]");
		assert.ok(absent('[role="dialog"]'), "closed for good");
	});

	it("closes the row sheet's Delete confirmation once a demotion takes Delete", async () => {
		const { page, guard } = await opened("settings", "here", "admin");
		await page.user.click(await present(`[data-things-row-more="${guard}"]`));
		await page.user.click(await present(`[data-things-row-delete="${guard}"]`));
		await present(`[data-things-confirm-delete="${guard}"]`);
		await page.setRole("editor");
		await gone(`[data-things-confirm-delete="${guard}"]`);
		// Admin again: Delete is offered in the sheet, its confirmation not opened by itself.
		await page.setRole("admin");
		await present(`[data-things-row-delete="${guard}"]`);
		assert.ok(absent(`[data-things-confirm-delete="${guard}"]`), "closed for good");
	});

	it("closes the row sheet's Move dialog once a demotion takes Move", async () => {
		const { page, guard } = await opened("settings", "here", "admin");
		await page.user.click(await present(`[data-things-row-more="${guard}"]`));
		await page.user.click(await present(`[data-things-row-move="${guard}"]`));
		await present(`[data-things-move="${guard}"]`);
		await page.setRole("editor");
		await gone(`[data-things-move="${guard}"]`);
	});

	it("closes the face's Move dialog once a demotion takes Move", async () => {
		const { page, guard } = await opened("settings-thing", "here", "admin");
		await page.user.click(await present("[data-things-move-open]"));
		await present(`[data-things-move="${guard}"]`);
		await page.setRole("editor");
		await gone(`[data-things-move="${guard}"]`);
	});
});

describe("the move dialog's destination (`PlaceNeeds`)", () => {
	it("disables Move to a place where the reader lacks the rung its kind asks, saying which", async () => {
		const { page, other } = await opened("settings-thing", "here", "admin");
		await page.user.click(await present("[data-things-move-open]"));
		await page.user.click(await present("[data-things-move-up]"));
		await page.user.click(await present(`[data-things-move-into="${other}"]`));
		await page.user.click(await present(`[data-things-move-here="${other}"]`));
		await page.screen.findByText("This needs Admin here.");
		assert.ok(document.querySelector("[data-things-move-confirm]")?.hasAttribute("disabled"), "Move disabled");
	});
});
