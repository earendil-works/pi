// The mcp plugin's shared names (`own.ts`): one loopback rule (`isLoopback`: `localhost`, all of `127.0.0.0/8`, `::1`)
// for both a server's key and the sign-in's clear-text check, so an address keyed per machine is one the sign-in takes
// in clear text; a server's key (`serverKey`): pi's `<namespace>|<url>`, the machine added for a loopback address only.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { isLoopback, serverKey } from "../own.ts";

const BOX = ids.thing("box", MachineV1);

describe("a loopback address", () => {
	it("is localhost, any of 127.0.0.0/8 and ::1, nothing else", () => {
		for (const url of ["http://localhost:3/", "http://127.0.0.1/", "http://127.0.0.2:8/mcp", "http://[::1]:9/"]) {
			assert.equal(isLoopback(new URL(url)), true, url);
		}
		for (const url of [
			"http://128.0.0.1/",
			"https://example.com/",
			"http://localhost.example.com/",
			"http://10.0.0.1/",
		]) {
			assert.equal(isLoopback(new URL(url)), false, url);
		}
	});
});

describe("a server's key", () => {
	it("is pi's namespace and address, the machine added for a loopback address only", () => {
		assert.equal(serverKey("mcp__web", "https://example.com/mcp", BOX), "mcp__web|https://example.com/mcp");
		assert.equal(serverKey("mcp__web", "http://127.0.0.2:8/mcp", BOX), `mcp__web|http://127.0.0.2:8/mcp|${BOX}`);
	});
});
