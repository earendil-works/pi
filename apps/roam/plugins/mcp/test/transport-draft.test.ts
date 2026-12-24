// How a server is reached as typed: an address is http(s) with a host, its own app's client ID required once chosen
// and its return port a port or none, the return address to register following it; a command line gives the program
// and its arguments, a folder is a full path (POSIX's or a Windows drive's) or none; a transport shows as the text
// that gives it back; a new server is named after the address's host or the package a command starts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { McpTransport } from "../contract.ts";
import { sameTransport } from "../own.ts";
import {
	checkedTransport,
	draftOf,
	NO_DRAFT,
	nameOf,
	ownApp,
	returnAddressOf,
	serviceOfDraft,
} from "../transport-draft.ts";

describe("the fields' text", () => {
	it("gives an address only when it is http or https", () => {
		assert.deepEqual(checkedTransport({ ...NO_DRAFT, url: " https://mcp.acme.dev/mcp " }), {
			kind: "ready",
			transport: { kind: "http", url: "https://mcp.acme.dev/mcp" },
		});
		for (const url of ["", "mcp.acme.dev", "ftp://acme.dev", "https://"])
			assert.deepEqual(checkedTransport({ ...NO_DRAFT, url }), { kind: "missing", key: "missingUrl" }, url);
	});

	it("gives the own app's client once chosen: its ID required, its port one of 1 to 65535 or none", () => {
		const url = "https://mcp.acme.dev/mcp";
		const own = { ...NO_DRAFT, url, own: true, clientId: " c.1 ", port: " 3118 " };
		assert.deepEqual(checkedTransport(own), {
			kind: "ready",
			transport: { kind: "http", url, oauth: { clientId: "c.1", callbackPort: 3118 } },
		});
		assert.deepEqual(checkedTransport({ ...own, port: "" }), {
			kind: "ready",
			transport: { kind: "http", url, oauth: { clientId: "c.1" } },
		});
		assert.deepEqual(
			checkedTransport({ ...own, own: false }),
			{ kind: "ready", transport: { kind: "http", url } },
			"Automatic leaves out what was typed",
		);
		for (const clientId of ["", " ", "a b", "ä"])
			assert.deepEqual(
				checkedTransport({ ...own, clientId }),
				{ kind: "missing", key: "missingClientId" },
				clientId,
			);
		for (const port of ["0", "65536", "x", "31.18", "-1", "1e3"])
			assert.deepEqual(checkedTransport({ ...own, port }), { kind: "missing", key: "badReturnPort" }, port);
	});

	it("a service that takes no other client always signs in with the own app, its ID required", () => {
		const slack = { ...NO_DRAFT, url: " https://mcp.slack.com/mcp " };
		assert.equal(serviceOfDraft(slack)?.id, "slack");
		assert.equal(ownApp(slack), true, "though Automatic was never changed");
		assert.deepEqual(checkedTransport(slack), { kind: "missing", key: "missingClientId" });
		assert.deepEqual(checkedTransport({ ...slack, clientId: "1.2" }), {
			kind: "ready",
			transport: { kind: "http", url: "https://mcp.slack.com/mcp", oauth: { clientId: "1.2" } },
		});
		const clear = { ...slack, url: "http://mcp.slack.com/mcp", clientId: "1.2" };
		assert.deepEqual(checkedTransport(clear), { kind: "missing", key: "needsHttps" }, "over https:// alone");
		const stdio = { ...slack, kind: "stdio" as const };
		assert.deepEqual([serviceOfDraft(stdio), ownApp(stdio)], [undefined, false], "a program is none");
		assert.equal(ownApp({ ...slack, url: "https://mcp.acme.dev/mcp" }), false, "another address is Automatic again");
	});

	it("names the return address to register, with the port typed", () => {
		assert.deepEqual(returnAddressOf("3118"), { address: "http://127.0.0.1:3118/callback", exact: true });
		for (const port of ["", "x"])
			assert.deepEqual(returnAddressOf(port), { address: "http://127.0.0.1/callback", exact: false }, port);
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
			{ kind: "http", url: "https://mcp.acme.dev/mcp", oauth: { clientId: "c" } },
			{ kind: "http", url: "https://mcp.acme.dev/mcp", oauth: { clientId: "c", callbackPort: 3118 } },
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
		assert.equal(nameOf({ kind: "http", url: "https://mcp.slack.com/mcp" }), "Slack");
		assert.equal(nameOf({ kind: "http", url: "https://acme.dev/mcp" }), "acme");
		assert.equal(nameOf({ kind: "http", url: "http://localhost:8080/mcp" }), "localhost");
		assert.equal(nameOf({ kind: "http", url: "http://127.0.0.1:8080/mcp" }), "127.0.0.1");
		assert.equal(nameOf({ kind: "stdio", command: "npx", args: ["-y", "@acme/files", "/tmp"] }), "files");
		assert.equal(nameOf({ kind: "stdio", command: "uvx", args: ["mcp-server-fetch"] }), "mcp-server-fetch");
		assert.equal(nameOf({ kind: "stdio", command: "/usr/local/bin/acme-mcp", args: ["--stdio"] }), "acme-mcp");
		assert.equal(nameOf({ kind: "stdio", command: "C:\\tools\\acme-mcp.exe", args: [] }), "acme-mcp.exe");
	});
});
