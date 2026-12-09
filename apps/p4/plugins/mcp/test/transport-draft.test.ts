// How a server is reached as typed: an address is http(s) with a host; a command line gives the program and its
// arguments, a folder is a full path or none; a transport shows as the text that gives it back; two transports compare
// field by field; a new server is named after the address's host or the package a command starts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { McpTransport } from "../contract.ts";
import { checkedTransport, draftOf, NO_DRAFT, nameOf, sameTransport } from "../transport-draft.ts";

describe("the fields' text", () => {
	it("gives an address only when it is http or https", () => {
		assert.deepEqual(checkedTransport({ ...NO_DRAFT, url: " https://mcp.acme.dev/mcp " }), {
			kind: "ready",
			transport: { kind: "http", url: "https://mcp.acme.dev/mcp" },
		});
		for (const url of ["", "mcp.acme.dev", "ftp://acme.dev", "https://"])
			assert.deepEqual(checkedTransport({ ...NO_DRAFT, url }), { kind: "missing", key: "missingUrl" }, url);
	});

	it("gives a command line's program and arguments, in a full path's folder or none", () => {
		const stdio = { ...NO_DRAFT, kind: "stdio" as const, command: "npx -y '@acme/files'" };
		assert.deepEqual(checkedTransport(stdio), {
			kind: "ready",
			transport: { kind: "stdio", command: "npx", args: ["-y", "@acme/files"] },
		});
		assert.deepEqual(checkedTransport({ ...stdio, folder: "/srv" }), {
			kind: "ready",
			transport: { kind: "stdio", command: "npx", args: ["-y", "@acme/files"], folder: "/srv" },
		});
		assert.deepEqual(checkedTransport({ ...stdio, folder: "srv" }), { kind: "missing", key: "badFolder" });
		assert.deepEqual(checkedTransport({ ...stdio, command: " " }), { kind: "missing", key: "missingCommand" });
	});

	it("shows a transport as the text that gives it back", () => {
		const transports: McpTransport[] = [
			{ kind: "http", url: "https://mcp.acme.dev/mcp" },
			{ kind: "stdio", command: "uvx", args: ["mcp server", ""], folder: ids.folder("/srv") },
			{ kind: "stdio", command: "node", args: [] },
		];
		for (const transport of transports) {
			const back = checkedTransport(draftOf(transport));
			assert.ok(back.kind === "ready" && sameTransport(back.transport, transport), JSON.stringify(transport));
		}
	});
});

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

describe("a new server's name", () => {
	it("is the address's host, or the package or script a command starts, else the program", () => {
		assert.equal(nameOf({ kind: "http", url: "https://mcp.acme.dev/mcp" }), "mcp.acme.dev");
		assert.equal(nameOf({ kind: "stdio", command: "npx", args: ["-y", "@acme/files", "/tmp"] }), "files");
		assert.equal(nameOf({ kind: "stdio", command: "uvx", args: ["mcp-server-fetch"] }), "mcp-server-fetch");
		assert.equal(nameOf({ kind: "stdio", command: "/usr/local/bin/acme-mcp", args: ["--stdio"] }), "acme-mcp");
	});
});
