// The MCP server's contract's pure reads: two transports are the same only field by field; a status's problem is none
// while connected.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { McpTransport } from "../contract.ts";
import { sameTransport, statusProblem } from "../own.ts";

describe("two transports", () => {
	it("are the same only field by field", () => {
		const stdio: McpTransport = { kind: "stdio", command: "uvx", args: ["a"] };
		assert.ok(sameTransport(stdio, { kind: "stdio", command: "uvx", args: ["a"] }));
		assert.ok(!sameTransport(stdio, { ...stdio, args: ["a", "b"] }));
		assert.ok(!sameTransport(stdio, { ...stdio, folder: ids.folder("/srv") }));
		assert.ok(!sameTransport(stdio, { kind: "http", url: "https://acme.dev" }));
		assert.ok(!sameTransport({ kind: "http", url: "https://a.dev" }, { kind: "http", url: "https://b.dev" }));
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
