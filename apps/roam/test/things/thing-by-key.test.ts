// Things named by key (`thing-by-key.ts`, target §8 "Things named by key"): `"<kind>:<key>"` reads as a keyed thing,
// `"<kind>"` as the kind's seeded thing, anything else as invalid with a value-free reason; a keyed thing's id is the
// one its keyed make takes (`thingIdFor`), made or not.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KindName, namedThing, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { keyedThingId } from "@earendil-works/pi-roam/v1/server";
import { derivedId } from "../../src/things/keyed-make.ts";

describe("namedThing", () => {
	it("reads a kind and a key: a keyed thing (the key may hold `:` and dots)", () => {
		assert.deepEqual(namedThing({ thing: "pi.mcp.server:linear" }), {
			kind: "keyed",
			thingKind: "pi.mcp.server",
			key: "linear",
		});
		assert.deepEqual(namedThing({ thing: "pi.mcp.server:pi.radius.mcp" }), {
			kind: "keyed",
			thingKind: "pi.mcp.server",
			key: "pi.radius.mcp",
		});
		assert.deepEqual(namedThing({ thing: "acme.polls.poll:a:b" }), {
			kind: "keyed",
			thingKind: "acme.polls.poll",
			key: "a:b",
		});
	});

	it("reads a kind alone: the kind's seeded thing", () => {
		assert.deepEqual(namedThing({ thing: "pi.environments.this-device" }), {
			kind: "seeded",
			thingKind: "pi.environments.this-device",
		});
	});

	it("refuses what no kind is named so, and a key out of bounds, without quoting the value", () => {
		for (const thing of [
			"linear",
			"pi.mcp",
			"mcp.tools.server:x",
			"Pi.Mcp.Server:x",
			"pi..server:x",
			"pi.mcp.server_x:y",
			":linear",
		]) {
			const named = namedThing({ thing });
			assert.equal(named.kind, "invalid", thing);
			assert.ok(named.kind === "invalid" && !named.reason.includes(thing), thing);
		}
		assert.deepEqual(namedThing({ thing: "pi.mcp.server:" }), {
			kind: "invalid",
			reason: "a key is 1 to 200 characters",
		});
		assert.equal(namedThing({ thing: `pi.mcp.server:${"k".repeat(201)}` }).kind, "invalid");
		assert.equal(namedThing({ thing: `pi.mcp.server:${"k".repeat(200)}` }).kind, "keyed");
	});
});

describe("keyedThingId", () => {
	it("is the id a keyed make of that kind and key takes in that Pi", () => {
		const pi = uuidv7() as WorkspaceId;
		const named = { kind: "keyed", thingKind: "pi.mcp.server" as KindName, key: "linear" } as const;
		assert.equal(keyedThingId(pi, named), derivedId(pi, named.thingKind, "linear"));
		assert.notEqual(keyedThingId(uuidv7() as WorkspaceId, named), keyedThingId(pi, named));
	});
});
