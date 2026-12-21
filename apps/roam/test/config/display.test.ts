// What of a config file may be shown (`src/config/display.ts`): only what a display pattern covers, "value" only over
// parts a schema types throughout, open parts as "(set)", pointers cut back to a shown part, a failing label hidden,
// and schema errors in the base's own words, never a value.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { arr, bool, int, map, obj, opt, str, union, unknown } from "@earendil-works/pi-roam/v1";
import { declaredFile } from "../../src/config/config-file.ts";
import {
	type ConfigDisplay,
	HIDDEN_LABEL,
	schemaErrors,
	shownLeaves,
	shownPointer,
	shownValue,
} from "../../src/config/display.ts";

const MARKER = "SECRET-MARKER-7f3a";

const MCP_DISPLAY: ConfigDisplay = { "/mcpServers/*": "present" };

describe("a config file's display", () => {
	it("refuses a value pattern over unknown() or an open object, and takes one over typed fields", () => {
		const file = (schema: Parameters<typeof declaredFile>[0]["schema"], display: ConfigDisplay) =>
			declaredFile({ name: "acme.json", format: "json", schema, adminSchema: schema, display, reporters: [] });
		assert.throws(
			() => file(obj({ a: unknown() }), { "/a": "value" }),
			/doesn't type it throughout/,
			"a value pattern over unknown() is refused",
		);
		assert.throws(() => file(obj({ a: obj({ b: str() }, { open: true }) }), { "/a": "value" }), /throughout/);
		assert.doesNotThrow(
			() => file(obj({ a: int() }, { open: true }), { "/a": "value" }),
			"a field of an open object",
		);
		assert.doesNotThrow(() => file(obj({ list: arr(str()), on: opt(bool()) }), { "/list": "value", "/on": "value" }));
	});

	it("shows an open part only as set, keys of shown parts, nothing uncovered", () => {
		const value = {
			mcpServers: { linear: { url: `https://x/?key=${MARKER}`, headers: { Authorization: MARKER } } },
			other: MARKER,
		};
		const leaves = shownLeaves(value, MCP_DISPLAY);
		assert.deepEqual(leaves, [{ at: "/mcpServers/linear", present: true }]);
		assert.doesNotMatch(JSON.stringify(leaves), new RegExp(MARKER));
	});

	it("cuts a pointer back to the deepest shown part, the file when none", () => {
		assert.equal(shownPointer("/mcpServers/linear/headers/Authorization", MCP_DISPLAY), "/mcpServers/linear");
		assert.equal(shownPointer("/secret/deep", MCP_DISPLAY), "/");
		assert.equal(shownPointer("/plugins/deny/3", { "/plugins/deny": "value" }), "/plugins/deny/3");
		assert.equal(
			shownPointer("/kinds/x.y", { "/kinds/*/lock": "value" }),
			"/kinds/x.y",
			"on the way to a shown part",
		);
	});

	// Astra, code review: a path below unknown(), a wildcard over an open object's keys and an untyped union branch
	// were taken as paths the schema can't have, and their values shown.
	it("refuses a value pattern below unknown(), over an open object's keys, or over an untyped branch", () => {
		const file = (schema: Parameters<typeof declaredFile>[0]["schema"], display: ConfigDisplay) =>
			declaredFile({ name: "acme.json", format: "json", schema, adminSchema: schema, display, reporters: [] });
		assert.throws(
			() => file(obj({ data: unknown() }), { "/data/title": "value" }),
			/throughout/,
			"a path inside unknown(): unchecked",
		);
		assert.throws(() => file(obj({ title: str() }, { open: true }), { "/*": "value" }), /throughout/, "a wildcard");
		assert.throws(() => file(obj({ title: str() }, { open: true }), { "/other": "value" }), /throughout/);
		assert.throws(
			() => file(union([obj({ a: obj({ b: str() }) }), obj({ a: unknown() })]), { "/a/b": "value" }),
			/throughout/,
			"an untyped union branch",
		);
		assert.doesNotThrow(() => file(obj({ title: str() }, { open: true }), { "/title": "value" }), "a declared field");
		assert.doesNotThrow(() => file(obj({ a: int() }), { "/b/c": "value" }), "a path the schema can't have");
	});

	it("hides a label that throws, never the value, and logs only where it failed", (t) => {
		const errors = t.mock.method(console, "error", () => {});
		const leaves = shownLeaves(
			{ a: MARKER },
			{
				"/a": () => {
					throw new Error(MARKER);
				},
			},
		);
		assert.deepEqual(leaves, [{ at: "/a", value: HIDDEN_LABEL }]);
		const logged = errors.mock.calls.map(({ arguments: [line] }) => String(line)).join("\n");
		assert.match(logged, /the display label of \/a failed/);
		assert.doesNotMatch(logged, new RegExp(MARKER));
	});

	it("shows a value only through a typed schema it checks against", () => {
		assert.equal(shownValue(true, bool()), true);
		assert.equal(shownValue({ token: MARKER }, map(unknown())), undefined, "an open schema");
		assert.equal(shownValue("x", int()), undefined, "a value the schema refuses");
	});

	it("words schema errors by keyword, naming keys and types but no value", () => {
		const schema = obj({ command: str(), port: int({ min: 1, max: 9 }), mode: opt(str()) });
		const errors = schemaErrors(schema, { port: 99, mode: 5, extra: MARKER });
		assert.deepEqual(
			errors.map(({ at, text }) => `${at} ${text}`).sort(),
			[
				"/command a required key is missing: `command`",
				"/extra unknown key",
				"/mode wrong type: a string is expected",
				"/port out of range",
			].sort(),
		);
		assert.doesNotMatch(JSON.stringify(errors), new RegExp(MARKER));
	});
});
