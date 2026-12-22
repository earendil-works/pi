// `pi-env agent` against a fake Radius (fixtures/agent-relay.ts): enrollment and refresh, env channels running pi-env
// sessions, the forward operations and proxy, reconnecting, replacement and revocation; installing again (no
// downgrade, no restart without a change), managers and an app's service, and uninstalling (unregistering at the
// gateway).

import { type ChildProcess, spawn } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { type AddressInfo, createServer as createNetServer, type Socket } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { getOrThrow } from "@earendil-works/pi-durable/env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Connection } from "../src/connection.ts";
import { RemoteExecutionEnv } from "../src/remote-env.ts";
import { daemon } from "./daemon.ts";
import { FakeRelay, forwardOrigin, MEMBER, OWNER, PUBLIC_ORIGIN } from "./fixtures/agent-relay.ts";
import { acceptUpgrade, offeredProtocols } from "./fixtures/agent-ws.ts";

const context = BACKGROUND_CONTEXT;
const bridge = resolve(import.meta.dirname, "fixtures/agent-bridge.ts");
const cleanups: (() => void)[] = [];
afterAll(() => {
	for (const cleanup of cleanups.reverse()) cleanup();
});

function stateDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-env-agent-"));
	cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

/** The agent's waits (retries, heartbeat tick, local connect timeout, close wait) at a tenth of their real time. */
const AGENT_ENV = { ...process.env, PI_ENV_AGENT_TIME_SCALE: "0.1" };

/** Run a setup command of the daemon; resolves with its output and exit code. */
function cli(
	args: string[],
	input = "",
	env: NodeJS.ProcessEnv = AGENT_ENV,
): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((done) => {
		const child = spawn(daemon, args, { stdio: ["pipe", "pipe", "pipe"], env });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.on("close", (code) => done({ code: code ?? -1, stdout, stderr }));
		// A command may exit before reading its input (`status` never does): the pipe then breaks, and what the command
		// did is in its exit code and output, which the test checks. Any other error of the pipe fails the run.
		child.stdin.on("error", (error: NodeJS.ErrnoException) => {
			if (error.code !== "EPIPE") done({ code: -1, stdout, stderr: `${stderr}${error.message}` });
		});
		child.stdin.end(input);
	});
}

function lastJson(stdout: string): Record<string, unknown> {
	const lines = stdout.trim().split("\n");
	return JSON.parse(lines[lines.length - 1] as string) as Record<string, unknown>;
}

/** A running `pi-env agent`; killed when the tests end. */
function startAgent(state: string, ...args: string[]): { child: ChildProcess; log: () => string } {
	const child = spawn(daemon, ["agent", "--state", state, ...args], {
		stdio: ["ignore", "ignore", "pipe"],
		env: AGENT_ENV,
	});
	let log = "";
	child.stderr?.on("data", (chunk: Buffer) => {
		log += chunk.toString("utf8");
	});
	cleanups.push(() => child.kill("SIGKILL"));
	return { child, log: () => log };
}

async function until<T>(
	check: () => T | undefined | false | Promise<T | undefined | false>,
	what: string,
	timeoutMs = 15_000,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await check();
		if (value) return value;
		if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
		await new Promise((resume) => setTimeout(resume, 50));
	}
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

type Answer = { status?: number; headers?: Record<string, string>; body: Buffer | string; delayMs?: number };

/** A local HTTP server for forwards: answers with what it received, or as `routes` say. */
async function localServer(
	routes: (request: IncomingMessage, body: Buffer) => Answer | undefined = () => undefined,
): Promise<{ server: Server; port: number; requests: string[] }> {
	const requests: string[] = [];
	const server = createServer((request, response) => {
		requests.push(`${request.method} ${request.url}`);
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			const body = Buffer.concat(chunks);
			const answer = routes(request, body) ?? {
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					method: request.method,
					url: request.url,
					headers: request.headers,
					length: body.length,
				}),
			};
			setTimeout(() => {
				response.writeHead(answer.status ?? 200, answer.headers ?? {});
				response.end(answer.body);
			}, answer.delayMs ?? 0);
		});
	});
	server.on("upgrade", (request, socket, head) => {
		const protocols = offeredProtocols(request);
		const peer = acceptUpgrade(request, socket, head, protocols[0]);
		peer.send(JSON.stringify({ protocols, headers: request.headers, url: request.url }));
		peer.onMessage((message) => {
			if ("text" in message && message.text.startsWith("close:")) peer.close(Number(message.text.slice(6)), "bye");
			else peer.send("text" in message ? `echo:${message.text}` : message.binary);
		});
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	cleanups.push(() => {
		server.closeAllConnections();
		server.close();
	});
	return { server, port: (server.address() as AddressInfo).port, requests };
}

describe.skipIf(process.platform === "win32")("pi-env agent", () => {
	let relay: FakeRelay;
	let state: string;
	let agent: ReturnType<typeof startAgent>;

	beforeAll(async () => {
		relay = await new FakeRelay().start();
		cleanups.push(() => relay.close());
		state = stateDir();
	});

	describe("enrollment", () => {
		it("installs without a service: enrolls by code, copies the binary, writes the state", async () => {
			const code = relay.code();
			const result = await cli(
				[
					"install",
					"--gateway",
					relay.url,
					"--code-stdin",
					"--name",
					"test machine",
					"--state",
					state,
					"--no-service",
				],
				`${code}\n`,
			);
			expect(result.code, result.stderr).toBe(0);
			const output = lastJson(result.stdout);
			expect(output).toMatchObject({
				server_id: relay.serverId,
				organization_id: OWNER.organization_id,
				public_origin: PUBLIC_ORIGIN,
				service: "none",
				linger: null,
				changed: true,
				binary: "replaced",
			});
			expect(output.notes).toEqual([expect.stringContaining("The service was skipped (--no-service)")]);
			expect(statSync(state).mode & 0o777).toBe(0o700);
			expect(relay.serverId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
			expect(relay.tokenRequests.at(-1)).toMatchObject({ code, name: "test machine", server_id: relay.serverId });
			expect(result.stderr).toContain("nohup");
			expect(result.stderr).not.toContain("No user service manager");
			const binary = join(state, "bin", "pi-env");
			expect(statSync(binary).mode & 0o111).not.toBe(0);
			expect(readFileSync(binary).equals(readFileSync(daemon))).toBe(true);
			const config = JSON.parse(readFileSync(join(state, "agent.json"), "utf8"));
			expect(config).toMatchObject({
				gateway: relay.url,
				serverId: relay.serverId,
				organizationId: OWNER.organization_id,
				principalId: OWNER.id,
				publicOrigin: PUBLIC_ORIGIN,
				name: "test machine",
				service: { kind: "none" },
			});
			expect(statSync(join(state, "credentials.json")).mode & 0o777).toBe(0o600);
			// Already enrolled: the server and credentials stay, nothing is requested.
			const requests = relay.tokenRequests.length;
			const again = await cli(["install", "--state", state, "--no-service"]);
			expect(again.code, again.stderr).toBe(0);
			expect(lastJson(again.stdout).server_id).toBe(relay.serverId);
			expect(relay.tokenRequests.length).toBe(requests);
		});

		it("refuses a used code", async () => {
			const fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			const code = fake.code();
			expect((await cli(["enroll", "--gateway", fake.url, "--code", code, "--state", stateDir()])).code).toBe(0);
			const used = await cli(["enroll", "--gateway", fake.url, "--code", code, "--state", stateDir()]);
			expect(used.code).toBe(1);
			expect(used.stderr).toContain("invalid_grant");
		});

		it("redeems a code with the machine's server ID, a bound one, or a new one", async () => {
			const fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			const dir = stateDir();
			const enroll = (code: string, at = dir) =>
				cli(["enroll", "--gateway", fake.url, "--code", code, "--state", at]);
			const redeemed = () => fake.tokenRequests.map((request) => request.server_id);
			expect((await enroll(fake.code())).code).toBe(0);
			const first = fake.serverId as string;
			// A re-enroll code for this machine keeps its server ID: one request.
			fake.tokenRequests.length = 0;
			const again = await enroll(fake.reenrollCode(first));
			expect(again.code, again.stderr).toBe(0);
			expect(lastJson(again.stdout).server_id).toBe(first);
			expect(redeemed()).toEqual([first]);
			// An ordinary code refuses the enrolled ID: the machine gets a new one.
			fake.tokenRequests.length = 0;
			const fresh = await enroll(fake.code());
			expect(fresh.code, fresh.stderr).toBe(0);
			const second = lastJson(fresh.stdout).server_id as string;
			expect(second).not.toBe(first);
			expect(redeemed()).toEqual([first, second]);
			expect(fresh.stderr).toContain(`server ID changes from ${first} to ${second}`);
			expect(JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")).serverId).toBe(second);
			// Without state, a re-enroll code names the machine it is bound to.
			fake.tokenRequests.length = 0;
			const other = stateDir();
			const bound = await enroll(fake.reenrollCode(first), other);
			expect(bound.code, bound.stderr).toBe(0);
			expect(lastJson(bound.stdout).server_id).toBe(first);
			expect(redeemed()).toHaveLength(2);
			expect(redeemed()[1]).toBe(first);
			// A machine with another ID takes the bound one as well.
			fake.tokenRequests.length = 0;
			const switched = await enroll(fake.reenrollCode(second), other);
			expect(lastJson(switched.stdout).server_id).toBe(second);
			expect(redeemed()).toEqual([first, second]);
		});

		it("refuses http:// gateways other than loopback ones", async () => {
			const refused = await cli([
				"enroll",
				"--gateway",
				"http://radius.example",
				"--code",
				"X",
				"--state",
				stateDir(),
			]);
			expect(refused.code).toBe(1);
			expect(refused.stderr).toContain("http:// is only for localhost");
			// An agent whose state names such a gateway does not start either.
			const dir = stateDir();
			writeFileSync(
				join(dir, "agent.json"),
				JSON.stringify({ gateway: "http://10.0.0.1:8787", serverId: "s", organizationId: "o", principalId: "p" }),
			);
			writeFileSync(
				join(dir, "credentials.json"),
				JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: Date.now() + 86_400_000 }),
			);
			const agent = await cli(["agent", "--state", dir]);
			expect(agent.code).toBe(1);
			expect(agent.stderr).toContain("http:// is only for localhost");
		});

		it("enrolls through the device flow without a code", async () => {
			const fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			const child = spawn(daemon, ["enroll", "--gateway", fake.url, "--state", stateDir()], {
				stdio: ["ignore", "pipe", "pipe"],
			});
			let stderr = "";
			let stdout = "";
			child.stderr.on("data", (chunk: Buffer) => {
				stderr += chunk.toString("utf8");
			});
			child.stdout.on("data", (chunk: Buffer) => {
				stdout += chunk.toString("utf8");
			});
			const exited = new Promise<number | null>((done) => child.on("close", done));
			await until(() => stderr.includes("ABCD-EFGH"), "the device code");
			expect(stderr).toContain(`${fake.url}/pair/ABCD-EFGH`);
			fake.deviceApproved = true;
			expect(await exited).toBe(0);
			expect(lastJson(stdout)).toMatchObject({ server_id: fake.serverId, organization_id: OWNER.organization_id });
		});
	});

	describe("relay host", () => {
		beforeAll(async () => {
			const connected = relay.waitForHost();
			agent = startAgent(state);
			await connected;
		}, 30_000);

		it("connects with its token, the host protocol, replace and its name", async () => {
			const connect = relay.connects.at(-1);
			expect(connect?.serverId).toBe(relay.serverId);
			expect(connect?.protocol).toBe("pi-server.host.v5");
			expect(connect?.query.get("replace")).toBe("1");
			expect(connect?.query.get("name")).toBe("test machine");
			const status = await until(async () => {
				const result = lastJson((await cli(["status", "--state", state])).stdout);
				return (result.relay as { relay?: string } | null)?.relay === "connected" ? result : undefined;
			}, "status connected");
			expect(status).toMatchObject({
				enrolled: true,
				serverId: relay.serverId,
				gateway: relay.url,
				service: { kind: "none" },
			});
		});

		it("serves a pi-env session over an env channel", async () => {
			const connection = new Connection({ command: [process.execPath, bridge, relay.clientUrl("owner")] });
			cleanups.push(() => connection.close());
			const info = await connection.info();
			expect(info.features).toContain("forwards");
			expect(info.features).toContain("process");
			const cwd = realpathSync(stateDir());
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:agent", cwd });
			getOrThrow(await env.writeFile("hello.txt", "through the relay", context));
			expect(readFileSync(join(cwd, "hello.txt"), "utf8")).toBe("through the relay");
			expect(getOrThrow(await env.readTextFile("hello.txt", context))).toBe("through the relay");
			let output = "";
			const result = await env.exec(
				[process.execPath, "-e", "process.stdout.write(process.cwd() + ':' + 'x'.repeat(200000))"],
				{
					onOutput: (text: string) => {
						output += text;
					},
				},
				context,
			);
			expect(getOrThrow(result).exitCode).toBe(0);
			expect(output).toBe(`${cwd}:${"x".repeat(200_000)}`);
			const listing = getOrThrow(await env.listFiles(".", {}, context));
			expect(listing.entries).toEqual([{ path: "hello.txt", kind: "file" }]);
		});

		it("kills what a session started when its channel ends", async () => {
			const connection = new Connection({ command: [process.execPath, bridge, relay.clientUrl("owner")] });
			const cwd = stateDir();
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:agent-kill", cwd });
			const running = env.exec(
				[
					process.execPath,
					"-e",
					"require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)",
				],
				{},
				context,
			);
			const pid = Number(
				await until(() => existsSync(join(cwd, "pid")) && readFileSync(join(cwd, "pid"), "utf8"), "the pid"),
			);
			expect(alive(pid)).toBe(true);
			connection.close();
			await running.catch(() => {});
			await until(() => !alive(pid), "the command to be killed");
		}, 30_000);

		it("keeps a session's commands running when another channel ends", async () => {
			const start = async (name: string) => {
				const connection = new Connection({ command: [process.execPath, bridge, relay.clientUrl("owner")] });
				const cwd = stateDir();
				const env = new RemoteExecutionEnv({ connection, id: `pi-env:agent-${name}`, cwd });
				const running = env.exec(
					[
						process.execPath,
						"-e",
						"require('fs').writeFileSync('pid', String(process.pid)); setInterval(() => {}, 1000)",
					],
					{},
					context,
				);
				const pid = Number(
					await until(() => existsSync(join(cwd, "pid")) && readFileSync(join(cwd, "pid"), "utf8"), "the pid"),
				);
				return { connection, env, running, pid };
			};
			const [first, second] = await Promise.all([start("first"), start("second")]);
			first.connection.close();
			await first.running.catch(() => {});
			await until(() => !alive(first.pid), "the first command to be killed");
			expect(alive(second.pid)).toBe(true);
			const echo = await second.env.exec(
				[process.execPath, "-e", "process.stdout.write('still here')"],
				{},
				context,
			);
			expect(getOrThrow(echo).exitCode).toBe(0);
			second.connection.close();
			await second.running.catch(() => {});
			await until(() => !alive(second.pid), "the second command to be killed");
		}, 30_000);

		it("manages forwards over an env channel", async () => {
			const connection = new Connection({ command: [process.execPath, bridge, relay.clientUrl("owner")] });
			cleanups.push(() => connection.close());
			const tag = { p2: "instance", session: "s1" };
			const set = await connection.request("forwardSet", { port: 5173, name: "vite", tag });
			const forward = set.json.forward as Record<string, unknown>;
			expect(forward).toMatchObject({ port: 5173, name: "vite", public: false, tag });
			expect(forward.id).toMatch(/^[a-z0-9]{10}$/);
			expect(forward.url).toBe(
				PUBLIC_ORIGIN.replace("https://", "https://fwd--").replace(".rdtun", `--${forward.id}.rdtun`),
			);
			const again = await connection.request("forwardSet", { port: 5173, tag, public: true });
			expect((again.json.forward as Record<string, unknown>).id).toBe(forward.id);
			expect((again.json.forward as Record<string, unknown>).publicUrl).toBe(
				PUBLIC_ORIGIN.replace("https://", "https://pub--").replace(".rdtun", `--${forward.id}.rdtun`),
			);
			const list = await connection.request("forwards", {});
			expect(list.json).toMatchObject({ origin: PUBLIC_ORIGIN, forwards: [{ id: forward.id, public: true }] });
			const saved = JSON.parse(readFileSync(join(state, "forwards.json"), "utf8"));
			expect(saved.forwards).toEqual([{ id: forward.id, port: 5173, name: "vite", public: true, tag }]);
			expect((await connection.request("forwardRemove", { tag })).json).toEqual({ removed: 1 });
			expect((await connection.request("forwards", {})).json.forwards).toEqual([]);
			await expect(connection.request("forwardSet", { port: 70_000 })).rejects.toMatchObject({ code: "EINVAL" });
		});

		it("refuses channels of anyone but the owner, and channels without a valid head", async () => {
			expect((await relay.openChannel({ principal: MEMBER })).refused).toBe(1008);
			expect((await relay.openChannel({})).refused).toBe(1008);
			// A browser's WebSocket to the machine's own origin, with the owner's cookie, is not a client channel.
			const browser = await relay.openChannel({
				principal: OWNER,
				publicOrigin: PUBLIC_ORIGIN,
				request: { method: "GET", path: "/", headers: [["Origin", PUBLIC_ORIGIN]] },
			});
			expect(browser.refused).toBe(1008);
			expect((await relay.openChannel({ principal: OWNER, publicOrigin: PUBLIC_ORIGIN })).refused).toBe(1008);
			const noHead = await relay.openChannel({ principal: OWNER });
			noHead.channel?.send(JSON.stringify({ type: "pi-env", token: "NOT-HEX" }));
			expect((await noHead.channel?.closed)?.code).toBe(1008);
			const textAfter = await relay.openChannel({ principal: OWNER });
			textAfter.channel?.send(JSON.stringify({ type: "pi-env", token: "abc123" }));
			const first = await textAfter.channel?.next();
			expect(first && "binary" in first && first.binary.toString()).toBe("PI-ENV abc123\n");
			textAfter.channel?.send("text is not allowed after the head");
			expect((await textAfter.channel?.closed)?.code).toBe(1008);
		});

		it("answers the owner's requests to the machine's own origin with 404", async () => {
			const result = await relay.http({ principal: OWNER, path: "/" });
			expect(result.status).toBe(404);
			expect(result.body.toString()).toBe("This machine runs pi-env without Pi.\n");
			expect((await relay.http({ principal: MEMBER, path: "/" })).closed).toBe(1008);
		});
	});

	describe("forward proxy", () => {
		let connection: Connection;
		const forwards: Record<string, string> = {};
		let echoRequests: string[] = [];

		async function forward(port: number, isPublic = false): Promise<string> {
			const reply = await connection.request("forwardSet", {
				port,
				public: isPublic,
				tag: { test: port, isPublic },
			});
			return (reply.json.forward as { id: string }).id;
		}

		beforeAll(async () => {
			await relay.waitForHost(true);
			connection = new Connection({ command: [process.execPath, bridge, relay.clientUrl("owner")] });
			cleanups.push(() => connection.close());
			const echo = await localServer((request, body): Answer | undefined => {
				if (request.url === "/redirect")
					return { status: 302, headers: { location: `http://localhost:${echoPort}/next?a=1` }, body: "" };
				if (request.url === "/big") return { headers: { "content-type": "application/octet-stream" }, body: big };
				if (request.url === "/upload") return { body: `${body.length}:${body.equals(upload)}` };
				if (request.url === "/slow") return { body: "slow", delayMs: 300 };
				if (request.url === "/hold") return { body: "held", delayMs: 1500 };
				if (request.url === "/status-999") return { status: 999, body: "odd" };
				// An app that echoes the request into a header, as redirects with a return URL do.
				if (request.url?.startsWith("/echo-header/"))
					return { headers: { "x-echo": (request.url ?? "").repeat(3) }, body: "" };
				return undefined;
			});
			const echoPort = echo.port;
			echoRequests = echo.requests;
			forwards.echo = await forward(echoPort);
			forwards.public = await forward(echoPort, true);
			const closed = await localServer();
			const closedPort = closed.port;
			await new Promise<void>((done) => closed.server.close(() => done()));
			forwards.nothing = await forward(closedPort);
			forwards.nothingPort = String(closedPort);
			forwards.echoPort = String(echoPort);
		}, 30_000);

		/** An anonymous WebSocket channel to `forward`, once visitors have a free slot. */
		function admittedVisit(forward: string) {
			return until(async () => {
				const result = await relay.openChannel({ forward, request: { method: "GET", path: "/", headers: [] } });
				return result.channel ? result : undefined;
			}, "a free visitor slot");
		}

		const big = Buffer.alloc(3 * 1024 * 1024 + 7);
		for (let index = 0; index < big.length; index++) big[index] = (index * 31) % 251;
		const upload = Buffer.alloc(1024 * 1024 + 3, 7);

		it("relays a request to the forward's port with the local Host and Origin", async () => {
			const origin = PUBLIC_ORIGIN.replace("https://", "https://fwd--").replace(
				".rdtun",
				`--${forwards.echo}.rdtun`,
			);
			const result = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				path: "/path?q=1",
				headers: [
					["Origin", origin],
					["Cookie", "a=b"],
					["Host", "ignored"],
				],
			});
			expect(result.status).toBe(200);
			const seen = JSON.parse(result.body.toString());
			expect(seen).toMatchObject({ method: "GET", url: "/path?q=1", length: 0 });
			expect(seen.headers).toMatchObject({
				host: `localhost:${forwards.echoPort}`,
				origin: `http://localhost:${forwards.echoPort}`,
				cookie: "a=b",
				"x-forwarded-host": new URL(origin).host,
				"x-forwarded-proto": "https",
			});
		});

		it("streams bodies both ways within the credit window", async () => {
			const window = 64 * 1024;
			const download = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				path: "/big",
				window,
				creditDelayMs: 2,
			});
			expect(download.status).toBe(200);
			expect(download.body.equals(big)).toBe(true);
			expect(download.maxOutstanding).toBeLessThanOrEqual(window);
			const sent = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				method: "POST",
				path: "/upload",
				headers: [["content-length", String(upload.length)]],
				body: upload,
				window,
			});
			expect(sent.body.toString()).toBe(`${upload.length}:true`);
			const chunked = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				method: "PUT",
				path: "/upload",
				body: upload,
				window,
			});
			expect(chunked.body.toString()).toBe(`${upload.length}:true`);
		});

		it("frames request bodies so nothing reaches the local server as a request of its own", async () => {
			// Without a length, every method but GET and HEAD sends its body chunked.
			const deleted = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				method: "DELETE",
				path: "/d",
				body: Buffer.alloc(1000, 1),
			});
			expect(JSON.parse(deleted.body.toString())).toMatchObject({ method: "DELETE", length: 1000 });
			// Nothing beyond Content-Length is written.
			const smuggled = Buffer.from("hello" + "GET /smuggled HTTP/1.1\r\nHost: x\r\n\r\n");
			const overlong = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				method: "POST",
				path: "/short",
				headers: [["Content-Length", "5"]],
				body: smuggled,
			});
			expect(overlong.closed).toBeDefined();
			// A GET without a length has no body: body frames end the channel.
			const get = await relay.http({ principal: OWNER, forward: forwards.echo, path: "/slow", body: smuggled });
			expect(get.closed).toBeDefined();
			expect(get.status).toBeUndefined();
			await new Promise((resume) => setTimeout(resume, 400));
			expect(echoRequests).not.toContain("GET /smuggled");
		});

		it("refuses requests that do not fit in a request head", async () => {
			const invalid = [
				{ path: "/a b" },
				{ path: "/a\r\nX: y" },
				{ method: "get", path: "/" },
				{ path: "/", headers: [["X-Test", "a\r\nInjected: yes"]] as [string, string][] },
				{ path: "/", headers: [["Bad Name", "a"]] as [string, string][] },
				{ path: "/", headers: [["X-Test", "a\u0000b"]] as [string, string][] },
				{
					method: "POST",
					path: "/",
					headers: [
						["Content-Length", "5"],
						["Content-Length", "6"],
					] as [string, string][],
				},
				{ method: "POST", path: "/", headers: [["Content-Length", "5x"]] as [string, string][] },
			];
			const before = echoRequests.length;
			for (const request of invalid) {
				const result = await relay.http({ principal: OWNER, forward: forwards.echo, ...request });
				expect(result.status, JSON.stringify(request)).toBe(400);
			}
			expect(echoRequests.length).toBe(before);
		});

		it("points redirects to the local address at the public origin", async () => {
			const result = await relay.http({ principal: OWNER, forward: forwards.echo, path: "/redirect" });
			expect(result.status).toBe(302);
			const location = result.headers.find(([name]) => name.toLowerCase() === "location")?.[1];
			const origin = PUBLIC_ORIGIN.replace("https://", "https://fwd--").replace(
				".rdtun",
				`--${forwards.echo}.rdtun`,
			);
			expect(location).toBe(`${origin}/next?a=1`);
		});

		it("serves anonymous visitors only public forwards; unknown forwards are 404", async () => {
			expect((await relay.http({ forward: forwards.public, path: "/" })).status).toBe(200);
			const hidden = await relay.http({ forward: forwards.echo, path: "/" });
			expect(hidden.status).toBe(404);
			expect(hidden.body.toString()).toBe("This port forward does not exist (any more).\n");
			expect((await relay.http({ principal: OWNER, forward: "unknown123", path: "/" })).status).toBe(404);
			expect((await relay.http({ principal: MEMBER, forward: forwards.echo, path: "/" })).closed).toBe(1008);
		});

		it("answers 502 when nothing listens on the port", async () => {
			const result = await relay.http({ principal: OWNER, forward: forwards.nothing, path: "/" });
			expect(result.status).toBe(502);
			expect(result.body.toString()).toBe(`Nothing is listening on port ${forwards.nothingPort} of this machine.\n`);
		});

		it("answers 502 for response heads Radius would refuse, keeping the host socket", async () => {
			const host = await relay.waitForHost(true);
			const connects = relay.connects.length;
			const odd = await relay.http({ principal: OWNER, forward: forwards.echo, path: "/status-999" });
			expect(odd.status).toBe(502);
			expect(odd.body.toString()).toContain("cannot be passed on");
			// An anonymous visitor makes the app echo 3 × 8 KiB into a header.
			const path = `/echo-header/${"%22".repeat(2700)}`;
			const huge = await relay.http({ forward: forwards.public, path });
			expect(huge.status).toBe(502);
			const ordinary = await relay.http({ forward: forwards.public, path: "/echo-header/short" });
			expect(ordinary.status).toBe(200);
			expect(relay.host).toBe(host);
			expect(relay.connects.length).toBe(connects);
		});

		it("refuses the owner's WebSockets from foreign pages and posts from other Radius pages", async () => {
			const socket = (principal: typeof OWNER | undefined, origin: string) =>
				relay.openChannel({
					...(principal ? { principal } : {}),
					forward: forwards.public,
					request: { method: "GET", path: "/", headers: [["origin", origin]] },
				});
			const otherRadiusPage = "https://pub--someone--else12345.rdtun.test";
			expect((await socket(OWNER, "https://example.com")).refused).toBe(1008);
			expect((await socket(OWNER, otherRadiusPage)).refused).toBe(1008);
			// The machine's other forwards may (a front end on one port, its back end on another).
			const sibling = await socket(OWNER, forwardOrigin("sibling123"));
			expect(sibling.channel).toBeDefined();
			sibling.channel?.close();
			// Anonymous channels carry no credentials: their origin grants nothing and is not checked.
			const anonymous = await socket(undefined, "https://example.com");
			expect(anonymous.channel).toBeDefined();
			anonymous.channel?.close();
			const post = (origin: string) =>
				relay.http({
					principal: OWNER,
					forward: forwards.echo,
					method: "POST",
					path: "/",
					headers: [
						["origin", origin],
						["content-length", "0"],
					],
				});
			const refused = await post(otherRadiusPage);
			expect(refused.status).toBe(403);
			expect(refused.body.toString()).toBe("This page may not send requests to this port forward.\n");
			// OAuth form_post callbacks and payment redirects post from other sites.
			expect((await post("https://accounts.example.com")).status).toBe(200);
			const get = await relay.http({
				principal: OWNER,
				forward: forwards.echo,
				path: "/",
				headers: [["origin", otherRadiusPage]],
			});
			expect(get.status).toBe(200);
		});

		it("serves anonymous visitors at most 8 WebSockets at a time, never counting the owner's", async () => {
			const visit = () =>
				relay.openChannel({ forward: forwards.public, request: { method: "GET", path: "/", headers: [] } });
			// Visits of earlier tests end a moment after their channels closed.
			const visits = [];
			for (let index = 0; index < 8; index++) visits.push(await admittedVisit(forwards.public as string));
			expect((await visit()).refused).toBe(1008);
			const owner = await relay.openChannel({
				principal: OWNER,
				forward: forwards.public,
				request: { method: "GET", path: "/", headers: [] },
			});
			expect(owner.channel).toBeDefined();
			owner.channel?.close();
			visits[0]?.channel?.close();
			const next = await admittedVisit(forwards.public as string);
			for (const result of [...visits, next]) result.channel?.close();
		}, 30_000);

		it("ends visitors' channels when their forward stops being public or is removed", async () => {
			const tag = { test: "visitors" };
			const opened = await connection.request("forwardSet", { port: Number(forwards.echoPort), public: true, tag });
			const id = (opened.json.forward as { id: string }).id;
			const socket = await admittedVisit(id);
			const held = relay.http({ forward: id, path: "/hold" });
			const owner = relay.http({ principal: OWNER, forward: id, path: "/hold" });
			await until(() => echoRequests.filter((request) => request === "GET /hold").length >= 2, "the requests");
			await connection.request("forwardSet", { id, port: Number(forwards.echoPort), public: false });
			expect((await socket.channel?.closed)?.code).toBeDefined();
			expect((await held).closed).toBe(1008);
			// The owner's request was not a visit.
			expect((await owner).status).toBe(200);
			await connection.request("forwardSet", { id, port: Number(forwards.echoPort), public: true });
			const again = await admittedVisit(id);
			await connection.request("forwardRemove", { tag });
			expect((await again.channel?.closed)?.code).toBeDefined();
		}, 30_000);

		it("pipes a WebSocket with the client's first subprotocol", async () => {
			const origin = PUBLIC_ORIGIN.replace("https://", "https://fwd--").replace(
				".rdtun",
				`--${forwards.echo}.rdtun`,
			);
			const { channel } = await relay.openChannel({
				principal: OWNER,
				forward: forwards.echo,
				request: {
					method: "GET",
					path: "/socket?x=1",
					headers: [
						["Sec-WebSocket-Protocol", "chat, other"],
						["Origin", origin],
					],
				},
			});
			expect(channel).toBeDefined();
			const hello = await channel?.next();
			const seen = JSON.parse(hello && "text" in hello ? hello.text : "{}");
			expect(seen.protocols).toEqual(["chat"]);
			expect(seen.url).toBe("/socket?x=1");
			expect(seen.headers).toMatchObject({
				host: `localhost:${forwards.echoPort}`,
				origin: `http://localhost:${forwards.echoPort}`,
			});
			channel?.send("ping");
			expect(await channel?.next()).toEqual({ text: "echo:ping" });
			channel?.send(Buffer.from([0, 1, 2, 255]));
			expect(await channel?.next()).toEqual({ binary: Buffer.from([0, 1, 2, 255]) });
			channel?.send("close:4001");
			expect(await channel?.closed).toEqual({ code: 4001, reason: "bye" });
			expect(
				(
					await relay.openChannel({
						principal: OWNER,
						forward: "unknown123",
						request: { method: "GET", path: "/", headers: [] },
					})
				).refused,
			).toBe(1008);
			expect(
				(await relay.openChannel({ forward: forwards.echo, request: { method: "GET", path: "/", headers: [] } }))
					.refused,
			).toBe(1008);
		});

		it("gives up on a local WebSocket handshake that never completes", async () => {
			const accepted: Socket[] = [];
			const silent = createNetServer((socket) => {
				// Read (and drop) the upgrade, so its end is seen; never answer.
				socket.resume();
				accepted.push(socket);
			});
			await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
			cleanups.push(() => silent.close());
			const id = await forward((silent.address() as AddressInfo).port);
			const started = Date.now();
			const result = await relay.openChannel({
				principal: OWNER,
				forward: id,
				request: { method: "GET", path: "/", headers: [] },
			});
			expect(result.refused).toBe(1011);
			expect(Date.now() - started).toBeLessThan(15_000);
			await until(
				() => accepted.length > 0 && accepted.every((socket) => socket.readableEnded || socket.destroyed),
				"the local connection to close",
			);
		}, 30_000);
	});

	describe("connection lifecycle", () => {
		it("reconnects after the relay drops the host socket", async () => {
			const host = await relay.waitForHost(true);
			const next = relay.waitForHost();
			host.terminate();
			await next;
			expect(relay.connects.at(-1)?.query.get("replace")).toBe("1");
		}, 20_000);

		it("yields to another instance that replaced it, and takes over once it is gone", async () => {
			const host = await relay.waitForHost(true);
			const before = relay.connects.length;
			relay.otherHost = true;
			host.close(1012, "Server host replaced");
			await until(() => relay.connects.length > before, "a reconnect");
			expect(relay.connects[before]?.query.has("replace")).toBe(false);
			// Refused with 409 while the other instance holds the server; then it connects without replace.
			await new Promise((resume) => setTimeout(resume, 1500));
			expect(relay.host).toBeUndefined();
			const connected = relay.waitForHost();
			relay.otherHost = false;
			await connected;
			const last = relay.connects.at(-1);
			expect(last?.query.has("replace")).toBe(false);
			// Once connected, the next reconnect replaces again.
			const again = relay.waitForHost();
			relay.host?.terminate();
			await again;
			expect(relay.connects.at(-1)?.query.get("replace")).toBe("1");
		}, 60_000);

		it("refreshes a token the gateway refuses, and one about to expire", async () => {
			const refreshes = () => relay.tokenRequests.filter((request) => request.grant_type === "refresh_token").length;
			const before = refreshes();
			relay.invalidateAccess();
			const next = relay.waitForHost();
			relay.host?.terminate();
			await next;
			expect(refreshes()).toBe(before + 1);
			const credentials = JSON.parse(readFileSync(join(state, "credentials.json"), "utf8"));
			expect(relay.connects.at(-1)?.token).toBe(credentials.access_token);
			// Tokens expiring within five minutes are refreshed before they are used.
			relay.expiresIn = 60;
			relay.invalidateAccess();
			const refreshed = relay.waitForHost();
			relay.host?.terminate();
			await refreshed;
			const count = refreshes();
			const again = relay.waitForHost();
			relay.host?.terminate();
			await again;
			expect(refreshes()).toBe(count + 1);
			relay.expiresIn = 86_400;
		}, 60_000);

		it("reports a revoked machine", async () => {
			relay.revoke();
			relay.host?.terminate();
			await until(async () => {
				const status = lastJson((await cli(["status", "--state", state])).stdout);
				return (status.relay as { relay?: string } | null)?.relay === "revoked";
			}, "status revoked");
			expect(agent.log()).toContain("refused this machine's grant");
			expect(agent.child.exitCode).toBeNull();
		}, 30_000);
	});

	describe("enrolling while an agent runs", () => {
		let fake: FakeRelay;
		let dir: string;

		beforeAll(async () => {
			fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			dir = stateDir();
			const installed = await cli([
				"install",
				"--gateway",
				fake.url,
				"--code",
				fake.code(),
				"--state",
				dir,
				"--no-service",
			]);
			expect(installed.code, installed.stderr).toBe(0);
		});

		const relayStatus = () =>
			JSON.parse(readFileSync(join(dir, "status.json"), "utf8")) as { relay: string; error?: string };

		it("refuses enroll, and install stops the agent and says so", async () => {
			const connected = fake.waitForHost();
			const running = startAgent(dir);
			await connected;
			await until(() => relayStatus().relay === "connected", "status connected");
			const refused = await cli(["enroll", "--code", fake.code(), "--state", dir]);
			expect(refused.code).toBe(1);
			expect(refused.stderr).toContain("an agent runs with this state");
			const exited = new Promise((done) => running.child.on("exit", done));
			// --force: without a change, install would leave the running agent alone.
			const again = await cli(["install", "--state", dir, "--no-service", "--force"]);
			expect(again.code, again.stderr).toBe(0);
			await exited;
			const notes = lastJson(again.stdout).notes as string[];
			expect(notes[0]).toBe(`Stopped the running agent (pid ${running.child.pid}); it was not started again.`);
			expect(relayStatus()).toMatchObject({ relay: "stopped", error: "signal 15" });
			expect(running.log()).toContain("stopping: signal 15");
		}, 30_000);

		it("never writes its old grant over a new enrollment", async () => {
			const connected = fake.waitForHost();
			const running = startAgent(dir);
			await connected;
			const exited = new Promise<number | null>((done) => running.child.on("exit", done));
			// Another enrollment replaced the credentials meanwhile.
			const replaced = {
				access_token: "new-access",
				refresh_token: "new-refresh",
				expires_at: Date.now() + 86_400_000,
			};
			writeFileSync(join(dir, "credentials.json"), JSON.stringify(replaced));
			fake.invalidateAccess();
			fake.host?.terminate();
			// A failed exit, so a service that restarts only those (an app's) starts it with the new enrollment.
			expect(await exited).toBe(1);
			expect(JSON.parse(readFileSync(join(dir, "credentials.json"), "utf8"))).toEqual(replaced);
			expect(relayStatus()).toMatchObject({ relay: "stopped", error: "credentials.json changed: enrolled again" });
		}, 30_000);
	});

	describe("installing again", () => {
		let fake: FakeRelay;
		let dir: string;
		let version: string;
		const config = () => JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")) as Record<string, unknown>;
		const binary = () => join(dir, "bin", "pi-env");
		const install = async (...args: string[]) => {
			const result = await cli(["install", "--state", dir, "--no-service", ...args]);
			expect(result.code, result.stderr).toBe(0);
			return lastJson(result.stdout);
		};
		/** An installed binary of another build with `recorded` as its version in agent.json. */
		const installedBinary = (recorded: string) => {
			writeFileSync(binary(), "another build");
			writeFileSync(join(dir, "agent.json"), JSON.stringify({ ...config(), version: recorded }));
		};

		beforeAll(async () => {
			fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			dir = stateDir();
			version = (await cli(["--version"])).stdout.trim().replace(/^pi-env /, "");
		});

		it("records who installed it and the binary's version, and keeps both", async () => {
			const first = await install("--gateway", fake.url, "--code", fake.code(), "--managed-by", "pi-roam");
			expect(first).toMatchObject({ changed: true, binary: "replaced" });
			expect(config()).toMatchObject({ managedBy: "pi-roam", version });
			// Not running: installed again, but the binary and the manager stay.
			expect(await install()).toMatchObject({ changed: true, binary: "kept" });
			expect(config()).toMatchObject({ managedBy: "pi-roam", version });
			const status = lastJson((await cli(["status", "--state", dir])).stdout);
			expect(status).toMatchObject({
				enrolled: true,
				managedBy: "pi-roam",
				version,
				principalId: OWNER.id,
				organizationId: OWNER.organization_id,
				gateway: fake.url,
			});
			const none = lastJson((await cli(["status", "--state", stateDir()])).stdout);
			expect(none).toMatchObject({ enrolled: false, managedBy: null, version: null, principalId: null });
		});

		it("changes nothing while the agent runs and nothing would change", async () => {
			const connected = fake.waitForHost();
			const running = startAgent(dir);
			await connected;
			const status = join(dir, "status.json");
			await until(
				() => existsSync(status) && JSON.parse(readFileSync(status, "utf8")).relay === "connected",
				"status connected",
			);
			const connects = fake.connects.length;
			const again = await install();
			expect(again).toMatchObject({ server_id: fake.serverId, changed: false, binary: "kept", notes: [] });
			expect(alive(running.child.pid as number)).toBe(true);
			expect(running.child.exitCode).toBeNull();
			expect(fake.connects.length).toBe(connects);
			// Another name is a change: the agent is stopped (and, without a service, not started again).
			const exited = new Promise((done) => running.child.on("exit", done));
			expect(await install("--name", "renamed")).toMatchObject({ changed: true });
			await exited;
		}, 30_000);

		it("replaces the binary only with a newer version, or with --force", async () => {
			installedBinary("999.0.0");
			expect(await install()).toMatchObject({ binary: "kept" });
			expect(readFileSync(binary(), "utf8")).toBe("another build");
			expect(config().version).toBe("999.0.0");
			installedBinary(version);
			expect(await install()).toMatchObject({ binary: "kept" });
			expect(readFileSync(binary(), "utf8")).toBe("another build");
			expect(await install("--force")).toMatchObject({ binary: "replaced" });
			expect(readFileSync(binary()).equals(readFileSync(daemon))).toBe(true);
			installedBinary("0.0.1");
			expect(await install()).toMatchObject({ binary: "replaced" });
			expect(readFileSync(binary()).equals(readFileSync(daemon))).toBe(true);
			expect(config().version).toBe(version);
		});
	});

	describe("managers", () => {
		let fake: FakeRelay;
		let dir: string;
		// No job has this label; test/agent-launchd.test.ts loads real ones.
		const label = `dev.pi.env.test-app-${process.pid}`;
		const config = () => JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")) as Record<string, unknown>;
		const install = async (...args: string[]) => {
			const result = await cli(["install", "--state", dir, ...args]);
			expect(result.code, result.stderr).toBe(0);
			return lastJson(result.stdout);
		};

		beforeAll(async () => {
			fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
			dir = stateDir();
			await install("--gateway", fake.url, "--code", fake.code(), "--no-service");
		});

		it.each([
			{
				enrolled: true,
				manager: "app:com.example",
				why: "the agent is managed by nobody (installed by hand)",
			},
			{ enrolled: false, manager: "pi-roam", why: "not enrolled" },
		])("exits 0 for another manager than the enrollment's: $why", async ({ enrolled, manager, why }) => {
			const at = enrolled ? dir : stateDir();
			const result = await cli(["agent", "--state", at, "--managed-by", manager]);
			expect(result.code, result.stderr).toBe(0);
			expect(result.stderr).toContain(`not starting for ${manager}: ${why}`);
			if (enrolled) expect(readFileSync(join(at, "agent.log"), "utf8")).toContain(why);
		});

		it.each([
			{ args: [], refused: true },
			{ args: ["--take-over"], refused: false },
			// Enrolling anew: a code, the device flow with another gateway.
			{ args: ["--code"], refused: false },
			{ args: ["--gateway"], refused: false },
		])("refuses to replace another manager without --take-over ($args)", async ({ args, refused }) => {
			// Its own relay: a fake relay serves the machine enrolled last.
			const relay = await new FakeRelay().start();
			cleanups.push(() => relay.close());
			const at = stateDir();
			expect((await cli(["enroll", "--gateway", relay.url, "--code", relay.code(), "--state", at])).code).toBe(0);
			const device = await new FakeRelay().start();
			cleanups.push(() => device.close());
			device.deviceApproved = true;
			const values: Record<string, () => string> = { "--code": () => relay.code(), "--gateway": () => device.url };
			const extra = args.flatMap((arg) => (values[arg] ? [arg, values[arg]()] : [arg]));
			const result = await cli(["install", "--state", at, "--managed-by", "pi-roam", "--no-service", ...extra]);
			const managedBy = JSON.parse(readFileSync(join(at, "agent.json"), "utf8")).managedBy;
			if (refused) {
				expect(result.code).toBe(1);
				expect(result.stderr).toContain("the agent is managed by nobody: pass --take-over");
				expect(managedBy).toBeUndefined();
			} else {
				expect(result.code, result.stderr).toBe(0);
				expect(managedBy).toBe("pi-roam");
			}
		});

		it("runs for its manager and exits 0 when stopped", async () => {
			await install("--managed-by", "pi-roam", "--no-service", "--take-over");
			const connected = fake.waitForHost();
			const running = startAgent(dir, "--managed-by", "pi-roam");
			await connected;
			// launchd's KeepAlive (SuccessfulExit: false) on an app's job restarts only a failed exit.
			const exited = new Promise<number | null>((done) => running.child.on("exit", done));
			running.child.kill("SIGTERM");
			expect(await exited).toBe(0);
		}, 30_000);

		it("exits 0 when stopped while it starts", async () => {
			const started = join(stateDir(), "started");
			const shell = join(stateDir(), "slow-shell");
			writeFileSync(shell, `#!/bin/sh\ntouch '${started}'\nsleep 30\n`, { mode: 0o755 });
			const child = spawn(daemon, ["agent", "--state", dir], {
				stdio: "ignore",
				env: { ...AGENT_ENV, SHELL: shell },
			});
			cleanups.push(() => child.kill("SIGKILL"));
			const exited = new Promise<number | null>((done) => child.on("exit", done));
			await until(() => existsSync(started), "the login shell");
			child.kill("SIGTERM");
			expect(await exited).toBe(0);
		}, 30_000);

		it("starts the login shell with no signal blocked", async () => {
			const marks = stateDir();
			const shell = join(marks, "shell");
			// Ends itself with SIGTERM unless the signal is blocked.
			writeFileSync(shell, `#!/bin/sh\ntouch '${marks}/started'\nkill -TERM $$\ntouch '${marks}/survived'\n`, {
				mode: 0o755,
			});
			const child = spawn(daemon, ["agent", "--state", stateDir()], {
				stdio: "ignore",
				env: { ...AGENT_ENV, SHELL: shell },
			});
			await new Promise((done) => child.on("exit", done));
			expect(existsSync(join(marks, "started"))).toBe(true);
			expect(existsSync(join(marks, "survived"))).toBe(false);
		});

		it.each(["stopped", "connected"])("never signals a process by a stale pid (relay %s)", async (relay) => {
			const config = JSON.parse(readFileSync(join(dir, "agent.json"), "utf8"));
			const other = stateDir();
			const service = { kind: "none", name: "pi-env" };
			writeFileSync(join(other, "agent.json"), JSON.stringify({ ...config, service }));
			// The agent ended without reporting it, and another program got its pid.
			const bystander = spawn("sleep", ["30"], { stdio: "ignore" });
			cleanups.push(() => bystander.kill("SIGKILL"));
			writeFileSync(
				join(other, "status.json"),
				JSON.stringify({ relay, pid: bystander.pid, serverId: config.serverId }),
			);
			const result = await cli(["uninstall", "--state", other, "--keep-registration"]);
			expect(result.code, result.stderr).toBe(0);
			expect(bystander.exitCode).toBeNull();
			expect(alive(bystander.pid as number)).toBe(true);
		});

		it("runs with one enrollment when enrolled again while it starts", async () => {
			const [first, second] = [await new FakeRelay().start(), await new FakeRelay().start()];
			cleanups.push(
				() => first.close(),
				() => second.close(),
			);
			const at = stateDir();
			expect((await cli(["enroll", "--gateway", first.url, "--code", first.code(), "--state", at])).code).toBe(0);
			const marks = stateDir();
			const shell = join(marks, "shell");
			writeFileSync(
				shell,
				`#!/bin/sh\ntouch '${marks}/started'\nwhile [ ! -e '${marks}/release' ]; do sleep 0.05; done\n`,
				{ mode: 0o755 },
			);
			const child = spawn(daemon, ["agent", "--state", at], {
				stdio: "ignore",
				env: { ...AGENT_ENV, SHELL: shell },
			});
			cleanups.push(() => child.kill("SIGKILL"));
			await until(() => existsSync(join(marks, "started")), "the login shell");
			const again = await cli(["enroll", "--gateway", second.url, "--code", second.code(), "--state", at]);
			expect(again.code, again.stderr).toBe(0);
			writeFileSync(join(marks, "release"), "");
			await until(() => second.host, "the agent at the new enrollment's relay");
			expect(first.connects).toEqual([]);
		}, 30_000);

		it.runIf(process.platform === "darwin")(
			"stops an app's agent through its job only, never by pid",
			async () => {
				const relay = await new FakeRelay().start();
				cleanups.push(() => relay.close());
				const at = stateDir();
				expect((await cli(["enroll", "--gateway", relay.url, "--code", relay.code(), "--state", at])).code).toBe(0);
				const app = ["--managed-by", "app:com.example"];
				expect((await cli(["install", "--state", at, ...app, "--take-over", "--service-name", label])).code).toBe(
					0,
				);
				const connected = relay.waitForHost();
				const running = startAgent(at, ...app);
				await connected;
				await until(
					() => JSON.parse(readFileSync(join(at, "status.json"), "utf8")).relay === "connected",
					"connected",
				);
				const result = await cli(["uninstall", "--state", at, "--keep-state", "--keep-registration"]);
				expect(result.code, result.stderr).toBe(0);
				expect(running.child.exitCode).toBeNull();
			},
			30_000,
		);

		it.runIf(process.platform === "darwin")(
			"records the new manager before loading pi-env's own service",
			async () => {
				await install("--managed-by", "app:com.example", "--take-over", "--service-name", label);
				const home = stateDir();
				mkdirSync(join(home, "Library"));
				// pi-env's own service can't be written.
				writeFileSync(join(home, "Library", "LaunchAgents"), "");
				const back = await cli(
					["install", "--state", dir, "--managed-by", "pi-roam", "--take-over", "--service-name", `${label}.own`],
					"",
					{ ...AGENT_ENV, HOME: home },
				);
				expect(back.code).toBe(1);
				expect(config().managedBy).toBe("pi-roam");
			},
		);

		it("reports the relay only for the current enrollment", async () => {
			const at = stateDir();
			const enroll = (code: string) => cli(["enroll", "--gateway", fake.url, "--code", code, "--state", at]);
			expect((await enroll(fake.code())).code).toBe(0);
			const serverId = JSON.parse(readFileSync(join(at, "agent.json"), "utf8")).serverId as string;
			const report = (server: string) =>
				writeFileSync(join(at, "status.json"), JSON.stringify({ relay: "revoked", pid: 1, serverId: server }));
			const relay = async () => lastJson((await cli(["status", "--state", at])).stdout).relay;
			report("another-server");
			expect(await relay()).toBeNull();
			report(serverId);
			expect(await relay()).toMatchObject({ relay: "revoked", serverId });
			// A new grant for the same server: the report was the old grant's.
			expect((await enroll(fake.reenrollCode(serverId))).code).toBe(0);
			expect(await relay()).toBeNull();
		});

		it("checks the manager under the lock every change to the enrollment holds", async () => {
			const other = await new FakeRelay().start();
			cleanups.push(() => other.close());
			// A device flow (a new enrollment) holds the lock until it is approved, then records another manager.
			const moving = spawn(
				daemon,
				["install", "--state", dir, "--gateway", other.url, "--managed-by", "someone-else", "--no-service"],
				{ stdio: ["ignore", "ignore", "pipe"], env: AGENT_ENV },
			);
			let prompt = "";
			moving.stderr.on("data", (chunk: Buffer) => {
				prompt += chunk.toString("utf8");
			});
			const moved = new Promise<number | null>((done) => moving.on("close", done));
			await until(() => prompt.includes("ABCD-EFGH"), "the device code");
			let checkedAt = 0;
			const checked = cli(["install", "--state", dir, "--managed-by", "pi-roam", "--no-service"]).then((result) => {
				checkedAt = Date.now();
				return result;
			});
			await new Promise((resume) => setTimeout(resume, 500));
			expect(checkedAt).toBe(0);
			const approvedAt = Date.now();
			other.deviceApproved = true;
			expect(await moved).toBe(0);
			const result = await checked;
			expect(checkedAt).toBeGreaterThan(approvedAt);
			expect(result.code).toBe(1);
			expect(result.stderr).toContain("the agent is managed by someone-else: pass --take-over");
			expect(config().managedBy).toBe("someone-else");
		}, 30_000);

		it("needs the app's service for an app's manager", async () => {
			const refused = await cli([
				"install",
				"--state",
				dir,
				"--managed-by",
				"app:com.example",
				"--take-over",
				"--no-service",
			]);
			expect(refused.code).toBe(1);
			expect(refused.stderr).toContain("drop --no-service");
		});

		it.runIf(process.platform === "darwin")(
			"records an app's service that isn't loaded, writing no plist",
			async () => {
				const unnamed = await cli(["install", "--state", dir, "--managed-by", "app:com.example", "--take-over"]);
				expect(unnamed.code).toBe(1);
				expect(unnamed.stderr).toContain("--service-name");
				const taken = await install("--managed-by", "app:com.example", "--take-over", "--service-name", label);
				// The app starts it once it registers it.
				expect(taken).toMatchObject({ service: "app", notes: [] });
				expect(config()).toMatchObject({ managedBy: "app:com.example", service: { kind: "app", name: label } });
				expect(existsSync(join(homedir(), "Library", "LaunchAgents", `${label}.plist`))).toBe(false);
				const status = lastJson((await cli(["status", "--state", dir])).stdout);
				expect(status.service).toEqual({ kind: "app", name: label, state: "not_installed" });
				// Without --managed-by, the recorded app and label stay.
				expect(await install()).toMatchObject({ service: "app" });
				expect(config()).toMatchObject({ managedBy: "app:com.example", service: { kind: "app", name: label } });
				// Another app's label is never reused.
				const other = await cli(["install", "--state", dir, "--managed-by", "app:com.other", "--take-over"]);
				expect(other.code).toBe(1);
				expect(other.stderr).toContain("--service-name");
			},
			30_000,
		);

		it.runIf(process.platform === "darwin").each([
			["install", "--no-service"],
			["uninstall", "--keep-state", "--keep-registration"],
		])("leaves no app as manager after %s %s", async (...command) => {
			await install("--managed-by", "app:com.example", "--take-over", "--service-name", label);
			const result = await cli([...command, "--state", dir]);
			expect(result.code, result.stderr).toBe(0);
			expect(config().managedBy).toBeUndefined();
		});

		it.skipIf(process.platform === "darwin")("refuses an app's service off macOS", async () => {
			const refused = await cli(["install", "--state", dir, "--managed-by", "app:com.example", "--take-over"]);
			expect(refused.code).toBe(1);
			expect(refused.stderr).toContain("macOS only");
		});
	});

	describe("uninstalling", () => {
		let fake: FakeRelay;

		beforeAll(async () => {
			fake = await new FakeRelay().start();
			cleanups.push(() => fake.close());
		});

		async function enrolled(): Promise<string> {
			const dir = stateDir();
			const result = await cli(["enroll", "--gateway", fake.url, "--code", fake.code(), "--state", dir]);
			expect(result.code, result.stderr).toBe(0);
			return dir;
		}

		const refreshToken = (dir: string) =>
			(JSON.parse(readFileSync(join(dir, "credentials.json"), "utf8")) as { refresh_token: string }).refresh_token;

		it("unregisters the machine by revoking its grant", async () => {
			const dir = await enrolled();
			const token = refreshToken(dir);
			const result = await cli(["uninstall", "--state", dir]);
			expect(result.code, result.stderr).toBe(0);
			expect(lastJson(result.stdout)).toEqual({ uninstalled: true, stateRemoved: true, unregistered: true });
			expect(fake.revokeRequests.at(-1)).toEqual({
				token,
				client_id: "pi-env",
				token_type_hint: "refresh_token",
			});
			expect(fake.revoked).toBe(true);
			expect(existsSync(dir)).toBe(false);
		});

		it("keeps the registration with --keep-registration", async () => {
			const dir = await enrolled();
			const requests = fake.revokeRequests.length;
			const result = await cli(["uninstall", "--state", dir, "--keep-registration"]);
			expect(lastJson(result.stdout)).toEqual({ uninstalled: true, stateRemoved: true, unregistered: false });
			expect(fake.revokeRequests.length).toBe(requests);
		});

		it("removes nothing when the gateway cannot unregister it, unless --force", async () => {
			const dir = await enrolled();
			fake.revokeStatus = 503;
			const failed = await cli(["uninstall", "--state", dir]);
			fake.revokeStatus = 200;
			expect(failed.code).toBe(1);
			expect(failed.stderr).toContain("503");
			expect(failed.stderr).toContain("Nothing was removed");
			expect(existsSync(join(dir, "agent.json"))).toBe(true);
			// A gateway nobody answers at.
			const closed = createNetServer();
			await new Promise<void>((done) => closed.listen(0, "127.0.0.1", done));
			const port = (closed.address() as AddressInfo).port;
			await new Promise<void>((done) => closed.close(() => done()));
			writeFileSync(
				join(dir, "agent.json"),
				JSON.stringify({
					...JSON.parse(readFileSync(join(dir, "agent.json"), "utf8")),
					gateway: `http://127.0.0.1:${port}`,
				}),
			);
			const unreachable = await cli(["uninstall", "--state", dir]);
			expect(unreachable.code).toBe(1);
			expect(unreachable.stderr).toContain("--force");
			expect(existsSync(join(dir, "agent.json"))).toBe(true);
			const forced = await cli(["uninstall", "--state", dir, "--force"]);
			expect(forced.code, forced.stderr).toBe(0);
			expect(lastJson(forced.stdout)).toEqual({ uninstalled: true, stateRemoved: true, unregistered: false });
			expect(forced.stderr).toContain("stays listed at Radius");
			expect(existsSync(dir)).toBe(false);
		});
	});

	it("uninstalls, removing its state", async () => {
		const exited = new Promise((done) => agent.child.on("exit", done));
		agent.child.kill("SIGTERM");
		await exited;
		expect(JSON.parse(readFileSync(join(state, "status.json"), "utf8")).relay).toBe("stopped");
		const dir = stateDir();
		writeFileSync(
			join(dir, "agent.json"),
			JSON.stringify({ gateway: relay.url, serverId: "s", organizationId: "o", principalId: "p" }),
		);
		// Without credentials there is no grant to revoke.
		const kept = await cli(["uninstall", "--state", dir, "--keep-state"]);
		expect(lastJson(kept.stdout)).toEqual({ uninstalled: true, stateRemoved: false, unregistered: false });
		expect(existsSync(join(dir, "agent.json"))).toBe(true);
		const removed = await cli(["uninstall", "--state", dir]);
		expect(lastJson(removed.stdout)).toEqual({ uninstalled: true, stateRemoved: true, unregistered: false });
		expect(existsSync(dir)).toBe(false);
	});
});
