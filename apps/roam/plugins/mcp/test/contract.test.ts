// The MCP server's contract's pure reads: two transports are the same only field by field; a status's problem is none
// while connected.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { McpTransport } from "../contract.ts";
import { sameApp, sameTransport, statusProblem } from "../own.ts";

describe("two transports", () => {
	it("are the same only field by field", () => {
		const stdio: McpTransport = { kind: "stdio", command: "uvx", args: ["a"] };
		assert.ok(sameTransport(stdio, { kind: "stdio", command: "uvx", args: ["a"] }));
		assert.ok(!sameTransport(stdio, { ...stdio, args: ["a", "b"] }));
		assert.ok(!sameTransport(stdio, { ...stdio, folder: ids.folder("/srv") }));
		assert.ok(!sameTransport(stdio, { kind: "http", url: "https://acme.dev" }));
		assert.ok(!sameTransport({ kind: "http", url: "https://a.dev" }, { kind: "http", url: "https://b.dev" }));
		const own: McpTransport = { kind: "http", url: "https://a.dev", oauth: { clientId: "c", callbackPort: 1 } };
		assert.ok(sameTransport(own, { ...own, oauth: { clientId: "c", callbackPort: 1 } }));
		assert.ok(!sameTransport(own, { ...own, oauth: { clientId: "c" } }));
		assert.ok(!sameTransport(own, { ...own, oauth: { clientId: "d", callbackPort: 1 } }));
		assert.ok(!sameTransport(own, { kind: "http", url: "https://a.dev" }));
	});

	it("are the same app at one address with one client ID, whatever the port; a program is none", () => {
		const own: McpTransport = { kind: "http", url: "https://a.dev", oauth: { clientId: "c", callbackPort: 1 } };
		const asPi: McpTransport = { kind: "http", url: "https://a.dev" };
		const stdio: McpTransport = { kind: "stdio", command: "uvx", args: [] };
		assert.ok(sameApp(own, { ...own, oauth: { clientId: "c" } }));
		assert.ok(sameApp(asPi, { ...asPi }));
		assert.ok(!sameApp(own, asPi));
		assert.ok(!sameApp(own, { ...own, url: "https://b.dev" }));
		assert.ok(!sameApp(own, { ...own, oauth: { clientId: "d" } }));
		assert.ok(!sameApp(stdio, stdio));
	});
});

describe("a status's problem", () => {
	it("is none while connected and at the first connect, else the status's own", () => {
		const problem = { message: { namespace: "pi.mcp", key: "closed", params: [] }, details: "" };
		assert.equal(statusProblem({ kind: "connected" }), null);
		assert.equal(statusProblem({ kind: "connecting", problem: null }), null);
		assert.equal(statusProblem({ kind: "failed", problem }), problem);
	});
});
