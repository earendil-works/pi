// A family member's part on a worker or a page (`family-parts.ts`, target §7: workers and pages follow the server): the
// part of the plugin the server installed the member from, whatever plugin a host would put first; none for a member
// the server lacks, or whose winning plugin brings no part on that host.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FamilyMemberEntry, FamilyPartsTable } from "../family.ts";
import { memberPartOf } from "../family-parts.ts";
import type { KindView } from "../kinds-view.ts";

/** A page's parts of the device family: `test.remote` from plugins a and b, `test.spare` from a only. */
const PARTS: FamilyPartsTable = new Map([
	[
		"test.device",
		new Map([
			[
				"test.remote",
				new Map([
					["a", entry("test.remote", "a's look")],
					["b", entry("test.remote", "b's look")],
				]),
			],
			["test.spare", new Map([["a", entry("test.spare", "a's spare")]])],
		]),
	],
]);

/** The device family's data as the server sends it: `test.remote` installed from `plugin`. */
function deviceKind(plugin: string): KindView {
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
		familyMembers: [{ familyMember: "test.remote", plugin, version: 1, makers: "people" }],
	};
}

/** A part of `familyMember` of the device family. */
function entry(familyMember: string, part: string): FamilyMemberEntry {
	return { family: "test.device", familyMember, data: { version: 1, makers: "people" }, part };
}

describe("a family member's part on a worker or a page", () => {
	it("is the part of the plugin the server installed it from, not the host's first by plugin name", () => {
		assert.equal(memberPartOf(deviceKind("b"), PARTS, "test.remote"), "b's look");
		assert.equal(memberPartOf(deviceKind("a"), PARTS, "test.remote"), "a's look");
	});

	it("is none for a member the server lacks, or whose winning plugin brings no part here", () => {
		assert.equal(memberPartOf(deviceKind("a"), PARTS, "test.spare"), undefined);
		assert.equal(memberPartOf(deviceKind("c"), PARTS, "test.remote"), undefined);
		assert.equal(memberPartOf(undefined, PARTS, "test.remote"), undefined);
	});
});
