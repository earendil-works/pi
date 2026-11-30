// A family's members on the page (`use-family-members.ts`, target §7, §14): the server's installed members first, each
// with its plugin, version, makers and own default ticks and the look of the page part of the plugin the server
// installed it from (none: no title or icon, a generic look); then a member only a page part names, not installed. Each
// installed row is read once: the listing is linear in the members.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FamilyMemberEntry, FamilyPartsTable } from "../family.ts";
import type { KindView } from "../kinds-view.ts";
import { listingOf } from "../use-family-members.ts";

const title = (key: string) => ({ namespace: "test", key, params: [] });
const Icon = () => null;

/** A page part of `familyMember` of the device family (`data`: its declaration's). */
function entry(familyMember: string, data: unknown, part: object): FamilyMemberEntry {
	return { family: "test.device", familyMember, data, part };
}

/** The device family's data as the server sends it, with `members` installed. */
function deviceKind(members: KindView["familyMembers"]): KindView {
	return {
		name: "test.device",
		plugin: "test-devices",
		version: 1,
		ticks: [],
		defaultTicks: {},
		makers: "people",
		workspaces: "many",
		stacking: "all",
		family: "many",
		familyMembers: members,
	};
}

describe("a family's members on the page", () => {
	it("lists the installed ones with their plugin, data and look, then a member only a page names, not installed", () => {
		const parts: FamilyPartsTable = new Map([
			[
				"test.device",
				new Map([
					["test.remote", new Map([["b", entry("test.remote", {}, { title: title("remote"), Icon })]])],
					[
						"test.spare",
						new Map([["z", entry("test.spare", { version: 3, makers: "people" }, { title: title("spare") })]]),
					],
				]),
			],
		]);
		const kind = deviceKind([
			{
				familyMember: "test.remote",
				plugin: "b",
				version: 2,
				makers: "people",
				defaultTicks: { everyone: ["use"] },
			},
			{ familyMember: "test.bare", plugin: "c", version: 1, makers: "plugin" },
		]);
		assert.deepEqual(listingOf(kind, parts, "test.device"), [
			{
				familyMember: "test.remote",
				plugin: "b",
				installed: true,
				version: 2,
				makers: "people",
				defaultTicks: { everyone: ["use"] },
				title: title("remote"),
				Icon,
			},
			{ familyMember: "test.bare", plugin: "c", installed: true, version: 1, makers: "plugin" },
			{
				familyMember: "test.spare",
				plugin: "z",
				installed: false,
				version: 3,
				makers: "people",
				title: title("spare"),
			},
		]);
	});

	it("lists nothing installed while no plugin registers the family", () => {
		assert.deepEqual(listingOf(undefined, new Map(), "test.device"), []);
	});

	it("reads each installed member's row once: linear in the members (Astra P148)", () => {
		let read = 0;
		const members = Array.from({ length: 128 }, (_, i) => ({
			get familyMember() {
				read++;
				return `test.${i}`;
			},
			plugin: "test",
			version: 1,
			makers: "people" as const,
		}));
		assert.equal(listingOf(deviceKind(members), new Map(), "test.device").length, 128);
		assert.equal(read, 128);
	});
});
