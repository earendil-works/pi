import { afterEach, describe, expect, it } from "vitest";
import {
	haveStrictToolsBeenRejected,
	markStrictToolsRejected,
	strictToolRejectionReason,
} from "../src/api/strict-tool-rejections.ts";
import { cleanupSessionResources } from "../src/session-resources.ts";

describe("strict tool rejection reasons", () => {
	it.each([
		["The compiled grammar is too large, which would cause performance issues.", "strict_tool_limits_exceeded"],
		[
			"Too many strict tools (32). The maximum number of strict tools supported is 20.",
			"strict_tool_limits_exceeded",
		],
		[
			"Schemas contains too many parameters with union types (480 parameters with type arrays or anyOf).",
			"strict_tool_limits_exceeded",
		],
		[
			"tools.create_ticket.input_schema: property 'x-order' at '#/properties/title' is not supported, because it is not a JSON Schema keyword. Remove it.",
			"strict_tool_schema_unsupported",
		],
		["Invalid tool schema", undefined],
	])("classifies %s", (message, reason) => {
		expect(strictToolRejectionReason(message)).toBe(reason);
	});
});

describe("strict tool rejection sessions", () => {
	afterEach(() => cleanupSessionResources());

	it("remembers marked sessions until their cleanup", () => {
		markStrictToolsRejected("a");
		markStrictToolsRejected("b");
		markStrictToolsRejected(undefined);
		expect(haveStrictToolsBeenRejected("a")).toBe(true);
		expect(haveStrictToolsBeenRejected("c")).toBe(false);
		expect(haveStrictToolsBeenRejected(undefined)).toBe(false);

		cleanupSessionResources("a");
		expect(haveStrictToolsBeenRejected("a")).toBe(false);
		expect(haveStrictToolsBeenRejected("b")).toBe(true);

		cleanupSessionResources();
		expect(haveStrictToolsBeenRejected("b")).toBe(false);
	});

	it("drops the oldest session beyond 10,000", () => {
		for (let index = 0; index <= 10_000; index++) markStrictToolsRejected(`session-${index}`);
		expect(haveStrictToolsBeenRejected("session-0")).toBe(false);
		expect(haveStrictToolsBeenRejected("session-1")).toBe(true);
		expect(haveStrictToolsBeenRejected("session-10000")).toBe(true);
	});
});
