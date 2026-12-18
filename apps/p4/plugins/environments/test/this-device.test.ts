// This device on the server (`this-device.ts`, `local-mode.ts`, target §7), reached through the keeper as server code
// reaches it: without `PI_ROAM_LOCAL_PI_ENV`, Node with `listFiles` through this machine's daemon
// (`LocalExecutionEnv`; on Windows `DaemonCommandsExecutionEnv`: its commands go through the daemon too); with `PI_ROAM_LOCAL_PI_ENV=1`, wholly
// through the daemon (`RemoteExecutionEnv`: its commands run in the daemon); a daemon that exits before its `hello`
// makes This device `unavailable` for a person holding it, and a working one at the next reach makes it `ready` again;
// with no daemon (`PI_ROAM_PI_ENV_DAEMONS` on an empty directory: the only place then), Node without `listFiles`, and
// under the flag or on Windows the server doesn't start (the environments plugin's setup throws). Its environment's
// programs (`process`) start under the daemon where it has one, under the server without one. The daemon is this
// checkout's (`npm run build:daemon` in packages/env) or `PI_ROAM_PI_ENV_DAEMONS`'s. Its kept terminals go through the
// daemon in every mode that has one, and none on Node without one; a kept terminal's program outlives the keeper's
// connection: the next connection lists it and attaches to it. On Windows the same, but what it can't show there: a
// command's parent (its shells don't name it: `$PPID` reads 1) and a failing daemon (its stand-in is a shell script).
// Windows' LOCALAPPDATA places uploads and scratch only for the profile's own home.
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import {
	type ExecutionEnv,
	LocalExecutionEnv,
	NodeExecutionEnv,
	OneThing,
	piEnvDaemons,
	RemoteExecutionEnv,
	Things,
} from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/p4/v1/testing";
import { deviceRuntime } from "../../../test/device-runtime.ts";
import { closeTerminalScope } from "../../../test/kept-terminals.ts";
import { eventually } from "../../../test/until.ts";
import {
	MachineConnections,
	type MachineHost,
	reachMachine,
	reconnectMachine,
	scratchRootOf,
} from "../contract.server.ts";
import { type MachineId, MachineV1, ThisDevice } from "../contract.ts";
import environmentsServer from "../server.ts";
import { deviceUploads } from "../this-device.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The variables a case sets, put back after it. */
const VARIABLES = ["PI_ROAM_LOCAL_PI_ENV", "PI_ROAM_PI_ENV_DAEMONS"] as const;
const before = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]));

let n: KindServer<typeof ThisDevice> | undefined;
let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-this-device-")));
});

afterEach(async () => {
	await n?.close();
	n = undefined;
	for (const name of VARIABLES) {
		if (before[name] === undefined) delete process.env[name];
		else process.env[name] = before[name];
	}
	await rm(dir, { recursive: true, force: true });
});

/** This machine's daemon, as the base finds it: the test needs one. */
function daemon(): string {
	const found = piEnvDaemons().local;
	assert.ok(
		found !== undefined,
		"no pi-env daemon: set PI_ROAM_PI_ENV_DAEMONS, or run `npm run build:daemon` in packages/env",
	);
	return found;
}

/** The environments plugin's server beside the things plugin's, started with the variables as they are now. */
async function start(): Promise<KindServer<typeof ThisDevice>> {
	const plugin = { name: "pi.environments", root: ROOT, server: environmentsServer };
	n = await kindServer(plugin, ThisDevice, context, [deviceRuntime(dir, () => n!.host)]);
	return n;
}

/** This device's thing on `n`. */
async function thisDevice(server: KindServer<typeof ThisDevice>): Promise<MachineId> {
	const one = await server.host.get(OneThing, { kind: ThisDevice.name }, context);
	const found = await until(one.thing, (thing) => thing !== "", within("This device", context));
	one.release();
	return ids.thing(found, MachineV1);
}

/** This device's host, reached through the keeper as server code reaches it in Pi. */
async function reach(server: KindServer<typeof ThisDevice>): Promise<MachineHost> {
	const things = await server.host.get(Things, {}, context);
	const keep = (await server.host.registry(MachineConnections, context)).value;
	const host = await reachMachine(things, keep, server.pi, await thisDevice(server), context);
	assert.ok(host !== undefined, "This device reached");
	return host;
}

/** The parent process of a program `env` starts (`process`): the server itself, or the daemon (never asked on Windows). */
async function programParent(env: ExecutionEnv): Promise<number> {
	let output = "";
	const started = await env.process!(
		{
			argv: ["sh", "-c", "echo $PPID"],
			onStdout: (bytes) => {
				output += Buffer.from(bytes).toString();
			},
		},
		context,
	);
	assert.ok(started.ok, "the program started");
	assert.equal(await started.value.exited, 0);
	return Number(output.trim());
}

/** A few files under `dir` to list. */
async function tree(): Promise<string> {
	const root = join(dir, "tree");
	await mkdir(join(root, "src"), { recursive: true });
	await writeFile(join(root, "src", "a.ts"), "a");
	await writeFile(join(root, "README.md"), "r");
	return root;
}

/** Whether this machine runs Windows, where some of the cases can't show what they pin (the file's head). */
const WINDOWS = process.platform === "win32";

/** The parent process of a shell `env` runs a command in: the server itself, or the daemon (never asked on Windows). */
async function parentOf(env: ExecutionEnv): Promise<number> {
	const output: string[] = [];
	const ran = await env.exec("echo $PPID", { onOutput: (text) => output.push(text) }, context);
	assert.ok(ran.ok && ran.value.exitCode === 0);
	return Number(output.join("").trim());
}

describe("This device's host", () => {
	it("keeps scratch in a substituted Windows home even when the profile sets LOCALAPPDATA", () => {
		const profile = "C:\\Users\\Ann";
		const env = { LOCALAPPDATA: "D:\\Local" };
		const uploads = deviceUploads("win32", env, "C:\\test\\home", profile);
		assert.equal(scratchRootOf({ uploads }), "C:\\test\\home\\AppData\\Local\\Pi\\scratch");
		assert.equal(deviceUploads("win32", env, profile, profile), "D:\\Local\\Pi\\uploads");
	});

	it("hides Pi's data and state folders as This device spells them: a link to one, its target", async () => {
		// Opus and Astra B, round 1: the backup's check compares placed folders with these, so they are placed too.
		await mkdir(join(dir, "real-data"));
		await symlink(join(dir, "real-data"), join(dir, "data"));
		const { hidden } = await reach(await start());
		assert.deepEqual(hidden, [join(dir, "real-data"), join(dir, "state")], "placed at the connect");
	});

	it(
		"is Node without a daemon (PI_ROAM_PI_ENV_DAEMONS on a directory without one): no listFiles",
		{ skip: WINDOWS },
		async () => {
			process.env.PI_ROAM_PI_ENV_DAEMONS = dir;
			delete process.env.PI_ROAM_LOCAL_PI_ENV;
			const { env, terminals } = await reach(await start());
			assert.equal(terminals, undefined, "no kept terminals without a daemon");
			assert.equal(env.listFiles, undefined, "no listFiles without a daemon");
			assert.ok(env instanceof NodeExecutionEnv && !(env instanceof LocalExecutionEnv), "Node, no daemon");
			assert.equal(await parentOf(env), process.pid);
		},
	);

	it(
		"starts its programs (`env.process`) through the daemon where it has one (MCP servers' programs), on Node without one",
		{ skip: WINDOWS },
		async () => {
			daemon();
			delete process.env.PI_ROAM_LOCAL_PI_ENV;
			assert.notEqual(await programParent((await reach(await start())).env), process.pid, "under the daemon");
			await n?.close();
			process.env.PI_ROAM_PI_ENV_DAEMONS = dir;
			assert.equal(await programParent((await reach(await start())).env), process.pid, "under the server");
		},
	);

	it("is Node with the daemon's listFiles without the flag: commands run in the server's own process tree, on Windows in the daemon", async () => {
		daemon();
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		const { env, terminals } = await reach(await start());
		assert.ok(terminals !== undefined, "kept terminals through the daemon");
		assert.ok(env instanceof LocalExecutionEnv, "Node with the daemon's listing on the server");
		if (!WINDOWS) assert.equal(await parentOf(env), process.pid, "a command runs under the server");
		const listed = await env.listFiles!(await tree(), {}, context);
		assert.ok(listed.ok);
		assert.deepEqual(
			listed.value.entries.map(({ path }) => path),
			["README.md", "src", "src/a.ts"],
		);
	});

	it("is wholly the daemon under PI_ROAM_LOCAL_PI_ENV=1: files and commands go through it", async () => {
		daemon();
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		const { env, terminals } = await reach(await start());
		assert.ok(terminals !== undefined, "kept terminals through the daemon");
		assert.ok(env instanceof RemoteExecutionEnv, "the remote path");
		if (!WINDOWS) assert.notEqual(await parentOf(env), process.pid, "a command runs under the daemon");
		const root = await tree();
		const read = await env.readTextFile(join(root, "src", "a.ts"), context);
		assert.ok(read.ok && read.value === "a");
		assert.ok((await env.listFiles!(root, {}, context)).ok);
	});
});

describe("This device's kept terminals", () => {
	// Text that only a command's output has, not its echo: cmd.exe on Windows, sh elsewhere.
	const shell = WINDOWS
		? { argv: ["cmd.exe"], mark: "set MARK=kept-%COMSPEC:~0,0%21", show: "echo %MARK%", again: "echo still-%MARK%" }
		: { argv: ["/bin/sh"], mark: "MARK=kept-$((20+1))", show: "echo $MARK", again: "echo still-$MARK" };
	it("keep a program across the keeper's connection: the next one lists it and attaches to it", async (test) => {
		daemon();
		const server = await start();
		const scope = `test:${server.pi}`;
		// A timeout can stop the keeper before the case gets to close its terminal.
		test.after(() => closeTerminalScope(scope));
		const { terminals } = await reach(server);
		assert.ok(terminals !== undefined);
		let first = "";
		const opened = await terminals.open({
			cwd: dir,
			argv: shell.argv,
			cols: 80,
			rows: 24,
			keep: { scope, tag: { case: 1 } },
			onData: (bytes) => {
				first += new TextDecoder().decode(bytes);
			},
		});
		const id = opened.kept as string;
		try {
			opened.write(`${shell.mark}\r${shell.show}\r`);
			// The shell ran it before the connection goes: a write still in flight would go with it.
			await eventually(
				() => first,
				(text) => text.includes("kept-21"),
			);
			await server.host.root(async (ctx) => reconnectMachine(await thisDevice(server), ctx), context);
			const again = await reach(server);
			assert.notEqual(again.terminals, terminals, "a new connection");
			const [listed] = await again.terminals!.list(scope);
			assert.deepEqual([listed?.id, listed?.tag, listed?.exitCode], [id, { case: 1 }, null]);
			let output = "";
			const attached = await again.terminals!.attach({
				scope,
				id,
				onData: (bytes) => {
					output += new TextDecoder().decode(bytes);
				},
			});
			attached.write(`${shell.again}\r`);
			await eventually(
				() => output,
				(text) => text.includes("still-kept-21"),
			);
		} finally {
			await (await reach(server)).terminals!.close(scope, id);
		}
	});
});

describe("This device's status", () => {
	const stood = { skip: WINDOWS && "the failing daemon's stand-in is a shell script" };
	it(
		"is unavailable after its daemon failed to start, and ready once it started at the next reach",
		stood,
		async () => {
			const real = daemon();
			const { platform, arch } = process;
			const named = join(dir, "daemons");
			const script = join(named, `pi-env-${platform === "win32" ? "windows" : platform}-${arch}`, "pi-env");
			await mkdir(join(script, ".."), { recursive: true });
			await writeFile(script, "#!/bin/sh\nexit 3\n");
			await chmod(script, 0o755);
			process.env.PI_ROAM_PI_ENV_DAEMONS = named;
			process.env.PI_ROAM_LOCAL_PI_ENV = "1";
			const server = await start();
			const leo = await server.person("Leo");
			const device = await thisDevice(server);
			await server.holding(leo, server.pi, device, async (held, ctx) => {
				assert.equal(held.status.value, "ready", "before any connect");
				await assert.rejects(reach(server), /exited with code 3 before it was ready/);
				await until(held.status, (status) => status === "unavailable", within("unavailable", ctx));
				await writeFile(script, `#!/bin/sh\nexec '${real}' "$@"\n`);
				await reach(server);
				await until(held.status, (status) => status === "ready", within("ready again", ctx));
			});
		},
	);
});

describe("a start that needs a daemon and has none", () => {
	it("refuses the server's start: PI_ROAM_PI_ENV_DAEMONS on a directory without one, PI_ROAM_LOCAL_PI_ENV=1", async () => {
		process.env.PI_ROAM_PI_ENV_DAEMONS = dir;
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		const refused = await start().then(
			() => undefined,
			(error: unknown) => error,
		);
		assert.match(messagesOf(refused), /PI_ROAM_LOCAL_PI_ENV=1 needs a pi-env daemon/, "the server doesn't start");
	});

	it(
		"refuses the server's start on Windows: PI_ROAM_PI_ENV_DAEMONS on a directory without one",
		{ skip: !WINDOWS },
		async () => {
			process.env.PI_ROAM_PI_ENV_DAEMONS = dir;
			delete process.env.PI_ROAM_LOCAL_PI_ENV;
			const refused = await start().then(
				() => undefined,
				(error: unknown) => error,
			);
			assert.match(messagesOf(refused), /on Windows needs a pi-env daemon/, "the server doesn't start");
		},
	);
});

/** The messages of `error` and its causes, one per line: a load's failure wraps the setup's. */
function messagesOf(error: unknown): string {
	const lines: string[] = [];
	for (let at = error; at instanceof Error; at = at.cause) lines.push(at.message);
	return lines.join("\n");
}
