// Persons (`people.ts`, T1a; target §10): the machine owner's person made at the store's first start, named
// after the machine's user and marked, once (a reload or a restart makes no second); persons made by a source, with no
// owner flag; groups and their members, one row per source (another source's row keeps a person in), and
// `removeMember` keeping a provider's and a share's rows (theirs to rewrite); an old store's invite links (version 1 of
// `things.invites`: the name the inviter typed, `expires`) read with that text as their note and the time as `expiresAt`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	local,
	method,
	obj,
	openStore,
	type P4Principal,
	type Reference,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/p4/v1";
import { openNodeSqliteDatabase } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { type Source, sourceKey } from "../contract.ts";
import { type InviteId, InvitesV1 } from "../people.ts";
import { THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
});

afterEach(() => w.close(context));

describe("persons", () => {
	it("start with the machine owner's person, named after the machine's user, made once", async () => {
		const owner = await store.machineOwner({}, context);
		assert.equal(owner.name, "Ann");
		assert.deepEqual(
			(await store.persons.owners.page({}, 10, context)).items.map(({ person }) => person),
			[owner.person],
		);
		await w.reload(THINGS.name, context);
		const again = await w.host.get(ThingsStore, {}, context);
		assert.deepEqual(await again.machineOwner({}, context), owner);
		assert.equal(w.rows("persons").length, 1);
	});

	it("are made by a source with no owner flag", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const [row] = (await store.persons.one.page({ person: ada }, 1, context)).items;
		assert.deepEqual(row, { person: ada, name: "Ada", owner: false, madeBy: BY });
	});
});

describe("groups", () => {
	it("hold a person once per source; another source's row keeps them in; `removeMember` keeps a share's row", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		const share: Source = { kind: "thing", thing: ids.thing("share") };
		await store.addToGroup({ group: kids, person: ada, source: BY }, context);
		await store.addToGroup({ group: kids, person: ada, source: share }, context);
		const rows = async () =>
			(await store.groupMembers.one.page({ group: kids, person: ada }, 10, context)).items
				.map(({ source }) => source.kind)
				.sort();
		assert.deepEqual(await rows(), ["plugin", "thing"]);
		await store.removeFromGroup({ group: kids, person: ada, source: BY }, context);
		assert.deepEqual(await rows(), ["thing"]);
		await store.addToGroup(
			{ group: kids, person: ada, source: { kind: "person", person: ids.person("mario") } },
			context,
		);
		await store.removeMember({ group: kids, person: ada }, context);
		assert.deepEqual(await rows(), ["thing"]);
	});
});

describe("a provider's groups", () => {
	it("are replaced per person by `setProviderGroups`, made when missing, other sources' rows kept", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.setProviderGroups(
			{ provider: ids.thing("radius"), person: ada, groups: ["staff", "admins"] },
			context,
		);
		const names = async () => {
			const rows = (await store.groupMembers.ofPerson.page({ person: ada }, 10, context)).items;
			const groups = (await store.groups.ofIds.page({ groups: rows.map(({ group }) => group) }, 10, context)).items;
			return groups.map(({ name, managedBy }) => `${name} ${managedBy.kind}`).sort();
		};
		assert.deepEqual(await names(), ["admins provider", "staff provider"]);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.addToGroup({ group: kids, person: ada, source: BY }, context);
		await store.setProviderGroups({ provider: ids.thing("radius"), person: ada, groups: ["staff"] }, context);
		assert.deepEqual(await names(), ["Kids people", "staff provider"]);
		// The same name again is the same group.
		const before = w.rows("groups").length;
		await store.setProviderGroups(
			{ provider: ids.thing("radius"), person: ada, groups: ["staff", "admins"] },
			context,
		);
		assert.equal(w.rows("groups").length, before);
	});
});

/**
 * The things store as far as an old link's write needs it: an object of the store's own name, so the table is the same
 * one, at version 1.
 */
const OldStore = local("things.store", {
	version: 1,
	params: {},
	members: { putLink: method(obj({ invite: str<InviteId>(), name: str() })) },
});

/** When the old link expires: far ahead, so it stays open. */
const EXPIRES = ids.epochMs(4_000_000_000_000);

describe("an old store's invite links", () => {
	it("open with the name the inviter typed as their note and their expiry as `expiresAt`", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-invites-v1-"));
		const path = join(dir, "store.sqlite");
		try {
			// The old code's store: one link written with version 1 of the table.
			const old = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
			const errors: unknown[] = [];
			const host = createHost<P4Principal>({
				address: Server(),
				principal: { kind: "server" },
				store: old,
				onError: (error) => errors.push(error),
			});
			const facet = defineFacet((h) =>
				h.serve(OldStore, (_params, self) => {
					const invites = self.table(InvitesV1);
					return {
						putLink: ({ invite, name }, ctx) =>
							self.tx(async (tx) => {
								tx.put(invites, {
									invite,
									hash: "h",
									workspace: ids.workspace("w"),
									role: "member",
									name,
									expires: EXPIRES,
									several: false,
									group: ids.group(""),
									by: BY,
									byKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test") }),
									redeemedBy: ids.person(""),
								});
								return null;
							}, ctx),
					};
				}),
			);
			await host.load([{ name: THINGS.name, facet }], context);
			// The old code's link id, as its invite write made one.
			await (await host.get(OldStore, {}, context)).putLink({ invite: "old" as InviteId, name: "for Leo" }, context);
			await host.close(context);
			await old.close(context);
			assert.deepEqual(errors, []);
			// The new code on that store: the table migrates as the store opens.
			const now = await world(context, [], { at: path });
			try {
				const [row] = now.rows("invites");
				assert.equal(row?.note, "for Leo");
				assert.equal(Object.hasOwn(row!, "name"), false);
				assert.deepEqual([row?.expiresAt, Object.hasOwn(row!, "expires")], [EXPIRES, false]);
			} finally {
				await now.close(context);
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
