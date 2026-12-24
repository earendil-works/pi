// This Pi's `mcp.json` entries checked (`pi-file-config.ts`): each row of what an entry may hold (an HTTP server, a
// stdio one with a full folder, `enabled: false` whatever else the entry holds, `timeout` and `protocol` kept but not
// applied, `description` ignored, `oauth` naming the person's own client by its ID and port) and every refusal
// (headers, environment variables, a client's secret or any other field of `oauth`, an address with credentials, a
// variable, a relative folder, a bad `enabled`, a name longer than a key, what pi-mcp or the kind's input refuses),
// one bad entry keeping the rest; no reason quotes a value.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { layerEntriesOf, type PiFileEntry } from "../pi-file-config.ts";

/** The entries of `servers`, by name. */
function entries(servers: Record<string, unknown>): Record<string, PiFileEntry> {
	// The test's entries are JSON.
	return Object.fromEntries(layerEntriesOf(servers as never));
}

/** Entry `entry`'s reason when refused. */
function reason(entry: PiFileEntry | undefined): string {
	assert.equal(entry?.kind, "refused");
	return entry.kind === "refused" ? entry.reason : "";
}

describe("this Pi's mcp.json entries", () => {
	it("keeps an HTTP server, a stdio one without a folder and one with a full folder", () => {
		const got = entries({
			linear: { url: "https://mcp.linear.app/mcp", description: "ignored" },
			bare: { command: "tool" },
		});
		assert.deepEqual(got.linear, {
			kind: "server",
			input: { transport: { kind: "http", url: "https://mcp.linear.app/mcp" } },
			notApplied: [],
		});
		assert.deepEqual(got.bare?.kind === "server" ? got.bare.input : undefined, {
			transport: { kind: "stdio", command: "tool", args: [] },
		});
		const folder = entries({ files: { command: "npx", args: ["-y", "server"], cwd: "/srv/files" } }).files;
		assert.deepEqual(folder?.kind === "server" ? folder.input : undefined, {
			transport: { kind: "stdio", command: "npx", args: ["-y", "server"], folder: "/srv/files" },
		});
	});

	it("keeps `timeout` and `protocol`, noting they aren't applied", () => {
		const got = entries({ slow: { url: "https://example.com/mcp", timeout: 30, protocol: "auto" } }).slow;
		assert.deepEqual(got?.kind === "server" ? got.notApplied : undefined, ["timeout", "protocol"]);
	});

	it("turns an entry with `enabled: false` off whatever else it holds; `enabled` must be a boolean", () => {
		const got = entries({
			off: { url: "https://example.com/mcp", enabled: false, headers: { Authorization: "x" } },
			on: { url: "https://example.com/mcp", enabled: true },
			odd: { url: "https://example.com/mcp", enabled: "no" },
		});
		assert.deepEqual(got.off, { kind: "disabled" });
		assert.equal(got.on?.kind, "server");
		assert.equal(reason(got.odd), "enabled must be true or false");
	});

	it("refuses what the kind can't hold, credentials, variables, a relative folder and a name it can't key; the rest is kept", () => {
		const got = entries({
			headers: { url: "https://example.com/mcp", headers: { Authorization: "x" } },
			env: { command: "a", env: { A: "b" } },
			userinfo: { url: "https://user:pass@example.com/mcp" },
			variable: { url: `https://example.com/\${PATH}` },
			argument: { command: "a", args: [`\${KEY}`] },
			relative: { command: "a", cwd: "work" },
			home: { command: "a", cwd: "~/work" },
			notAnObject: "https://example.com",
			neither: { description: "x" },
			sse: { url: "https://example.com/mcp", type: "sse" },
			"files/a~b": { command: "npx" },
			["x".repeat(201)]: { command: "npx" },
			kept: { url: "https://example.com/mcp" },
		});
		for (const name of ["headers", "env"])
			assert.match(reason(got[name]), /aren't supported in this Pi's mcp.json yet/);
		assert.match(reason(got.userinfo), /carries credentials/);
		for (const name of ["variable", "argument"]) assert.match(reason(got[name]), /expands no variables/);
		for (const name of ["relative", "home"]) assert.match(reason(got[name]), /full path/);
		for (const name of ["notAnObject", "neither", "sse", "files/a~b"]) assert.equal(got[name]?.kind, "refused", name);
		assert.equal(got["x".repeat(201)]?.kind, "refused", "a name longer than a key refused");
		assert.match(reason(got["x".repeat(201)]), /at most 200 characters/);
		assert.equal(got.kept?.kind, "server");
	});

	it("keeps the person's own client of an HTTP server, by its ID and return port", () => {
		const url = "https://example.com/mcp";
		const got = entries({
			both: { url, oauth: { clientId: "c.1", callbackPort: 3118 } },
			id: { url, oauth: { clientId: "c.1" } },
		});
		const oauthOf = (entry: PiFileEntry | undefined) => (entry?.kind === "server" ? entry.input : undefined);
		assert.deepEqual(oauthOf(got.both), {
			transport: { kind: "http", url, oauth: { clientId: "c.1", callbackPort: 3118 } },
		});
		assert.deepEqual(oauthOf(got.id), { transport: { kind: "http", url, oauth: { clientId: "c.1" } } });
	});

	it("refuses a client's secret, saying where it is entered, and every other field of `oauth`; quotes none of them", () => {
		const url = "https://example.com/mcp";
		const got = entries({
			secret: { url, oauth: { clientId: "m4rk", clientSecret: "m4rk1" } },
			oddSecret: { url, oauth: { clientId: "m4rk", clientSecret: { value: "m4rk1" } } },
			callbackUrl: { url, oauth: { clientId: "m4rk", callbackUrl: "http://localhost:1/m4rk2" } },
			scope: { url, oauth: { clientId: "m4rk", scope: "m4rk3" } },
			clientName: { url, oauth: { clientId: "m4rk", clientName: "m4rk4" } },
			registration: { url, oauth: { clientRegistration: "dcr" } },
			metadata: { url, oauth: { clientId: "m4rk", authServerMetadataUrl: "https://m4rk5.example" } },
			unknown: { url, oauth: { clientId: "m4rk", m4rk6: true } },
			noId: { url, oauth: { callbackPort: 3118 } },
			noObject: { url, oauth: "m4rk7" },
			badId: { url, oauth: { clientId: 7 } },
			emptyId: { url, oauth: { clientId: "" } },
			spacedId: { url, oauth: { clientId: "m4rk 8" } },
			badPort: { url, oauth: { clientId: "m4rk", callbackPort: 70_000 } },
			variable: { url, oauth: { clientId: `\${M4RK_ID}` } },
			program: { command: "a", oauth: { clientId: "m4rk" } },
		});
		for (const [name, entry] of Object.entries(got)) {
			assert.equal(entry.kind, "refused", name);
			assert.doesNotMatch(reason(entry), /m4rk/i, name);
		}
		for (const name of ["secret", "oddSecret"]) assert.match(reason(got[name]), /enter it in the server's Settings/);
		for (const name of ["callbackUrl", "scope", "clientName", "registration", "metadata", "unknown"])
			assert.match(reason(got[name]), /takes only "clientId" and "callbackPort"/, name);
		assert.match(reason(got.noId), /needs "clientId"/);
		assert.match(reason(got.variable), /expands no variables/);
		assert.match(reason(got.program), /not a program/);
	});

	it("has no entries for an empty `mcpServers`", () => {
		assert.equal(layerEntriesOf({}).size, 0);
	});

	it("quotes no value in a reason: an address, a program, its arguments, its folder, a header or an environment value", () => {
		const got = layerEntriesOf({
			a: { url: "https://u:m4rk1@example.com/mcp?key=m4rk2" },
			b: { url: `https://example.com/mcp?key=m4rk3\${X}` },
			c: { command: `/opt/m4rk4/\${BIN}` },
			d: { command: "a", args: [`--key=m4rk5\${KEY}`] },
			e: { command: "a", cwd: "m4rk6/work" },
			f: { url: "https://example.com/mcp", headers: { Authorization: "Bearer m4rk7" } },
			g: { command: "a", env: { TOKEN: "m4rk8" } },
			h: { url: "https://example.com/mcp", enabled: "m4rk9" },
			i: { url: `https://example.com/${"m4rk0".repeat(500)}` },
		});
		for (const [name, entry] of got) {
			assert.equal(entry.kind, "refused", name);
			assert.doesNotMatch(entry.kind === "refused" ? entry.reason : "", /m4rk/, name);
		}
	});
});
