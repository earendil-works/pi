// The server user's ssh aliases (`config-hosts.ts`): the `Host` lines' names, each once, patterns, negations and a
// trailing comment left out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aliasesOf } from "../config-hosts.ts";

describe("the aliases of ~/.ssh/config", () => {
	it("are the Host lines' names, a comment after them no alias", () => {
		const text = [
			"Host build # main box",
			"  HostName 10.0.0.2",
			"host web db",
			"Host *.example !skip",
			"Host web",
		].join("\n");
		assert.deepEqual([...aliasesOf(text)], ["build", "web", "db"]);
	});
});
