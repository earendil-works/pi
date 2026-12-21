// Callers from their other forms (`callers.ts`): a caller key read back, any other text refused (params are server
// code's); a principal as a caller; whom a make's source writes as (`callerOf`, target §4): a person or an agent as
// itself, a thing, a provider or a plugin as the server.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type CallerKey, isChordError } from "@earendil-works/pi-roam/v1";
import { callerOf, callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { callerOfKey } from "../../src/things/callers.ts";

describe("callers", () => {
	it("read a caller key back and refuse any other text", () => {
		assert.deepEqual(
			// The keys' texts as params carry them.
			(["person:ann", "worker:s1", "server"] as CallerKey[]).map(callerOfKey),
			[
				{ kind: "person", person: ids.person("ann") },
				{ kind: "agent", session: ids.session("s1") },
				{ kind: "server" },
			],
		);
		assert.throws(
			// A text no `callerKeyOf` writes, as a stored key could hold.
			() => callerOfKey("group:kids" as CallerKey),
			(error: unknown) => isChordError(error, "invalid"),
		);
	});

	it("make a principal a caller, and a make's source the author it writes as", () => {
		assert.deepEqual(callerOfPrincipal({ kind: "person", person: ids.person("ann"), name: "Ann" }), {
			kind: "person",
			person: ids.person("ann"),
		});
		assert.deepEqual(callerOfPrincipal({ kind: "worker", session: ids.session("s1") }), {
			kind: "agent",
			session: ids.session("s1"),
		});
		assert.deepEqual(
			[
				callerOf({ kind: "person", person: ids.person("ann") }),
				callerOf({ kind: "agent", session: ids.session("s1") }),
				callerOf({ kind: "thing", thing: ids.thing("share") }),
				callerOf({ kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" }),
				callerOf({ kind: "plugin", plugin: ids.plugin("p4-ssh") }),
			],
			[
				{ kind: "person", person: ids.person("ann") },
				{ kind: "agent", session: ids.session("s1") },
				{ kind: "server" },
				{ kind: "server" },
				{ kind: "server" },
			],
		);
	});
});
