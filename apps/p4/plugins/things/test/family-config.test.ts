// A thing's config (`family-config.ts`, target §7): read at the member's version as stored, an older one through the
// member's `migrate` (as stored without one), a newer one not at all (it fails closed); `writeConfig` (the family's
// `setConfig`) checks it against the member's schema and stores it at the member's version, refused while the member
// isn't installed; `implement`'s `config` follows the stored config live, migrated; a config newer than the member's
// code makes the thing not installed for its holders (`familyMember` undefined, the status unavailable), reported once.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	obj,
	type P4Principal,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { readConfig } from "../family-config.ts";
import { DEVICES, Device, NO_REMOTE, REMOTE } from "./devices.ts";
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

/** A remote device at `host`, made in Pi, with Edit given to Ada. */
async function remote(host: string): Promise<string> {
	const thing = await store.make(
		{
			kind: Device.name,
			familyMember: "test.remote",
			name: host,
			workspace: pi,
			input: { config: { host } },
			by: BY,
		},
		context,
	);
	const party = { kind: "person", person: ada.id } as const;
	await store.setTicks({ source: BY, ticks: [{ workspace: pi, thing, party, tick: "edit", gives: true }] }, context);
	return thing;
}

/** Runs `fn` as Ada. */
const asAda = <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>) => w.host.root(fn, context, { principal: ada });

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
		const [row] = (await store.configs.one.page({ thing: box }, 1, context)).items;
		assert.deepEqual([row?.version, row?.config], [2, { host: "box.lan" }]);
	});

	it("refuses while the member isn't installed (its schema unknown): unavailable", async () => {
		const box = await remote("box.local");
		await w.reload(REMOTE.name, context, NO_REMOTE);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "unavailable", ctx);
			await assert.rejects(ref.setConfig!({ config: { host: "x" } }, ctx), /test.remote is not installed/);
		});
	});
});

describe("`implement`'s config", () => {
	it("follows the stored config live, an older one migrated", async () => {
		const box = await remote("box.local");
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.config!, (config) => (config as { host?: string }).host === "box.local", ctx);
			await store.setConfig(
				{ thing: box, familyMember: "test.remote", version: 1, config: { name: "old" } },
				context,
			);
			await until(ref.config!, (config) => (config as { host?: string }).host === "old", ctx);
			assert.equal(await ref.doUse!(ctx), `remote old ${box}`);
		});
	});

	it("turns the thing not installed for its holders when a config newer than the member's code is written", async () => {
		const box = await remote("box.local");
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "ready", ctx);
			await store.setConfig(
				{ thing: box, familyMember: "test.remote", version: 3, config: { host: "new" } },
				context,
			);
			await until(ref.status, (status) => status === "unavailable", ctx);
		});
	});

	it("is the thing not installed while its config is newer than the member's code; reported once", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const reports = () =>
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("newer than its code")).length;
		const box = await remote("box.local");
		await store.setConfig({ thing: box, familyMember: "test.remote", version: 3, config: { host: "new" } }, context);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "unavailable", ctx);
			// The config shows as stored: the member's code can't read it.
			assert.deepEqual(await until(ref.config!, () => true, ctx), { host: "new" });
		});
		assert.equal(reports(), 1);
		// Pi read again (a write touches it): the thing is reported no more.
		await store.setDefaults({ workspace: pi, showsThings: true }, context);
		await asAda(async (ctx) => (await ctx.get(Device.contract, { workspace: pi, thing: box })).status.value);
		assert.equal(reports(), 1);
	});
});
