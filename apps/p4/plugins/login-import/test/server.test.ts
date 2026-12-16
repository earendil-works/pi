// The login import on the server (`server.ts`), on a real server, the server's machine a
// stand-in (`environment.ts`: a temporary home whose `/bin/sh` startup file exports Anthropic's key, pi's auth.json
// with OpenAI's key and Anthropic's subscription). The owner finds rows naming where each key was, none carrying a
// secret, and no subscription; holding a pick makes the owner's finished sign-in of that provider's flow, whose
// credential is pi-ai's API key found, the login shell's variable's with that variable as its source, one only in the
// server's own environment a copy; the login made from a variable follows it from its commit on (once the Pi's file
// vault is seeded): a new value in the startup file replaces its key (the log names the variable, never a value); what
// `find` read is used once and only by a pick of that find (another tab's later find replaces it), and gone after a
// restart; anyone but the owner (a person, a session's agent) is refused.
// The variable-following case runs with every built-in: the provider makes a login, stores its key in the vault
// and follows the shell. The rest need just the import, shell and Auth (holding a pick doesn't run a flow).
// Each pick can leave an attempt with the owner, change the environment or restart the server, so gets its own.
// Only the two refusals share a server: neither caller gets in.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it, mock } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type P4Principal, until } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { ids, owner, person, refused, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { onlyBuiltIns } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { LoginImport } from "../own.ts";
import { standIn } from "./environment.ts";

/**
 * POSIX only: the server's login shell is `/bin/sh` reading the test's startup file; on Windows it is the machine's
 * registry, which a test can't stand in for on a real server.
 */
const POSIX = { skip: process.platform === "win32" };

let dir: string;
let home: string;
/** pi's subscription of Anthropic in its auth.json, as pi stores it: never offered. */
const SUBSCRIPTION = { type: "oauth", access: "access", refresh: "refresh-7777", expires: 1 };

let restore: () => void;
let t: TestServer;
let theOwner: Extract<P4Principal, { kind: "person" }>;

const leaveOut = onlyBuiltIns("login-import", "shell-env", "auth");

async function start(omit?: readonly string[]): Promise<void> {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-server-"));
	home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	await writeFile(
		join(home, ".pi", "agent", "auth.json"),
		JSON.stringify({ openai: { type: "api_key", key: "sk-openai-5678" }, anthropic: SUBSCRIPTION }),
	);
	// The login shell's startup file: Anthropic's key, in no environment of the server's own.
	await writeFile(join(home, ".profile"), "export ANTHROPIC_API_KEY=sk-ant-env-1234\n");
	restore = standIn({ HOME: home });
	t = await testServer({ leaveOut: omit, bases: "installed" }, context);
	theOwner = await owner(t, context);
}

async function close(): Promise<void> {
	mock.restoreAll();
	try {
		await t?.close(context);
	} finally {
		restore?.();
		await rm(dir, { recursive: true, force: true });
	}
}

/** Runs `fn` with the import held as `principal` on server `server`. */
function asCaller<T>(
	principal: P4Principal,
	fn: (i: Awaited<ReturnType<typeof getImport>>, ctx: Ctx<P4Principal>) => Promise<T>,
	server: TestServer = t,
) {
	return server.host.root(async (ctx) => fn(await getImport(ctx), ctx), context, { principal });
}

/** The import, held in `ctx`. */
const getImport = (ctx: Ctx<P4Principal>) => ctx.get(LoginImport, {});

/** The kind of pi-ai provider `providerType`. */
function kindOf(providerType: string) {
	const kind = BUILT_IN_MODEL_PROVIDERS[BUILT_IN_PROVIDERS.findIndex((p) => p.providerType === providerType)];
	assert.ok(kind !== undefined, providerType);
	return kind;
}

describe("finding logins", POSIX, () => {
	before(() => start(leaveOut));
	after(close);

	it("names where each key was, never the key, and offers no subscription", async () => {
		const { rows: found } = await asCaller(theOwner, (i, ctx) => i.find({}, ctx));
		assert.deepEqual(
			found.map(({ providerType, last4, sources }) => [providerType, last4, sources]),
			[
				["anthropic", "1234", [{ kind: "shell", variable: "ANTHROPIC_API_KEY" }]],
				["openai", "5678", [{ kind: "pi" }]],
			],
			"the login shell's key, then pi's key, each with where it was; pi's subscription not offered",
		);
		const text = JSON.stringify(found);
		assert.equal(text.includes("sk-ant-env-1234") || text.includes("refresh-7777"), false, "no secret");
	});
});

describe("holding picks", POSIX, () => {
	beforeEach(() => start(leaveOut));
	afterEach(close);

	it("makes a variable's key the owner's sign-in with the variable as its source", async () => {
		const held = await asCaller(theOwner, async (i, ctx) => {
			const { find, rows } = await i.find({}, ctx);
			const anthropic = rows.find((row) => row.providerType === "anthropic");
			assert.ok(anthropic !== undefined, "anthropic found");
			return i.hold({ find, rows: [anthropic.row] }, ctx);
		});
		const first = held[0];
		assert.ok(first?.kind === "held", "a pick held gives an attempt");
		const signIns = await t.host.get(CredentialSignIns, { person: theOwner.person }, context);
		assert.deepEqual(
			await signIns.adopt({ attempt: first.attempt }, context),
			{
				flow: flowOf(kindOf("anthropic")),
				thing: null,
				credential: { type: "api_key", key: "sk-ant-env-1234" },
				source: { kind: "env", variable: "ANTHROPIC_API_KEY" },
			},
			"the owner's sign-in of Anthropic's flow, its credential the key found, its source the variable",
		);
	});

	it("makes a key from auth.json the owner's sign-in, a copy with no source", async () => {
		const held = await asCaller(theOwner, async (i, ctx) => {
			const { find, rows } = await i.find({}, ctx);
			const openai = rows.find((row) => row.providerType === "openai");
			assert.ok(openai !== undefined, "openai found");
			return i.hold({ find, rows: [openai.row] }, ctx);
		});
		const first = held[0];
		assert.ok(first?.kind === "held");
		const signIns = await t.host.get(CredentialSignIns, { person: theOwner.person }, context);
		assert.deepEqual(await signIns.adopt({ attempt: first.attempt }, context), {
			flow: flowOf(kindOf("openai")),
			thing: null,
			credential: { type: "api_key", key: "sk-openai-5678" },
		});
	});

	it("makes a key only in the server's own environment the owner's sign-in, a copy with no source: never followed", async () => {
		// Exported where the server started, which no login shell has.
		process.env.GEMINI_API_KEY = "gemini-server-4321";
		const held = await asCaller(theOwner, async (i, ctx) => {
			const { find, rows } = await i.find({}, ctx);
			const google = rows.find((row) => row.providerType === "google");
			assert.deepEqual(google?.sources, [{ kind: "server", variable: "GEMINI_API_KEY" }]);
			return i.hold({ find, rows: [google?.row ?? ""] }, ctx);
		});
		const first = held[0];
		assert.ok(first?.kind === "held");
		const signIns = await t.host.get(CredentialSignIns, { person: theOwner.person }, context);
		assert.deepEqual(await signIns.adopt({ attempt: first.attempt }, context), {
			flow: flowOf(kindOf("google")),
			thing: null,
			credential: { type: "api_key", key: "gemini-server-4321" },
		});
	});

	it("uses what find read once", async () => {
		const second = await asCaller(theOwner, async (i, ctx) => {
			const { find, rows } = await i.find({}, ctx);
			const pick = rows[0]?.row ?? "";
			await i.hold({ find, rows: [pick] }, ctx);
			return i.hold({ find, rows: [pick] }, ctx);
		});
		assert.deepEqual(
			second,
			[{ kind: "refused", row: "0", reason: "gone" }],
			"a second hold finds nothing, and says so",
		);
	});

	it("refuses a pick of an older find, another tab's, and leaves the latest find's for its own pick", async () => {
		const [stale, held] = await asCaller(theOwner, async (i, ctx) => {
			const older = await i.find({}, ctx);
			const latest = await i.find({}, ctx);
			const pick = older.rows.find((row) => row.providerType === "anthropic")?.row ?? "";
			return [
				await i.hold({ find: older.find, rows: [pick] }, ctx),
				await i.hold({ find: latest.find, rows: [pick] }, ctx),
			];
		});
		assert.deepEqual(
			stale.map(({ kind }) => kind),
			["refused"],
			"the older find's pick takes nothing",
		);
		assert.deepEqual(
			held.map(({ kind }) => kind),
			["held"],
			"the latest find's rows are still there",
		);
	});

	it("finds nothing kept after a restart: what find read lives in memory only", async () => {
		const { find, rows } = await asCaller(theOwner, (i, ctx) => i.find({}, ctx));
		t = await t.restart(context);
		const pick = rows[0]?.row ?? "";
		const after = await asCaller(theOwner, (i, ctx) => i.hold({ find, rows: [pick] }, ctx));
		assert.deepEqual(after, [{ kind: "refused", row: "0", reason: "gone" }], "a hold after a restart finds nothing");
	});
});

describe("a login made from a variable", POSIX, () => {
	before(() => start());
	after(close);

	it("follows it: a new value in the startup file replaces its key, the log naming the variable only", async () => {
		const logged: string[] = [];
		mock.method(console, "info", (line: string) => logged.push(line));
		const attempt = await asCaller(theOwner, async (i, ctx) => {
			const { find, rows } = await i.find({}, ctx);
			const anthropic = rows.find((row) => row.providerType === "anthropic");
			const held = await i.hold({ find, rows: [anthropic?.row ?? ""] }, ctx);
			assert.ok(held[0]?.kind === "held");
			return held[0].attempt;
		});
		// A login's key goes into the file vault, which the Pi seeds as it starts (later, under load, than this case
		// gets here): a secret put before it exists is refused.
		const vault = await t.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
		vault.release();
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: theOwner.person } as const;
			const workspace = await things.pi({}, ctx);
			await makeThing(things, kindOf("anthropic"), { workspace, name: "Anthropic", input: { attempt }, by }, ctx);
		}, context);
		// Followed from its commit on, by the providers plugin: no word from the page needed.
		await writeFile(join(home, ".profile"), "export ANTHROPIC_API_KEY=sk-ant-env-9999\n");
		await eventually(
			async () => logged,
			(lines) => lines.some((line) => line.endsWith("providers: ANTHROPIC_API_KEY changed")),
		);
		assert.equal(logged.join("\n").includes("sk-ant-env"), false, "no value logged");
	});
});

describe("who may", POSIX, () => {
	before(() => start(leaveOut));
	after(close);

	it("refuses a person who is not the owner", async () => {
		const ann = await person(t, { name: "Ann" }, context);
		await refused(asCaller(ann, (i, ctx) => i.find({}, ctx)));
	});

	it("refuses a session's agent", async () => {
		const agent: P4Principal = { kind: "worker", session: ids.session("s1") };
		await refused(asCaller(agent, (i, ctx) => i.find({}, ctx)));
	});
});
