// The conformance cases every host runs (`spec/conformance.ts`, as `conformance.json`): the page's and a host's readers
// take each message as the cases say, the route keys are the page's own as they say, and the reference host and window
// (`spec/reference-host.ts`, `spec/reference-window.ts`) follow every trace.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HOST_MESSAGES, PAGE_MESSAGES, ROUTE_KEYS, TRACES, WINDOW_TRACES } from "../spec/conformance.ts";
import { ReferenceHost } from "../spec/reference-host.ts";
import { ReferenceWindow } from "../spec/reference-window.ts";
import { isRouteKey, readHostMessage, readPageMessage } from "../spec/schemas.ts";

describe("the conformance cases", () => {
	it("are how the page takes each host message", () => {
		for (const { name, message, expect } of HOST_MESSAGES) assert.equal(readHostMessage(message).kind, expect, name);
	});

	it("are how a host takes each page message", () => {
		for (const { name, message, expect } of PAGE_MESSAGES) assert.equal(readPageMessage(message).kind, expect, name);
	});

	it("name the page's own route keys", () => {
		for (const { key, own } of ROUTE_KEYS) assert.equal(isRouteKey(key), own, key);
	});

	it("are traces the reference host follows, step by step", () => {
		for (const trace of TRACES) {
			const host = new ReferenceHost();
			trace.steps.forEach((step, index) => {
				const at = `${trace.name}, step ${index + 1}`;
				assert.deepEqual(host.take(step.event), step.sends, at);
				assert.equal(host.covered, step.covered, at);
				assert.equal(host.signedOut, step.signedOut, at);
			});
		}
	});

	it("are window traces the reference window follows, step by step", () => {
		for (const trace of WINDOW_TRACES) {
			const window = new ReferenceWindow(trace.route);
			trace.steps.forEach((step, index) => {
				const at = `${trace.name}, step ${index + 1}`;
				assert.deepEqual(window.take(step.event), step.effects, at);
				assert.deepEqual(window.view(), step.view, at);
			});
		}
	});
});
