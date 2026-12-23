// How a server is reached as typed: an address is http(s) with a host; a command line gives the program and its
// arguments, a folder is a full path (POSIX's or a Windows drive's) or none; a transport shows as the text that gives it back; a new server is named
// after the address's host or the package a command starts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { McpTransport } from "../contract.ts";
import { sameTransport } from "../own.ts";
import { checkedTransport, draftOf, NO_DRAFT, nameOf } from "../transport-draft.ts";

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
		assert.deepEqual(checkedTransport({ ...stdio, folder: "C:\\srv" }), {
			kind: "ready",
			transport: { kind: "stdio", command: "npx", args: ["-y", "@acme/files"], folder: "C:\\srv" },
		});
		assert.deepEqual(checkedTransport({ ...stdio, folder: "srv" }), { kind: "missing", key: "badFolder" });
		assert.deepEqual(
			checkedTransport({ ...stdio, folder: " /srv" }),
			{ kind: "missing", key: "badFolder" },
			"as typed",
		);
		assert.deepEqual(checkedTransport({ ...stdio, command: " " }), { kind: "missing", key: "missingCommand" });
	});

	it("shows a transport as the text that gives it back", () => {
		const transports: McpTransport[] = [
			{ kind: "http", url: "https://mcp.acme.dev/mcp" },
			{ kind: "stdio", command: "uvx", args: ["mcp server", ""], folder: ids.folder("/srv") },
			{ kind: "stdio", command: "node", args: [] },
			// Astra A, round 1: a trim took the last character of a name ending in a space.
			{ kind: "stdio", command: "npx", args: [], folder: ids.folder("C:\\会議\u3000") },
		];
		for (const transport of transports) {
			const back = checkedTransport(draftOf(transport));
			assert.ok(back.kind === "ready" && sameTransport(back.transport, transport), JSON.stringify(transport));
		}
	});
});

describe("a new server's name", () => {
	it("is the address's host, or the package or script a command starts, else the program", () => {
		assert.equal(nameOf({ kind: "http", url: "https://mcp.acme.dev/mcp" }), "acme");
		assert.equal(nameOf({ kind: "http", url: "https://radius.pi.dev/mcp" }), "radius");
		assert.equal(nameOf({ kind: "http", url: "https://acme.dev/mcp" }), "acme");
		assert.equal(nameOf({ kind: "http", url: "http://localhost:8080/mcp" }), "localhost");
		assert.equal(nameOf({ kind: "http", url: "http://127.0.0.1:8080/mcp" }), "127.0.0.1");
		assert.equal(nameOf({ kind: "stdio", command: "npx", args: ["-y", "@acme/files", "/tmp"] }), "files");
		assert.equal(nameOf({ kind: "stdio", command: "uvx", args: ["mcp-server-fetch"] }), "mcp-server-fetch");
		assert.equal(nameOf({ kind: "stdio", command: "/usr/local/bin/acme-mcp", args: ["--stdio"] }), "acme-mcp");
		assert.equal(nameOf({ kind: "stdio", command: "C:\\tools\\acme-mcp.exe", args: [] }), "acme-mcp.exe");
	});
});
