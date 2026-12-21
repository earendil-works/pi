// The helpers of a plugin's tests (`@earendil-works/pi-roam/v1/testing`). `testPlugin`: a tested facet gets the base's facet
// as its real host has it, and a directory of its own: a new temporary one per test (two tests of one session share
// nothing), removed at its close. `testServer`: the plugins under test load beside the built-in ones (one that is
// missing or fails fails the start, a relative one is the working directory's); without the chrome it serves the page's
// language with no pick, unless a copy of the chrome is shipped (judged by its manifest, whatever the folder's name or
// a link's: a copy of another plugin reached as `chrome` gets the stand-in, a chrome copy reached through a link none);
// clients and tokens are signed in as the principal the test names (`client`, `token`), anything else is anonymous;
// `stop` keeps the data directory, runs once and closes the server also when a client's close failed; `restart` starts
// on it again and hands it over; `close` removes it; it loads kept built-ins in place and the tested plugins through a
// root of links of its own, removed at its stop, and a start that failed leaves none (a child process with a `TMPDIR`
// of its own: other test files make such roots too); a `builtIn` copy is discovered again by each server, and its
// plugins build against its own contracts (an edit of one marks the plugins that import it); a test process whose kept
// page base saw an input change fails at its exit (a child). `workerScripts`: a root's worker facets built as a Pi
// builds them, a failed build among them; a root discovery refuses rejects.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, appendFile, cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, relative, sep } from "node:path";
import { after, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	LocaleChoice,
	plugin as namesOf,
	type PiRoamPrincipal,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ServerCommands, ServerRuntime, ThingKinds } from "@earendil-works/pi-roam/v1/server";
import { ids, testPlugin, testServer, within, workerScripts } from "@earendil-works/pi-roam/v1/testing";
import { INSTALLED_BASES } from "../src/base-code.ts";
import { exchange, serverSocket } from "../src/local-socket.ts";
import { Probe } from "./plugins/probe/contract.ts";
import { AGENTS_PROBE, ANN, letIn, manifestOf, onlyBuiltIns, PROBE } from "./support.ts";
import { collected } from "./until.ts";
import { warmWorkers } from "./worker-cache.ts";

/** What the plugin the test writes serves: its host's directory. */
const Dir = namesOf("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });

/** The plugin's facets: each serves `Dir` with its runtime's directory (the server's data directory, a worker's). */
const PLUGIN = {
	"package.json": JSON.stringify({ name: "dir", private: true, type: "module" }),
	"plugin.json": JSON.stringify({
		name: "dir",
		version: "1.0.0",
		title: "Dir",
		description: "Its worker's directory.",
	}),
	"server.ts": [
		'import { constant, defineFacet, plugin, str } from "@earendil-works/pi-roam/v1";',
		'import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";',
		'const Dir = plugin("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });',
		"export default defineFacet((host) =>",
		"	host.serve(Dir, (_params, self) => ({ dir: constant(self.registry(ServerRuntime).value.dataDir) })),",
		");",
	].join("\n"),
	"worker.ts": [
		'import { constant, defineFacet, plugin, str } from "@earendil-works/pi-roam/v1";',
		'import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";',
		'const Dir = plugin("dir").local("dir", { version: 1, params: {}, members: { dir: str() } });',
		"export default defineFacet((host) =>",
		"	host.serve(Dir, (_params, self) => ({ dir: constant(self.registry(WorkerRuntime).value.dir) })),",
		");",
	].join("\n"),
};

const root = await mkdtemp(join(tmpdir(), "pi-roam-testing-"));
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

/**
 * Runs `script` (a file of `test/`) in a child process with `env` added to this one's: its exit code (none when a
 * signal ended it) and output.
 */
function child(script: string, env: Readonly<Record<string, string>> = {}) {
	return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
		const started = execFile(
			process.execPath,
			["--conditions=source", "--disable-warning=ExperimentalWarning", script],
			// A server's start and close and three refusals take seconds; the bound ends a child that hangs.
			{ env: { ...process.env, NODE_TEST_CONTEXT: undefined, ...env }, timeout: 90_000, killSignal: "SIGKILL" },
			(_error, stdout, stderr) => resolve({ code: started.exitCode, stdout, stderr }),
		);
	});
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

/** Just two plugins for discovery: one to leave out, one to keep. */
async function discoveryCopy(dir: string): Promise<void> {
	for (const name of ["package.json", "chrome", "preferences"]) {
		await cp(join("plugins", name), join(dir, name), {
			recursive: true,
			filter: (path) => !path.endsWith(`${sep}test`),
		});
	}
}

describe("testServer", () => {
	it("loads the plugins under test beside the built-in ones; stop keeps the data directory, close removes it", async () => {
		const t = await testServer({ plugins: [plugin, PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner") }, context);
		await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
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
		assert.ok((await kinds({})).includes(DocumentKind.name));
		assert.ok(
			!(await kinds({ leaveOut: onlyBuiltIns("runner") })).includes(DocumentKind.name),
			"the Markdown documents plugin was left out",
		);
		await assert.rejects(testServer({ leaveOut: ["chrom"] }, context), /leaveOut names no built-in plugin: chrom/);
	});

	it("without the chrome, serves the page's language with no pick: a page's hold binds at once", async () => {
		const t = await testServer({ leaveOut: onlyBuiltIns() }, context);
		try {
			const ann = await t.client(ANN, context);
			const choice = await ann.get(LocaleChoice, {}, within("the page's language", context));
			assert.equal(choice.pick.value, null);
		} finally {
			await t.close(context);
		}
	});

	// Astra, ERNDL-1844 carry-over must 4: the shipped chrome judged by its copy, not by how the test spelled its folder.
	it("judges a shipped copy of the chrome by its manifest: through a link it serves the page's language alone, another plugin named chrome gets the stand-in", async () => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-locale-")));
		try {
			// Built-in `folder` copied into a folder of its own, and a link named `link` beside it: both spellings.
			const copyOf = async (folder: string, link: string) => {
				const into = await mkdtemp(join(dir, `${folder}-`));
				const copy = join(into, folder);
				await cp(join("plugins", folder), copy, { recursive: true, filter: (path) => basename(path) !== "test" });
				await symlink(copy, join(into, link), "dir");
				return [copy, join(into, link)] as const;
			};
			for (const shipped of await copyOf("chrome", "copy")) {
				const t = await testServer(
					{ shipped: [shipped], leaveOut: onlyBuiltIns("preferences"), bases: "installed" },
					context,
				);
				try {
					assert.deepEqual(t.errors, [], `the chrome shipped as ${basename(shipped)}: LocaleChoice served once`);
				} finally {
					await t.close(context);
				}
			}
			for (const shipped of await copyOf("preferences", "chrome")) {
				const t = await testServer({ shipped: [shipped], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
				try {
					const ann = await t.client(ANN, context);
					const choice = await ann.get(LocaleChoice, {}, within("the page's language", context));
					assert.equal(
						choice.pick.value,
						null,
						`preferences shipped as ${basename(shipped)}: the stand-in serves it`,
					);
				} finally {
					await t.close(context);
				}
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	// Astra, ERNDL-1271 round 1, should 9: links relative to the temporary root, and any directory taken for a plugin.
	it("leaves out of a root of its own (a relative path) as of the built-in one, and refuses a directory that is no plugin", async () => {
		const relativeRoot = await testServer(
			{ builtIn: "plugins", leaveOut: onlyBuiltIns("markdown-documents") },
			context,
		);
		try {
			const kinds = await relativeRoot.host.registry(ThingKinds, within("the things registry", context));
			assert.ok(kinds.value.has(DocumentKind.name));
		} finally {
			await relativeRoot.close(context);
		}
		const copy = await mkdtemp(join(tmpdir(), "pi-roam-built-in-copy-"));
		try {
			await discoveryCopy(copy);
			await mkdir(join(copy, "build-notes"));
			await assert.rejects(
				testServer({ builtIn: copy, leaveOut: ["build-notes"] }, context),
				/leaveOut names no built-in plugin: build-notes/,
				"a directory with no plugin is refused",
			);
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("selects built-ins without links and leaves no links after a close or a refused leaveOut", async () => {
		const temp = await mkdtemp(join(tmpdir(), "pi-roam-link-roots-"));
		try {
			const ended = await child("test/link-roots.ts", { TMPDIR: temp });
			assert.equal(ended.code, 0, ended.stderr);
			assert.deepEqual(JSON.parse(ended.stdout.trim().split("\n").at(-1)!), { builtIn: [], left: [] });
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	});

	it("fails a test process at its exit when a kept page base's input changed, naming the file", async () => {
		const ended = await child("test/memo-guard.ts");
		assert.equal(ended.code, 1);
		assert.match(ended.stderr, /the checkout changed during this process.*\/checkout\/apps\/roam\/src\/page\.tsx/);
	});

	it("discovers a builtIn copy again for each server: a plugin left out and removed since is refused", async () => {
		const copy = await mkdtemp(join(tmpdir(), "pi-roam-builtin-copy-"));
		try {
			await discoveryCopy(copy);
			const options = { builtIn: copy, leaveOut: ["chrome"] };
			await (await testServer(options, context)).close(context);
			await rm(join(copy, "chrome"), { recursive: true });
			await assert.rejects(testServer(options, context), /leaveOut names no built-in plugin: chrome/);
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("builds a builtIn copy's plugins against the copy's own contracts: an edit of one marks the plugins importing it", async () => {
		const copy = await mkdtemp(join(tmpdir(), "pi-roam-builtin-copy-"));
		try {
			await cp("plugins", copy, { recursive: true, filter: (path) => !path.endsWith(`${sep}test`) });
			const t = await testServer({ builtIn: copy }, context);
			try {
				// providers' server facet imports `@earendil-works/pi-roam/v1/server/auth`: the copy's, not the checkout's.
				await appendFile(join(copy, "auth", "contract.server.ts"), "\n// edited in the copy\n");
				await until(t.plugins, (state) => state.dirty.includes("providers"), within("providers marked", context));
				assert.ok(t.plugins.value.dirty.includes("auth"));
			} finally {
				await t.close(context);
			}
		} finally {
			await rm(copy, { recursive: true, force: true });
		}
	});

	it("signs a request in as the principal its token names; a request without one is anonymous", async () => {
		const t = await testServer({ plugins: [PROBE], leaveOut: onlyBuiltIns() }, context);
		try {
			const asked = (headers: Record<string, string>) =>
				fetch(`http://127.0.0.1:${t.port}/_probe/principal`, { headers, signal: context.abortSignal });
			const signedIn = await asked({ authorization: `Bearer ${t.token(ANN)}` });
			// A person's token carries a sign-in of its own, as the sign-in plugin's do.
			const { signIn, ...person } = (await signedIn.json()) as PiRoamPrincipal & { signIn?: string };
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
		const t = await testServer({ leaveOut: onlyBuiltIns() }, context);
		try {
			const issued = (): WeakRef<object> => {
				const principal: PiRoamPrincipal = { kind: "person", person: ids.person("ephemeral"), name: "Ephemeral" };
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
		await assert.rejects(testServer({ plugins: [broken], leaveOut: onlyBuiltIns() }, context), /broken/);
	});

	// Astra S4, review round 4: a missing plugin left the required root empty and the start passed; a relative path was
	// read from the root's temporary directory.
	it("loads a plugin under test given relative to the working directory, and fails the start for a missing one", async () => {
		const t = await testServer({ plugins: [relative(process.cwd(), plugin)], leaveOut: onlyBuiltIns() }, context);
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
		const t = await testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: onlyBuiltIns("runner") }, context);
		await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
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

	// Under load an apply can take over a minute. Reporting the wait through `errors` would fail every such case
	// that checks for an empty error list, even when the apply succeeds.
	it("keeps an apply's note that it still waits in `waiting`, out of `errors`", async ({ mock }) => {
		const t = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		try {
			// Apply waits for its turn and reads the config first. Let the minute pass inside the comparison itself.
			mock.timers.enable({ apis: ["setInterval"] });
			const compared = INSTALLED_BASES.compared;
			mock.method(INSTALLED_BASES, "compared", (ctx: Context) => {
				mock.timers.tick(60_000);
				return compared(ctx);
			});
			await t.apply(context);
			assert.equal(t.waiting.length, 1);
			assert.match(t.waiting[0]!, /^an apply waits on comparing the bases since /);
			assert.deepEqual(t.errors, []);
		} finally {
			await t.close(context);
		}
	});

	// Astra S5, review round 4: a second stop closed the server while the first still closed the clients, and a client
	// whose close failed kept the server open.
	it("stops once, a second stop waiting for the first; a client's failed close still closes the server", async () => {
		const t = await testServer({ leaveOut: onlyBuiltIns() }, context);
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
		const root = await mkdtemp(join(tmpdir(), "pi-roam-worker-scripts-"));
		after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "dir"));
		for (const [name, text] of Object.entries(PLUGIN)) await writeFile(join(root, "dir", name), text);
		await mkdir(join(root, "broken"));
		await writeFile(join(root, "broken", "plugin.json"), manifestOf("broken"));
		await writeFile(join(root, "broken", "worker.ts"), 'import "./missing.ts";\n');
		const scripts = await workerScripts(root, context);
		assert.deepEqual(
			scripts.map(({ plugin, built }) => [plugin.name, built.kind]),
			[
				["broken", "failed"],
				["dir", "script"],
			],
		);
	});

	// Astra, final review of ERNDL-1838: a folder without a manifest was built here as a Pi never would.
	it("judges its root as a test server's tested root: a folder the manifest's rules refuse rejects, naming it", async () => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-worker-scripts-refused-"));
		after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "broken"));
		await writeFile(join(root, "broken", "worker.ts"), "export default {};\n");
		await assert.rejects(workerScripts(root, context), /broken .*plugin\.json/);
	});

	it("rejects a root discovery refuses, naming the problem", async () => {
		const root = join(tmpdir(), "pi-roam-worker-scripts-none");
		await assert.rejects(workerScripts(root, context), (error: Error) => error.message.includes(root));
	});
});
