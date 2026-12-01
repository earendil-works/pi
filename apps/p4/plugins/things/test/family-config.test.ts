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
	opt,
	type P4Principal,
	type PluginFacet,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { AccessIndex, type Touched } from "../access.ts";
import { Gives, OneThing, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { FamilyMemberRegistries, memberFingerprint } from "../family.ts";
import { readConfig } from "../family-config.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import {
	Address,
	DEVICE_HOOKS,
	DEVICES,
	Device,
	EMPTY,
	NO_REMOTE,
	REMOTE,
	REMOTE_V1,
	Remote,
	reloadMember,
} from "./devices.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;
let ada: Extract<P4Principal, { kind: "person" }>;

beforeEach(() => open([DEVICES, REMOTE]));

/** A world with `plugins`, Ada put into Pi. */
async function open(plugins: readonly PluginFacet<P4Principal>[]): Promise<void> {
	w = await world(context, plugins);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	ada = { kind: "person", id: await store.createPerson({ name: "Ada", madeBy: BY }, context), name: "Ada" };
	await store.putParty({ workspace: pi, party: { kind: "person", person: ada.id }, source: BY }, context);
}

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
	const Host = obj({ host: str() });
	const data = {
		version: 2,
		config: Host,
		input: obj({ config: Host }),
		migrate: (old: unknown) => ({ host: `${old}!` }),
	};
	const fingerprint = memberFingerprint(data);

	it("reads one under the member's declaration as stored, an older version's through `migrate`, a newer one not", () => {
		assert.deepEqual(readConfig({ version: 2, fingerprint, config: { host: "a" } }, data), {
			kind: "current",
			config: { host: "a" },
		});
		assert.deepEqual(readConfig({ version: 1, fingerprint: "v1", config: "b" }, data), {
			kind: "current",
			config: { host: "b!" },
		});
		assert.deepEqual(readConfig({ version: 3, fingerprint: "v3", config: { host: "c" } }, data), {
			kind: "unreadable",
		});
	});

	it("reads none written at this version under another declaration (another plugin's schema)", () => {
		const other = memberFingerprint({ ...data, config: obj({ name: str() }) });
		assert.notEqual(other, fingerprint);
		assert.deepEqual(readConfig({ version: 2, fingerprint: other, config: { name: "x" } }, data), {
			kind: "unreadable",
		});
	});

	it("reads an older one as stored when the member declares no `migrate`", () => {
		const plain = { version: 2, input: obj({}) };
		assert.deepEqual(readConfig({ version: 1, fingerprint: "v1", config: { host: "d" } }, plain), {
			kind: "current",
			config: { host: "d" },
		});
	});

	it("fingerprints the config schema alone: equal schemas one fingerprint, other ones another, none without a config", () => {
		// Built anew, its fields in another order, a description added: the same config.
		const again = { ...obj({ host: str() }), description: "where the device is" };
		assert.equal(memberFingerprint({ version: 2, config: again, input: obj({ config: again }) }), fingerprint);
		// Its input is no part of it: a make field added changes nothing stored.
		const wider = obj({ config: Host, alias: opt(str()) });
		assert.equal(memberFingerprint({ ...data, input: wider }), fingerprint);
		assert.notEqual(memberFingerprint({ ...data, config: obj({ host: opt(str()) }) }), fingerprint);
		// A member without a config (a workspace's) records none: nothing stored for it to read.
		assert.equal(memberFingerprint({ version: 1, input: obj({}) }), "");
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
		await reloadMember(w, REMOTE.name, NO_REMOTE);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "unavailable", ctx);
			await assert.rejects(ref.setConfig!({ config: { host: "x" } }, ctx), /test.remote is not installed/);
		});
		assert.deepEqual(await stored(box), [2, { host: "box.local" }]);
	});

	it("never overwrites a config newer than the member's code: refused unavailable, the stored one kept (Opus R1, Astra P25)", async () => {
		const box = await remote("preserve.me");
		await reloadMember(w, REMOTE.name, REMOTE_V1);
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
		const v3 = defineFacet((host) =>
			thingFamilyMemberServer(host, RemoteV3, { connect: async () => "v3", describe: async () => "v3" }),
		);
		try {
			await entered.promise;
			await reloadMember(w, REMOTE.name, v3);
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
	it("moves the answer's version alone on a write after a version bump with the same schema; a downgrade then makes the thing not installed (Opus V1)", async (t) => {
		t.mock.method(console, "error", () => {});
		const Same1 = Device.familyMember("test.remote", {
			version: 1,
			makers: "people",
			config: Address,
			input: obj({ config: Address }),
		});
		const Same2 = Device.familyMember("test.remote", {
			version: 2,
			makers: "people",
			config: Address,
			input: obj({ config: Address }),
		});
		const plugin = (member: typeof Same1 | typeof Same2) =>
			defineFacet((host) =>
				thingFamilyMemberServer(host, member, { connect: async () => "", describe: async () => "" }),
			);
		assert.equal(memberFingerprint(Same1.data), memberFingerprint(Same2.data));
		await reloadMember(w, REMOTE.name, plugin(Same1));
		const box = await remote("box");
		const gives = await w.host.get(Gives, { workspace: pi, caller: `person:${ada.id}` }, context);
		await until(gives.answers, (answers) => answers[box]?.memberVersion === 1, within("version 1", context));
		await reloadMember(w, REMOTE.name, plugin(Same2));
		await store.setConfig({ thing: box, familyMember: "test.remote", config: { host: "b" } }, context);
		await until(gives.answers, (answers) => answers[box]?.memberVersion === 2, within("the answer at 2", context));
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "ready", ctx);
			await reloadMember(w, REMOTE.name, plugin(Same1));
			await until(ref.status, (status) => status === "unavailable", within("the downgrade", ctx));
		});
		gives.release();
	});

	it("keeps the things when only the member's make input changes at its version (the config schema the same)", async () => {
		const box = await remote("box");
		const Wider = Device.familyMember("test.remote", {
			version: 2,
			makers: "people",
			config: Address,
			input: obj({ config: Address, alias: opt(str()) }),
		});
		await w.reload(
			REMOTE.name,
			context,
			defineFacet((host) =>
				thingFamilyMemberServer(host, Wider, {
					connect: async (config, thing) => `wider ${config.host} ${thing}`,
					describe: async () => "",
				}),
			),
		);
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "ready", ctx);
			assert.equal(await ref.doUse!(ctx), `wider box ${box}`);
			await ref.setConfig!({ config: { host: "box.lan" } }, ctx);
		});
		assert.deepEqual(await stored(box), [2, { host: "box.lan" }]);
	});

	it("follows the stored config live, an older one migrated; a write stores it at the member's version (Opus R5)", async () => {
		await reloadMember(w, REMOTE.name, REMOTE_V1);
		const box = await remote("box", { name: "old" });
		assert.deepEqual(await stored(box), [1, { name: "old" }]);
		await reloadMember(w, REMOTE.name, REMOTE.facet);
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
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("counts as not installed")).length;
		const box = await remote("keep");
		await asAda(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			await until(ref.status, (status) => status === "ready", ctx);
			await reloadMember(w, REMOTE.name, REMOTE_V1);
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
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("counts as not installed")).length;
		const box = await remote("keep");
		await reloadMember(w, REMOTE.name, REMOTE_V1);
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await until(held.status, (status) => status === "unavailable", within("the server's holder", context));
		assert.equal(reports(), 1);
		await reloadMember(w, REMOTE.name, REMOTE.facet);
		await until(held.status, (status) => status === "ready", within("the upgrade", context));
		held.release();
	});

	it("forgets a reported thing at its deletion: the reports' memory doesn't grow with deleted things (Astra P44)", async (t) => {
		t.mock.method(console, "error", () => {});
		const boxes = await Promise.all(Array.from({ length: 8 }, (_, i) => remote(`box${i}`)));
		await reloadMember(w, REMOTE.name, REMOTE_V1);
		// Watches only which map the store keeps the reports in (a thing's id to the version reported).
		let reports: Map<unknown, unknown> | undefined;
		const set = Map.prototype.set;
		const spy = t.mock.method(
			Map.prototype,
			"set",
			function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				if (typeof key === "string" && boxes.includes(key) && String(value).startsWith("2/")) reports = this;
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

describe("another plugin's member of the same name", () => {
	/** `test.remote` at version 2 declared by another plugin with another config. */
	const Named2 = obj({ name: str() });
	const Rival = Device.familyMember("test.remote", {
		version: 2,
		makers: "people",
		config: Named2,
		input: obj({ config: Named2 }),
	});
	const rival = defineFacet((host) =>
		thingFamilyMemberServer(host, Rival, {
			connect: async (config) => config.name.toUpperCase(),
			describe: async (config) => config.name,
			deleted: async (thing) => void DEVICE_HOOKS.push(`rival deleted ${thing}`),
		}),
	);
	/** `test.remote` at version 2 declared again by another plugin, with schemas equal to `Remote`'s (built anew). */
	const Address2 = obj({ host: str({ min: 1 }) });
	const Copy = Device.familyMember("test.remote", {
		version: 2,
		makers: "people",
		config: Address2,
		input: obj({ config: Address2 }),
	});
	const copy = defineFacet((host) =>
		thingFamilyMemberServer(host, Copy, {
			connect: async (config, thing) => `copy ${config.host} ${thing}`,
			describe: async (config) => `copy ${config.host}`,
		}),
	);
	/** The other plugin's slot, empty at the start. */
	const OTHER = "z-other";

	it("is refused at load while one plugin serves the name: the other plugin's load fails naming the first, which keeps its things", async () => {
		await w.close(context);
		await open([DEVICES, REMOTE, { name: OTHER, facet: EMPTY }]);
		const box = await remote("box");
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await assert.rejects(w.reload(OTHER, context, rival), (error: Error) =>
			String(error.cause).includes(
				`plugin "${OTHER}": ${Device.name}.test.remote.member is served twice (plugin "${REMOTE.name}")`,
			),
		);
		// The first plugin's member is untouched: still the installed one, its thing ready on its code.
		const members = await w.host.registry(FamilyMemberRegistries.server, context);
		assert.equal(members.value.get(Device.name)?.get("test.remote")?.plugin, REMOTE.name);
		assert.equal(held.status.value, "ready");
		assert.equal(await held.doUse!(context), `remote box ${box}`);
		held.release();
	});

	it("once the name is free, installs as another member: the thing unavailable, its config kept and never given to the other code (Astra N8)", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const reports = () =>
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("another declaration")).length;
		await w.close(context);
		await open([DEVICES, REMOTE, { name: OTHER, facet: EMPTY }]);
		const box = await remote("box");
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		assert.equal(await held.doUse!(context), `remote box ${box}`);
		// The first plugin uninstalled, then the other one's declaration installed under the name.
		await reloadMember(w, REMOTE.name, NO_REMOTE);
		await reloadMember(w, OTHER, rival);
		await until(held.status, (status) => status === "unavailable", within("the other declaration", context));
		// The family's object has no member to call: the other declaration's code never gets this config.
		await assert.rejects(held.doUse!(context), /no family member/);
		assert.equal(await refusal(held.setConfig!({ config: { name: "rival's" } }, context)), "unavailable");
		assert.deepEqual(await stored(box), [2, { host: "box" }]);
		assert.equal(reports(), 1);
		// The other plugin uninstalled and the first back: ready again, with its config.
		await reloadMember(w, OTHER, EMPTY);
		await reloadMember(w, REMOTE.name, REMOTE.facet);
		await until(held.status, (status) => status === "ready", within("the first plugin back", context));
		assert.equal(await held.doUse!(context), `remote box ${box}`);
		held.release();
	});

	it("leaves a delete waiting while another declaration holds the name: none of its code clears the thing", async () => {
		await w.close(context);
		await open([DEVICES, REMOTE, { name: OTHER, facet: EMPTY }]);
		const box = await remote("box");
		DEVICE_HOOKS.length = 0;
		await reloadMember(w, REMOTE.name, NO_REMOTE);
		await reloadMember(w, OTHER, rival);
		await store.unlink({ workspace: pi, thing: box }, context);
		// The family's plugin reloaded (its hooks registered anew): the delete still waits for the thing's declaration.
		await w.reload(DEVICES.name, context);
		assert.deepEqual(DEVICE_HOOKS, []);
		assert.equal(w.rows("pending").length, 1);
		await reloadMember(w, OTHER, EMPTY);
		await reloadMember(w, REMOTE.name, REMOTE.facet);
		await eventually(
			() => w.rows("pending").length,
			(count) => count === 0,
		);
		assert.deepEqual(DEVICE_HOOKS, [`remote deleted ${box}`, `family deleted ${box}`]);
	});

	it("once the name is free, installs as the same member when its declaration is equal: a plugin renamed keeps the things", async () => {
		await w.close(context);
		await open([DEVICES, REMOTE, { name: OTHER, facet: EMPTY }]);
		assert.equal(memberFingerprint(Copy.data), memberFingerprint(Remote.data));
		const box = await remote("box");
		const held = await w.host.get(Device.contract, { workspace: pi, thing: box }, context);
		await reloadMember(w, REMOTE.name, NO_REMOTE);
		await reloadMember(w, OTHER, copy);
		await until(held.status, (status) => status === "ready", within("the renamed plugin", context));
		assert.equal(await held.doUse!(context), `copy box ${box}`);
		await held.setConfig!({ config: { host: "box.lan" } }, context);
		assert.deepEqual(await stored(box), [2, { host: "box.lan" }]);
		held.release();
	});
});
