// A family member's part on a worker or a page (`family-parts.ts`, target §7: workers and pages follow the server): the
// part of the plugin the server installed the member from, whatever plugin a host would put first; none for a member
// the server lacks, or whose winning plugin brings no part on that host; none for a thing whose config was written at a
// newer version of its member than the server installed (the server counts it as not installed).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { FamilyMemberEntry, FamilyPartsTable } from "../family.ts";
import { memberPartOf } from "../family-parts.ts";
import { type KindView, ThingKindsView } from "../kinds-view.ts";
import { DEVICES, Device, REMOTE, REMOTE_V1 } from "./devices.ts";
import { world } from "./world.ts";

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
		familyMembers: [{ familyMember: "test.remote", plugin, version: 1, fingerprint: "f1", makers: "people" }],
	};
}

/** A thing of `familyMember` written at its version `version` (fingerprint `f1`: version 1's, unless said). */
const written = (familyMember: string, version: number, memberFingerprint = "f1") => ({
	familyMember,
	memberVersion: version,
	memberFingerprint,
});

/** A part of `familyMember` of the device family. */
function entry(familyMember: string, part: string): FamilyMemberEntry {
	return { family: "test.device", familyMember, data: { version: 1, makers: "people" }, part };
}

describe("a family member's part on a worker or a page", () => {
	it("is the part of the plugin the server installed it from, not the host's first by plugin name", () => {
		assert.equal(memberPartOf(deviceKind("b"), PARTS, written("test.remote", 1)), "b's look");
		assert.equal(memberPartOf(deviceKind("a"), PARTS, written("test.remote", 1)), "a's look");
	});

	it("is none for a member the server lacks, or whose winning plugin brings no part here", () => {
		assert.equal(memberPartOf(deviceKind("a"), PARTS, written("test.spare", 1)), undefined);
		assert.equal(memberPartOf(deviceKind("c"), PARTS, written("test.remote", 1)), undefined);
		assert.equal(memberPartOf(undefined, PARTS, written("test.remote", 1)), undefined);
	});

	it("is none for a thing at this version of its member declared otherwise (another plugin's declaration)", () => {
		assert.equal(memberPartOf(deviceKind("b"), PARTS, written("test.remote", 1, "f2")), undefined);
	});

	it("is none for a thing at a newer version of its member than the server installed (Astra P60)", () => {
		assert.equal(memberPartOf(deviceKind("b"), PARTS, written("test.remote", 2)), undefined);
		assert.equal(memberPartOf(deviceKind("b"), PARTS, written("test.remote", 1)), "b's look");
	});

	it("follows the server for a downgraded thing: unavailable there, no part here, from the answer's version", async (t) => {
		t.mock.method(console, "error", () => {});
		const w = await world(context, [DEVICES, REMOTE]);
		t.after(() => w.close(context));
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const ada = await store.createPerson({ name: "Ada", madeBy: { kind: "plugin", plugin: "test" } }, context);
		await store.putParty(
			{ workspace: pi, party: { kind: "person", person: ada }, source: { kind: "plugin", plugin: "test" } },
			context,
		);
		const box = await store.make(
			{
				kind: Device.name,
				familyMember: "test.remote",
				name: "box",
				workspace: pi,
				input: { config: { host: "box" } },
				by: { kind: "plugin", plugin: "test" },
			},
			context,
		);
		await w.reload(REMOTE.name, context, REMOTE_V1);
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await until(held.status, (status) => status === "unavailable", within("the downgrade", context));
		const kinds = await w.host.get(ThingKindsView, {}, context);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada}` }, context);
		const answer = gives.answers.value[box]!;
		const parts: FamilyPartsTable = new Map([
			[Device.name, new Map([["test.remote", new Map([[REMOTE.name, entry("test.remote", "a worker's part")]])]])],
		]);
		const kind = kinds.kinds.value[Device.name];
		assert.equal(memberPartOf(kind, parts, answer), undefined);
		// A thing written at version 1 is version 1's: it has the part.
		const installed = kind!.familyMembers.find(({ familyMember }) => familyMember === "test.remote")!;
		assert.equal(memberPartOf(kind, parts, written("test.remote", 1, installed.fingerprint)), "a worker's part");
		for (const ref of [held, kinds, gives]) ref.release();
	});
});
