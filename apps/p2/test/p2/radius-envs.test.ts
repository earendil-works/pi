// Machines running `pi-env agent`, reached through Radius (envs.json type `radius`): configuration, the client channel
// to the machine with the fake relay (radius-fixture.ts) and a stand-in machine serving a real `pi-env serve`
// (radius-machine.ts), the owner's machines listed as environments, enrollment and removal, sessions whose tools, workspace, terminal and MCP
// servers run there, and the ports tool keeping forwards on the machine.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { ToolResultMessage } from "@earendil-works/pi-ai";
import type { ConversationView } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT, type Ref } from "@p2/app/v1";
import { WebSocket } from "ws";
import { CHAT_PARTICIPANT, Chat } from "../../plugins/chat/contract.ts";
import { envRevision, machineEnvName, parseEnvs, validateEnv } from "../../plugins/envs/config.ts";
import { connectionRevision } from "../../plugins/envs/connection-revision.ts";
import { Envs } from "../../plugins/envs/contract.ts";
import { radiusEnvConnection } from "../../plugins/envs/radius-env.ts";
import { remoteSession } from "../../plugins/envs/remote-env.ts";
import { MCP_OWNER, Mcp } from "../../plugins/mcp/contract.ts";
import { PORTS_OWNER, Ports } from "../../plugins/ports/contract.ts";
import { listMachineForwards } from "../../plugins/ports/machine-forwards.ts";
import { SESSIONS_OWNER, Sessions } from "../../plugins/sessions/contract.ts";
import { SessionStatus } from "../../plugins/status/contract.ts";
import { Terminals } from "../../plugins/terminals/contract.ts";
import type { TerminalEvent } from "../../plugins/terminals/protocol.ts";
import { Workspace } from "../../plugins/workspace/contract.ts";
import { writeRadiusConfig } from "../../src/runtime/radius-config.ts";
import { holdWith, poll, startFixture, until } from "./helpers.ts";
import { fakeRadius } from "./radius-fixture.ts";
import { fakeMachine } from "./radius-machine.ts";

/** The daemon the stand-in machine serves channels with: `PI_ENV_DAEMON`, else the debug build of packages/env. */
const DAEMON =
	process.env.PI_ENV_DAEMON ??
	fileURLToPath(new URL("../../../../packages/env/daemon/target/debug/pi-env", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../fixtures/mcp-server.mjs", import.meta.url));
const SERVER = "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b";

const results = (view: ConversationView | null | undefined, tool: string): ToolResultMessage[] =>
	(view?.entries ?? []).flatMap((entry) =>
		(entry.model ?? []).filter(
			(message): message is ToolResultMessage => message.role === "toolResult" && message.toolName === tool,
		),
	);
const text = (result: ToolResultMessage | undefined) =>
	(result?.content ?? []).flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");

test("a Radius machine's configuration: its server ID, shell settings, revisions; sessions are lazy", () => {
	const config = { type: "radius" as const, server: SERVER, shellEnv: { B: "2", A: "1" } };
	assert.deepEqual(parseEnvs(JSON.stringify({ hand: config })), { hand: config });
	for (const server of ["", "6F1C2A9E-3B4D-4E5F-8A7B-9C0D1E2F3A4B", "not-a-uuid", `${SERVER}x`])
		assert.throws(() => validateEnv({ type: "radius", server }), /configuration/);
	assert.throws(() => validateEnv({ type: "radius", server: SERVER, host: "box" }), /configuration/);
	assert.equal(envRevision(config), envRevision({ ...config, shellEnv: { A: "1", B: "2" } }));
	assert.equal(connectionRevision({ hand: config }, config), envRevision(config));
	// A sandbox needs an SSH host: a Radius machine is not one.
	assert.throws(
		() => parseEnvs(JSON.stringify({ hand: config, box: { type: "gondolin", host: "hand" } })),
		/not an SSH environment/,
	);
	const session = remoteSession("/nonexistent", "hand", config, "/work");
	assert.equal(session.env.cwd, "/work", "constructing a session on a machine never connects");
	session.connection.close();
});

test("a machine's environment name: Radius's name as an environment name, unique", () => {
	const none = () => false;
	assert.equal(machineEnvName("Mario's Laptop", none), "mario-s-laptop");
	assert.equal(machineEnvName(undefined, none), "machine");
	assert.equal(machineEnvName("---", none), "machine");
	// `local:` paths mean this device: a machine never takes that name.
	assert.equal(machineEnvName("Local", none), "local-2");
	const taken = new Set(["desk", "desk-2", "a".repeat(32)]);
	assert.equal(
		machineEnvName("Desk", (name) => taken.has(name)),
		"desk-3",
	);
	assert.equal(
		machineEnvName("a".repeat(40), (name) => taken.has(name)),
		`${"a".repeat(30)}-2`,
	);
});

test("every machine of the owner at Radius is an environment: listed, removed there, removed here", async (t) => {
	process.env.P2_RADIUS = "0";
	t.after(() => delete process.env.P2_RADIUS);
	const radius = await fakeRadius({ channels: true });
	t.after(() => radius.close());
	const fixture = await startFixture();
	t.after(() => fixture.close());
	const envs = await holdWith(fixture.browser(), Envs, {});
	await writeRadiusConfig(fixture.dataDir, {
		gateway: radius.gateway,
		serverId: randomUUID(),
		credential: { type: "oauth", access: "fixture-token", refresh: "unused", expires: Date.now() + 3_600_000 },
	});
	const [laptop, desk, old, gpu] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
	radius.addMachine(laptop, "Mario's Laptop");
	radius.addMachine(desk, "desk");
	radius.addMachine(old, "desk");
	await envs.save({ name: "desk", config: { type: "ssh", host: "desk.example" } }, BACKGROUND_CONTEXT);
	const listing = await envs.refreshMachines({}, BACKGROUND_CONTEXT);
	assert.equal(listing.kind === "listed" && listing.machines.length, 3);
	// Named after Radius's names; a name in use gets a suffix.
	assert.deepEqual(await names(envs), [
		["desk-2", desk],
		["desk-3", old],
		["mario-s-laptop", laptop],
	]);
	// Removed at Radius (the shell's Remove): its environment goes with the next listing.
	radius.removeMachine(old);
	await envs.refreshMachines({}, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), [
		["desk-2", desk],
		["mario-s-laptop", laptop],
	]);
	// Removed here: removed at Radius too, so no listing brings it back.
	await envs.delete({ name: "desk-2" }, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), [["mario-s-laptop", laptop]]);
	const after = await envs.refreshMachines({}, BACKGROUND_CONTEXT);
	assert.deepEqual(after.kind === "listed" && after.machines.map((machine) => machine.server), [laptop]);
	// A machine Radius no longer has is removed here all the same.
	radius.removeMachine(laptop);
	await envs.delete({ name: "mario-s-laptop" }, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), []);
	// An SSH environment switched to its machine's agent is that machine's only environment.
	radius.addMachine(gpu, "gpu");
	await envs.save({ name: "gpu", config: { type: "ssh", host: "gpu.example" } }, BACKGROUND_CONTEXT);
	await envs.refreshMachines({}, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), [["gpu-2", gpu]]);
	await envs.save({ name: "gpu", config: { type: "radius", server: gpu } }, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), [["gpu", gpu]]);
	assert.equal((await envs.list(BACKGROUND_CONTEXT)).find((env) => env.name === "desk")?.config.type, "ssh");
});

/** A machine for `onMachine`: up and connected to the relay as server `server`. */
type Machine = {
	readonly server: string;
	/** Whether it proxies forward channels to its ports (the stand-in does not). */
	readonly proxies: boolean;
	close(): void;
};

test(
	"a session on a Radius machine runs its tools, workspace, terminal, MCP servers and forwards there",
	{
		timeout: 180_000,
		skip: existsSync(DAEMON) ? false : `no pi-env daemon at ${DAEMON} (npm run build:daemon in packages/env)`,
	},
	async (t) => {
		await onMachine(t, async (radius, envs) => {
			const token = radius.addMachine(SERVER, "Laptop");
			assert.deepEqual(await envs.refreshMachines({}, BACKGROUND_CONTEXT), {
				kind: "listed",
				machines: [{ server: SERVER, name: "Laptop", status: "offline", lastSeenAt: new Date(0).toISOString() }],
			});
			const enrollment = await envs.enroll({ name: "laptop" }, BACKGROUND_CONTEXT);
			assert.equal(enrollment.code, "CODE-1");
			assert.match(enrollment.install.sh, /--code CODE-1$/);
			assert.deepEqual(radius.enrollments, [{ name: "laptop" }]);
			// Listed, the machine is an environment named after it; saved under another name, it is that one only.
			assert.deepEqual(await names(envs), [["laptop", SERVER]]);
			await envs.save({ name: "hand", config: { type: "radius", server: SERVER } }, BACKGROUND_CONTEXT);
			assert.deepEqual(await names(envs), [["hand", SERVER]]);
			const offline = await envs.test({ name: "hand" }, BACKGROUND_CONTEXT);
			assert(!offline.ok);
			assert.match(offline.error, /Machine "hand" is not connected to Radius/);
			const machine = await fakeMachine({ gateway: radius.gateway, serverId: SERVER, token, daemon: DAEMON });
			await radius.machine(SERVER);
			return { server: SERVER, proxies: false, close: () => machine.close() };
		});
	},
);

/** Runs `program` to its end without blocking this process, whose fake Radius it may need; `input` on its stdin. */
function run(
	program: string,
	args: string[],
	input: string,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(program, args, { stdio: "pipe" });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.on("error", reject);
		child.on("close", (status) => resolve({ status, stdout, stderr }));
		child.stdin.end(input);
	});
}

/** Whether `DAEMON` is a build with `pi-env agent` (the Rust agent of packages/env/daemon). */
const agent = existsSync(DAEMON) && spawnSync(DAEMON, ["status", "--state", tmpdir()]).status === 0;

test(
	"a real pi-env agent, installed with an enrollment code from the Envs sheet, serves a session through the relay",
	{ timeout: 180_000, skip: agent ? false : `no pi-env build with the agent at ${DAEMON} (npm run build:daemon)` },
	async (t) => {
		await onMachine(t, async (radius, envs) => {
			const enrollment = await envs.enroll({ name: "hand" }, BACKGROUND_CONTEXT);
			const state = await mkdtemp(join(tmpdir(), "p2-agent-"));
			t.after(() => rm(state, { recursive: true, force: true }));
			// As install.sh runs it, without a service: the binary copies itself into the state directory.
			const installed = await run(
				DAEMON,
				[
					"install",
					"--gateway",
					enrollment.gateway,
					"--name",
					"hand",
					"--code-stdin",
					"--state",
					state,
					"--no-service",
				],
				`${enrollment.code}\n`,
			);
			assert.equal(installed.status, 0, installed.stderr);
			const answer = JSON.parse(installed.stdout.trim().split("\n").at(-1) ?? "") as {
				server_id: string;
				service: string;
			};
			assert.equal(answer.service, "none");
			const child = spawn(join(state, "bin", "pi-env"), ["agent", "--state", state], { stdio: "ignore" });
			const stopped = new Promise((resolve) => child.once("exit", resolve));
			t.after(async () => {
				child.kill();
				await stopped;
			});
			await radius.machine(answer.server_id);
			const listing = await envs.refreshMachines({}, BACKGROUND_CONTEXT);
			assert(listing.kind === "listed");
			assert.deepEqual(
				listing.machines.map((machine) => [machine.server, machine.name, machine.status]),
				[[answer.server_id, "hand", "online"]],
			);
			// The enrolled machine is environment "hand" without anyone saving it.
			assert.deepEqual(await names(envs), [["hand", answer.server_id]]);
			return { server: answer.server_id, proxies: true, close: () => child.kill() };
		});
	},
);

/**
 * A p2 server signed in to the fake Radius, with `start`'s machine saved as environment `hand`: its test, directories,
 * a session's tools, workspace, MCP server and terminal there, the ports tool and the Ports sheet keeping forwards on
 * the machine (and a forward relayed to a web server there), archiving closing them, and the machine going offline.
 */
async function onMachine(
	t: TestContext,
	start: (radius: Awaited<ReturnType<typeof fakeRadius>>, envs: Ref<typeof Envs>) => Promise<Machine>,
): Promise<void> {
	// The brain stays off: the machine is reached with the owner's sign-in alone.
	process.env.P2_RADIUS = "0";
	t.after(() => delete process.env.P2_RADIUS);
	const radius = await fakeRadius({ channels: true });
	t.after(() => radius.close());
	const fixture = await startFixture();
	t.after(() => fixture.close());
	const p2 = randomUUID();
	const owner = fixture.browser();
	const envs = await holdWith(owner, Envs, {});
	// Not signed in to Radius: no machines.
	assert.deepEqual(await envs.refreshMachines({}, BACKGROUND_CONTEXT), { kind: "signedOut" });
	await writeRadiusConfig(fixture.dataDir, {
		gateway: radius.gateway,
		serverId: p2,
		credential: { type: "oauth", access: "fixture-token", refresh: "unused", expires: Date.now() + 3_600_000 },
	});
	const machine = await start(radius, envs);
	t.after(() => machine.close());
	// Listing again never adds the machine a second time.
	await envs.refreshMachines({}, BACKGROUND_CONTEXT);
	assert.deepEqual(await names(envs), [["hand", machine.server]]);
	// What the machine's agent keeps, read over a connection of p2's own.
	const direct = radiusEnvConnection(fixture.dataDir, "hand", { type: "radius", server: machine.server });
	t.after(() => direct.close());
	const kept = async () =>
		(await listMachineForwards(async (op, json) => (await direct.request(op, json)).json)).forwards;
	// A web server on the machine (this one), for a forward.
	const web = createServer((request, response) => {
		response.writeHead(200, { "content-type": "text/plain" });
		response.end(`hello from ${request.url}`);
	});
	await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
	t.after(
		() =>
			new Promise((resolve) => {
				web.closeAllConnections();
				web.close(resolve);
			}),
	);
	const webPort = (web.address() as AddressInfo).port;
	const tested = await envs.test({ name: "hand" }, BACKGROUND_CONTEXT);
	assert(tested.ok, tested.ok ? "" : tested.error);
	assert.equal(tested.home, homedir());
	assert.equal((await envs.listDirectory({ env: "hand", path: "~" }, BACKGROUND_CONTEXT)).path, homedir());

	// MCP servers of the owner's mcp.json follow sessions to the machine.
	await writeFile(
		join(fixture.dataDir, "mcp.json"),
		JSON.stringify({ mcpServers: { files: { command: process.execPath, args: [FIXTURE] } } }),
	);
	const cwd = join(fixture.workspace, "on-hand");
	await mkdir(cwd);
	const sessions = await holdWith(owner, Sessions, {}, ...SESSIONS_OWNER);
	const session = await sessions.create({ env: "hand", cwd, title: "On the hand" }, BACKGROUND_CONTEXT);
	assert.equal(session.env, "hand");
	const chat = await holdWith(owner, Chat, { session: session.id, conversation: 1 }, ...CHAT_PARTICIPANT);
	await chat.send({ text: "write", requestId: "hand-write" }, BACKGROUND_CONTEXT);
	await until(chat.view, (view) => results(view, "write").length > 0, 60_000);
	assert.equal(await readFile(join(cwd, "created.txt"), "utf8"), "before\n");
	await chat.send({ text: "bash", requestId: "hand-bash" }, BACKGROUND_CONTEXT);
	const ran = await until(chat.view, (view) => results(view, "bash").length > 0, 60_000);
	assert.equal(text(results(ran, "bash")[0]).trim(), await realpath(cwd));
	const workspace = owner.hold(Workspace, { session: session.id, conversation: 1 }, BACKGROUND_CONTEXT);
	const file = await workspace.query({ kind: "file", path: "created.txt" }, BACKGROUND_CONTEXT);
	assert(file.kind === "file" && file.text === "before\n");
	workspace.release();
	const mcp = await holdWith(owner, Mcp, {}, ...MCP_OWNER);
	const instances = await until(
		mcp.instances,
		(list) =>
			list?.some(
				(instance) =>
					instance.server === "files" && instance.location?.env === "hand" && instance.status === "connected",
			) ?? false,
		60_000,
	);
	assert.deepEqual(instances.find((instance) => instance.location?.env === "hand")?.runsOn, { env: "hand" });
	mcp.release();

	// A terminal of the session opens on the machine.
	const terminals = owner.hold(Terminals, { session: session.id, view: randomUUID() }, BACKGROUND_CONTEXT);
	const { token: grant } = await terminals.channel({}, BACKGROUND_CONTEXT);
	const socket = new WebSocket(
		`ws://127.0.0.1:${fixture.server.port}/terminal?${new URLSearchParams({ token: grant })}`,
		{
			headers: { Cookie: fixture.owner.cookie },
		},
	);
	const events: TerminalEvent[] = [];
	const output: Buffer[] = [];
	socket.on("message", (bytes, binary) => {
		if (binary) output.push(Buffer.from(bytes as Buffer));
		else events.push(JSON.parse(bytes.toString()) as TerminalEvent);
	});
	socket.on("error", () => {});
	try {
		await new Promise<void>((resolve, reject) => {
			socket.once("open", resolve);
			socket.once("error", reject);
		});
		await terminals.open({ cols: 60, rows: 12, conversation: 1 }, BACKGROUND_CONTEXT);
		await poll(() => events.some((event) => event.type === "attached" || event.type === "error"), 30_000);
		const attached = events.find((event) => event.type === "attached");
		assert(attached?.type === "attached", JSON.stringify(events));
		assert.equal(attached.terminal.env, "hand");
		socket.send(Buffer.from("printf 'HAND_TERMINAL_%s\\n' sentinel\r"));
		await poll(() => Buffer.concat(output).toString("utf8").includes("HAND_TERMINAL_sentinel"), 30_000);
		await terminals.close({ force: true }, BACKGROUND_CONTEXT);
	} finally {
		socket.close();
		await terminals.restartHost({}, BACKGROUND_CONTEXT).catch(() => {});
		terminals.release();
	}

	// The ports tool keeps the session's forwards on the machine, tagged with this server and the session.
	const status = await holdWith(owner, SessionStatus, {}, "statuses");
	let serial = 0;
	const call = async (query: object) => {
		await until(status.statuses, (statuses) => statuses?.[session.id]?.tasks === 0, 60_000);
		const count = results(chat.view.value, "ports").length;
		await chat.send(
			{ text: `ports ${JSON.stringify(query)}`, requestId: `hand-ports-${++serial}` },
			BACKGROUND_CONTEXT,
		);
		return results(await until(chat.view, (view) => results(view, "ports").length > count, 60_000), "ports").at(-1)!;
	};
	const opened = await call({ action: "open", port: webPort, name: "web" });
	assert.equal(opened.isError, false, text(opened));
	assert.match(
		text(opened),
		new RegExp(
			`Forwarded port ${webPort}, private: https://fwd--0123456789abcdef0123456789abcdef--[0-9a-z]+\\.rdtun\\.com/`,
		),
	);
	assert.deepEqual(
		(await kept()).map((forward) => [forward.port, forward.name, forward.tag]),
		[[webPort, "web", { p2, session: session.id }]],
	);
	// Radius relays the forward's origin to the machine, which proxies it to the port there; anonymous visitors only
	// reach public forwards.
	const forwardId = (await kept())[0]!.id;
	if (machine.proxies) {
		const relayed = await radius.forward(machine.server, forwardId, "/page");
		assert.equal(relayed.status, 200);
		assert.equal(relayed.body.toString("utf8"), "hello from /page");
		assert.equal((await radius.forward(machine.server, forwardId, "/page", { anonymous: true })).status, 404);
	}
	assert.equal((await call({ action: "open", port: webPort, public: true })).isError, false);
	if (machine.proxies)
		assert.equal((await radius.forward(machine.server, forwardId, "/open", { anonymous: true })).status, 200);
	assert.equal((await kept()).length, 1, "opening a forwarded port again updates it");
	assert.equal((await kept())[0]?.public, true);
	// The owner adding the same port updates the session's forward, which stays the session's.
	const ownerAdded = await (await holdWith(owner, Ports, {}, ...PORTS_OWNER)).machineAdd(
		{ env: "hand", port: webPort, name: "site" },
		BACKGROUND_CONTEXT,
	);
	assert.deepEqual(
		ownerAdded.forwards.map((forward) => [forward.port, forward.name, forward.session]),
		[[webPort, "site", session.id]],
	);
	assert.deepEqual(
		(await kept()).map((forward) => forward.tag),
		[{ p2, session: session.id }],
	);
	// The owner sees and changes the machine's forwards in the Ports sheet.
	const ports = await holdWith(owner, Ports, {}, ...PORTS_OWNER);
	const listed = await ports.machine({ env: "hand" }, BACKGROUND_CONTEXT);
	assert.equal(listed.forwards[0]?.sessionTitle, "On the hand");
	assert.match(listed.forwards[0]?.publicUrl ?? "", /^https:\/\/pub--/);
	await ports.machineAdd({ env: "hand", port: 8080 }, BACKGROUND_CONTEXT);
	const added = (await kept()).find((forward) => forward.port === 8080)!;
	assert.equal(added.tag, undefined);
	await ports.machineSetPublic({ env: "hand", id: added.id, public: true }, BACKGROUND_CONTEXT);
	assert.equal((await kept()).find((forward) => forward.port === 8080)?.public, true);
	await ports.machineRemove({ env: "hand", id: added.id }, BACKGROUND_CONTEXT);
	assert(!(await kept()).some((forward) => forward.port === 8080));
	await call({ action: "open", port: 3000 });
	assert.match(text(await call({ action: "close", port: 3000 })), /Stopped forwarding port 3000/);
	ports.release();
	// Archiving the session closes its forwards on the machine.
	chat.release();
	await sessions.archive({ id: session.id }, BACKGROUND_CONTEXT);
	await poll(async () => (await kept()).length === 0, 30_000);
	status.release();

	// The machine going offline fails what needs it, and never runs anything here instead.
	machine.close();
	await poll(async () => !(await envs.test({ name: "hand" }, BACKGROUND_CONTEXT)).ok, 30_000);
	const offline = await envs.test({ name: "hand" }, BACKGROUND_CONTEXT);
	assert(!offline.ok);
	assert.match(offline.error, /Machine "hand" is not connected to Radius/);
	// Removed at Radius: p2 says so, and keeps the environment while a session (archived too) works there.
	radius.removeMachine(machine.server);
	const removed = await envs.test({ name: "hand" }, BACKGROUND_CONTEXT);
	assert(!removed.ok);
	assert.match(removed.error, /Machine "hand" was removed from Radius \(404/);
	assert.deepEqual(await envs.refreshMachines({}, BACKGROUND_CONTEXT), { kind: "listed", machines: [] });
	assert.deepEqual(await names(envs), [["hand", machine.server]]);
}

/** The Radius machines among the environments: each name with its server. */
async function names(envs: Ref<typeof Envs>): Promise<[string, string][]> {
	return (await envs.list(BACKGROUND_CONTEXT)).flatMap((env) =>
		env.config.type === "radius" ? [[env.name, env.config.server] as [string, string]] : [],
	);
}
