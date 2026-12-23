// The conformance cases every host runs (`spec/conformance.ts`, as `conformance.json`): the page's and a host's readers
// take each message as the cases say, the route keys are the page's own as they say, and the reference host and window
// (`spec/reference-host.ts`, `spec/reference-window.ts`) follow every trace. The desktop hosts' readers (Swift on
// macOS, C# on Windows) run these cases in their own test suites; here, without their SDKs, their sources' lower bound
// of a number is checked against the cases, so the two can't drift from the spec's "from 1".

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	HOST_MESSAGES,
	NATIVE_HOST_CASES,
	NATIVE_PAGE_CASES,
	PAGE_MESSAGES,
	ROUTE_KEYS,
	TRACES,
	WINDOW_TRACES,
} from "../spec/conformance.ts";
import { ReferenceHost } from "../spec/reference-host.ts";
import { ReferenceWindow } from "../spec/reference-window.ts";
import { isRouteKey, readHostMessage, readPageMessage } from "../spec/schemas.ts";

describe("the conformance cases", () => {
	it("are how the page takes each host message", () => {
		for (const { name, message, expect } of [...HOST_MESSAGES, ...NATIVE_HOST_CASES])
			assert.equal(readHostMessage(message).kind, expect, name);
	});

	it("reports impossible base64 lengths and padding before the composer decodes them", () => {
		for (const data of ["A", "A==", "AA=", "AAAA=", "="]) {
			const files = [{ name: "a.txt", type: "text/plain", data }];
			assert.throws(() => atob(data));
			assert.equal(readHostMessage({ kind: "compose", version: 1, id: "a", files }).kind, "report", data);
		}
	});

	it("are how a host takes each page message", () => {
		for (const { name, message, expect } of [...PAGE_MESSAGES, ...NATIVE_PAGE_CASES])
			assert.equal(readPageMessage(message).kind, expect, name);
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

/** The desktop hosts' number readers: the source file and the guard holding its lower bound. */
const DESKTOP_READERS = [
	{ file: "roam-mac/PiKit/Sources/Page/HostBridgeWire.swift", bound: /sequence >= (\d+), sequence <= maxSequence/ },
	{ file: "roam-windows/Pi.Core/HostBridge.cs", bound: /number is >= (\d+) and <= MaxSequence/ },
];

describe("the desktop hosts' number readers", () => {
	// The page's messages numbered by `sequence`, with their number (a case's message is any value: it may be malformed).
	const numbered = PAGE_MESSAGES.flatMap(({ name, message, expect }) => {
		const { sequence } = message as { readonly sequence?: unknown };
		return typeof sequence === "number" ? [{ name, sequence, expect }] : [];
	});
	const lowestTaken = Math.min(...numbered.filter(({ expect }) => expect === "take").map(({ sequence }) => sequence));
	for (const { file, bound } of DESKTOP_READERS) {
		it(`${file}: takes the lowest number a case takes and reports the cases numbered 0`, () => {
			const found = bound.exec(readFileSync(join(import.meta.dirname, "../../../..", file), "utf8"));
			assert.ok(found !== null, "the guard is where the check looks");
			const lowest = Number(found[1]);
			assert.equal(lowest, lowestTaken);
			for (const { name, sequence, expect } of numbered.filter((one) => one.sequence === 0))
				assert.equal(sequence >= lowest ? "take" : "report", expect, name);
		});
	}
});
