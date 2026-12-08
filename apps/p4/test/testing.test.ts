// The helpers of a plugin's tests (`@earendil-works/p4/v1/testing`). `testPlugin`: a tested facet gets the base's facet
// as its real host has it, and a directory of its own: a new temporary one per test (two tests of one session share
// nothing), removed at its close. `testServer`: the plugins under test load beside the built-in ones (one that is
// missing or fails fails the start, a relative one is the working directory's); clients and tokens are signed in as
// the principal the test names (`client`, `token`), anything else is anonymous; `stop` keeps the data directory, runs
// once and closes the server also when a client's close failed; `restart` starts on it again and hands it over;
// `close` removes it; the roots of links it loads the tested plugins and the kept built-ins through are the process's
// when they link the checkout, one per plugin list and one per `leaveOut` (so the servers of a file share their
// builds, ERNDL-1586), removed when the process exits; one linking a copy is the server's own, made again by each
// server (a copy's edit reaches its discovery); one that failed to fill leaves nothing behind. `workerScripts`: a root's worker facets built as a Pi builds them, a failed build among them; a root
// discovery refuses rejects.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { after, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, plugin as namesOf, type P4Principal, str } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { ids, testPlugin, testServer, workerScripts } from "@earendil-works/p4/v1/testing";
import { NotesKind } from "../plugins/notes/contract.ts";
import { ThingKinds } from "../plugins/things/contract.server.ts";
import { exchange, serverSocket } from "../src/local-socket.ts";
import { Probe } from "./plugins/probe/contract.ts";
import { AGENTS_PROBE, ANN, letIn, PROBE, WITHOUT_SESSIONS } from "./support.ts";
import { collected, within } from "./until.ts";

/** What the plugin the test writes serves: its host's directory. */
const Dir = namesOf("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });

/** The plugin's facets: each serves `Dir` with its runtime's directory (the server's data directory, a worker's). */
const PLUGIN = {
	"package.json": JSON.stringify({ name: "dir", private: true, type: "module" }),
	"server.ts": [
		'import { constant, defineFacet, plugin, str } from "@earendil-works/p4/v1";',
		'import { ServerRuntime } from "@earendil-works/p4/v1/server";',
		'const Dir = plugin("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });',
		"export default defineFacet((host) =>",
		"	host.serve(Dir, (_params, self) => ({ dir: constant(self.registry(ServerRuntime).value.dataDir) })),",
		");",
	].join("\n"),
	"worker.ts": [
		'import { constant, defineFacet, plugin, str } from "@earendil-works/p4/v1";',
		'import { WorkerRuntime } from "@earendil-works/p4/v1/worker";',
		'const Dir = plugin("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });',
		"export default defineFacet((host) =>",
		"	host.serve(Dir, (_params, self) => ({ dir: constant(self.registry(WorkerRuntime).value.dir) })),",
		");",
	].join("\n"),
};

const root = await mkdtemp(join(tmpdir(), "p4-testing-"));
after(() => rm(root, { recursive: true, force: true }));
const plugin = join(root, "dir");
await mkdir(plugin);
for (const [name, text] of Object.entries(PLUGIN)) await writeFile(join(plugin, name), text);

/** Whether `path` exists. */
function exists(path: string): Promise<boolean> {
	return access(path).then(
		() => true,
		() => false,
	);
}

describe("testPlugin's directories", () => {
	for (const facet of [{ kind: "server" }, { kind: "worker", session: ids.session("s") }] as const) {
		it(`gives two tests of a ${facet.kind} facet two directories, each removed at its close`, async () => {
			const [one, other] = [await testPlugin(plugin, facet, context), await testPlugin(plugin, facet, context)];
			const dirs = [one, other].map(async (t) => (await t.host.get(Dir, {}, context)).dir.value);
			const [first, second] = await Promise.all(dirs);
			assert.notEqual(first, second);
			// Each test's own: a file one writes is not the other's.
			await writeFile(join(first, "marker"), "one");
			assert.equal(await exists(join(second, "marker")), false);
			await one.close(context);
			await other.close(context);
			assert.deepEqual([await exists(first), await exists(second)], [false, false]);
		});
	}

	it("serves the base's registries on the server, composed as the server does", async () => {
		const t = await testPlugin(plugin, { kind: "server" }, context);
		try {
			assert.equal((await t.host.registry(ServerCommands, context)).value.size, 0);
		} finally {
			await t.close(context);
		}
	});
});

describe("testServer", () => {
	it("loads the plugins under test beside the built-in ones; stop keeps the data directory, close removes it", async () => {
		const t = await testServer({ plugins: [plugin, PROBE, AGENTS_PROBE], leaveOut: WITHOUT_SESSIONS }, context);
		const dataDir = await t.host.root(
			async (ctx) => (await ctx.get(Dir, {})).dir.value,
			within("the plugin", context),
		);
		assert.equal(dataDir, t.dataDir);
		// A session worker's object, through a client signed in as the person the probe lets in.
		await letIn(t.host, ids.session("s1"), ANN, context);
		assert.equal(
			(await (await t.client(ANN, context)).get(Probe, { session: ids.session("s1") }, context)).state.value.kind,
			"live",
		);
		await t.stop(context);
		assert.ok(await exists(join(dataDir, "server", "store.sqlite")));
		const again = await t.restart(context);
		assert.equal(again.dataDir, dataDir);
		await again.close(context);
		assert.equal(await exists(dataDir), false);
	});

	it("leaves out the built-in plugins named, and refuses a name that is no built-in plugin", async () => {
		const kinds = async (options: { readonly leaveOut?: readonly string[] }) => {
			const t = await testServer(options, context);
			try {
				return [...(await t.host.registry(ThingKinds, context)).value.keys()];
			} finally {
				await t.close(context);
			}
		};
		assert.ok((await kinds({})).includes(NotesKind.name));
		assert.ok(!(await kinds({ leaveOut: ["notes"] })).includes(NotesKind.name));
		await assert.rejects(testServer({ leaveOut: ["chrom"] }, context), /leaveOut names no built-in plugin: chrom/);
	});

	// Astra, ERNDL-1271 round 1, should 9: links relative to the temporary root, and any directory taken for a plugin.
	it("leaves out of a root of its own (a relative path) as of the built-in one, and refuses a directory that is no plugin", async () => {
		const relativeRoot = await testServer({ builtIn: "plugins", leaveOut: ["chrome"] }, context);
		try {
			const kinds = await relativeRoot.host.registry(ThingKinds, within("the things registry", context));
			assert.ok(kinds.value.has(NotesKind.name));
		} finally {
			await relativeRoot.close(context);
		}
		const copy = await mkdtemp(join(tmpdir(), "p4-built-in-copy-"));
		try {
			await cp("plugins", copy, { recursive: true, filter: (path) => !path.endsWith(`${sep}test`) });
			await mkdir(join(copy, "build-notes"));
			await assert.rejects(
				testServer({ builtIn: copy, leaveOut: ["build-notes"] }, context),
				/leaveOut names no built-in plugin: build-notes/,
			);
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("shares a root of links between servers with the same plugins and leaveOut, and removes every one at the process's exit", async () => {
		const temp = await mkdtemp(join(tmpdir(), "p4-link-roots-"));
		try {
			const { NODE_TEST_CONTEXT: _, ...env } = process.env;
			const output = await new Promise<string>((resolve, reject) =>
				execFile(
					process.execPath,
					["--conditions=source", "--disable-warning=ExperimentalWarning", "test/link-roots.ts"],
					// Three servers start and close in a few seconds; the bound ends a child that hangs, the case reporting it.
					{ env: { ...env, TMPDIR: temp }, timeout: 90_000, killSignal: "SIGKILL" },
					(error, stdout, stderr) =>
						error === null ? resolve(stdout) : reject(new Error(`${error.message}\n${stderr}`)),
				),
			);
			assert.deepEqual(JSON.parse(output.trim().split("\n").at(-1)!), { tested: 1, kept: 2 });
			const left = (await readdir(temp)).filter((name) => /^p4-(tested|built-in)-/.test(name));
			assert.deepEqual(left, [], "the roots of links are gone with the process");
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	});

	it("discovers a builtIn copy again for each server: a plugin left out and removed since is refused", async () => {
		const copy = await mkdtemp(join(tmpdir(), "p4-builtin-copy-"));
		try {
			await cp("plugins", copy, { recursive: true, filter: (path) => !path.endsWith(`${sep}test`) });
			const options = { builtIn: copy, leaveOut: ["chrome"] };
			await (await testServer(options, context)).close(context);
			await rm(join(copy, "chrome"), { recursive: true });
			await assert.rejects(testServer(options, context), /leaveOut names no built-in plugin: chrome/);
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("leaves no root of links behind a rejected leaveOut", async () => {
		const roots = async () => (await readdir(tmpdir())).filter((name) => name.startsWith("p4-built-in-"));
		const before = new Set(await roots());
		for (let attempt = 0; attempt < 3; attempt++) {
			await assert.rejects(testServer({ leaveOut: ["not-a-plugin"] }, context), /no built-in plugin/);
		}
		assert.deepEqual(
			(await roots()).filter((name) => !before.has(name)),
			[],
		);
	});

	it("signs a request in as the principal its token names; a request without one is anonymous", async () => {
		const t = await testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: WITHOUT_SESSIONS }, context);
		try {
			const asked = (headers: Record<string, string>) =>
				fetch(`http://127.0.0.1:${t.port}/_probe/principal`, { headers, signal: context.abortSignal });
			const signedIn = await asked({ authorization: `Bearer ${t.token(ANN)}` });
			// A person's token carries a sign-in of its own, as the sign-in plugin's do.
			const { signIn, ...person } = (await signedIn.json()) as P4Principal & { signIn?: string };
			assert.deepEqual(person, ANN);
			assert.equal(typeof signIn, "string");
			assert.equal((await asked({})).status, 401);
			assert.equal((await asked({ authorization: "Bearer not-a-token" })).status, 401);
		} finally {
			await t.close(context);
		}
	});

	// Astra (should), ERNDL-1295 review round 1: the tokens' principals stayed for the handle's life, not the server's.
	it("lets go of the principals it signed in once the server stopped, and signs nobody in after", async () => {
		const t = await testServer({}, context);
		try {
			const issued = (): WeakRef<object> => {
				const principal: P4Principal = { kind: "person", person: ids.person("ephemeral"), name: "Ephemeral" };
				t.token(principal);
				return new WeakRef(principal);
			};
			const ref = issued();
			await t.stop(context);
			assert.ok(await collected([ref]), "the stopped server still keeps the principal it signed in");
			assert.throws(() => t.token(ANN), /the server stopped/);
		} finally {
			await t.close(context);
		}
	});

	it("fails the start when a plugin under test fails to load", async () => {
		const broken = join(root, "broken");
		await mkdir(broken);
		await writeFile(join(broken, "package.json"), JSON.stringify({ name: "broken", private: true, type: "module" }));
		await writeFile(join(broken, "server.ts"), 'throw new Error("broken: on purpose");\n');
		await assert.rejects(testServer({ plugins: [broken] }, context), /broken/);
	});

	// Astra S4, review round 4: a missing plugin left the required root empty and the start passed; a relative path was
	// read from the root's temporary directory.
	it("loads a plugin under test given relative to the working directory, and fails the start for a missing one", async () => {
		const t = await testServer({ plugins: [relative(process.cwd(), plugin)] }, context);
		try {
			const dir = await t.host.root(
				async (ctx) => (await ctx.get(Dir, {})).dir.value,
				within("the plugin", context),
			);
			assert.equal(dir, t.dataDir);
		} finally {
			await t.close(context);
		}
		await assert.rejects(
			testServer({ plugins: [join(root, "no-such-plugin")] }, context),
			/no plugin directory at .*no-such-plugin/,
		);
	});

	// Astra S5, review round 4: the first handle's close after a restart removed the data directory under the new server.
	it("hands the data directory over at a restart: the first handle's close leaves it to the new server", async () => {
		const t = await testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: WITHOUT_SESSIONS }, context);
		await letIn(t.host, ids.session("s1"), ANN, context);
		const next = await t.restart(context);
		try {
			await t.close(context);
			assert.ok(await exists(join(next.dataDir, "server", "store.sqlite")));
			assert.equal(
				(await (await next.client(ANN, context)).get(Probe, { session: ids.session("s1") }, context)).state.value
					.kind,
				"live",
			);
		} finally {
			await next.close(context);
		}
		assert.equal(await exists(next.dataDir), false);
	});

	// Astra S5, review round 4: a second stop closed the server while the first still closed the clients, and a client
	// whose close failed kept the server open.
	it("stops once, a second stop waiting for the first; a client's failed close still closes the server", async () => {
		const t = await testServer({}, context);
		try {
			const client = await t.client(ANN, context);
			const entered = Promise.withResolvers<void>();
			const gate = Promise.withResolvers<void>();
			const close = client.close.bind(client);
			client.close = async (ctx) => {
				entered.resolve();
				await gate.promise;
				await close(ctx);
				throw new Error("the client's close failed");
			};
			const first = t.stop(context);
			await entered.promise;
			const second = t.stop(context);
			try {
				const status = await exchange(serverSocket(t.dataDir), { kind: "status" });
				assert.equal(status.kind, "answered", "the server runs while the first stop closes its clients");
			} finally {
				gate.resolve();
			}
			for (const stopped of [first, second]) await assert.rejects(stopped, /a client's close failed/);
			assert.deepEqual(await exchange(serverSocket(t.dataDir), { kind: "status" }), { kind: "none" });
		} finally {
			await t.close(context).catch(() => {});
		}
	});
});

describe("workerScripts", () => {
	it("builds a root's worker facets as a Pi does: each plugin's script, a failed build as it fails", async () => {
		const root = await mkdtemp(join(tmpdir(), "p4-worker-scripts-"));
		after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "dir"));
		for (const [name, text] of Object.entries(PLUGIN)) await writeFile(join(root, "dir", name), text);
		await writeFile(join(root, "broken.worker.ts"), 'import "./missing.ts";\n');
		const scripts = await workerScripts(root, context);
		assert.deepEqual(
			scripts.map(({ plugin, built }) => [plugin.name, built.kind]),
			[
				["broken", "failed"],
				["dir", "script"],
			],
		);
	});

	it("rejects a root discovery refuses, naming the problem", async () => {
		const root = join(tmpdir(), "p4-worker-scripts-none");
		await assert.rejects(workerScripts(root, context), (error: Error) => error.message.includes(root));
	});
});
