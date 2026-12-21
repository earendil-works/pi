// A group's page (`group-view.tsx`, the view `pi.things.group`) on page stand-ins (`things-stand-ins.tsx`: the things
// probe's `group`, Kids with a row in Team's Share), counted from the frames the page sends: its `Group` hold names the
// group's members, so its first answer carries them and the page sends no follow of its own for them; a member a
// plugin's roster added says so by the plugin's manifest title (`PluginInfo`). In a browser (`group-view.test.ts`): the
// page for each page person on the real store (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, partyKey, type ShareRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInGroup, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { infoOf, pluginInfoStandIn } from "../../../test/plugin-info-stand-in.ts";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const kids = ids.group("kids");
const leo = ids.person("leo");

/** Kids, managed by the owners, with Leo in it by hand and through a provider. */
const KIDS: StandInGroup = {
	info: { group: kids, name: "Kids", managedBy: { kind: "people" } },
	members: [
		{ person: leo, name: "Leo", source: { kind: "manual" }, removable: true },
		{
			person: leo,
			name: "Leo",
			source: { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			removable: false,
		},
	],
	ticks: ["change"],
};

/** Kids' row in Team's Share: a Viewer there. */
const KIDS_IN_TEAM: ShareRow = {
	partyKey: partyKey({ kind: "group", group: kids }),
	party: { kind: "group", group: kids },
	name: "Kids",
	unnamed: false,
	role: "viewer",
	extras: [],
	from: null,
	by: { kind: "system", as: "maker" },
	set: "viewer",
	rowHere: true,
	opens: true,
	extrasHere: [],
	owner: false,
	elevation: null,
};

/** Pi > Team, where the owner Anna is and Kids has a row. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: TEAM, kind: PLACE, name: "Team", people: [KIDS_IN_TEAM] }],
};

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

describe("a group's hold on stand-ins", () => {
	it("directs changes to a synced group's provider below its Pi role", async () => {
		page = await thingsProbe(
			"group",
			{ g: kids },
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: TREE,
				groups: [
					{
						...KIDS,
						info: {
							...KIDS.info,
							managedBy: {
								kind: "plugin",
								plugin: ids.plugin("pi.things"),
								name: "synced-groups/pi.radius/radius/example",
							},
						},
						ticks: [],
					},
				],
			},
		);
		await waitFor(() => assert.ok(document.querySelector("[data-things-group-used-in]")));
		assert.match(
			document.body.textContent ?? "",
			/Managed by (?:Radius|pi\.radius)\. Change this group and its members there\./,
		);
		assert.ok(document.querySelector("[data-things-group-delete]") === null);
	});

	// ERNDL-1476: the page's hold names the group's members, so its first answer carries them.
	it("names its members: no follow of its own", async () => {
		page = await thingsProbe(
			"group",
			{ g: kids },
			{ as: { person: ids.person("anna"), name: "Anna", owner: true }, tree: TREE, groups: [KIDS] },
		);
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
		const synced: StandInGroup = {
			...KIDS,
			members: [
				{
					person: leo,
					name: "Leo",
					source: { kind: "plugin", plugin: ids.plugin("pi.things"), name: "synced-groups/acme.directory/kids" },
					removable: false,
				},
			],
		};
		page = await thingsProbe(
			"group",
			{ g: kids },
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: TREE,
				groups: [synced],
				serve: [pluginInfoStandIn([infoOf("acme.directory", "Directory")])],
			},
		);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`[data-things-member="${leo}"]`)?.textContent?.includes("From Directory"),
				"the roster's plugin by its title",
			),
		);
	});
});
