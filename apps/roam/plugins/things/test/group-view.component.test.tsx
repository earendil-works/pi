// A group's page (`group-view.tsx`, the view `pi.things.group`) in a page (`things-page.tsx`: the things
// probe's `group`, Kids with a row in Team's Share), counted from the frames the page sends: its `Group` hold names the
// group's members, so its first answer carries them and the page sends no follow of its own for them; a member a
// plugin's roster added says so by the plugin's manifest title (`PluginInfo`). The whole app's page
// (`group-view.test.ts`): the page for each page person (ERNDL-1768).
// roam-test: plugins test/plugins/roster-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { syncedGroup } from "../../../test/things/people.node.ts";
import { absent, BY, present, thingsPage } from "./things-page.tsx";

/**
 * Kids' page for an owner, a group with Leo in it and a Viewer of Team: the owners', who put him in by hand and a sign-in
 * provider too, or the roster probe's.
 */
const opened = (managedBy: "owners" | "roster") =>
	thingsPage({ as: "owner" }, async ({ team, things, someone }) => {
		const leo = await someone("Leo");
		const kids =
			managedBy === "roster"
				? await syncedGroup("Kids", leo, "Leo")
				: await things.makeGroup({ name: "Kids", managedBy: { kind: "people" } });
		if (managedBy === "owners")
			for (const source of [
				{ kind: "manual" },
				{ kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			] as const)
				await things.addToGroup({ group: kids, person: leo, source });
		const party = { kind: "group", group: kids } as const;
		await things.setRole({ workspace: team, party, role: "viewer", source: BY, by: BY });
		return { probe: "group", params: { g: kids }, leo };
	});

describe("a group's hold", () => {
	it("directs changes to a synced group's provider below its Pi role", async () => {
		await opened("roster");
		await present("[data-things-group-used-in]");
		assert.match(
			document.body.textContent ?? "",
			/Managed by Roster probe\. Change this group and its members there\./,
		);
		assert.ok(absent("[data-things-group-delete]"));
	});

	// ERNDL-1476: the page's hold names the group's members, so its first answer carries them.
	it("names its members: no follow of its own", async () => {
		const { page, leo } = await opened("owners");
		await waitFor(() =>
			assert.ok(
				document
					.querySelector(`[data-things-member="${leo}"]`)
					?.textContent?.includes("Added by hand · From radius"),
				"one row for Leo, with both his sources",
			),
		);
		assert.ok(!/no access|not let in/i.test(document.body.textContent ?? ""), 'no "no access" mark');
		const groups = page.frames.holds().filter(({ contract }) => contract === "pi.things.group");
		assert.equal(groups.length, 1, "one hold of the group");
		const follows = page.frames.sent().filter((frame) => frame.kind === "follow" && frame.id === groups[0]!.id);
		assert.deepEqual(follows, [], "no follow of the group's members after their first answer");
	});

	it("names a member's roster by its plugin's manifest title", async () => {
		const { leo } = await opened("roster");
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-things-member="${leo}"]`)?.textContent?.includes("From Roster probe"),
				"the roster's plugin by its title",
			),
		);
	});
});
