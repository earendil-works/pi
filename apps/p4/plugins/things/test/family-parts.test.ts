// A family member's part on a worker or a page (`family-parts.ts`, target §7: workers and pages follow the server): the
// part of the plugin the server installed the member from, whatever plugin a host would put first; none for a member
// the server lacks, or whose winning plugin brings no part on that host; none for a thing whose config was written at a
// newer version of its member than the server installed (the server counts it as not installed).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	memoryLinkPair,
	obj,
	type P4Principal,
	str,
	until,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import {
	type FamilyMemberEntry,
	FamilyMemberRegistries,
	type FamilyPartsTable,
	memberFingerprint,
	serveFamilyParts,
} from "../family.ts";
import { memberPartOf } from "../family-parts.ts";
import { type KindView, ThingKindsView } from "../kinds-view.ts";
import { thingFamilyMemberHarness } from "../thing-harness.ts";
import { thingFamilyMemberPage } from "../thing-page.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { listingOf } from "../use-family-members.ts";
import { DEVICES, Device, REMOTE, REMOTE_V1, Remote, RemoteV1 } from "./devices.ts";
import { world } from "./world.ts";

const BY = { kind: "plugin", plugin: "test" } as const;

/** The declaration of the device members in this file (an address as config), and its fingerprint. */
const DECLARED = { version: 1, makers: "people", config: obj({ host: str() }) };
const F1 = memberFingerprint(DECLARED);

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
		familyMembers: [{ familyMember: "test.remote", plugin, version: 1, fingerprint: F1, makers: "people" }],
	};
}

/** A thing of `familyMember` written at its version `version` (under `DECLARED`'s fingerprint, unless said). */
const written = (familyMember: string, version: number, memberFingerprint = F1) => ({
	familyMember,
	memberVersion: version,
	memberFingerprint,
});

/** A part of `familyMember` of the device family, declared as `data` says (`DECLARED` unless said). */
function entry(familyMember: string, part: string, data: unknown = DECLARED): FamilyMemberEntry {
	return { family: "test.device", familyMember, data, part };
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

	it("is none from a host whose code is another declaration of the member: a rollout not done here", () => {
		const stale = (data: unknown): FamilyPartsTable =>
			new Map([["test.device", new Map([["test.remote", new Map([["b", entry("test.remote", "stale", data)]])]])]]);
		// The same version with another config schema, and another version with the same schema.
		const otherSchema = { ...DECLARED, config: obj({ address: str() }) };
		assert.equal(memberPartOf(deviceKind("b"), stale(otherSchema), written("test.remote", 1)), undefined);
		assert.equal(
			memberPartOf(deviceKind("b"), stale({ ...DECLARED, version: 2 }), written("test.remote", 1)),
			undefined,
		);
		assert.equal(memberPartOf(deviceKind("b"), stale({ ...DECLARED }), written("test.remote", 1)), "stale");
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
			[
				Device.name,
				new Map([
					["test.remote", new Map([[REMOTE.name, entry("test.remote", "a worker's part", RemoteV1.data)]])],
				]),
			],
		]);
		const kind = kinds.kinds.value[Device.name];
		assert.equal(memberPartOf(kind, parts, answer), undefined);
		// A thing written at version 1 is version 1's: it has the part.
		const installed = kind!.familyMembers.find(({ familyMember }) => familyMember === "test.remote")!;
		assert.equal(memberPartOf(kind, parts, written("test.remote", 1, installed.fingerprint)), "a worker's part");
		for (const ref of [held, kinds, gives]) ref.release();
	});
});

describe("a family member's part during a rollout across hosts (Astra's staggered rollout)", () => {
	/** The remote device at version 2 edited in place: its config `{ address }` now, the server's plugin first. */
	const Addressed = obj({ address: str() });
	const Edited = Device.familyMember("test.remote", {
		version: 2,
		makers: "people",
		config: Addressed,
		input: obj({ config: Addressed }),
	});

	for (const side of ["worker", "page"] as const) {
		it(`gives a ${side} no part of the code before until its own reload brings the server's declaration`, async (t) => {
			const w = await world(context, [DEVICES, REMOTE]);
			t.after(() => w.close(context));
			const store = await w.host.get(ThingsStore, {}, context);
			const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
			const owner = await store.machineOwner({}, context);
			const who: P4Principal =
				side === "worker" ? { kind: "worker", session: "s1" } : { kind: "person", id: owner.person, name: "Owner" };
			const party =
				who.kind === "worker" ? { kind: "agent", session: "s1" } : { kind: "person", person: owner.person };
			await store.putParty({ workspace: pi, party: party as never, source: BY }, context);
			// The worker or page: a host of its own over a link, its family parts registry and the remote's plugin.
			const [toServer, fromClient] = memoryLinkPair();
			const client = createHost<P4Principal>({ principal: who, onError: (error) => assert.fail(error.kind) });
			t.after(() => client.close(context));
			w.host.accept(fromClient, { principal: who }, context);
			client.connect(toServer, { principal: { kind: "server" } }, context);
			const parts = { name: "local-parts", facet: defineFacet((host) => serveFamilyParts(host, side)) };
			const plugin = (edited: boolean) => ({
				name: REMOTE.name,
				facet: defineFacet((_host, self) => {
					const shell = edited ? "new code" : "old code";
					if (side === "worker") {
						if (edited) thingFamilyMemberHarness(self, Edited, { shell });
						else thingFamilyMemberHarness(self, Remote, { shell });
					} else if (edited) thingFamilyMemberPage(self, Edited, { title: shell });
					else thingFamilyMemberPage(self, Remote, { title: shell });
				}),
			});
			assert.deepEqual((await client.load([parts, plugin(false)], context)).failed, []);
			const registry = await client.registry(FamilyMemberRegistries[side], context);
			const view = await client.get(ThingKindsView, {}, context);
			const member = () =>
				view.kinds.value[Device.name]?.familyMembers.find((row) => row.familyMember === "test.remote");
			// The server's plugin edited first, as a rollout goes; the client sees the server's new declaration.
			await w.reload(
				REMOTE.name,
				context,
				defineFacet((_host, self) =>
					thingFamilyMemberServer(self, Edited, {
						connect: async (config) => config.address,
						describe: async (config) => config.address,
					}),
				),
			);
			await until(
				view.kinds,
				() => member()?.fingerprint === memberFingerprint(Edited.data),
				within("the server's edit", context),
			);
			const box = await store.make(
				{
					kind: Device.name,
					familyMember: "test.remote",
					name: "box",
					workspace: pi,
					input: { config: { address: "new" } },
					by: BY,
				},
				context,
			);
			const gives = await w.host.get(Gives, { workspace: pi, caller: callerKey(who) }, context);
			const answer = (
				await until(gives.answers, (answers) => answers[box] !== undefined, within("the answer", context))
			)[box]!;
			gives.release();
			/** What this host uses of the member now: the worker's part, or the page row's look. */
			const used = () =>
				side === "worker"
					? memberPartOf(view.kinds.value[Device.name], registry.value, answer)
					: listingOf(view.kinds.value[Device.name], registry.value, Device.name).find(
							(row) => row.familyMember === "test.remote",
						)?.title;
			assert.equal(used(), undefined);
			// A failed reload of the client keeps its old code: still none of it.
			const failing = {
				name: REMOTE.name,
				facet: defineFacet(() => {
					throw new Error("test: the client's setup failed");
				}),
			};
			assert.equal((await client.reload([parts, failing], context)).failed.length, 1);
			assert.equal(used(), undefined);
			// Its own reload brings the server's declaration: its part again.
			assert.deepEqual((await client.reload([parts, plugin(true)], context)).failed, []);
			assert.deepEqual(used(), side === "worker" ? { shell: "new code" } : "new code");
			view.release();
		});
	}
});
