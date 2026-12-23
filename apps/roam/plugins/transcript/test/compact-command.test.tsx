// The composer's own `/compact [instructions]` (`compact-command.ts`): the said text is the command at its first
// character, then whitespace and the instructions (trimmed; none left: none); a mention in them is its words; anything
// else (a leading space, another name, `/compacted`) is a message. The command uses `chips.tsx`, so the cases
// run in the page even though they need no DOM.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import "@earendil-works/pi-roam/v1/testing/component";
import { compactAsked } from "../compact-command.ts";

describe("which sends are /compact", () => {
	it("the command alone, or with instructions after whitespace, trimmed", () => {
		assert.deepEqual(compactAsked(["/compact"]), {});
		assert.deepEqual(compactAsked(["/compact   "]), {});
		assert.deepEqual(compactAsked(["/compact keep the test names "]), { instructions: "keep the test names" });
		assert.deepEqual(compactAsked(["/compact\nline one\nline two"]), { instructions: "line one\nline two" });
	});

	it("a mention in the instructions is its words", () => {
		const mention = {
			kind: "mention",
			type: PartyMention.name,
			subject: { person: ids.person("anna") },
			label: "Anna",
		} as const;
		assert.deepEqual(compactAsked(["/compact keep what ", mention, " said"]), {
			instructions: "keep what @Anna said",
		});
	});

	it("anything else is a message", () => {
		for (const said of [" /compact", "/compacted", "/review", "please /compact", "compact"])
			assert.equal(compactAsked([said]), undefined, said);
	});
});
