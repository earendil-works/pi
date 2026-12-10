// The agents' `rename` tool's card (`rename-card.ts`): its words name the new name from the call's arguments, whole
// (live) or in a settled script's cut text, and nothing when the text is cut short.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/p4/v1";
import type { CardCall } from "@earendil-works/p4/v1/web/transcript";
import { RENAME_CARD, RENAME_TOOL } from "../../plugins/harness/rename-card.ts";

const call = (args: CardCall["args"]): CardCall => ({
	name: RENAME_TOOL,
	args,
	status: "done",
	session: "s1" as SessionId,
});

describe("the rename card", () => {
	it("names the new name, from whole arguments or a script's cut text; none when cut short", () => {
		const object = (args: CardCall["args"]) => RENAME_CARD.describe!(call(args)).label.object;
		assert.deepEqual(
			[
				object({ kind: "object", value: { name: "Release plan" } }),
				object({ kind: "cut", text: '{"name":"Release plan","thing":"t1"}' }),
				object({ kind: "cut", text: '{"name":"Release pl...' }),
			],
			["“Release plan”", "“Release plan”", undefined],
		);
	});
});
