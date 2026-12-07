// The login import on the server (`server.ts`): its facet beside the things layer and the environments and providers
// plugins, on SQLite, this device's login shell a stand-in. The owner finds rows naming where each key was, none
// carrying it; holding a pick makes the owner's finished sign-in of that provider's flow, whose credential is the key
// found; what `find` read is used once, and gone after a reload; anyone but the owner (a person, a session's agent) is
// refused.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BUILT_IN_MODEL_PROVIDERS,
	BUILT_IN_PROVIDERS,
	BACKGROUND_CONTEXT as context,
	flowOf,
	type P4Principal,
	type ThingId,
	ThisDevice,
	until,
} from "@earendil-works/p4/v1";
import { CredentialSignIns, OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import providersServer from "../../providers/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { BY, refused } from "../../things/test/kind-server.ts";
import { type World, world } from "../../things/test/world.ts";
import { LoginImport } from "../contract.ts";
import loginImportServer from "../server.ts";

/** The plugin's name, as the world loads it (and reloads it). */
const NAME = "p4.login-import";

let dir: string;
let shell: string | undefined;
let w: World;
let owner: Extract<P4Principal, { kind: "person" }>;
let device: ThingId;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-server-"));
	const home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	await writeFile(
		join(home, ".pi", "agent", "auth.json"),
		JSON.stringify({ openai: { type: "api_key", key: "sk-openai-5678" } }),
	);
	// This device's login shell: only HOME, PATH and one key in its environment.
	const path = join(dir, "shell");
	const vars = `HOME='${home}' PATH=/usr/bin:/bin ANTHROPIC_API_KEY='sk-ant-env-1234'`;
	await writeFile(path, `#!/bin/sh\nexec env -i ${vars} /bin/sh -c "$4"\n`);
	await chmod(path, 0o755);
	shell = process.env.SHELL;
	process.env.SHELL = path;
	w = await world(context, [
		{ name: "p4.environments", facet: environmentsServer },
		{ name: "p4.providers", facet: providersServer },
		{ name: NAME, facet: loginImportServer },
	]);
	const { person, name } = await (await w.host.get(ThingsStore, {}, context)).machineOwner({}, context);
	owner = { kind: "person", person, name };
	const one = await w.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = await until(one.thing, (thing) => thing !== "", within("this device's machine", context));
	one.release();
});

afterEach(async () => {
	await w.close(context);
	if (shell === undefined) delete process.env.SHELL;
	else process.env.SHELL = shell;
	await rm(dir, { recursive: true, force: true });
});

/** Runs `fn` with the import held as `principal`. */
function asCaller<T>(principal: P4Principal, fn: (i: Awaited<ReturnType<typeof getImport>>) => Promise<T>) {
	return w.host.root(async (ctx) => fn(await getImport(ctx)), context, { principal });
}

/** The import, held in `ctx`. */
const getImport = (ctx: Parameters<Parameters<World["host"]["root"]>[0]>[0]) => ctx.get(LoginImport, {});

/** The flow of pi-ai provider `providerType`'s kind. */
function flowOfProvider(providerType: string) {
	const kind = BUILT_IN_MODEL_PROVIDERS[BUILT_IN_PROVIDERS.findIndex((p) => p.providerType === providerType)];
	assert.ok(kind !== undefined, providerType);
	return flowOf(kind);
}

describe("finding logins", () => {
	it("names where each key was, never the key", async () => {
		const found = await asCaller(owner, (i) => i.find({ machines: [device] }, context));
		assert.deepEqual(
			found.rows.map(({ providerType, options }) => [
				providerType,
				options.map(({ last4, sources }) => [last4, sources]),
			]),
			[
				["anthropic", [["1234", [{ kind: "env", machine: device, variable: "ANTHROPIC_API_KEY" }]]]],
				["openai", [["5678", [{ kind: "pi", machine: device }]]]],
			],
			"the environment's key and pi 1.0's, each with where it was",
		);
		assert.equal(JSON.stringify(found).includes("sk-ant-env-1234"), false, "no key in what find answers");
	});
});

describe("holding picks", () => {
	it("makes the owner's finished sign-in of the provider's flow, holding the key found", async () => {
		const held = await asCaller(owner, async (i) => {
			const { rows } = await i.find({ machines: [device] }, context);
			const anthropic = rows.find((row) => row.providerType === "anthropic");
			assert.ok(anthropic?.options[0] !== undefined, "anthropic found");
			return i.hold({ picks: [{ row: anthropic.row, option: anthropic.options[0].option }] }, context);
		});
		const first = held[0];
		assert.ok(first?.kind === "held", "a pick held gives an attempt");
		const signIns = await w.host.get(CredentialSignIns, { person: owner.person }, context);
		assert.deepEqual(
			await signIns.adopt({ attempt: first.attempt }, context),
			{ flow: flowOfProvider("anthropic"), credential: { type: "api_key", key: "sk-ant-env-1234" } },
			"the owner's sign-in of Anthropic's flow, its credential the key found",
		);
	});

	it("uses what find read once", async () => {
		const second = await asCaller(owner, async (i) => {
			const { rows } = await i.find({ machines: [device] }, context);
			const pick = { row: rows[0]?.row ?? "", option: rows[0]?.options[0]?.option ?? "" };
			await i.hold({ picks: [pick] }, context);
			return i.hold({ picks: [pick] }, context);
		});
		assert.deepEqual(
			second,
			[{ kind: "refused", row: "0", reason: "gone" }],
			"a second hold finds nothing, and says so",
		);
	});

	it("finds nothing kept after a reload: what find read lives in memory only", async () => {
		const { rows } = await asCaller(owner, (i) => i.find({ machines: [device] }, context));
		await w.reload(NAME, context);
		const pick = { row: rows[0]?.row ?? "", option: rows[0]?.options[0]?.option ?? "" };
		const after = await asCaller(owner, (i) => i.hold({ picks: [pick] }, context));
		assert.deepEqual(after, [{ kind: "refused", row: "0", reason: "gone" }], "a hold after a reload finds nothing");
	});
});

describe("who may", () => {
	it("refuses a person who is not the owner", async () => {
		const store = await w.host.get(ThingsStore, {}, context);
		const ann = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		await refused(asCaller({ kind: "person", person: ann, name: "Ann" }, (i) => i.find({ machines: [] }, context)));
	});

	it("refuses a session's agent", async () => {
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		await refused(asCaller(agent, (i) => i.find({ machines: [] }, context)));
	});
});
