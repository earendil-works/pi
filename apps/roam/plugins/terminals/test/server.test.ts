// The terminals plugin's server facet (`server.ts`). Pins: the page's CSP lets it compile WebAssembly (the terminal
// view's libghostty-vt), and only that: no `'unsafe-eval'`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";

let server: TestServer;

beforeEach(async () => {
	server = await testServer({}, context);
});

afterEach(() => server.close(context));

describe("the page's CSP", () => {
	it("lets the page compile WebAssembly, and nothing more", async () => {
		const response = await fetch(`http://127.0.0.1:${server.port}/`);
		await response.body?.cancel();
		const csp = response.headers.get("content-security-policy") ?? "";
		const scripts = csp.split(";").find((directive) => directive.trim().startsWith("script-src")) ?? "";
		assert.match(scripts, /'wasm-unsafe-eval'/);
		assert.doesNotMatch(scripts, /'unsafe-eval'/);
	});
});
