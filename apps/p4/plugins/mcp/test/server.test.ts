// The MCP server kind on the server, beside the things, secrets and environments plugins (This device and the machine
// rule), against fake MCP servers: over HTTP (`http-server.ts`) and as a program on This device (`stdio-server.ts`). A
// held server connects and lists its tools for Read; a program starts in the server's folder, else This device's home,
// through This device's host (under its pi-env daemon), and ends with the last holder, with all it started; a tools change the server announces lists them again. A failed connect says why (an
// address that can't be reached, a program not found, a program that ended, with its error output); a 401 waits for a
// sign-in until `reconnect` (signing in: `sign-in.test.ts`); a connection the server ended connects again after a
// pause, its tools kept meanwhile. A new transport starts over without the old tools. Read is everyone's, Edit
// (Configure: the transport, its change, the alias, Reconnect; and Sign in) people's, Use (`call`) the agents'; agents
// make one only at Admin of the place, getting Configure but never the sign-in; a stdio server is refused to a person
// who may not use This device and to agents without Work there, in a make and in a change; `call` is refused while
// not connected. A reload while held connects again; `deleted` drops the stored transport, safe to repeat.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FolderPath,
	type P4Principal,
	type PluginFacet,
	sleep,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing, piEnvDaemons, ServerRuntime } from "@earendil-works/p4/v1/server";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	pluginFacet,
	refused,
	serveConfigFiles,
	standInConfig,
	within,
} from "@earendil-works/p4/v1/testing";
import type { Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import {
	type McpServerId,
	McpServerKind,
	type McpStatus,
	type McpTransport,
	type McpTransportInput,
} from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import mcpServer from "../server.ts";
import { McpStore } from "../store.ts";
import { type HttpMcp, httpMcp } from "./http-server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

/** The fake server as a program on This device, with `more` arguments. */
function stdio(...more: string[]): Extract<McpTransport, { kind: "stdio" }> {
	return { kind: "stdio", command: process.execPath, args: [PROGRAM, ...more] };
}

let k: KindServer<typeof McpServerKind>;
let dir: string;
let home: FolderPath;
let http: HttpMcp;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-mcp-")));
	// A test's home: made here, a full path.
	home = dir as FolderPath;
	const runtime: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			// This Pi's mcp.json, absent (`standInConfig`): `McpStore` fences its keeper's writes by it.
			serveConfigFiles(host);
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, This device and the connection the data directory and home.
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						dataDir: dir,
						stateDir: dir,
						home,
						// Read when used: server code holding a thing holds it through this host's root.
						get host() {
							return k.host;
						},
					}) as unknown as ServerRuntime,
			});
		}),
	};
	k = await kindServer({ name: mcpPlugin.name, root: ROOT, server: mcpServer }, McpServerKind, context, [
		runtime,
		// The store removes a replaced sign-in's secret (`sign-in.test.ts`).
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
	]);
	http = await httpMcp();
});

afterEach(async () => {
	try {
		await k.close();
	} finally {
		await http.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** Makes an MCP server named "Fake" reached through `transport` in `where` (Pi by default), as `person`. */
function makeAs(person: Person, transport: McpTransportInput, where = k.pi): Promise<McpServerId> {
	// The make made a thing of the MCP server kind.
	return k.things.make(
		{
			kind: McpServerKind.name,
			name: "Fake",
			workspace: where,
			input: { transport },
			by: { kind: "person", person: person.person },
		},
		context,
	) as Promise<McpServerId>;
}

/** Waits, holding `server` as `person` in Pi, until its status passes `done`; that status, and the tools' names then. */
function statusOf(person: P4Principal, server: McpServerId, done: (status: McpStatus) => boolean) {
	return k.holding(person, k.pi, server, async (ref, ctx) => {
		const read = withTicks(ref, "read")!;
		const status = await until(read.status, done, within("the status", ctx));
		return { status, tools: read.tools.value.map(({ name }) => name) };
	});
}

/** Whether `status` is `kind`. */
const is =
	(kind: McpStatus["kind"]) =>
	(status: McpStatus): boolean =>
		status.kind === kind;

/** The message key of the problem `status` holds. */
function problemKey(status: McpStatus): string | undefined {
	return status.kind === "connected" ? undefined : status.problem?.message.key;
}

describe("connecting", () => {
	it("connects an HTTP server while held and lists its tools for Read", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "http", url: http.url });
		const { tools } = await statusOf(ann, server, is("connected"));
		assert.deepEqual(tools, ["echo"]);
	});

	it("connects a server without tools (prompts only), listing none", async () => {
		const ann = await k.person("Ann");
		const prompts = await httpMcp({ withoutTools: true });
		try {
			const server = await makeAs(ann, { kind: "http", url: prompts.url });
			const { tools } = await statusOf(ann, server, is("connected"));
			assert.deepEqual(tools, []);
		} finally {
			await prompts.close();
		}
	});

	it("gives Use the tools' input schemas, Read their names and descriptions only", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const server = await makeAs(ann, { kind: "http", url: http.url }, here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			assert.deepEqual(use.tools.value, [{ name: "echo", title: "", description: "Answers its text." }]);
			assert.deepEqual(use.inputSchemas.value, {
				echo: { type: "object", properties: { text: { type: "string" } } },
			});
		});
	});

	it("starts a stdio server's program in its folder (placed: as This device spells it), else in its home", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const agents: P4Principal = { kind: "worker", session };
		const where = async (transport: McpTransportInput) => {
			const server = await makeAs(ann, transport, here);
			return k.holding(agents, here, server, async (ref, ctx) => {
				const use = withTicks(ref, "use")!;
				await until(use.status, is("connected"), within("connected", ctx));
				return use.call({ tool: "where", arguments: {} }, ctx);
			});
		};
		assert.deepEqual(await where(stdio()), { content: [{ type: "text", text: home }] }, "the home folder");
		const folder = await realpath(tmpdir());
		assert.deepEqual(
			await where({ ...stdio(), folder: `${folder}/./` }),
			{ content: [{ type: "text", text: folder }] },
			"its own folder, as typed with a `.` and a trailing `/`: placed",
		);
		await assert.rejects(
			makeAs(ann, { ...stdio(), folder: join(dir, "missing") }, here),
			/can't be placed/,
			"a missing folder refused",
		);
	});

	it("ends the program with the last holder", async () => {
		const ann = await k.person("Ann");
		const file = join(dir, "pid");
		const server = await makeAs(ann, stdio("--pid", file));
		await statusOf(ann, server, is("connected"));
		const pid = Number(await readFile(file, "utf8"));
		await eventually(
			() => alive(pid),
			(running) => !running,
		);
	});

	it("starts the program through This device's host: under its pi-env daemon, not the server", async () => {
		assert.ok(piEnvDaemons().local !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		const ann = await k.person("Ann");
		const file = join(dir, "parent");
		const server = await makeAs(ann, stdio("--parent", file));
		await statusOf(ann, server, is("connected"));
		assert.notEqual(Number(await readFile(file, "utf8")), process.pid);
	});

	it("ends what the program started with it at the last holder, a child that ignores SIGTERM included", async () => {
		const ann = await k.person("Ann");
		const pids = join(dir, "pids");
		await mkdir(pids);
		const server = await makeAs(ann, stdio("--pids", pids, "--lingering"));
		await statusOf(ann, server, is("connected"));
		const started = (await readdir(pids)).map(Number);
		assert.equal(started.length, 2, "the server and its child");
		await eventually(
			() => started.filter(alive),
			(running) => running.length === 0,
		);
	});

	it("lists the tools again when the server says they changed", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const server = await makeAs(ann, stdio(), here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			await use.call({ tool: "grow", arguments: {} }, ctx);
			await until(
				use.tools,
				(tools) => tools.map(({ name }) => name).join() === "echo,grown",
				within("the grown tool", ctx),
			);
		});
	});
});

/** Whether process `pid` runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

describe("problems", () => {
	it("says why a connect failed: an address that can't be reached, a program not found, one that ended", async () => {
		const ann = await k.person("Ann");
		const gone = await httpMcp();
		await gone.close();
		const unreachable = await makeAs(ann, { kind: "http", url: gone.url });
		assert.equal(problemKey((await statusOf(ann, unreachable, is("failed"))).status), "unreachable");
		const missing = await makeAs(ann, { kind: "stdio", command: join(dir, "no-such-program"), args: [] });
		assert.equal(problemKey((await statusOf(ann, missing, is("failed"))).status), "noProgram");
		const failing = await makeAs(ann, stdio("--fail"));
		const { status } = await statusOf(ann, failing, is("failed"));
		assert.equal(problemKey(status), "exited");
		assert.match(status.kind === "failed" ? status.problem.details : "", /fake: no configuration/);
	});

	it("waits for a sign-in when the server answers 401, until Reconnect", async () => {
		const ann = await k.person("Ann");
		http.refuse(401);
		const server = await makeAs(ann, { kind: "http", url: http.url });
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			const status = await until(edit.status, is("signIn"), within("a sign-in asked", ctx));
			assert.equal(problemKey(status), "signInNeeded");
			http.refuse(0);
			await edit.reconnect(ctx);
			await until(edit.status, is("connected"), within("connected after Reconnect", ctx));
		});
	});

	it("connects again after the server ended the connection, its tools listed meanwhile", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const server = await makeAs(ann, stdio(), here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			await use.call({ tool: "quit", arguments: {} }, ctx);
			const ended = await until(use.status, is("failed"), within("ended", ctx));
			assert.equal(problemKey(ended), "closed");
			assert.match(ended.kind === "failed" ? ended.problem.details : "", /fake: quitting/);
			assert.deepEqual(
				use.tools.value.map(({ name }) => name),
				["echo"],
				"the tools stay listed",
			);
			await until(use.status, is("connected"), within("connected again", ctx));
		});
	});

	it("notices a server gone after connecting at the next failed call", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const leaving = await httpMcp();
		const server = await makeAs(ann, { kind: "http", url: leaving.url }, here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			await leaving.close();
			await assert.rejects(use.call({ tool: "echo", arguments: { text: "hi" } }, ctx));
			const status = await until(use.status, is("failed"), within("failed", ctx));
			assert.equal(problemKey(status), "unreachable");
		});
	});

	it("asks for a sign-in when the server answers 401 after connecting", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const server = await makeAs(ann, { kind: "http", url: http.url }, here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await until(use.status, is("connected"), within("connected", ctx));
			http.refuse(401);
			await assert.rejects(use.call({ tool: "echo", arguments: { text: "hi" } }, ctx));
			const status = await until(use.status, is("signIn"), within("a sign-in asked", ctx));
			assert.equal(problemKey(status), "signInNeeded");
		});
	});

	it("refuses a call until the tools are listed", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const release = http.stallListing();
		const server = await makeAs(ann, { kind: "http", url: http.url }, here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			await eventually(
				() => http.connects(),
				(count) => count === 1,
			);
			assert.equal(use.status.value.kind, "connecting");
			await refused(use.call({ tool: "echo", arguments: { text: "hi" } }, ctx), "invalid", "notConnected");
			release();
			await until(use.status, is("connected"), within("connected", ctx));
			assert.deepEqual(await use.call({ tool: "echo", arguments: { text: "hi" } }, ctx), {
				content: [{ type: "text", text: "hi" }],
			});
		});
	});

	it("refuses a call while the server isn't connected", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		http.refuse(500);
		const server = await makeAs(ann, { kind: "http", url: http.url }, here);
		await k.holding({ kind: "worker", session }, here, server, async (ref, ctx) => {
			const use = withTicks(ref, "use")!;
			const status = await until(use.status, is("failed"), within("failed", ctx));
			assert.equal(problemKey(status), "httpStatus");
			await refused(use.call({ tool: "echo", arguments: { text: "hi" } }, ctx), "invalid", "notConnected");
		});
	});
});

describe("changes", () => {
	it("starts over with a new transport, without the old one's tools", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "http", url: http.url });
		const gone = await httpMcp();
		await gone.close();
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await until(edit.status, is("connected"), within("connected", ctx));
			assert.deepEqual(
				edit.tools.value.map(({ name }) => name),
				["echo"],
			);
			await edit.setTransport({ transport: { kind: "http", url: gone.url } }, ctx);
			await until(
				edit.transport,
				(transport) => transport?.kind === "http" && transport.url === gone.url,
				within("the new transport", ctx),
			);
			const status = await until(edit.status, is("failed"), within("failed", ctx));
			assert.equal(problemKey(status), "unreachable");
			assert.deepEqual(edit.tools.value, [], "the old tools are gone");
		});
	});

	it("ends a program slow to go before the next one starts", async () => {
		const ann = await k.person("Ann");
		const first = join(dir, "first");
		const second = join(dir, "second");
		const server = await makeAs(ann, stdio("--stuck", "--pid", first));
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			const pid = Number(
				await eventually(
					() => readFile(first, "utf8").catch(() => ""),
					(text) => text !== "",
				),
			);
			// Its refused connect closes it meanwhile (2 s): the change comes during that close.
			await sleep(300, context);
			await edit.setTransport({ transport: stdio("--pid", second) }, ctx);
			await eventually(
				() => readFile(second, "utf8").catch(() => ""),
				(text) => text !== "",
			);
			assert.equal(alive(pid), false, "the first program ended before the second started");
			await until(edit.status, is("connected"), within("connected", ctx));
		});
	});

	it("refuses an address that doesn't parse, in a make and a change", async () => {
		const ann = await k.person("Ann");
		await refused(makeAs(ann, { kind: "http", url: "https://[" }), "invalid", "missingUrl");
		const server = await makeAs(ann, { kind: "http", url: http.url });
		await k.holding(ann, k.pi, server, (ref, ctx) =>
			refused(
				withTicks(ref, "edit")!.setTransport({ transport: { kind: "http", url: "https://[" } }, ctx),
				"invalid",
				"missingUrl",
			),
		);
	});

	it("drops the stored transport once deleted, again without harm", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "http", url: http.url });
		const store = await k.host.get(McpStore, {}, context);
		assert.deepEqual((await store.servers.get(server, context))?.transport, { kind: "http", url: http.url });
		await k.things.remove({ workspace: k.pi, thing: server }, context);
		await eventually(
			() => store.servers.get(server, context),
			(stored) => stored === undefined,
		);
		await store.clear({ server }, context);
		assert.equal(await store.servers.get(server, context), undefined);
	});
});

describe("who may", () => {
	it("gives Read to all, Edit (Configure and the sign-in) to people, Use (the input schemas, the call) to agents", async () => {
		const ann = await k.person("Ann");
		const session = ids.session("s1");
		const here = await k.workspace(session);
		const server = await makeAs(ann, { kind: "http", url: http.url }, here);
		const leo = await k.person("Leo");
		await k.role(k.pi, k.pi, { kind: "person", person: leo.person }, "viewer");
		assert.deepEqual(await k.granted(leo, here, server), ["alias", "read", "source", "status", "tools"]);
		assert.deepEqual(await k.granted(ann, here, server), [
			"alias",
			"configure",
			"edit",
			"read",
			"reconnect",
			"setAlias",
			"setTransport",
			"signIn",
			"signOut",
			"signedIn",
			"source",
			"startSignIn",
			"status",
			"tools",
			"transport",
		]);
		assert.deepEqual(await k.granted({ kind: "worker", session }, here, server), [
			"alias",
			"call",
			"inputSchemas",
			"instructions",
			"outputSchemas",
			"read",
			"source",
			"status",
			"tools",
			"use",
		]);
	});

	it("refuses a stdio server to a person who may not use This device, in a make and a change", async () => {
		const leo = await k.person("Leo");
		const device = await k.host.get(OneThing, { kind: ThisDevice.name }, context);
		const thisDevice = await until(device.thing, (thing) => thing !== "", within("This device", context));
		device.release();
		await k.role(k.pi, thisDevice, { kind: "person", person: leo.person }, "viewer");
		await refused(makeAs(leo, stdio()), "forbidden", "stdioNeedsDevice");
		const server = await makeAs(leo, { kind: "http", url: http.url });
		await k.holding(leo, k.pi, server, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			await refused(edit.setTransport({ transport: stdio() }, ctx), "forbidden", "stdioNeedsDevice");
			assert.deepEqual(edit.transport.value, { kind: "http", url: http.url }, "unchanged");
		});
		const ann = await k.person("Ann");
		await makeAs(ann, stdio());
	});
});

describe("agents", () => {
	it("make one only at Admin of the place, and get Configure on it without the sign-in", async () => {
		const session = ids.session("s2");
		const here = await k.workspace(session);
		const agents = { kind: "worker", session } as const;
		const party = { kind: "agent", session } as const;
		const server = await k.host.root(
			async (ctx) => {
				const place = await ctx.get(Workspace, { workspace: here });
				const makes = await until(place.makes!, () => true, within("makes", ctx));
				assert.ok(!makes.includes(McpServerKind.name), "the session's own agents (Editor) make none");
				await k.role(here, here, party, "admin");
				await until(place.makes!, (now) => now.includes(McpServerKind.name), within("Admin makes one", ctx));
				const transport = { kind: "http", url: http.url } as const;
				const { thing } = await place.makeThing!(
					{ kind: McpServerKind.name, name: "Fake", input: { transport } },
					ctx,
				);
				return thing;
			},
			context,
			{ principal: agents },
		);
		assert.deepEqual(await k.granted(agents, here, server), [
			"alias",
			"call",
			"configure",
			"inputSchemas",
			"instructions",
			"outputSchemas",
			"read",
			"reconnect",
			"setAlias",
			"setTransport",
			"source",
			"status",
			"tools",
			"transport",
			"use",
		]);
	});

	it("refuses agents a stdio server while they have no Work on This device", async () => {
		const session = ids.session("s3");
		const here = await k.workspace(session);
		const party = { kind: "agent", session } as const;
		await k.role(here, here, party, "admin");
		const device = await k.host.get(OneThing, { kind: ThisDevice.name }, context);
		const thisDevice = await until(device.thing, (thing) => thing !== "", within("This device", context));
		device.release();
		const make = () =>
			k.things.make(
				{ kind: McpServerKind.name, name: "Fake", workspace: here, input: { transport: stdio() }, by: party },
				context,
			);
		await k.role(k.pi, thisDevice, party, "none");
		await refused(make(), "forbidden", "stdioNeedsDevice");
		await k.role(k.pi, thisDevice, party, undefined);
		await make();
	});
});

describe("reload", () => {
	it("connects again after a reload of the plugin, while held", async () => {
		const ann = await k.person("Ann");
		const server = await makeAs(ann, { kind: "http", url: http.url });
		await k.holding(ann, k.pi, server, async (ref, ctx) => {
			const read = withTicks(ref, "read")!;
			await until(read.status, is("connected"), within("connected", ctx));
			assert.equal(http.connects(), 1);
			await k.reload();
			await eventually(
				() => http.connects(),
				(connects) => connects === 2,
			);
			await until(read.status, is("connected"), within("connected again", ctx));
			assert.deepEqual(
				read.tools.value.map(({ name }) => name),
				["echo"],
			);
		});
	});
});
