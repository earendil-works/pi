// A thing's config (`family-config.ts`, target §7): read at the member's version as stored, an older one through the
// member's `migrate` (as stored without one), a newer one not at all (it fails closed); `writeConfig` (the family's
// `setConfig`) is checked in the write that stores it, against the member registered then: refused while the member
// isn't installed or the stored config is newer than its code (kept as it is), its schema checked, stored at the
// member's version; `implement`'s `config` follows the stored config live, migrated, as stored while unreadable; a
// member's downgrade makes its newer things not installed for their holders (`familyMember` undefined, the status
// unavailable), reported once per thing and version across holders, forgotten at the thing's deletion.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	obj,
	type P4Principal,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { AccessIndex, type Touched } from "../access.ts";
import { Gives, OneThing, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { readConfig } from "../family-config.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { DEVICES, Device, NO_REMOTE, REMOTE, REMOTE_V1 } from "./devices.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;
let ada: Extract<P4Principal, { kind: "person" }>;

beforeEach(async () => {
	w = await world(context, [DEVICES, REMOTE]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	ada = { kind: "person", id: await store.createPerson({ name: "Ada", madeBy: BY }, context), name: "Ada" };
	await store.putParty({ workspace: pi, party: { kind: "person", person: ada.id }, source: BY }, context);
});

afterEach(() => w.close(context));

/** A remote device made in Pi with `config` (its member's at the version installed), with Edit given to Ada. */
async function remote(host: string, config: unknown = { host }): Promise<string> {
	const thing = await store.make(
		{ kind: Device.name, familyMember: "test.remote", name: host, workspace: pi, input: { config }, by: BY },
		context,
	);
	const party = { kind: "person", person: ada.id } as const;
	await store.setTicks({ source: BY, ticks: [{ workspace: pi, thing, party, tick: "edit", gives: true }] }, context);
	return thing;
}

/** Runs `fn` as Ada. */
const asAda = <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>) => w.host.root(fn, context, { principal: ada });

/** `thing`'s stored config row: its version and config. */
async function stored(thing: string): Promise<[number | undefined, unknown]> {
	const [row] = (await store.configs.one.page({ thing }, 1, context)).items;
	return [row?.version, row?.config];
}

/** The code a refused promise answers (its message when it is no Chord error). */
const refusal = (promise: Promise<unknown>) =>
	promise.then(
		() => "written",
		(error: unknown) => (isChordError(error) ? error.code : String(error)),
	);

describe("reading a stored config", () => {
	const data = { version: 2, config: obj({ host: str() }), migrate: (old: unknown) => ({ host: `${old}!` }) };

	it("reads one at the member's version as stored, an older one through `migrate`, a newer one not", () => {
		assert.deepEqual(readConfig({ version: 2, config: { host: "a" } }, data), {
			kind: "current",
			config: { host: "a" },
		});
		assert.deepEqual(readConfig({ version: 1, config: "b" }, data), { kind: "current", config: { host: "b!" } });
		assert.deepEqual(readConfig({ version: 3, config: { host: "c" } }, data), { kind: "newer" });
	});

	it("reads an older one as stored when the member declares no `migrate`", () => {
		assert.deepEqual(readConfig({ version: 1, config: { host: "d" } }, { version: 2 }), {
			kind: "current",
			config: { host: "d" },
		});
	});
});

describe("`writeConfig`", () => {
	it("checks a config against the member's schema and stores it at the member's version", async () => {
		const box = await remote("box.local");
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await assert.rejects(ref.setConfig!({ config: { host: "" } }, ctx), /config of test.remote/);
			await assert.rejects(ref.setConfig!({ config: { port: 22 } }, ctx), /config of test.remote/);
			await ref.setConfig!({ config: { host: "box.lan" } }, ctx);
			await until(ref.config!, (config) => (config as { host?: string }).host === "box.lan", ctx);
			assert.equal(await ref.doUse!(ctx), `remote box.lan ${box}`);
		});
		assert.deepEqual(await stored(box), [2, { host: "box.lan" }]);
	});

	it("refuses while the member isn't installed (its schema unknown): unavailable", async () => {
		const box = await remote("box.local");
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "unavailable", ctx);
			await assert.rejects(ref.setConfig!({ config: { host: "x" } }, ctx), /test.remote is not installed/);
		});
		assert.deepEqual(await stored(box), [2, { host: "box.local" }]);
	});

	it("never overwrites a config newer than the member's code: refused unavailable, the stored one kept (Opus R1, Astra P25)", async () => {
		const box = await remote("preserve.me");
		await w.reload(REMOTE.name, context, REMOTE_V1);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "unavailable", within("the downgrade", ctx));
			// A config version 1's schema accepts: the write is refused for the stored one's version, not its shape.
			assert.equal(await refusal(ref.setConfig!({ config: { name: "overwritten" } }, ctx)), "unavailable");
			await assert.rejects(ref.setConfig!({ config: { name: "x" } }, ctx), /newer than test.remote's code/);
		});
		assert.deepEqual(await stored(box), [2, { host: "preserve.me" }]);
	});

	it("checks a queued write against the member registered when it commits, not when it was asked (Astra P107)", async (t) => {
		const box = await remote("box");
		const one = await w.host.get(OneThing, { kind: Device.name }, context);
		await until(one.thing, (thing) => thing !== "", within("the one thing", context));
		one.release();
		const ref = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		// The store's next commit waits until the member's plugin reloaded at version 3, with another schema.
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = AccessIndex.prototype.commit;
		const gate = t.mock.method(AccessIndex.prototype, "commit", function <
			R,
		>(this: AccessIndex, work: (touched: Touched) => Promise<R>) {
			gate.mock.restore();
			return commit.call(this, async (touched: Touched) => {
				entered.resolve();
				await release.promise;
				return work(touched);
			});
		});
		const written = refusal(ref.setConfig!({ config: { host: "stale" } }, context));
		const Address3 = obj({ address: str() });
		const RemoteV3 = Device.familyMember("test.remote", {
			version: 3,
			makers: "people",
			config: Address3,
			input: obj({ config: Address3 }),
			migrate: (old) => ({ address: (old as { readonly host: string }).host }),
		});
		const v3 = defineFacet((_host, self) =>
			thingFamilyMemberServer(self, RemoteV3, { connect: async () => "v3", describe: async () => "v3" }),
		);
		try {
			await entered.promise;
			await w.reload(REMOTE.name, context, v3);
		} finally {
			release.resolve();
		}
		// Version 3's schema refuses `{ host }`: nothing written.
		assert.equal(await written, "invalid");
		assert.deepEqual(await stored(box), [2, { host: "box" }]);
		ref.release();
	});
});

describe("`implement`'s config", () => {
	it("follows the stored config live, an older one migrated; a write stores it at the member's version (Opus R5)", async () => {
		await w.reload(REMOTE.name, context, REMOTE_V1);
		const box = await remote("box", { name: "old" });
		assert.deepEqual(await stored(box), [1, { name: "old" }]);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		assert.equal(gives.answers.value[box]?.memberVersion, 1);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.config!, (config) => (config as { host?: string }).host === "old", ctx);
			assert.equal(await ref.doUse!(ctx), `remote old ${box}`);
			await ref.setConfig!({ config: { host: "box.lan" } }, ctx);
			await until(ref.config!, (config) => (config as { host?: string }).host === "box.lan", ctx);
		});
		assert.deepEqual(await stored(box), [2, { host: "box.lan" }]);
		// The answers carry the new version (a fact, patched by key).
		await until(gives.answers, (answers) => answers[box]?.memberVersion === 2, within("the new version", context));
		gives.release();
	});

	it("a member's downgrade under a holder: the thing not installed, its config shown as stored, reported once (Opus R3, Astra P34)", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const reports = () =>
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("newer than its code")).length;
		const box = await remote("keep");
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "ready", ctx);
			await w.reload(REMOTE.name, context, REMOTE_V1);
			await until(ref.status, (status) => status === "unavailable", within("the downgrade", ctx));
			// The config shows as stored: version 1's code can't read it.
			assert.deepEqual(await until(ref.config!, () => true, ctx), { host: "keep" });
		});
		assert.equal(reports(), 1);
		// Another holder (server code) and Pi read again (a write touches it): reported no more.
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await until(held.status, (status) => status === "unavailable", within("the server's holder", context));
		await store.setDefaults({ workspace: pi, showsThings: true }, context);
		await asAda(async (ctx) => (await ctx.get(Device.contract, { workspace: pi, thing: box })).status.value);
		assert.equal(reports(), 1);
		held.release();
	});

	it("a newer config found by server code first is reported there, once (a holder with no workspace read)", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const reports = () =>
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("newer than its code")).length;
		const box = await remote("keep");
		await w.reload(REMOTE.name, context, REMOTE_V1);
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await until(held.status, (status) => status === "unavailable", within("the server's holder", context));
		assert.equal(reports(), 1);
		await w.reload(REMOTE.name, context, REMOTE.facet);
		await until(held.status, (status) => status === "ready", within("the upgrade", context));
		held.release();
	});

	it("forgets a reported thing at its deletion: the reports' memory doesn't grow with deleted things (Astra P44)", async (t) => {
		t.mock.method(console, "error", () => {});
		const boxes = await Promise.all(Array.from({ length: 8 }, (_, i) => remote(`box${i}`)));
		await w.reload(REMOTE.name, context, REMOTE_V1);
		// Watches only which map the store keeps the reports in (a thing's id to the version reported).
		let reports: Map<unknown, unknown> | undefined;
		const set = Map.prototype.set;
		const spy = t.mock.method(
			Map.prototype,
			"set",
			function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				if (typeof key === "string" && boxes.includes(key) && value === 2) reports = this;
				return set.call(this, key, value);
			},
		);
		const held = [];
		try {
			for (const thing of boxes) {
				const ref = await w.host.get(Device.contract, { workspace: pi, thing }, context);
				await until(ref.status, (status) => status === "unavailable", within("the downgrade", context));
				held.push(ref);
			}
		} finally {
			spy.mock.restore();
		}
		assert.equal(reports?.size, 8);
		for (const thing of boxes) await store.unlink({ workspace: pi, thing }, context);
		assert.equal(reports.size, 0);
		for (const ref of held) ref.release();
	});
});
