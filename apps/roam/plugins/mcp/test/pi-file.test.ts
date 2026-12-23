// This Pi's and its administrator's mcp.json kept as MCP server things (`pi-file.ts`), on a test server reading real
// files (its data directory is the Pi's config folder; a device policy folder of the test's own): an HTTP entry is a
// kept server in Pi, its document written at the make; a changed address keeps the id and signs out, the same address
// keeps the sign-in (across an unrelated edit, a rename and a layer change); removed it goes, added again it comes
// back under the same id; an admin entry wins over the Pi's of the same name and, removed, hands the id to the Pi's;
// the wire can't change a kept server's address (`keptField`); a folder relative on This device and a name longer than
// a key are refused; under `make: "listed"` the administrator's entries are declared and kept; a policy refusal names
// its source; a stdio folder is placed once, the make committing what the keeper placed; a file that can't be read
// holds its servers; a policy change cancels a placement under way; an entry device policy refused is made once the
// policy for MCP servers relaxes, with no edit of the file; under device policy an edit of another entry leaves a
// server's connection and sign-in as they are (nothing marked, no new connect); what `pi-roam config` shows of a
// refused entry quotes none of its values. An entry's `oauth` makes its server with the person's own client: signed in
// to without a secret or with the one a person entered for it (an unrelated edit keeps both, another client ID drops
// both); a secret in the file is refused, saying where to enter it, its value nowhere.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	configReportLines,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type JsonValue,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	KeptDeclarations,
	NodeExecutionEnv,
	ServerRuntime,
	ThingBlocks,
	Things,
	thingIdFor,
} from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { McpConnection } from "../connection.ts";
import { type McpServerId, McpServerKind } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { McpStore } from "../store.ts";
import { httpMcp } from "./http-server.ts";
import { type OAuthMcp, oauthMcp } from "./oauth-server.ts";
import { returning } from "./sign-in-world.ts";

let server: TestServer;
let admin: string;
let pi: WorkspaceId;

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-admin-")));
	server = await testServer({ admin: { folder: admin } }, context);
	pi = await (await server.host.get(Things, {}, context)).pi({}, context);
});

afterEach(async () => {
	try {
		await server.close(context);
	} finally {
		await rm(admin, { recursive: true, force: true });
	}
});

/** Writes this Pi's mcp.json (`servers` as its `mcpServers`), or the administrator's with `where`. */
async function write(servers: Readonly<Record<string, JsonValue>>, where: "pi" | "admin" = "pi"): Promise<void> {
	const folder = where === "pi" ? server.dataDir : admin;
	await mkdir(folder, { recursive: true });
	await writeFile(join(folder, "mcp.json"), JSON.stringify({ mcpServers: servers }));
}

/** Removes the administrator's mcp.json. */
const dropAdmin = () => rm(join(admin, "mcp.json"), { force: true });

/** `pi-roam config check`: waits until the keeper reported the newest state; mcp.json's report. */
async function checked() {
	const { config } = (await server.host.registry(ServerRuntime, context)).value;
	const check = await config.check(within("the keeper's report", context));
	assert.equal(check.files.find(({ name }) => name === "mcp.json")?.pending.length, 0, "the keeper reported");
	return check.files.find(({ name }) => name === "mcp.json")!;
}

/** Writes the administrator's pi.json with `kinds` (device policy), installed once the check says so. */
async function writePolicy(kinds: Readonly<Record<string, JsonValue>>): Promise<void> {
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
	const { config } = (await server.host.registry(ServerRuntime, context)).value;
	const check = await config.check(within("the policy installed", context));
	assert.deepEqual(check.files.find(({ name }) => name === "pi.json")?.problems, [], "pi.json read whole");
}

/** Server `name`'s status in mcp.json's report as it stands now (no new check: a pass with no edit reports again). */
async function statusNow(name: string): Promise<string | undefined> {
	const { config } = (await server.host.registry(ServerRuntime, context)).value;
	const report = (await config.reports(context)).find((file) => file.name === "mcp.json");
	return report?.entries.find(({ at }) => at === `/mcpServers/${name}`)?.status;
}

/** The record of server `name`. */
const recordOf = (report: Awaited<ReturnType<typeof checked>>, name: string) =>
	report.entries.find(({ at }) => at === `/mcpServers/${name}`);

/** The kept server of `name`'s id. */
const idOf = (name: string) => thingIdFor(pi, McpServerKind, name);

/** Who keeps `thing` from where (`null`: gone, or not kept). */
const keptOf = async (thing: ThingId) => (await server.host.get(Things, {}, context)).keptOf({ thing }, context);

/** The server's stored document. */
const stored = async (thing: ThingId) =>
	(await server.host.get(McpStore, {}, context)).servers.get(thing as never, context);

describe("this Pi's mcp.json", () => {
	it("keeps an HTTP entry as a server in Pi, its document written at the make", async () => {
		await write({ linear: { url: "https://mcp.linear.example/mcp" } });
		const report = await checked();
		assert.equal(recordOf(report, "linear")?.status, "applied");
		const thing = idOf("linear");
		assert.deepEqual(await keptOf(thing), { keeper: mcpPlugin.name, layer: "pi", file: "mcp.json" });
		assert.deepEqual((await stored(thing))?.transport, { kind: "http", url: "https://mcp.linear.example/mcp" });
	});

	it("keeps the id: another address signs out, the same address keeps its sign-in", async () => {
		await write({ linear: { url: "https://a.example/mcp" } });
		await checked();
		const thing = idOf("linear");
		const store = await server.host.get(McpStore, {}, context);
		await store.setToken(
			{ server: thing as never, token: "t1", url: "https://a.example/mcp", clientId: "" },
			context,
		);
		// An unrelated edit (another server added): the sign-in stays.
		await write({ linear: { url: "https://a.example/mcp" }, other: { url: "https://o.example/mcp" } });
		await checked();
		assert.equal((await stored(thing))?.token, "t1", "the same address keeps the sign-in");
		await write({ linear: { url: "https://b.example/mcp" }, other: { url: "https://o.example/mcp" } });
		await checked();
		const moved = await stored(thing);
		assert.deepEqual([moved?.transport, moved?.token], [{ kind: "http", url: "https://b.example/mcp" }, ""]);
		assert.notEqual(await keptOf(thing), null, "the same id");
	});

	it("keeps the sign-in at the same address across a rename and a layer change; the name stays as renamed", async () => {
		const url = "https://same.example/mcp";
		await write({ same: { url } });
		await checked();
		const thing = idOf("same");
		const store = await server.host.get(McpStore, {}, context);
		assert.equal(await store.setToken({ server: thing as never, token: "t1", url, clientId: "" }, context), true);
		const things = await server.host.get(Things, {}, context);
		await things.rename({ thing, name: "Same, renamed" }, context);
		await write({ same: { url } }, "admin");
		await checked();
		assert.equal((await keptOf(thing))?.layer, "admin");
		assert.equal((await stored(thing))?.token, "t1", "the same address keeps the sign-in");
		assert.equal(await things.nameOf({ thing }, context), "Same, renamed", "the name stays as people renamed it");
	});

	it("refuses a cwd that is relative on This device, keeping the previous address and sign-in", async () => {
		// A Windows full path is relative on this test's system (and a POSIX one on Windows).
		const relative = process.platform === "win32" ? "/../tmp" : "C:/../tmp";
		const url = "https://a.example/mcp";
		await write({ tool: { url } });
		await checked();
		const thing = idOf("tool");
		const store = await server.host.get(McpStore, {}, context);
		assert.equal(await store.setToken({ server: thing as never, token: "t1", url, clientId: "" }, context), true);
		await write({ tool: { command: "tool", cwd: relative } });
		const report = await checked();
		const after = await stored(thing);
		assert.deepEqual(
			[recordOf(report, "tool")?.status, after?.transport, after?.token],
			["not-applied", { kind: "http", url }, "t1"],
			"refused, its address and sign-in kept",
		);
		assert.match(recordOf(report, "tool")!.text, /cwd must be a full path on This device/);
	});

	it("refuses a name longer than a thing's key, other entries kept", async () => {
		const name = "x".repeat(201);
		await write({ [name]: { command: "tool" }, short: { url: "https://s.example/mcp" } });
		const report = await checked();
		const record = recordOf(report, name);
		assert.equal(record?.status, "not-applied");
		assert.match(record!.text, /at most 200 characters/);
		assert.equal(recordOf(report, "short")?.status, "applied");
	});

	it("makes an entry the policy refused once the policy for MCP servers relaxes, with no edit of the file", async () => {
		await writePolicy({ [McpServerKind.name]: { deny: [{ url: "https://web.example/mcp" }] } });
		await write({ web: { url: "https://web.example/mcp" } });
		assert.equal(recordOf(await checked(), "web")?.status, "not-applied", "refused by the policy");
		await writePolicy({});
		// Named for what a missing pass leaves: `{"relaxed":"not-applied"}` among the case's waits.
		await eventually(
			async () => ({ relaxed: await statusNow("web") }),
			({ relaxed }) => relaxed === "applied",
		);
		assert.notEqual(await keptOf(idOf("web")), null, "made with no edit of mcp.json");
	});

	it("under device policy, leaves a server's connection and another's sign-in as they are when an entry changes", async () => {
		const [a, b, c] = [await httpMcp(), await httpMcp(), await httpMcp()];
		try {
			await writePolicy({ [McpServerKind.name]: { allow: [a.url, b.url, c.url].map((url) => ({ url })) } });
			const entries = { two: { url: b.url }, three: { url: c.url } };
			await write({ one: { url: a.url }, ...entries });
			assert.equal(recordOf(await checked(), "three")?.status, "applied");
			const [two, three] = [idOf("two") as McpServerId, idOf("three") as McpServerId];
			const store = await server.host.get(McpStore, {}, context);
			// Three signed in (a token of the store's own: no connection of it opened here).
			assert.equal(await store.setToken({ server: three, token: "t3", url: c.url, clientId: "" }, context), true);
			const connection = await server.host.get(McpConnection, { server: two }, context);
			await until(connection.tools, (tools) => tools.length > 0, within("two connected", context));
			const connects = b.connects();
			const things = await server.host.get(Things, {}, context);
			const rows = async () => [
				await things.judgedRow({ thing: two }, context),
				await things.judgedRow({ thing: three }, context),
			];
			const before = await rows();
			// Three's judgement, followed across the edit: a mark, however short, revokes its holders.
			const blocks = await server.host.get(ThingBlocks, { thing: three, kind: McpServerKind.name }, context);
			const watch = await blocks.judged.watch(context);
			const judged: string[] = [];
			watch.start(async (call) => {
				if (call.kind === "value") judged.push(call.value.block?.reason ?? "allowed");
			});
			// One's address changes: its server is marked, written and settled; two and three are left alone.
			await write({ one: { url: c.url }, ...entries });
			assert.equal(recordOf(await checked(), "one")?.status, "applied");
			assert.deepEqual((await stored(idOf("one")))?.transport, { kind: "http", url: c.url }, "one moved");
			assert.deepEqual(await rows(), before, "two's and three's rows as they were");
			await watch.stop();
			blocks.release();
			assert.deepEqual(judged, [], "three's judgement never changed: never marked");
			assert.equal((await stored(three))?.token, "t3", "three's sign-in kept");
			assert.equal(connection.status.value.kind, "connected", "two still connected");
			assert.equal(b.connects(), connects, "no new connect of two");
			connection.release();
		} finally {
			await Promise.all([a.close(), b.close(), c.close()]);
		}
	});

	it("holds a server while its file can't be read: a malformed file keeps its last good state, a dangling link holds", async () => {
		const web = { url: "https://web.example/mcp" };
		await write({ web });
		assert.equal(recordOf(await checked(), "web")?.status, "applied");
		const file = join(server.dataDir, "mcp.json");
		// A typo in the root: the last good state stands.
		await writeFile(file, JSON.stringify({ mcpServer: { web } }));
		const typo = await checked();
		assert.equal(typo.problems[0]?.applied, "last-good");
		await unlink(file);
		await symlink(join(server.home, "dangling"), file);
		assert.equal(recordOf(await checked(), "web")?.status, "held", "held while the file can't be read");
		await unlink(file);
		assert.deepEqual((await stored(idOf("web")))?.transport, { kind: "http", ...web }, "kept as it was");
	});

	it("a policy change cancels a placement under way; refused, the old address stays; relaxed, the change applies", async (t) => {
		const web = { url: "https://web.example/mcp" };
		await write({ web });
		await checked();
		const canonical = NodeExecutionEnv.prototype.canonicalPath;
		const waiting = Promise.withResolvers<AbortSignal>();
		let first = true;
		// The first placement of the new folder waits until its pass is cancelled.
		t.mock.method(
			NodeExecutionEnv.prototype,
			"canonicalPath",
			async function (this: NodeExecutionEnv, ...args: Parameters<typeof canonical>) {
				if (first && args[0] === server.home) {
					first = false;
					const signal = args[1].abortSignal!;
					waiting.resolve(signal);
					await new Promise<void>((_resolve, reject) => {
						signal.throwIfAborted();
						signal.addEventListener("abort", () => reject(signal.reason), { once: true });
					});
				}
				return canonical.call(this, ...args);
			},
		);
		await write({ web: { command: process.execPath, cwd: server.home } });
		const changing = checked();
		const signal = await waiting.promise;
		await writePolicy({ [McpServerKind.name]: { make: "none" } });
		assert.equal(recordOf(await changing, "web")?.status, "not-applied");
		assert.equal(signal.aborted, true, "the placement's wait ended with its pass");
		assert.deepEqual((await stored(idOf("web")))?.transport, { kind: "http", ...web }, "the old address stays");
		await writePolicy({});
		await eventually(
			async () => ({ relaxedTo: (await stored(idOf("web")))?.transport?.kind }),
			({ relaxedTo }) => relaxedTo === "stdio",
		);
		assert.deepEqual((await stored(idOf("web")))?.transport, {
			kind: "stdio",
			command: process.execPath,
			args: [],
			folder: server.home,
		});
	});

	it('under `make: "listed"` keeps the administrator\'s entries it declares, a changed address too; removed, undeclared', async () => {
		await writePolicy({ [McpServerKind.name]: { make: "listed" } });
		await write({ web: { url: "https://web.example/mcp" } }, "admin");
		assert.equal(recordOf(await checked(), "web")?.status, "applied", "applied under make: listed");
		const declared = async () =>
			(await server.host.registry(KeptDeclarations, context)).value.filter(
				({ kind }) => kind === McpServerKind.name,
			);
		assert.deepEqual(
			(await declared()).map(({ key, layer }) => [key, layer]),
			[["web", "admin"]],
		);
		await write({ web: { url: "https://new.example/mcp" } }, "admin");
		assert.equal(recordOf(await checked(), "web")?.status, "applied", "a changed address applied under make: listed");
		assert.deepEqual((await stored(idOf("web")))?.transport, { kind: "http", url: "https://new.example/mcp" });
		await write({}, "admin");
		await checked();
		assert.deepEqual(await declared(), [], "undeclared once removed");
		assert.equal(await keptOf(idOf("web")), null);
	});

	it("names device policy's source in a refusal, quoting no value", async () => {
		await writePolicy({ [McpServerKind.name]: { make: "none" } });
		await write({ web: { url: "https://web.example/mcp?m4rk" } });
		const record = recordOf(await checked(), "web");
		assert.equal(record?.status, "not-applied");
		assert.match(record!.text, /by device policy in the administrator's file/, "the policy's source named");
		assert.doesNotMatch(record!.text, /m4rk/);
	});

	it("makes a stdio server with the folder its keeper placed, placed once", async (t) => {
		const one = join(server.home, "one");
		const two = join(server.home, "two");
		const link = join(server.home, "alias");
		await mkdir(one);
		await mkdir(two);
		await symlink(one, link);
		let placements = 0;
		const real = NodeExecutionEnv.prototype.canonicalPath;
		// The link moves right after its first placement: a second placement would find `two`.
		t.mock.method(
			NodeExecutionEnv.prototype,
			"canonicalPath",
			async function (this: NodeExecutionEnv, ...args: Parameters<typeof real>) {
				const placed = await real.call(this, ...args);
				if (args[0] === link && ++placements === 1) {
					await unlink(link);
					await symlink(two, link);
				}
				return placed;
			},
		);
		await write({ tool: { command: process.execPath, cwd: link } });
		assert.equal(recordOf(await checked(), "tool")?.status, "applied");
		const transport = (await stored(idOf("tool")))?.transport;
		assert.deepEqual(
			{ placements, folder: transport?.kind === "stdio" ? transport.folder : undefined },
			{ placements: 1, folder: one },
			"placed once, the folder prepared",
		);
	});

	it("removes a server whose entry left the file; added again, it comes back under the same id", async () => {
		await write({ linear: { url: "https://a.example/mcp" } });
		await checked();
		const thing = idOf("linear");
		await write({});
		await checked();
		assert.equal(await keptOf(thing), null);
		await write({ linear: { url: "https://a.example/mcp" } });
		await checked();
		assert.notEqual(await keptOf(thing), null);
	});

	it("an admin entry wins over the Pi's of the same name; removed, the Pi's takes over the same id", async () => {
		await write({ linear: { url: "https://pi.example/mcp" } });
		await write({ linear: { url: "https://admin.example/mcp" } }, "admin");
		const report = await checked();
		assert.equal(recordOf(report, "linear")?.layer, "admin");
		const thing = idOf("linear");
		assert.equal((await keptOf(thing))?.layer, "admin");
		assert.deepEqual((await stored(thing))?.transport, { kind: "http", url: "https://admin.example/mcp" });
		await dropAdmin();
		await checked();
		assert.equal((await keptOf(thing))?.layer, "pi");
		assert.deepEqual((await stored(thing))?.transport, { kind: "http", url: "https://pi.example/mcp" });
	});

	it("keeps a stdio entry with a full folder, placed on This device", async () => {
		await write({ tool: { command: process.execPath, args: ["--version"], cwd: server.home } });
		const report = await checked();
		assert.equal(recordOf(report, "tool")?.status, "applied");
		const transport = (await stored(idOf("tool")))?.transport;
		assert.equal(transport?.kind, "stdio");
		assert.equal(transport?.kind === "stdio" ? transport.folder : undefined, server.home);
	});

	it("refuses a stdio entry with a relative folder, and quotes no value of a refused entry", async () => {
		await write({
			relative: { command: "/usr/bin/true", cwd: "work/m4rk1" },
			headers: { url: "https://h.example/mcp?key=m4rk2", headers: { Authorization: "Bearer m4rk3" } },
			flag: { url: "https://f.example/mcp", enabled: "m4rk4" },
		});
		const report = await checked();
		for (const name of ["relative", "headers", "flag"]) assert.equal(recordOf(report, name)?.status, "not-applied");
		assert.equal(await keptOf(idOf("relative")), null);
		const { config } = (await server.host.registry(ServerRuntime, context)).value;
		assert.doesNotMatch(
			JSON.stringify(await config.reports(context)),
			/m4rk/,
			"no value in what pi-roam config shows",
		);
	});

	it("shows no value through `pi-roam config`'s text and --json: each name present, the keeper's records value-free", async () => {
		const folder = join(server.home, "m4rk-folder");
		await mkdir(folder, { recursive: true });
		await write({
			web: { url: "https://mcp.example/mcp?key=m4rk-query" },
			tool: { command: process.execPath, args: ["--m4rk-arg"], cwd: folder },
			headers: { url: "https://h.example/mcp", headers: { Authorization: "Bearer m4rk-header" } },
			env: { command: "a", env: { TOKEN: "m4rk-env" } },
			flag: { url: "https://f.example/mcp", enabled: "m4rk-enabled" },
		});
		const report = await checked();
		assert.equal(recordOf(report, "web")?.status, "applied");
		assert.equal(recordOf(report, "tool")?.status, "applied");
		for (const name of ["headers", "env", "flag"]) assert.equal(recordOf(report, name)?.status, "not-applied");
		const pi = report.layers.find(({ layer }) => layer === "pi");
		assert.deepEqual(
			pi?.leaves.map(({ at, present }) => [at, present]),
			["web", "tool", "headers", "env", "flag"].map((name) => [`/mcpServers/${name}`, true]),
			"each name present, nothing below it",
		);
		const { config } = (await server.host.registry(ServerRuntime, context)).value;
		const check = await config.check(within("the check", context));
		// What `pi-roam config` prints: its text, and its --json (`{ v: 1, files, checked, pending }`).
		const text = configReportLines(check.files).join("\n");
		const json = JSON.stringify({ v: 1, files: check.files, checked: check.checked, pending: [] });
		for (const shown of [text, json]) assert.doesNotMatch(shown, /m4rk/);
		assert.match(text, /mcp\.json/);
	});

	it("refuses a change of a kept server's address over the wire (`keptField`)", async () => {
		await write({ linear: { url: "https://a.example/mcp" } });
		await checked();
		const thing = idOf("linear");
		const things = await server.host.get(Things, {}, context);
		const owner = await things.owner({}, context);
		const principal: PiRoamPrincipal = { kind: "person", person: owner, name: "Owner" };
		const key = await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(McpServerKind.contract, { workspace: pi, thing: thing as never });
				try {
					await withTicks(ref, "edit")!.setTransport(
						{ transport: { kind: "http", url: "https://x.example" } },
						ctx,
					);
					return "accepted";
				} catch (error) {
					if (!isChordError(error)) throw error;
					return (error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key;
				}
			},
			context,
			{ principal },
		);
		assert.equal(key, "keptField");
		assert.deepEqual((await stored(thing))?.transport, { kind: "http", url: "https://a.example/mcp" });
	});
});

describe("an entry with the person's own client", () => {
	/** The return address of an app that takes any port. */
	const redirect = "http://127.0.0.1/callback";

	/** Runs `fn` with the machine's owner's Edit of the kept server `name`. */
	async function asOwner<T>(
		name: string,
		fn: (edit: NonNullable<Awaited<ReturnType<typeof editOf>>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T> {
		return server.host.root(async (ctx) => fn((await editOf(name, ctx))!, ctx), context, {
			principal: await owner(server, context),
		});
	}

	/** The Edit of the kept server `name`, as `ctx`'s caller. */
	const editOf = async (name: string, ctx: Ctx<PiRoamPrincipal>) =>
		// The keeper made a thing of the MCP server kind.
		withTicks(await ctx.get(McpServerKind.contract, { workspace: pi, thing: idOf(name) as McpServerId }), "edit");

	/** Signs the owner in at the kept server `name`, the browser returning to Pi's machine; answers once connected. */
	const signIn = (name: string) =>
		asOwner(name, async (edit, ctx) => {
			await until(edit.status, ({ kind }) => kind === "signIn", within("the sign-in asked", ctx));
			const { person } = await owner(server, context);
			const sign = await ctx.get(CredentialSignIns, { person });
			const attempt = await edit.startSignIn({ method: "oauth" }, ctx);
			const asking = await until(
				sign.attempt,
				(each) =>
					each?.attempt === attempt &&
					(each.status === "ended" || (each.status === "working" && each.prompt !== null)),
				within("the address to open", ctx),
			);
			assert.ok(asking?.status === "working", JSON.stringify(asking));
			const opened = asking.notices.find((notice) => notice.type === "auth_url");
			assert.ok(opened?.type === "auth_url");
			await returning(opened.url);
			await until(sign.attempt, (each) => each?.status === "done", within("signed in", ctx));
			await edit.signIn({ attempt }, ctx);
			await until(edit.status, ({ kind }) => kind === "connected", within("connected", ctx));
		});

	/** Runs `fn` against a fake server only app `app-1` (with `secret`) signs in to. */
	async function withApp(secret: string | undefined, fn: (fake: OAuthMcp) => Promise<void>): Promise<void> {
		const fake = await oauthMcp({
			app: { clientId: "app-1", redirect, ...(secret === undefined ? {} : { secret }) },
		});
		try {
			await fn(fake);
		} finally {
			await fake.close();
		}
	}

	it("makes the server with it, signed in to without a secret", () =>
		withApp(undefined, async (fake) => {
			await write({ slack: { url: fake.url, oauth: { clientId: "app-1" } } });
			assert.equal(recordOf(await checked(), "slack")?.status, "applied");
			assert.deepEqual((await stored(idOf("slack")))?.transport, {
				kind: "http",
				url: fake.url,
				oauth: { clientId: "app-1" },
			});
			await signIn("slack");
			assert.deepEqual(fake.tokenRequests(), [{ grant: "authorization_code", client: "app-1", secret: "" }]);
		}));

	it("takes its secret from a person in Settings; an unrelated edit keeps it and the sign-in, another client ID neither", () =>
		withApp("m4rk-secret", async (fake) => {
			const slack = { url: fake.url, oauth: { clientId: "app-1" } };
			await write({ slack });
			await checked();
			await asOwner("slack", (edit, ctx) =>
				edit.setClientSecret({ url: fake.url, clientId: "app-1", secret: "m4rk-secret" }, ctx),
			);
			await signIn("slack");
			assert.equal(fake.tokenRequests()[0]?.secret, "m4rk-secret");
			const kept = await stored(idOf("slack"));
			await write({ slack, other: { url: "https://o.example/mcp" } });
			await checked();
			const after = await stored(idOf("slack"));
			assert.deepEqual([after?.token, after?.clientSecretToken], [kept?.token, kept?.clientSecretToken]);
			assert.notEqual(after?.clientSecretToken, "");
			await write({ slack: { ...slack, oauth: { clientId: "app-2" } } });
			const report = await checked();
			assert.equal(recordOf(report, "slack")?.status, "applied");
			const moved = await stored(idOf("slack"));
			assert.deepEqual([moved?.token, moved?.clientSecretToken], ["", ""], "both were the old client's");
			assert.doesNotMatch(JSON.stringify(report), /m4rk/);
		}));

	it("refuses a secret in the file, saying where to enter it, its value nowhere", async () => {
		await write({
			slack: { url: "https://s.example/mcp", oauth: { clientId: "app-1", clientSecret: "m4rk-secret" } },
		});
		const report = await checked();
		const record = recordOf(report, "slack");
		assert.equal(record?.status, "not-applied");
		assert.match(record!.text, /enter it in the server's Settings/);
		assert.equal(await keptOf(idOf("slack")), null, "no server made");
		assert.doesNotMatch(JSON.stringify(report), /m4rk/);
		assert.doesNotMatch(configReportLines([report]).join("\n"), /m4rk/);
	});
});
