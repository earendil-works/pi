// What the tests of the whole share besides `/v1/testing`'s `testServer`: the probe's directory (a plugin under test
// that drives a session's worker), the agents probe's (the route's `SessionAccess` as a test sets it, in the sessions
// plugin's place), which built-ins to leave out (`onlyBuiltIns`, `signInBuiltIns`, `harnessBuiltIns`, `WITHOUT_APPS`),
// a test person, letting a principal in on a session (`letIn`), a worker plugin serving one value (`constantPlugin`), a single-file
// server plugin contributing a script of a page with no sign-in (`scriptPlugin`) and the page's HTML (`pageHtml`), a
// server starting in the test's process with the server's own facets (`starting`) and a facet holding its start
// (`held`), and for launched processes (the command's and the release's tests, the bench) a foreground `pi-roam server`
// (`launch`, `launchPi`), a process's children (`childrenOf`), whether a process lives (`alive`) and when it started
// (`startOf`, to kill only that one), a temporary home short enough for a Pi's sockets (`temporaryHome`) with an
// environment for it (`homeEnv`, `envWithHome`, `withoutXdg`), the short link of a Pi's long socket paths removed
// (`removeShortLink`), and a file written with its folders (`written`).

import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { globSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
	type Context,
	contribute,
	defineFacet,
	type Host,
	type PiRoamPrincipal,
	plugin,
	Session,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { ids, type ServerError, type TestServerOptions } from "@earendil-works/pi-roam/v1/testing";
import { startOf as liveStart } from "../scripts/test-temp.ts";
import { FACET_CACHE } from "../src/api/v1/testing/facet-cache.ts";
import { HOST_EXPORTS } from "../src/api/v1/testing/host-exports.ts";
import { builtInRoot, MEMO, omittedNames } from "../src/api/v1/testing/test-server.ts";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import {
	DEFAULT_PI,
	type FileKind,
	inOneDirectory,
	type PiDirs,
	piDirsOn,
	pisDirsOn,
	XDG_VARIABLES,
} from "../src/files.ts";
import { PLUGINS, WORKER } from "../src/install.ts";
import { MAX_SOCKET_PATH_BYTES, shortLink, supervisorSocket } from "../src/local-socket.ts";
import { NO_PLUGIN_POLICY } from "../src/plugin-policy.ts";
import { SERVER_MODULE, type ServerEnd, type ServerOptions, startServer } from "../src/server.ts";
import { compiledCodeApart } from "./case-end.ts";
import { ProbeAgents } from "./plugins/probe/contract.ts";
import { alive } from "./program.ts";

export { alive };

/**
 * A new temporary home (a real path) named `prefix…`, where a Pi's data directory leaves its sockets room without a
 * short link (`local-socket.ts`), which would stay in the user's link folder after the case: on macOS in `/tmp`, since
 * its own temporary folder (`/private/var/folders/…/T`, 57 bytes) leaves `supervisor.sock` too few of the 103 bytes a
 * socket path may have.
 */
export async function temporaryHome(prefix: string): Promise<string> {
	return realpath(await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), prefix)));
}

/**
 * Removes the short link a Pi with the data directory `dataDir` bound its sockets through (`local-socket.ts`), if its
 * socket paths were too long for one; it would stay in the user's link folder after the case.
 */
export async function removeShortLink(dataDir: string): Promise<void> {
	if (Buffer.byteLength(supervisorSocket(dataDir)) > MAX_SOCKET_PATH_BYTES)
		await rm(await shortLink(dataDir), { force: true });
}

/** The directories of the Pi `name` (the default one unless given) of a temporary home `home` on this platform. */
export function piDirsIn(home: string, name = DEFAULT_PI): PiDirs {
	return piDirsOn(process.platform, {}, home, name);
}

/** The folders the Pis of a temporary home `home` keep their files in on this platform. */
export function pisDirsIn(home: string): Readonly<Record<FileKind, string>> {
	return pisDirsOn(process.platform, {}, home);
}

/** Writes `text` to `path`, its folders made first. */
export async function written(path: string, text: string): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
}

/**
 * This process's environment with the home `home` and no `XDG_VARIABLES`, for `pi-roam` launched on a temporary home:
 * the machine's own XDG directories are never touched. On Windows the home is `USERPROFILE` (Node's `homedir()`), and a
 * Pi's folders other than its config are `LOCALAPPDATA`'s: it is dropped, so the folders are the home's own, as
 * `piDirsIn` has them (else a case would list, and stop, the person's own Pis). Windows reads a variable's name in any
 * case (`LocalAppData` is `LOCALAPPDATA` there): inherited ones go whatever their case.
 */
export function envWithHome(home: string): NodeJS.ProcessEnv {
	const kept = Object.entries(process.env).filter(([name]) => !HOME_VARIABLES.has(name.toUpperCase()));
	return withoutXdg({ ...Object.fromEntries(kept), HOME: home, USERPROFILE: home });
}

/** The variables that name a home or its app data folders, by their names in upper case. */
const HOME_VARIABLES = new Set(["HOME", "USERPROFILE", "LOCALAPPDATA"]);

/** `env` with its `XDG_VARIABLES` removed (`process.env` itself too: a test's process then uses its home's defaults). */
export function withoutXdg(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	for (const name of Object.values(XDG_VARIABLES)) delete env[name];
	return env;
}

/** The probe (`test/plugins/probe/`): a test server's plugin under test (`testServer({ plugins: [PROBE] })`). */
export const PROBE = fileURLToPath(new URL("./plugins/probe/", import.meta.url));

/**
 * The agents probe (`test/plugins/agents-probe/`): `SessionAccess` from the probe's answers (`letIn`, `shut`), in the
 * sessions plugin's place: `testServer({ plugins: [PROBE, AGENTS_PROBE], leaveOut: WITHOUT_SESSIONS })`.
 */
export const AGENTS_PROBE = fileURLToPath(new URL("./plugins/agents-probe/", import.meta.url));

/**
 * What a test server with the agents probe leaves out: the sessions plugin, the other server of `SessionAccess`, and
 * the plugins that build on it: the coding plugin (its project kind reads the sessions plugin's nearest defaults) and
 * search (it contributes to the sessions plugin's `SessionRemoved`, which no plugin would serve then).
 */
export const WITHOUT_SESSIONS = ["sessions", "coding", "search"] as const;

/**
 * What a page with no built-in app leaves out: Home and the coding app (global apps: home draws the first in plugin
 * order where no default is set) and the onboarding, which contributes Home's parts; with the coding app the plugins contributing to its registries (a contribution to a
 * registry no plugin serves is reported on the page), the plugins that read the environments plugin's machine
 * connections on the server (the backup and Files: an object of theirs held waits for that registry and
 * is reported once it waited long), the SSH hosts, Radius machines, terminals and port forwards, which contribute to its
 * machine registries, and Auth and the MCP servers (which contribute their flow to Auth).
 */
export const WITHOUT_APPS = [
	"home",
	"onboarding",
	"coding",
	"sessions",
	"tools",
	"auth",
	"providers",
	"environments",
	"ssh",
	"prompt",
	"backup",
	"files",
	"radius",
	"terminals",
	"ports",
	"mcp",
] as const;

/**
 * The built-in folders the base can't run without (ERNDL-1842's derivation): sign-in authenticates every link, the
 * chrome fills the page's root, things draws the base's page components, the host bridge uncovers the page in an app's
 * window, control serves the owner's plugin state and apply, runner starts every session's worker.
 */
export const REQUIRED_BUILT_INS = ["sign-in", "chrome", "things", "host-bridge", "control", "runner"] as const;

/** `testServer`'s `leaveOut` to keep only the built-in folders named, none for `onlyBuiltIns()`. */
export function onlyBuiltIns(...keep: string[]): string[] {
	// Each built-in has a manifest at its folder's top. Don't count unrelated directories in a checkout.
	const names = globSync("*/plugin.json", { cwd: PLUGINS }).map(dirname);
	for (const name of keep) assert.ok(names.includes(name), `onlyBuiltIns: no built-in plugin ${name}`);
	return names.filter((name) => !keep.includes(name));
}

/**
 * `testServer`'s `leaveOut` for a real sign-in and the built-ins under test.
 * - sign-in contributes to backup (`RestoreCarryOvers`), whose targets read environments (`MachineConnections`)
 *   and radius (`RadiusAccess`).
 * - radius contributes to ports (`ForwardCarriers`), mcp (`McpSignInSources`), sign-in (`SignInProviders`),
 *   auth (`CredentialFlows`) and providers (`ModelDefinitions`).
 * - providers needs auth, backup, secrets (`Secrets`) and shell-env (`ShellVariableFollowers`).
 */
export function signInBuiltIns(...tested: string[]): string[] {
	return onlyBuiltIns(
		"providers",
		"auth",
		"backup",
		"secrets",
		"shell-env",
		"environments",
		"radius",
		"ports",
		"mcp",
		"sign-in",
		...tested,
	);
}

/**
 * `testServer`'s `leaveOut` for `testHarness` with `TEST_MODEL_PROVIDER` and the built-ins under test.
 * Providers serves the faux provider's interface; sessions makes the harness's workspace, and contributes to files
 * (`PlaceFolders`); the harness's server seeds code mode and the places and things tools and keeps every tool switches
 * kind's switches.
 */
export function harnessBuiltIns(...tested: string[]): string[] {
	return signInBuiltIns("sessions", "files", "harness", ...tested);
}

/** A person the tests sign in as. */
export const ANN: PiRoamPrincipal = { kind: "person", person: ids.person("ann"), name: "Ann" };

/**
 * Lets `principal` in on session `session`'s agent thing on the server `host` (the agents probe's `SessionAccess`), so
 * the route admits it to that session's worker; `ticks` default to Read and Send.
 */
export function letIn(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	principal: PiRoamPrincipal,
	context: Context,
	ticks: readonly string[] = ["read", "send"],
): Promise<null> {
	return host.root(
		async (ctx) =>
			(await ctx.get(ProbeAgents, {})).letIn({ session, callerKey: callerKey(principal), ticks: [...ticks] }, ctx),
		context,
	);
}

/** Takes `principal` out of session `session`'s agent thing again: the route cuts its holds on the worker off. */
export function shut(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	principal: PiRoamPrincipal,
	context: Context,
): Promise<null> {
	return host.root(
		async (ctx) => (await ctx.get(ProbeAgents, {})).shut({ session, callerKey: callerKey(principal) }, ctx),
		context,
	);
}

/** Whether `pid` is still running: on POSIX, signal 0 also finds a zombie until its parent reaps it. */
export function runningProcess(pid: number): boolean {
	return process.platform === "win32" ? alive(pid) : liveStart(pid) !== undefined;
}

/** A `pi-roam server` launched in the foreground: its pid and port, once it printed them. */
export type Launched = {
	readonly pid: number;
	readonly port: number;
	readonly dataDir: string;
	/** The environment it was launched with: a restart of it passes the same (its `HOME`). */
	readonly env: NodeJS.ProcessEnv;
	/** Its exit code once it exited (`null` when a signal ended it). */
	readonly exited: Promise<number | null>;
	/** Sends it `signal` unless it exited: never to another process that has its pid by now. */
	kill(signal: NodeJS.Signals): void;
	stop(): Promise<void>;
};

/**
 * This process's environment with `HOME` a new folder of case `t`'s own (removed after it) and no `XDG_VARIABLES`, for a
 * launched `pi-roam`: its This device's home (`os.homedir()` reads `HOME`), and the machine's own XDG directories never
 * touched. One per case: a restart in the case passes the same.
 */
export async function homeEnv(t: { after(fn: () => Promise<void>): void }): Promise<NodeJS.ProcessEnv> {
	const home = await temporaryHome("pi-roam-home-");
	t.after(() => rm(home, { recursive: true, force: true }));
	return envWithHome(home);
}

/**
 * Launches `pi-roam server` on `dataDir` (`--dir`) on a free port, `command` being Node's arguments that run `pi-roam`
 * (a checkout's `COMMAND`, or an installed release's `pi-roam.js`), with `env` (`homeEnv`'s: its `HOME` the case's own,
 * so the server's This device never works in the real home); resolves once it printed its port. `stderr` gets its
 * standard error (this process's by default).
 */
export async function launch(
	command: readonly string[],
	dataDir: string,
	env: NodeJS.ProcessEnv,
	options: { readonly stderr?: (text: string) => void } = {},
): Promise<Launched> {
	return launchWith(command, ["--dir", dataDir], dataDir, env, options);
}

/**
 * Launches `pi-roam server` as `launch` does, on the Pi named `name` (`--pi`) of the home in `env`, whose data
 * directory is `dataDir`.
 */
export function launchPi(
	command: readonly string[],
	name: string,
	dataDir: string,
	env: NodeJS.ProcessEnv,
): Promise<Launched> {
	return launchWith(command, ["--pi", name], dataDir, env, {});
}

/**
 * Launches `pi-roam server` with the options `pi` that name the Pi whose data directory is `dataDir` (see `launch`).
 */
async function launchWith(
	command: readonly string[],
	pi: readonly string[],
	dataDir: string,
	env: NodeJS.ProcessEnv,
	options: { readonly stderr?: (text: string) => void },
): Promise<Launched> {
	const child = spawn(process.execPath, [...command, "server", ...pi, "--port", "0"], {
		stdio: ["ignore", "pipe", options.stderr === undefined ? "inherit" : "pipe"],
		env,
	});
	child.stderr?.on("data", (chunk: Buffer) => options.stderr?.(chunk.toString()));
	const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
	const port = await new Promise<number>((resolve, reject) => {
		let out = "";
		child.stdout?.on("data", (chunk: Buffer) => {
			out += chunk.toString();
			// The whole line: a chunk may end inside the number.
			const found = /port (\d+)(?:\.|\n)/.exec(out);
			if (found !== null) resolve(Number(found[1]));
		});
		child.once("exit", (code) => reject(new Error(`pi-roam server exited with ${code}`)));
	});
	// Node signals a child only until it reaped its exit.
	return {
		pid: child.pid!,
		port,
		dataDir,
		env,
		exited,
		kill: (signal) => void child.kill(signal),
		stop: () => stop(child),
	};
}

/** Stops `child` with `SIGTERM` and waits for its exit. */
async function stop(child: ChildProcess): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise((resolve) => child.once("exit", resolve));
	child.kill("SIGTERM");
	await exited;
}

/**
 * When process `pid` started (its start time in `/proc/<pid>/stat`), which a later process given the same pid does not
 * share; `undefined` when it is gone or the system has no `/proc` (a cleanup then leaves it to `pi-roam stop`).
 */
export async function startOf(pid: number): Promise<string | undefined> {
	const stat = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => undefined);
	// The fields after the command's closing parenthesis, from the third (the state) on: the start time is the 22nd.
	return stat?.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
}

/** The children of process `pid`, each with its command line (`/proc/*\/stat`: Android has no `children` file). */
export async function childrenOf(pid: number): Promise<{ readonly pid: number; readonly args: readonly string[] }[]> {
	const children: { pid: number; args: string[] }[] = [];
	for (const entry of await readdir("/proc")) {
		if (!/^\d+$/.test(entry)) continue;
		// A process may exit while it is read: it is none of the children then.
		const stat = await readFile(`/proc/${entry}/stat`, "utf8").catch(() => "");
		if (Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) !== pid) continue;
		const command = await readFile(`/proc/${entry}/cmdline`, "utf8").catch(() => "");
		children.push({ pid: Number(entry), args: command.split("\0").filter((arg) => arg !== "") });
	}
	return children;
}

/** A test plugin's `plugin.json` naming it `name` (version 1.0.0, its name its title). */
export function manifestOf(name: string): string {
	return JSON.stringify({ name, version: "1.0.0", title: name, description: `The test plugin ${name}.` });
}

/**
 * The path of plugin `name`'s file `file` in `root` (a facet: `web.tsx`), its folder made and its `plugin.json`
 * (`manifestOf(name)`) written when it has none: a plugin is a folder with its manifest.
 */
export async function pluginFile(root: string, name: string, file: string): Promise<string> {
	const manifest = join(root, name, "plugin.json");
	await mkdir(dirname(manifest), { recursive: true });
	await writeFile(manifest, manifestOf(name), { flag: "wx" }).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== "EEXIST") throw error;
	});
	return join(root, name, file);
}

/** The contract of a plugin `constantPlugin` writes: one value on a session's worker. */
export function constantContract(name: string) {
	return plugin(name).remote(name, {
		version: 1,
		params: { session: SessionId },
		hostAddress: ({ session }) => Session({ session }),
		state: { value: str() },
	});
}

/**
 * The source of worker plugin `name`'s facet (`<name>/worker.ts` beside `manifestOf(name)`, written into a root) serving
 * `constantContract(name)` with `value`: a test writes it again with another value and applies it.
 */
export function constantPlugin(name: string, value: string): string {
	return `import {
	constant,
	defineFacet,
	plugin,
	Session,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
const Constant = plugin(${JSON.stringify(name)}).remote(${JSON.stringify(name)}, {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	state: { value: str() },
});
export default defineFacet((host) => {
	host.serve(Constant, () => ({ value: constant(${JSON.stringify(value)}) }));
});
`;
}

/** The plugin `name` of the user's root, which contributes `source` as a head script run `when` it says. */
export function scriptPlugin(name: string, source: string, when: "always" | "signedOut" = "signedOut"): string {
	return `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
export default defineFacet((host) => {
	contribute(host, "${name}.script", (self) => self.contribute(PageHeadScripts, { source: ${JSON.stringify(source)}, when: ${JSON.stringify(when)} }));
});
`;
}

/** The page's HTML of the server on `port` as a request without a sign-in gets it: a page, or the test fails. */
export async function pageHtml(port: number): Promise<string> {
	const response = await fetch(`http://127.0.0.1:${port}/`);
	assert.equal(response.status, 200, "a page");
	return response.text();
}

/**
 * The status of `GET <path>` (`/` by default) sent to `address`:`port` with `Host: host` and `headers` ("200", "403"),
 * or the connection's error code ("ECONNREFUSED").
 */
export function statusAt(
	address: string,
	port: number,
	host: string,
	options: { readonly headers?: Readonly<Record<string, string>>; readonly path?: string } = {},
): Promise<string> {
	const { headers = {}, path = "/" } = options;
	return new Promise((resolve) => {
		const sent = request({ host: address, port, path, headers: { host, ...headers } }, (answer) => {
			answer.resume();
			resolve(String(answer.statusCode));
		});
		sent.on("error", (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
		sent.end();
	});
}

/** One of this machine's IPv4 addresses that is not loopback, if it has one: another interface a server may listen on. */
export const OTHER_ADDRESS = Object.values(networkInterfaces())
	.flat()
	.find((each) => each !== undefined && each.family === "IPv4" && !each.internal)?.address;

/** Facets of the server's own, loaded with its plugins. */
export type Facets = readonly { name: string; facet: ReturnType<typeof defineFacet> }[];

/**
 * A server starting on a new data directory with the built-in plugins (`builtIn`: Pi Roam's own, or a copy a case
 * edits), `facets`, and the data directory's user root (`plugins`, not required) holding `plugins`' files, listening on
 * `port` (0: a free one; at `options.host`, with `options.publicHosts` admitted), This device's home a folder of the
 * case's own; what its `onStop` and `onError` heard. Shares `testServer`'s page memo and facet cache, with the same
 * `leaveOut` and `bases` choices.
 */
export async function starting(
	t: TestContext,
	facets: Facets = [],
	plugins: Readonly<Record<string, string>> = {},
	builtIn = PLUGINS,
	port = 0,
	options: Pick<TestServerOptions, "leaveOut" | "bases"> & Pick<ServerOptions, "host" | "publicHosts"> = {},
) {
	const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-server-"));
	// This device's home, a folder of the case's own: nothing the server does reaches the real home.
	const home = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-server-home-")));
	await compiledCodeApart(dataDir);
	const root = join(dataDir, "plugins");
	await mkdir(root, { recursive: true });
	for (const [file, source] of Object.entries(plugins)) await written(join(root, file), source);
	const ends: ServerEnd[] = [];
	const errors: ServerError[] = [];
	const config = await openConfig(await configPlaces(dataDir, NO_ADMIN), context);
	const started = startServer(
		{
			dirs: inOneDirectory(dataDir),
			config,
			home,
			policy: NO_PLUGIN_POLICY,
			// The Pi's own plugin root is `inOneDirectory`'s (`root`).
			shipped: [await builtInRoot(builtIn, options.leaveOut, context)],
			omitted: await omittedNames(builtIn, options.leaveOut ?? []),
			bases: options.bases === "installed" ? { kind: "installed" } : { kind: "recorded", bootstrap: SERVER_MODULE },
			memo: MEMO,
			...(FACET_CACHE === undefined ? {} : { facetCache: FACET_CACHE }),
			port,
			...(options.host === undefined ? {} : { host: options.host }),
			...(options.publicHosts === undefined ? {} : { publicHosts: options.publicHosts }),
			version: "test",
			worker: WORKER,
			facets,
			// The test process's reads of the host packages' names, as every test server shares them.
			hostExports: HOST_EXPORTS,
			onStop: (end) => void ends.push(end),
			supervised: false,
			failedStarts: [],
			// No case reaches pi.dev.
			modelCatalogOrigin: null,
			onError: (error) => void errors.push(error),
		},
		context,
	);
	t.after(async () => {
		await (await started.catch(() => undefined))?.close(context);
		await rm(dataDir, { recursive: true, force: true });
		await rm(home, { recursive: true, force: true });
	});
	return { started, dataDir, home, ends, errors };
}

/** A core facet whose open holds until `gate` resolves (`entered` once it holds): the start waits on it. */
export function held(entered: PromiseWithResolvers<void>, gate: PromiseWithResolvers<void>) {
	return defineFacet((host) =>
		contribute(host, "test.gated", (self) => {
			self.open(
				async () => {
					entered.resolve();
					await gate.promise;
					return null;
				},
				() => {},
			);
		}),
	);
}
