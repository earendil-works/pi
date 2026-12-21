// The Terminals pane's piece (`terminal-route.ts`): a terminal round-trips as its id, none is the pane's start, and a
// segment that is no terminal's id, or more than one, is malformed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import type { TerminalId } from "../contract.ts";
import { terminalRoute } from "../terminal-route.ts";

// A terminal's id as the server makes them: the test's own.
const TERMINAL = "t-1" as TerminalId;

describe("the pane's piece", () => {
	it("round-trips a terminal as its id", () => {
		assert.deepEqual(terminalRoute.format(TERMINAL), [TERMINAL]);
		assert.deepEqual(terminalRoute.parse([TERMINAL]), { value: TERMINAL, inner: [] });
	});

	it("is the start without segments", () => {
		assert.deepEqual(terminalRoute.parse([]), { value: undefined, inner: [] });
		assert.deepEqual(terminalRoute.format(undefined), []);
	});

	it("is malformed for a segment no id is, or a second segment", () => {
		assert.equal(terminalRoute.parse(["a b"]), undefined);
		assert.equal(terminalRoute.parse([""]), undefined);
		assert.equal(terminalRoute.parse([TERMINAL, "more"]), undefined);
	});
});
