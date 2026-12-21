// The mcp plugin's shared names (`own.ts`): a server's key (`serverKey`): pi's `<namespace>|<url>`, the machine added
// for a loopback address only (the base's `isLoopback`, the rule the sign-in's clear-text check uses too, so an address
// keyed per machine is one the sign-in takes in clear text).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { serverKey } from "../own.ts";

const BOX = ids.thing("box", MachineV1);

describe("a server's key", () => {
	it("is pi's namespace and address, the machine added for a loopback address only", () => {
		assert.equal(serverKey("mcp__web", "https://example.com/mcp", BOX), "mcp__web|https://example.com/mcp");
		assert.equal(serverKey("mcp__web", "http://127.0.0.2:8/mcp", BOX), `mcp__web|http://127.0.0.2:8/mcp|${BOX}`);
	});
});
