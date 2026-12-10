// The login import on the server (`server.ts`): its facet beside the things layer and the providers plugin, on
// SQLite, the server's environment a stand-in (`environment.ts`). The owner finds rows naming where each login was,
// none carrying a secret; holding a pick makes the owner's finished sign-in of that provider's flow, whose credential
// is the one found; what `find` read is used once, and gone after a reload; anyone but the owner (a person, a
// session's agent) is refused.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS, flowOf } from "@earendil-works/p4/v1/providers";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/providers";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { BY, refused } from "../../../test/things/kind-server.ts";
import { type World, world } from "../../../test/things/world.ts";
import providersServer from "../../providers/server.ts";
import { LoginImport } from "../contract.ts";
import loginImportServer from "../server.ts";
import { standIn } from "./environment.ts";

/** The plugin's name, as the world loads it (and reloads it). */
const NAME = "pi.login-import";

let dir: string;
/** pi's subscription of Anthropic in its auth.json, as pi stores it. */
const SUBSCRIPTION = { type: "oauth", access: "access", refresh: "refresh-7777", expires: 1 };

let restore: () => void;
let w: World;
let owner: Extract<P4Principal, { kind: "person" }>;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-server-"));
	const home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	await writeFile(
		join(home, ".pi", "agent", "auth.json"),
		JSON.stringify({ openai: { type: "api_key", key: "sk-openai-5678" }, anthropic: SUBSCRIPTION }),
	);
	// The server's environment: the home and one key.
	restore = standIn({ HOME: home, ANTHROPIC_API_KEY: "sk-ant-env-1234" });
	w = await world(context, [
		{ name: "pi.providers", facet: providersServer },
		{ name: NAME, facet: loginImportServer },
	]);
	const { person, name } = await (await w.host.get(ThingsStore, {}, context)).machineOwner({}, context);
	owner = { kind: "person", person, name };
});

afterEach(async () => {
	await w.close(context);
	restore();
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
		const found = await asCaller(owner, (i) => i.find({}, context));
		assert.deepEqual(
			found.map(({ providerType, method, last4, sources }) => [providerType, method, last4, sources]),
			[
				["anthropic", "api_key", "1234", [{ kind: "env", variable: "ANTHROPIC_API_KEY" }]],
				["openai", "api_key", "5678", [{ kind: "pi" }]],
				["anthropic", "oauth", "7777", [{ kind: "pi" }]],
			],
			"the environment's key, then pi's key and subscription, each with where it was",
		);
		const text = JSON.stringify(found);
		assert.equal(
			text.includes("sk-ant-env-1234") || text.includes("refresh-7777"),
			false,
			"no secret in find's answer",
		);
	});
});

describe("holding picks", () => {
	it("makes the owner's finished sign-in of the provider's flow, holding the key found", async () => {
		const held = await asCaller(owner, async (i) => {
			const rows = await i.find({}, context);
			const anthropic = rows.find((row) => row.providerType === "anthropic");
			assert.ok(anthropic !== undefined, "anthropic found");
			return i.hold({ rows: [anthropic.row] }, context);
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

	it("makes a subscription the owner's finished sign-in, holding pi's tokens whole", async () => {
		const held = await asCaller(owner, async (i) => {
			const rows = await i.find({}, context);
			const subscription = rows.find((row) => row.method === "oauth");
			assert.ok(subscription !== undefined, "the subscription found");
			return i.hold({ rows: [subscription.row] }, context);
		});
		const first = held[0];
		assert.ok(first?.kind === "held", "a pick held gives an attempt");
		const signIns = await w.host.get(CredentialSignIns, { person: owner.person }, context);
		assert.deepEqual(
			await signIns.adopt({ attempt: first.attempt }, context),
			{ flow: flowOfProvider("anthropic"), credential: SUBSCRIPTION },
			"the owner's sign-in of Anthropic's flow, its credential pi's subscription",
		);
	});

	it("uses what find read once", async () => {
		const second = await asCaller(owner, async (i) => {
			const rows = await i.find({}, context);
			const pick = rows[0]?.row ?? "";
			await i.hold({ rows: [pick] }, context);
			return i.hold({ rows: [pick] }, context);
		});
		assert.deepEqual(
			second,
			[{ kind: "refused", row: "0", reason: "gone" }],
			"a second hold finds nothing, and says so",
		);
	});

	it("finds nothing kept after a reload: what find read lives in memory only", async () => {
		const rows = await asCaller(owner, (i) => i.find({}, context));
		await w.reload(NAME, context);
		const pick = rows[0]?.row ?? "";
		const after = await asCaller(owner, (i) => i.hold({ rows: [pick] }, context));
		assert.deepEqual(after, [{ kind: "refused", row: "0", reason: "gone" }], "a hold after a reload finds nothing");
	});
});

describe("who may", () => {
	it("refuses a person who is not the owner", async () => {
		const store = await w.host.get(ThingsStore, {}, context);
		const ann = await store.createPerson({ name: "Ann", madeBy: BY }, context);
		await refused(asCaller({ kind: "person", person: ann, name: "Ann" }, (i) => i.find({}, context)));
	});

	it("refuses a session's agent", async () => {
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		await refused(asCaller(agent, (i) => i.find({}, context)));
	});
});
