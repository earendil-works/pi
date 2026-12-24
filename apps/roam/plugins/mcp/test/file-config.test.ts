// The `mcp.json` files' trust boundary: stdio servers and servers by URL, nothing that reaches past the location
// (credentials, placement, variables), the project's file turning the machine's servers on or off and never redefining one, names
// that would share tool names refused after the first, and what makes two servers the same.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type FileServer, locationConfig, parseMachineFile, parseProjectFile, sameServer } from "../file-config.ts";

/** A file's text with these `mcpServers`. */
function file(servers: Record<string, unknown>): string {
	return JSON.stringify({ mcpServers: servers });
}

/** The reasons of a file's problems, by server. */
function reasons(problems: readonly { server: string | undefined; reason: string }[]): Record<string, string> {
	return Object.fromEntries(problems.map(({ server, reason }) => [server ?? "", reason]));
}

describe("a machine's mcp.json", () => {
	it("gives its stdio servers with their fields, in the file's order", () => {
		const config = parseMachineFile(
			file({
				files: { command: "npx", args: ["-y", "@acme/files", "."], env: { MODE: "fast" }, cwd: "sub" },
				docs: { command: "docs-mcp", description: " The docs ", timeout: 2.5, protocol: "2026-07-28" },
				off: { command: "off-mcp", enabled: false },
			}),
		);
		assert.deepEqual(config.problems, []);
		assert.deepEqual(
			config.servers.map((server) => server.name),
			["files", "docs", "off"],
		);
		assert.deepEqual(config.servers[0], {
			name: "files",
			transport: {
				kind: "stdio",
				command: "npx",
				args: ["-y", "@acme/files", "."],
				env: { MODE: "fast" },
				cwd: "sub",
			},
			description: "",
			timeoutMs: undefined,
			protocol: "auto",
			enabled: true,
		});
		assert.equal(config.servers[1]?.description, "The docs");
		assert.equal(config.servers[1]?.timeoutMs, 2500);
		assert.equal(config.servers[1]?.protocol, "2026-07-28");
		assert.equal(config.servers[2]?.enabled, false);
	});

	it("gives nothing for an empty file, and one problem for text that is no configuration", () => {
		assert.deepEqual(parseMachineFile("  \n"), { servers: [], problems: [] });
		assert.deepEqual(parseMachineFile("\uFEFF{}"), { servers: [], problems: [] });
		for (const text of ["{ nope", "[]", JSON.stringify({ mcpServers: [] })]) {
			const config = parseMachineFile(text);
			assert.deepEqual(config.servers, [], text);
			assert.equal(config.problems.length, 1, text);
			assert.equal(config.problems[0]?.server, undefined, text);
		}
	});

	it("gives a server by URL with its fields", () => {
		const config = parseMachineFile(
			file({
				web: { url: "https://example.com/mcp", description: "The web", type: "http" },
				local: { url: "http://localhost:3/mcp" },
			}),
		);
		assert.deepEqual(config.problems, []);
		assert.deepEqual(config.servers[0], {
			name: "web",
			transport: { kind: "http", url: "https://example.com/mcp" },
			description: "The web",
			timeoutMs: undefined,
			protocol: "auto",
			enabled: true,
		});
		assert.deepEqual(config.servers[1]?.transport, { kind: "http", url: "http://localhost:3/mcp" });
	});

	it("refuses an address carrying credentials, without saying them", () => {
		const config = parseMachineFile(
			file({
				userinfo: { url: "https://ann:s3cret@example.com/mcp" },
				user: { url: "https://ann@example.com/mcp" },
				variable: { url: `https://ann:\${TOKEN}@example.com/mcp` },
			}),
		);
		assert.deepEqual(config.servers, []);
		const why = reasons(config.problems);
		for (const name of ["userinfo", "user", "variable"]) {
			assert.match(why[name] ?? "", /address carries credentials/, name);
			assert.doesNotMatch(why[name] ?? "", /ann|s3cret|TOKEN/, `${name}: no credential said`);
		}
	});

	it("refuses credentials and placement, also on a server by URL, keeping the other entries", () => {
		const config = parseMachineFile(
			file({
				webHeaders: { url: "https://example.com/mcp", headers: { Authorization: "Bearer x" } },
				webOauth: { url: "https://example.com/mcp", oauth: { clientId: "c" } },
				webAuth: { url: "https://example.com/mcp", auth: { provider: "x" } },
				webVariable: { url: `https://\${HOST}/mcp` },
				authed: { command: "a", auth: { provider: "x" } },
				oauthed: { command: "a", oauth: {} },
				headed: { command: "a", headers: { Authorization: "x" } },
				placed: { command: "a", runOn: "host" },
				shared: { command: "a", shared: true },
				kept: { command: "kept" },
			}),
		);
		assert.deepEqual(
			config.servers.map((server) => server.name),
			["kept"],
		);
		const why = reasons(config.problems);
		for (const name of ["webHeaders", "webAuth", "authed", "headed"]) {
			assert.match(why[name] ?? "", /doesn't choose where a credential goes/, name);
		}
		for (const name of ["webOauth", "oauthed"])
			assert.match(
				why[name] ?? "",
				/doesn't choose the app a person signs in with; add the server in Settings/,
				name,
			);
		assert.match(why.webVariable ?? "", /expands no variables.*\(in the address\)/);
		assert.doesNotMatch(why.webVariable ?? "", /HOST/, "the address isn't repeated");
		assert.match(why.placed ?? "", /"runOn" is refused/);
		assert.match(why.shared ?? "", /"shared" is refused/);
	});

	it("refuses entries pi-mcp refuses (a bad name, a bad field)", () => {
		const config = parseMachineFile(file({ "bad name": { command: "a" }, odd: { command: "a", args: "x" } }));
		assert.deepEqual(config.servers, []);
		assert.equal(config.problems.length, 2);
	});

	it("expands no variable: an env entry naming its own variable is left to the machine, any other reference refused", () => {
		const config = parseMachineFile(
			file({
				own: { command: "a", env: { TOKEN: `\${TOKEN}`, MODE: "x" } },
				other: { command: "a", env: { TOKEN: `\${SECRET}` } },
				inside: { command: "a", env: { URL: `https://\${HOST}/x` } },
				arg: { command: "a", args: [`--key=\${KEY}`] },
				program: { command: `\${HOME}/bin/a` },
				folder: { command: "a", cwd: `\${HOME}` },
			}),
		);
		assert.deepEqual(
			config.servers.map((server) => [server.name, server.transport.kind === "stdio" ? server.transport.env : {}]),
			[["own", { MODE: "x" }]],
		);
		const why = reasons(config.problems);
		for (const name of ["other", "inside", "arg", "program", "folder"])
			assert.match(why[name] ?? "", /expands no variables/, name);
	});

	it("refuses a server whose tools would be named like an earlier one's", () => {
		const config = parseMachineFile(file({ "a-b": { command: "a" }, a_b: { command: "b" } }));
		assert.deepEqual(
			config.servers.map((server) => server.name),
			["a-b"],
		);
		assert.match(reasons(config.problems).a_b ?? "", /named like those of "a-b"/);
	});
});

describe("the reasons a file's entries are refused", () => {
	it("never quote a value: an address, a program, its arguments, its folder, a header or an environment value", () => {
		const marker = (n: number) => `m4rk${n}`;
		const config = parseMachineFile(
			file({
				address: { url: `https://u:${marker(1)}@example.com/mcp?key=${marker(2)}` },
				addressVariable: { url: `https://example.com/mcp?key=${marker(3)}\${X}` },
				program: { command: `/opt/${marker(4)}/\${BIN}` },
				argument: { command: "a", args: [`--key=${marker(5)}\${KEY}`] },
				folder: { command: "a", cwd: `/srv/${marker(6)}/\${D}` },
				header: { url: "https://example.com/mcp", headers: { Authorization: `Bearer ${marker(7)}` } },
				environment: { command: "a", env: { TOKEN: `${marker(8)}\${OTHER}` } },
			}),
		);
		assert.equal(config.problems.length, 7);
		for (const { reason } of config.problems) assert.doesNotMatch(reason, /m4rk/);
		const broken = parseMachineFile(`{ "mcpServers": { "a": { "url": "${marker(9)}" } `);
		assert.deepEqual(broken.problems, [{ server: undefined, reason: "not valid JSON" }]);
	});
});

describe("a project's .pi/mcp.json", () => {
	const machine = parseMachineFile(
		file({ shared: { command: "shared-mcp" }, sleepy: { command: "s", enabled: false } }),
	);

	it("adds servers under the same rules as the machine's file", () => {
		const project = parseProjectFile(
			file({
				lint: { command: "lint-mcp" },
				web: { url: "https://x.dev/mcp" },
				headed: { url: "https://x.dev/mcp", headers: { A: "b" } },
			}),
			machine.servers,
		);
		assert.deepEqual(
			project.servers.map((server) => server.name),
			["lint", "web"],
		);
		assert.match(reasons(project.problems).headed ?? "", /credential/);
	});

	it("turns a server of the machine's file on or off with an entry holding only enabled", () => {
		const project = parseProjectFile(
			file({ shared: { enabled: false }, sleepy: { enabled: true } }),
			machine.servers,
		);
		assert.deepEqual(project.problems, []);
		assert.deepEqual(
			[...project.enabled],
			[
				["shared", false],
				["sleepy", true],
			],
		);
	});

	it("refuses an override of no machine server, an override setting more than enabled, and a redefinition", () => {
		const project = parseProjectFile(
			file({
				ghost: { enabled: true },
				wide: { enabled: true, env: {} },
				shared: { command: "mine" },
				sleepy: { enabled: "yes" },
			}),
			[...machine.servers, { ...machine.servers[0]!, name: "wide" }],
		);
		assert.deepEqual(project.servers, []);
		assert.deepEqual(project.enabled, new Map());
		const why = reasons(project.problems);
		assert.match(why.ghost ?? "", /needs "command"/);
		assert.match(why.wide ?? "", /sets only "enabled"/);
		assert.match(why.shared ?? "", /defines "shared"/);
		assert.match(why.sleepy ?? "", /enabled must be a boolean/);
	});

	it("refuses a server whose tools would be named like a machine server's", () => {
		const project = parseProjectFile(
			file({ shared_: { command: "x" } }),
			parseMachineFile(file({ "shared-": { command: "a" } })).servers,
		);
		assert.deepEqual(project.servers, []);
		assert.match(reasons(project.problems).shared_ ?? "", /named like those of "shared-"/);
	});
});

describe("a location's servers", () => {
	const machine = parseMachineFile(
		file({ on: { command: "on" }, off: { command: "off", enabled: false }, bad: { command: "b", runOn: "x" } }),
	);

	it("are the machine's enabled ones without a project file", () => {
		const config = locationConfig(machine, undefined);
		assert.deepEqual(
			config.servers.map((server) => server.name),
			["on"],
		);
		assert.equal(config.problems.length, 1);
	});

	it("follow the project's switches, then add the project's own enabled servers", () => {
		const project = parseProjectFile(
			file({
				on: { enabled: false },
				off: { enabled: true },
				own: { command: "own" },
				idle: { command: "i", enabled: false },
			}),
			machine.servers,
		);
		const config = locationConfig(machine, project);
		assert.deepEqual(
			config.servers.map((server) => [server.name, server.enabled]),
			[
				["off", true],
				["own", true],
			],
		);
	});

	it("are the project's alone without a machine file", () => {
		const project = parseProjectFile(file({ own: { command: "own" } }), []);
		assert.deepEqual(
			locationConfig(undefined, project).servers.map((server) => server.name),
			["own"],
		);
	});
});

describe("the same server", () => {
	const base: FileServer = parseMachineFile(file({ s: { command: "a", args: ["x"], env: { A: "1" } } })).servers[0]!;
	const stdio = { kind: "stdio" as const, command: "a", args: ["x"], env: { A: "1" }, cwd: undefined };
	const web: FileServer = { ...base, transport: { kind: "http", url: "https://x.dev/mcp" } };

	it("is the same field by field, and another when any field that reaches it differs", () => {
		assert.equal(sameServer(base, { ...base, transport: { ...stdio, args: ["x"], env: { A: "1" } } }), true);
		assert.equal(sameServer(web, { ...web, transport: { kind: "http", url: "https://x.dev/mcp" } }), true);
		for (const other of [
			{ ...base, transport: { ...stdio, command: "b" } },
			{ ...base, transport: { ...stdio, args: ["y"] } },
			{ ...base, transport: { ...stdio, args: ["x", "y"] } },
			{ ...base, transport: { ...stdio, env: { A: "2" } } },
			{ ...base, transport: { ...stdio, env: { A: "1", B: "2" } } },
			{ ...base, transport: { ...stdio, env: { B: "1" } } },
			{ ...base, transport: { ...stdio, cwd: "sub" } },
			web,
			{ ...web, transport: { kind: "http" as const, url: "https://y.dev/mcp" } },
			{ ...base, timeoutMs: 1000 },
			{ ...base, protocol: "2026-07-28" as const },
			{ ...base, description: "new" },
		])
			assert.equal(sameServer(base, other), false, JSON.stringify(other));
	});
});
