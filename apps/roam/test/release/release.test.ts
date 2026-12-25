// The installed release: Pi Roam as `npm run release:roam:local` built, packed and installed it outside the repository.
// `PI_ROAM_RELEASE` names the install directory; the release script sets it. Not part of `npm test`: it needs that install.
// It checks what the package holds (the test model provider `/v1/testing` names among it), the command, this machine's
// pi-env daemon found in the installed pi-env's `bin/` (a start under `PI_ROAM_LOCAL_PI_ENV=1` needs it), a session's
// worker forked from the release's own bundle, on Linux, whose `/proc` lists the server's children (fitting an image
// with the installed pi-images and collecting after it, and running a code-mode script in a thread of the shipped
// `codemode-worker.js` on the installed quickjs-wasi; both also under a nested install, where npm hoists nothing),
// pi-ai's OAuth flows and Bedrock's request code loaded from the bundle's own chunks on the server and a worker, the
// page's base bundle built in the install by an apply (a launched server has no sign-in to fetch the page with; one
// copy of the history's and the sheets' modules in it) and the fonts it links served from the installed packages, an
// apply that compares no base (a release's shipped files are not scanned: one broken after the start stays unnoticed),
// and a third-party plugin written against nothing but the
// installed API: type-checked, its own tests run on the installed `/v1/testing` (the plugin tier, end to end: the
// installed server with its workers forked from the release's bundle, and its tool called from a script by an agent on
// a faux model through `testHarness`), loaded from the Pi's user root, and asked over the data directory's socket; a
// plugin made by the installed `pi-roam plugin new --release <release>`, installed from the release's tarballs, formatted,
// checked and tested as an author does after a publish, a test of it importing another package's contract from npm; a
// third party's web facet (JSX, the page's host packages, `/v1/web`'s icons) type-checked against the install's
// declarations alone, an icon outside the set refused; and, where the runner may write /etc/pi as root, a start refused
// by a device policy `pi.json` that doesn't parse, with its path and reason.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ApplyAnswer } from "@earendil-works/pi-roam/v1/server";
import { chromiumPath } from "../../src/api/v1/testing/chromium-path.ts";
import { askServer } from "../../src/local-socket.ts";
import { ASKED, PAYLOAD_MADE } from "../plugins/probe/contract.ts";
import {
	childrenOf,
	envWithHome,
	homeEnv,
	launch,
	PROBE,
	piDirsIn,
	removeShortLink,
	temporaryHome,
	withoutXdg,
} from "../support.ts";
import { eventually } from "../until.ts";

const run = promisify(execFile);

const { PI_ROAM_RELEASE } = process.env;
if (PI_ROAM_RELEASE === undefined) throw new Error("release.test.ts: set PI_ROAM_RELEASE to the install directory");

/** The install's node_modules and the installed package. */
const MODULES = join(PI_ROAM_RELEASE, "node_modules");
const PACKAGE = join(MODULES, "@earendil-works", "pi-roam");

/** Node's arguments that run the installed command. */
const ROAM = [join(PACKAGE, "dist", "pi-roam.js")];

/** The repository's TypeScript: a plugin author's own would do the same. */
const TSC = fileURLToPath(new URL("../../../../node_modules/typescript/bin/tsc", import.meta.url));

/**
 * A temporary directory of the run's, removed afterwards, as a real path: the compiler prints a file through a linked
 * `TMPDIR` (macOS's `/var` is `/private/var`) by a path the web facet's check does not expect (Astra, ERNDL-1391 round
 * 2: a `TMPDIR` through a link failed a good install), and short enough for the sockets of a Pi in a home there
 * (`temporaryHome`).
 */
const root = await temporaryHome("pi-roam-release-test-");
after(() => rm(root, { recursive: true, force: true }));

/** Prints this machine's daemon as the installed Pi Roam finds it, then the version it answers with when started. */
const DAEMON_PROBE = `import { Connection, piEnvDaemons } from "@earendil-works/pi-roam/v1/server";
const { local } = piEnvDaemons();
const connection = new Connection({ command: [local] });
try {
	console.log(local + "\\n" + (await connection.info()).version);
} finally {
	connection.close();
}`;

/** Prints each shipped doc's topic, how the installed reader answers it, and its first line. */
const SHIPPED_DOCS_PROBE = `import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { readShippedDoc, SHIPPED_DOCS } from "@earendil-works/pi-roam/v1/server";
for (const { topic } of SHIPPED_DOCS) {
	const read = await readShippedDoc(topic, BACKGROUND_CONTEXT);
	console.log(topic + " " + read.kind + " " + (read.kind === "text" ? read.text.split("\\n")[0] : ""));
}`;

/** The device policy's folder on Linux, which the installed Pi Roam reads at every start. */
const ETC_PI = "/etc/pi";

/** The mark of a device policy folder this test made (a dot file: no config file the reader looks for). */
const ETC_PI_MARK = ".pi-roam-release-test";

/** Why the worker's case is skipped here, if it is: it finds the server's children in `/proc` (`childrenOf`). */
const PROC_SKIP =
	process.platform === "linux" ? false : "the worker's case reads the server's children from /proc, Linux's";

/** Why the device policy's case is skipped here, if it is: it writes `/etc/pi` as root. */
const ETC_PI_SKIP =
	process.platform !== "linux"
		? "the device policy's case writes /etc/pi, Linux's place"
		: process.env.PI_ROAM_RELEASE_ETC_PI !== "1"
			? "the device policy's case writes /etc/pi as root: set PI_ROAM_RELEASE_ETC_PI=1 where sudo needs no password (CI)"
			: false;

/** A bound on each `sudo` step of that case: none prompts (`-n`), so each ends at once or fails. */
const SUDO_MS = 30_000;

/** A bound on a start that the device policy refuses: before any plugin builds. */
const START_TIMEOUT_MS = 120_000;

describe("the installed release", () => {
	it("holds the bundles, the API's types and the built-in plugins as source, and nothing else", async () => {
		const dist = await readdir(join(PACKAGE, "dist"));
		for (const file of [
			"pi-roam.js",
			"main.js",
			"worker.js",
			"codemode-worker.js",
			"supervisor.js",
			"minimum-node.js",
		]) {
			assert.ok(dist.includes(file), file);
		}
		// The worker prepares images on its own thread: no image thread's bundle ships.
		assert.ok(!dist.includes("node-worker.js"));
		for (const module of ["index", "server", "worker", "testing"]) {
			await readFile(join(PACKAGE, "dist", "src", "api", "v1", `${module}.d.ts`));
		}
		const plugins = await readdir(join(PACKAGE, "plugins"), { recursive: true });
		assert.deepEqual(
			plugins.filter((path) => /\.(test\.ts|js|d\.ts|map)$/.test(path) || /(^|[/\\])test([/\\]|$)/.test(path)),
			[],
			"plugins ship as source only, no tests",
		);
		for (const plugin of ["control", "harness", "runner"]) assert.ok(plugins.includes(plugin), plugin);
		// The test model provider `/v1/testing` names ships with it, as source, where the installed module finds it. Not
		// a test run of its own: `/v1/testing` under the runner's context (NODE_TEST_CONTEXT, which a child inherits)
		// hooks the runner's cases and reports to it on stdout.
		const found = await run(
			process.execPath,
			[
				"--input-type=module",
				"-e",
				'import { TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing"; import { readdirSync } from "node:fs"; console.log(readdirSync(TEST_MODEL_PROVIDER).sort().join(" "));',
			],
			{ cwd: PI_ROAM_RELEASE, env: { ...process.env, NODE_TEST_CONTEXT: undefined } },
		);
		assert.equal(found.stdout.trim(), "README.md contract.ts plugin.json server.ts worker.ts");
	});

	it("ships the base's docs agents read, each read through the installed reader, the API reference by section", async () => {
		const read = await run(process.execPath, ["--input-type=module", "-e", SHIPPED_DOCS_PROBE], {
			cwd: PI_ROAM_RELEASE,
			env: { ...process.env, NODE_TEST_CONTEXT: undefined },
		});
		const lines = read.stdout.trim().split("\n");
		assert.ok(lines.length > 1 && lines.every((line) => / text # /.test(line)), read.stdout);
		assert.ok(lines.includes("pi-roam text # Pi Roam"), read.stdout);
		assert.ok((await readdir(join(PACKAGE, "docs", "recipes"))).length > 0, "the recipes ship with the docs");
	});

	it("starts in the background, says it runs with an owner link, and stops, also with socket paths too long", async (t) => {
		// In the system's temporary folder: on macOS its sockets' paths are too long, and are bound through a short link.
		const home = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-release-home-")));
		const dataDir = piDirsIn(home).data;
		t.after(async () => {
			await rm(home, { recursive: true, force: true });
			await removeShortLink(dataDir);
		});
		const roam = (...args: string[]) => run(process.execPath, [...ROAM, ...args], { env: envWithHome(home) });
		try {
			const started = await roam("--port", "0");
			// The start line ends with a fresh owner link: the release ships the sign-in plugin, which offers it.
			assert.match(
				started.stdout,
				/^Pi Roam on .*, port \d+\. Open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+$/m,
			);
			assert.match((await roam("status")).stdout, /running/);
			assert.equal((await roam("stop")).stdout.trim(), "stopped");
		} finally {
			await roam("stop", "--wait", "1").catch(() => undefined);
		}
	});

	// The device policy is read from /etc/pi, which no variable moves: only a runner that may write it as root runs
	// this case (CI's Linux job: passwordless sudo, `PI_ROAM_RELEASE_ETC_PI=1`); the folder is removed after it.
	it(
		"refuses to start with a device policy pi.json that doesn't parse, saying its path and why",
		{ skip: ETC_PI_SKIP },
		async (t) => {
			const sudo = (...args: string[]) => run("sudo", ["-n", ...args], { timeout: SUDO_MS });
			await assert.rejects(sudo("test", "-e", ETC_PI), "the runner has no /etc/pi of its own to overwrite");
			await sudo("mkdir", "-m", "755", ETC_PI);
			// Made here: removed after the case, and by the workflow's fallback, which removes only a folder so marked.
			t.after(() => sudo("rm", "-rf", ETC_PI));
			await sudo("touch", `${ETC_PI}/${ETC_PI_MARK}`);
			await sudo("sh", "-c", `printf '%s' "$1" > ${ETC_PI}/pi.json`, "sh", '{ "kinds": { "x": nope } }');
			const home = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-release-policy-")));
			const dataDir = piDirsIn(home).data;
			t.after(async () => {
				await rm(home, { recursive: true, force: true });
				await removeShortLink(dataDir);
			});
			const roam = (...args: string[]) =>
				run(process.execPath, [...ROAM, ...args], { env: envWithHome(home), timeout: START_TIMEOUT_MS });
			try {
				const refused = await roam("--port", "0").then(
					() => assert.fail("the start was refused"),
					(error: { readonly code?: unknown; readonly stderr?: string }) => error,
				);
				assert.notEqual(refused.code, 0, "a non-zero exit");
				assert.match(
					refused.stderr ?? "",
					/\/etc\/pi\/pi\.json line 1, column \d+: not valid JSON/,
					"the path, the place and the reason",
				);
				assert.doesNotMatch(refused.stderr ?? "", /nope/, "nothing of the file's text");
			} finally {
				await roam("stop", "--wait", "1").catch(() => undefined);
			}
		},
	);

	it("finds this machine's pi-env daemon in the installed pi-env's bin/, which answers, and starts wholly through it on request", async (t) => {
		const env = { ...process.env, NODE_TEST_CONTEXT: undefined, PI_ROAM_PI_ENV_DAEMONS: undefined };
		// The installed daemon runs: it answers `hello` (`Connection.info`) with the pi-env version it was built as: the
		// checkout's, with its build (`-build.<build>`) where CI built it for the Mac app and dl's pieces.
		const found = await run(process.execPath, ["--input-type=module", "-e", DAEMON_PROBE], {
			cwd: PI_ROAM_RELEASE,
			env,
		});
		const [daemon, version] = found.stdout.trim().split("\n");
		const system = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;
		const installed = join(await realpath(MODULES), "@earendil-works", "pi-env");
		assert.equal(daemon, join(installed, "bin", `pi-env-${system}`, "pi-env"));
		assert.match(version, /^\d+\.\d+\.\d+/, "the installed daemon answered");
		// The bundled server's environments plugin decides This device's mode in its setup: without a daemon the start
		// would fail.
		const home = join(root, "home-pi-env");
		await mkdir(home);
		// Its sockets' paths may be too long on macOS: the short link they were bound through goes with the case.
		t.after(() => removeShortLink(piDirsIn(home).data));
		const roam = (...args: string[]) =>
			run(process.execPath, [...ROAM, ...args], {
				env: withoutXdg({ ...env, HOME: home, PI_ROAM_LOCAL_PI_ENV: "1" }),
			});
		assert.match((await roam("--port", "0")).stdout, /^Pi Roam on /m);
		assert.equal((await roam("stop")).stdout.trim(), "stopped");
	});

	it(
		"forks a session's worker from the release's own bundle, which fits an image, collects after it and runs a script",
		{ skip: PROC_SKIP },
		async (t) => {
			const dataDir = join(root, "workers");
			// The probe from the Pi's user root: its command starts a session's worker as the server.
			await mkdir(dataDir, { mode: 0o700 });
			await cp(PROBE, join(dataDir, "plugins", "probe"), { recursive: true });
			const server = await launch(ROAM, dataDir, await homeEnv(t));
			try {
				const started = await askServer(dataDir, { kind: "command", name: "probe.start" }, 60_000);
				assert.ok(started.kind === "answered" && started.answer.kind === "answer", JSON.stringify(started));
				// Besides the worker, the server has esbuild's service as a child (it builds the plugins).
				const children = await eventually(
					() => childrenOf(server.pid),
					(found) => found.some(({ args }) => args.some((arg) => arg.includes("worker"))),
				);
				const workers = children.filter(({ args }) => args.some((arg) => arg.includes("worker")));
				assert.equal(workers.length, 1, JSON.stringify(children));
				assert.ok(workers[0]!.args.includes(join(PACKAGE, "dist", "worker.js")), workers[0]!.args.join(" "));
				// Its image processor collects each dropped instance with `gc()`, which only this flag gives it.
				assert.ok(workers[0]!.args.includes("--expose-gc"), workers[0]!.args.join(" "));
				// The bundle's own image path: the installed pi-images' wasm found from the bundle, the processor fitting with
				// it, and its `gc()` a second after.
				const image = await askServer(dataDir, { kind: "command", name: "probe.image" }, 60_000);
				assert.deepEqual(image, {
					kind: "answered",
					answer: { kind: "answer", value: { width: 1, height: 1, collected: true } },
				});
				// A code-mode script in a thread of the shipped `codemode-worker.js` (bundled, pi-codemode's own default would
				// start the session worker's bundle), its VM on the installed quickjs-wasi's wasm, found from the bundle.
				const script = await askServer(dataDir, { kind: "command", name: "probe.script" }, 60_000);
				assert.deepEqual(script, {
					kind: "answered",
					answer: { kind: "answer", value: { ok: true, text: "2,4,6" } },
				});
			} finally {
				await server.stop();
			}
		},
	);

	// Astra, ERNDL-1252 review round 1: npm hoisted quickjs-wasi, and pi-images since ERNDL-1340; a nested install left
	// the bundle's wasm unresolved.
	it("fits an image and runs a script under a nested install too: each wasm is Pi Roam's own dependency", async (t) => {
		const nested = join(root, "nested");
		await mkdir(nested);
		await cp(join(PI_ROAM_RELEASE, "package.json"), join(nested, "package.json"));
		const flags = ["--install-strategy=nested", "--omit=dev", "--prefer-offline", "--no-audit", "--no-fund"];
		await run("npm", ["install", ...flags], { cwd: nested, timeout: 300_000 });
		// Nothing hoisted: Pi Roam's own copies are the ones the bundle can resolve.
		const modules = join(nested, "node_modules");
		assert.deepEqual(
			(await readdir(modules)).filter((name) => !name.startsWith(".")),
			["@earendil-works"],
		);
		const installed = join(modules, "@earendil-works", "pi-roam");
		assert.ok((await readdir(join(installed, "node_modules"))).includes("quickjs-wasi"));
		assert.ok((await readdir(join(installed, "node_modules", "@earendil-works"))).includes("pi-images"));
		const dataDir = join(root, "nested-data");
		await mkdir(dataDir, { mode: 0o700 });
		await cp(PROBE, join(dataDir, "plugins", "probe"), { recursive: true });
		const server = await launch([join(installed, "dist", "pi-roam.js")], dataDir, await homeEnv(t));
		try {
			const started = await askServer(dataDir, { kind: "command", name: "probe.start" }, 60_000);
			assert.ok(started.kind === "answered" && started.answer.kind === "answer", JSON.stringify(started));
			const image = await askServer(dataDir, { kind: "command", name: "probe.image" }, 60_000);
			assert.deepEqual(image, {
				kind: "answered",
				answer: { kind: "answer", value: { width: 1, height: 1, collected: true } },
			});
			const script = await askServer(dataDir, { kind: "command", name: "probe.script" }, 60_000);
			assert.deepEqual(script, { kind: "answered", answer: { kind: "answer", value: { ok: true, text: "2,4,6" } } });
		} finally {
			await server.stop();
		}
	});

	// The signed nightly's sign-in failed: pi-ai loads a flow (and Bedrock's request code) by a path next to its own
	// module unless a host registers its literal imports, and the bundle has only its chunks there.
	it("loads pi-ai's OAuth flows and Bedrock's request code from the bundle's own chunks, on the server and a worker", async (t) => {
		const dataDir = join(root, "lazy");
		await mkdir(dataDir, { mode: 0o700 });
		await cp(PROBE, join(dataDir, "plugins", "probe"), { recursive: true });
		const server = await launch(ROAM, dataDir, await homeEnv(t));
		try {
			const started = await askServer(dataDir, { kind: "command", name: "probe.start" }, 60_000);
			assert.ok(started.kind === "answered" && started.answer.kind === "answer", JSON.stringify(started));
			// On each host Anthropic's OAuth sign-in loads and asks its first question, and a Bedrock request's code loads
			// and makes its payload, where the probe ends it.
			const loaded = { oauth: ASKED, bedrock: PAYLOAD_MADE };
			const late = await askServer(dataDir, { kind: "command", name: "probe.late-loads" }, 60_000);
			assert.deepEqual(late, {
				kind: "answered",
				answer: { kind: "answer", value: { server: loaded, worker: loaded } },
			});
		} finally {
			await server.stop();
		}
	});

	// Astra M4, ERNDL-1295 review round 1: the case passed with no web step and no page entry.
	it("builds the page's base bundle from the installed, compiled page entry and web API", async (t) => {
		const dataDir = join(root, "page");
		const server = await launch(ROAM, dataDir, await homeEnv(t));
		// A shipped base file edited after the start, to one that does not parse: a release compares no base (Opus,
		// review round 6), where a scan would answer it not compared. A comment would not tell the two apart: Chord drops
		// recorded files under `node_modules`, the install's layout (Astra, review round 7). No case forks a worker
		// before the file is restored.
		const shipped = join(PACKAGE, "dist", "worker.js");
		const before = await readFile(shipped, "utf8");
		try {
			await writeFile(shipped, `${before}\nconst = ;\n`);
			// An apply builds the page's base if no page asked for it yet: its web step fails when the build does.
			const applied = await askServer(dataDir, { kind: "command", name: "apply" }, 120_000);
			assert.ok(applied.kind === "answered" && applied.answer.kind === "answer", JSON.stringify(applied));
			// The control plugin's answer to `apply`, from the installed server.
			const answer = applied.answer.value as ApplyAnswer;
			assert.equal(answer.stopped, null, answer.lines.join("\n"));
			assert.deepEqual(
				answer.steps.find(({ name }) => name === "web")?.hosts,
				[{ kind: "reloaded", host: "web", failed: [] }],
				answer.lines.join("\n"),
			);
			assert.deepEqual(answer.restartNeeded, []);
			assert.deepEqual(answer.comparison, { kind: "compared" });
			// The page's base hash, public even without a sign-in: 503 when its build failed.
			const base = await fetch(`http://127.0.0.1:${server.port}/_chord/web/base`);
			assert.equal(base.status, 200);
			const hash: unknown = await base.json();
			assert.ok(typeof hash === "string" && hash.length > 0, JSON.stringify(hash));
			// One history owner and one sheets' coordinator in the installed page: the page's entry is compiled with the
			// API, so its imports of their modules are the compiled ones `/v1/web` imports.
			const page = await (await fetch(`http://127.0.0.1:${server.port}/`)).text();
			const scripts = [...page.matchAll(/<script (?:defer|type="module") src="([^"]+)"/g)].map(([, src]) => src!);
			const copies = { history: 0, sheets: 0 };
			for (const src of scripts) {
				const code = await (await fetch(`http://127.0.0.1:${server.port}${src}`)).text();
				copies.history += code.match(/["']pi\.history["']/g)?.length ?? 0;
				copies.sheets += code.match(/["']roamSheet["']/g)?.length ?? 0;
			}
			assert.deepEqual(copies, { history: 1, sheets: 1 }, `each module once in ${scripts.join(", ")}`);
			// The fonts the page links, read from the installed packages at the start (Elanor's fonts package is a
			// dependency of the release).
			for (const path of [
				"/fonts/elanor/niphra-sans.css",
				"/fonts/elanor/niphra-serif.css",
				"/fonts/elanor/niphra-mono.css",
				"/fonts/elanor/files/NiphraSans-latin.woff2",
			]) {
				const served = await fetch(`http://127.0.0.1:${server.port}${path}`);
				assert.equal(served.status, 200, path);
				assert.ok((await served.arrayBuffer()).byteLength > 0, path);
			}
		} finally {
			await server.stop();
			await writeFile(shipped, before);
		}
	});

	it("loads a third-party plugin written against the installed API alone, type-checked, tested and called", async (t) => {
		const dataDir = join(root, "third-party");
		const plugin = join(dataDir, "plugins", "hello");
		await mkdir(join(plugin, "test"), { recursive: true });
		for (const [name, text] of Object.entries(HELLO)) await writeFile(join(plugin, name), text);
		// The author's project resolves `@earendil-works/pi-roam` from the install, as an npm dependency would.
		await symlink(MODULES, join(plugin, "node_modules"));
		const checked = await run(process.execPath, [TSC, "-p", plugin]).catch((error: { stdout: string }) => error);
		assert.equal(checked.stdout, "", "the plugin type-checks against the installed API");
		// The plugin's own tests, on the installed `/v1/testing`; a run of its own (`node --test` inside a test reports
		// to its parent's runner when it finds the parent's context).
		const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
		const tests = ["hello.test.ts", "e2e.test.ts", "harness.test.ts"].map((name) => join(plugin, "test", name));
		const tested = await run(process.execPath, ["--test", "--test-reporter=tap", ...tests], {
			cwd: plugin,
			env,
		}).catch((error: { stdout: string; stderr: string }) => assert.fail(`${error.stdout}\n${error.stderr}`));
		assert.match(tested.stdout, /# pass 3\n/);
		const server = await launch(ROAM, dataDir, await homeEnv(t));
		try {
			const said = await askServer(dataDir, { kind: "command", name: "hello.greet" }, 30_000);
			assert.deepEqual(said, { kind: "answered", answer: { kind: "answer", value: "HELLO, P4" } });
		} finally {
			await server.stop();
		}
	});

	// Network: the repository's tools (TypeScript, Biome, Testing Library) come from the registry, Pi Roam and
	// its workspace packages from the release's tarballs: `PI_ROAM_RELEASE` is `release:roam:local`'s `install/`, its
	// folder the release `--release` takes (the pieces' trial and the Mac app's smoke have neither, and skip it).
	it("makes a plugin with the release's own `pi-roam plugin new --release`, which installs, formats, checks and tests as after a publish", async (t) => {
		const dir = join(root, "scaffolded");
		await mkdir(dir);
		// Found here: the home is the test's own there, where a browser of the machine's isn't looked for.
		const chromium = chromiumPath();
		const env = { ...(await homeEnv(t)), NODE_TEST_CONTEXT: undefined, CHROMIUM_BIN: chromium };
		const release = join(PI_ROAM_RELEASE!, "..");
		const made = await run(
			process.execPath,
			[
				...ROAM,
				"plugin",
				"new",
				join(dir, "hello"),
				"--name",
				"acme.hello",
				"--description",
				"A starter.",
				"--release",
				release,
			],
			{ env, timeout: 60_000 },
		);
		const plugin = join(dir, "hello");
		assert.match(made.stdout, new RegExp(`^made ${await realpath(plugin)}$`, "m"));
		// Another plugin's contract from npm, as source: the register hook strips it in a test.
		const greeting = join(dir, "greeting");
		await mkdir(greeting);
		await writeFile(
			join(greeting, "package.json"),
			JSON.stringify({
				name: "@someone/greeting",
				version: "1.0.0",
				type: "module",
				exports: { "./contract": "./contract.ts" },
			}),
		);
		await writeFile(join(greeting, "contract.ts"), 'export const greeting: string = "hello";\n');
		const packed = await run("npm", ["pack", "--json", "--pack-destination", dir], {
			cwd: greeting,
			env,
			timeout: 120_000,
		});
		const [{ filename }] = JSON.parse(packed.stdout) as [{ filename: string }];
		const manifest = JSON.parse(await readFile(join(plugin, "package.json"), "utf8"));
		manifest.devDependencies["@someone/greeting"] = `file:${join(dir, filename)}`;
		await writeFile(join(plugin, "package.json"), `${JSON.stringify(manifest, null, "\t")}\n`);
		await writeFile(
			join(plugin, "test", "greeting.test.ts"),
			'import assert from "node:assert/strict";\nimport { it } from "node:test";\nimport { greeting } from "@someone/greeting/contract";\n\nit("reads another package\'s contract", () => {\n\tassert.equal(greeting, "hello");\n});\n',
		);
		const npm = (...args: string[]) =>
			run("npm", args, { cwd: plugin, env, timeout: 600_000 }).catch((error: { stdout: string; stderr: string }) =>
				assert.fail(`npm ${args.join(" ")}:\n${error.stdout}\n${error.stderr}`),
			);
		await npm("install", "--ignore-scripts", "--no-audit", "--no-fund");
		await npm("run", "format");
		await npm("run", "check");
		assert.match((await npm("test")).stdout, /ℹ pass 3\n/);
		// Its component test needs a browser, which a machine that only builds the release may lack.
		if (chromium !== undefined) assert.match((await npm("run", "test:page")).stdout, /ℹ pass 2\n/);
		// The type check read the plugin, its node_modules and TypeScript's library, never a checkout's files.
		const listed = await run(
			process.execPath,
			[join(plugin, "node_modules", "typescript", "bin", "tsc"), "-p", plugin, "--listFiles"],
			{ cwd: plugin, timeout: 120_000 },
		);
		const real = await realpath(plugin);
		assert.deepEqual(
			listed.stdout
				.split("\n")
				.filter((file) => file !== "" && !file.startsWith(`${real}/`) && !TS_LIBRARY.test(file)),
			[],
		);
		// Installed as a folder source of the installed Pi, its plugin loaded.
		const dataDir = join(dir, "pi");
		const server = await launch(ROAM, dataDir, env);
		try {
			const installed = await askServer(
				dataDir,
				{ kind: "command", name: "plugin-install", args: { kind: "source", source: plugin, turnOn: [] } },
				600_000,
			);
			assert.ok(installed.kind === "answered" && installed.answer.kind === "answer", JSON.stringify(installed));
			const answer = installed.answer.value as { readonly lines: readonly string[]; readonly failed: boolean };
			assert.equal(answer.failed, false, answer.lines.join("\n"));
			const listed = await askServer(dataDir, { kind: "command", name: "plugin-list" }, 30_000);
			assert.ok(listed.kind === "answered" && listed.answer.kind === "answer");
			const { plugins } = listed.answer.value as { readonly plugins: readonly { readonly name: string }[] };
			assert.ok(
				plugins.some(({ name }) => name === "acme.hello"),
				"the scaffolded plugin loads in the installed Pi",
			);
		} finally {
			await server.stop();
		}
		// The shipped example holds to the release's own check.
		const example = await run(process.execPath, [...ROAM, "plugin", "check", join(PACKAGE, "examples", "hello")], {
			env,
			timeout: 60_000,
		});
		assert.match(example.stdout, /: no findings\n$/);
	});

	it("type-checks a third-party web facet against the installed release alone: JSX, the page's packages, its icons", async () => {
		const plugin = join(root, "web-plugin");
		await mkdir(plugin);
		for (const [name, text] of Object.entries(PAGE)) await writeFile(join(plugin, name), text);
		await symlink(MODULES, join(plugin, "node_modules"));
		const checked = await run(process.execPath, [TSC, "-p", plugin, "--listFiles"], { cwd: plugin }).catch(
			(error: { stdout: string }) => error,
		);
		const lines = checked.stdout.split("\n").filter((line) => line !== "");
		assert.deepEqual(
			lines.filter((line) => line.includes("error TS")),
			[],
			"the web facet type-checks against the installed release",
		);
		// Every file the check read is the facet's own, the install's or TypeScript's library: no checkout's types.
		const install = await realpath(PI_ROAM_RELEASE!);
		assert.deepEqual(
			lines.filter((file) => ![plugin, install].some((dir) => file.startsWith(`${dir}/`)) && !TS_LIBRARY.test(file)),
			[],
			"files read from outside the facet, the install and TypeScript's library",
		);
		// An Elanor icon outside `/v1/web`'s set is no export of it.
		const outside = await run(process.execPath, [TSC, "-p", join(plugin, "tsconfig.outside.json")], {
			cwd: plugin,
		}).catch((error: { stdout: string }) => error);
		assert.match(
			outside.stdout,
			/^outside\.tsx\(\d+,\d+\): error TS2305: Module '"@earendil-works\/pi-roam\/v1\/web"' has no exported member 'AbcIcon'\.\n$/,
		);
	});
});

/** A third-party plugin as its author writes it, with nothing but the installed release to resolve. */
const HELLO = {
	"package.json": JSON.stringify({ name: "@someone/hello", private: true, type: "module" }),
	// Every plugin folder needs its manifest: without it the tests' required root fails to start, the user root leaves
	// it out.
	"plugin.json": JSON.stringify({
		name: "someone.hello",
		version: "0.1.0",
		title: "Hello",
		description: "Greets a person, and the agent greets from a tool.",
	}),
	"tsconfig.json": JSON.stringify({
		compilerOptions: {
			strict: true,
			target: "ES2024",
			module: "NodeNext",
			moduleResolution: "NodeNext",
			allowImportingTsExtensions: true,
			noEmit: true,
			skipLibCheck: true,
			types: [],
		},
		include: ["contract.ts", "server.ts", "worker.ts"],
	}),
	"contract.ts": [
		'import { method, obj, oneOf, plugin, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";',
		"",
		"/** The maker of the plugin's names: its plugin name. */",
		'export const hello = plugin("someone.hello");',
		"",
		"/** A greeting the server has for a signed-in person, plain or loud. */",
		'export const Hello = hello.remote("greeting", {',
		"	version: 1,",
		'	params: { tone: oneOf("plain", "loud") },',
		"	hostAddress: () => Server(),",
		"	state: { text: str() },",
		"	methods: { greet: method(obj({ name: str() }), str()) },",
		"});",
		"",
		"/** The session whose worker serves it, as that worker's runtime says. */",
		'export const Where = hello.remote("where", {',
		"	version: 1,",
		"	params: { session: SessionId },",
		"	hostAddress: ({ session }) => Session({ session }),",
		"	state: { session: SessionId },",
		"});",
	].join("\n"),
	"server.ts": [
		'import { constant, contribute, defineFacet, forbidden } from "@earendil-works/pi-roam/v1";',
		'import { ServerCommands } from "@earendil-works/pi-roam/v1/server";',
		'import { Hello, hello } from "./contract.ts";',
		"",
		"/** What the greeting says in `tone`. */",
		'const said = (tone: string, text: string): string => (tone === "loud" ? text.toUpperCase() : text);',
		"",
		"export default defineFacet((host) => {",
		"	host.serve(Hello, ({ tone }, principal) => {",
		'		if (principal.kind !== "person") throw forbidden("hello: people only");',
		'		return { text: constant(said(tone, "hello")), greet: async ({ name }) => said(tone, "hello, " + name) };',
		"	});",
		'	contribute(host, hello.id("command"), (self) =>',
		'		self.contribute(ServerCommands, { name: "hello.greet", run: async () => said("loud", "hello, p4") }),',
		"	);",
		"});",
	].join("\n"),
	"worker.ts": [
		'import { constant, defineFacet, obj, str } from "@earendil-works/pi-roam/v1";',
		'import { defineExtension, defineTool, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";',
		'import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";',
		'import { hello, Where } from "./contract.ts";',
		"",
		"/** `hello__greet`, in every conversation: the agent greets someone. */",
		"const greet = defineTool({",
		'	name: "hello__greet",',
		'	description: "Greets `name`.",',
		"	parameters: obj({ name: str() }),",
		"	structuredOutputSchema: str(),",
		'	replay: "safe",',
		"	execute: async ({ name }) => {",
		'		const text = "hello, " + name;',
		'		return { output: [{ type: "text", text }], structuredOutput: text };',
		"	},",
		"});",
		"",
		"export default defineFacet((host, facet) => {",
		"	host.serve(Where, (_params, _principal, self) => ({ session: constant(self.registry(WorkerRuntime).value.session) }));",
		'	facet.contribute(HarnessPlugins, [defineExtension({ name: hello.id("tools"), tools: [greet] })]);',
		"});",
	].join("\n"),
	// The plugin's own tests, as its author writes them (the release ships no tests of its own to copy): the plugin
	// tier, and end to end.
	"test/hello.test.ts": [
		'import assert from "node:assert/strict";',
		'import { it } from "node:test";',
		'import { fileURLToPath } from "node:url";',
		'import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";',
		'import { ids, testPlugin } from "@earendil-works/pi-roam/v1/testing";',
		'import { Hello } from "../contract.ts";',
		"",
		'it("greets a person, loud; the server itself is refused", async () => {',
		'	const t = await testPlugin(fileURLToPath(new URL("../", import.meta.url)), { kind: "server" }, context);',
		"	try {",
		'		const olga = { kind: "person", person: ids.person("o"), name: "Olga" } as const;',
		"		const said = await t.root(",
		"			async (ctx) => {",
		'				const hello = await ctx.get(Hello, { tone: "loud" });',
		'				return [hello.text.value, await hello.greet({ name: "p4" }, ctx)];',
		"			},",
		"			context,",
		"			{ principal: olga },",
		"		);",
		'		assert.deepEqual(said, ["HELLO", "HELLO, P4"]);',
		'		await assert.rejects(t.root(async (ctx) => ctx.get(Hello, { tone: "plain" }, { readyTimeout: 500 }), context));',
		"	} finally {",
		"		await t.close(context);",
		"	}",
		"});",
	].join("\n"),
	"test/e2e.test.ts": [
		'import assert from "node:assert/strict";',
		'import { it } from "node:test";',
		'import { fileURLToPath } from "node:url";',
		'import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";',
		'import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";',
		'import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";',
		'import { ids, testServer } from "@earendil-works/pi-roam/v1/testing";',
		'import { Hello, Where } from "../contract.ts";',
		"",
		'it("greets a person over /chord, and runs on a session\'s worker of its own", async () => {',
		'	const t = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);',
		"	try {",
		'		const client = await t.client({ kind: "person", person: ids.person("o"), name: "Olga" }, context);',
		'		const hello = await client.get(Hello, { tone: "plain" }, context);',
		'		assert.equal(await hello.greet({ name: "p4" }, context), "hello, p4");',
		"		// A session made in Pi, as the server, whose worker the server reaches.",
		"		const session = await t.host.root(async (ctx) => {",
		"			const things = await ctx.get(Things, {});",
		'			const by = { kind: "plugin", plugin: ids.plugin("someone.hello") } as const;',
		"			const workspace = await things.pi({}, ctx);",
		'			const made = await makeWorkspace(things, SessionWorkspace, { workspace, name: "Hi", input: {}, by }, ctx);',
		"			return sessionOf(made.workspace);",
		"		}, context);",
		"		const where = await t.host.root(async (ctx) => (await ctx.get(Where, { session })).session.value, context);",
		"		assert.equal(where, session);",
		'		assert.equal((await t.workers(context))[session]?.status, "running");',
		"		assert.deepEqual(t.errors, []);",
		"	} finally {",
		"		await t.close(context);",
		"	}",
		"});",
	].join("\n"),
	"test/harness.test.ts": [
		'import assert from "node:assert/strict";',
		'import { it } from "node:test";',
		'import { fileURLToPath } from "node:url";',
		'import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";',
		'import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";',
		'import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";',
		"",
		'it("greets from a script the agent runs on a faux model", async () => {',
		'	const root = fileURLToPath(new URL("../", import.meta.url));',
		"	const t = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);",
		"	try {",
		"		const h = await testHarness(t, { plugins: [root] }, context);",
		"		try {",
		"			const code = 'return await tools.hello__greet({ name: \"p4\" });';",
		"			h.respond([",
		'				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),',
		'				fauxAssistantMessage([fauxText("Greeted.")]),',
		"			]);",
		'			assert.equal((await h.ask("Greet pi.", context)).status, "done");',
		'			assert.match(h.results()[0]?.text ?? "", /hello, p4/);',
		"			assert.deepEqual([h.errors, t.errors], [[], []]);",
		"		} finally {",
		"			await h.close(context);",
		"		}",
		"	} finally {",
		"		await t.close(context);",
		"	}",
		"});",
	].join("\n"),
};

/** A file of TypeScript's own library (`lib.dom.d.ts`), wherever the compiler keeps it. */
const TS_LIBRARY = /\/lib\/lib\.[\w.]+\.d\.ts$/;

/** A web facet's compiler options, as its author sets them: React's automatic JSX runtime, the page's DOM. */
const PAGE_OPTIONS = {
	strict: true,
	target: "ES2024",
	lib: ["ES2024", "DOM", "DOM.Iterable"],
	module: "NodeNext",
	moduleResolution: "NodeNext",
	jsx: "react-jsx",
	allowImportingTsExtensions: true,
	noEmit: true,
	skipLibCheck: true,
	types: [],
};

/** A third-party web facet as its author writes it, importing the page's packages, with only the release to resolve. */
const PAGE = {
	"package.json": JSON.stringify({ name: "@someone/page", private: true, type: "module" }),
	"tsconfig.json": JSON.stringify({ compilerOptions: PAGE_OPTIONS, include: ["web.tsx"] }),
	"tsconfig.outside.json": JSON.stringify({ compilerOptions: PAGE_OPTIONS, include: ["outside.tsx"] }),
	"web.tsx": [
		'import { Collapsible } from "@base-ui/react/collapsible";',
		'import { Collapsible as ElanorCollapsible } from "@earendil-works/elanor-react";',
		'import { checkValue, defineFacet, int, obj } from "@earendil-works/pi-roam/v1";',
		'import { LanIcon } from "@earendil-works/pi-roam/v1/web";',
		'import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";',
		'import { lexer } from "marked";',
		'import { createPortal } from "react-dom";',
		"",
		"const Count = obj({ n: int() });",
		"",
		"export default defineFacet((_host, self) => {",
		"	self.contribute(PageRoot, Page);",
		"});",
		"",
		"function Page() {",
		"	return (",
		"		<ElanorCollapsible.Root>",
		"			<Collapsible.Trigger>",
		"				<LanIcon />",
		"			</Collapsible.Trigger>",
		"			<Collapsible.Panel>",
		'				{lexer("# Title")[0]?.type}',
		'				{checkValue(Count, { n: 1 }) ?? "ok"}',
		"				{createPortal(<em />, document.body)}",
		"			</Collapsible.Panel>",
		"		</ElanorCollapsible.Root>",
		"	);",
		"}",
	].join("\n"),
	"outside.tsx": [
		'import { AbcIcon } from "@earendil-works/pi-roam/v1/web";',
		"",
		"export const icon = <AbcIcon />;",
	].join("\n"),
};
