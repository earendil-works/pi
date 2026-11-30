// Callers from their other forms (`callers.ts`): a caller key read back, any other text refused (params are server
// code's); a principal as a caller; whom a make's source writes as (`callerOf`, target §4): a person or an agent as
// itself, a thing, a provider or a plugin as the server.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isChordError } from "@earendil-works/p4/v1";
import { callerOf, callerOfKey, callerOfPrincipal } from "../callers.ts";

describe("callers", () => {
	it("read a caller key back and refuse any other text", () => {
		assert.deepEqual(["person:ann", "worker:s1", "server"].map(callerOfKey), [
			{ kind: "person", person: "ann" },
			{ kind: "agent", session: "s1" },
			{ kind: "server" },
		]);
		assert.throws(
			() => callerOfKey("group:kids"),
			(error: unknown) => isChordError(error, "invalid"),
		);
	});

	it("make a principal a caller, and a make's source the author it writes as", () => {
		assert.deepEqual(callerOfPrincipal({ kind: "person", id: "ann", name: "Ann" }), {
			kind: "person",
			person: "ann",
		});
		assert.deepEqual(callerOfPrincipal({ kind: "worker", session: "s1" }), { kind: "agent", session: "s1" });
		assert.deepEqual(
			[
				callerOf({ kind: "person", person: "ann" }),
				callerOf({ kind: "agent", session: "s1" }),
				callerOf({ kind: "thing", thing: "share" }),
				callerOf({ kind: "provider", name: "radius" }),
				callerOf({ kind: "plugin", plugin: "p4-ssh" }),
			],
			[
				{ kind: "person", person: "ann" },
				{ kind: "agent", session: "s1" },
				{ kind: "server" },
				{ kind: "server" },
				{ kind: "server" },
			],
		);
	});
});
