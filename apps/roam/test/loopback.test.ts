// The base's loopback rule (`isLoopback`, `/v1`): this machine's own hosts, one rule for every plugin that asks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isLoopback } from "@earendil-works/pi-roam/v1";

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
