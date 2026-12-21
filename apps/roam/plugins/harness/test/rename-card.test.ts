// The agents' `rename` tool's card (`rename-card.ts`): its words name the new name from the call's whole arguments, and
// nothing from a settled script's cut text (no longer JSON: `CardArgs`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { RENAME_CARD, RENAME_TOOL } from "../rename-card.ts";

const call = (args: CardCall["args"]): CardCall => ({
	name: RENAME_TOOL,
	args,
	status: "done",
	session: "s1" as SessionId,
});

describe("the rename card", () => {
	it("names the new name from whole arguments; none from a cut text, which is never parsed again", () => {
		const object = (args: CardCall["args"]) => RENAME_CARD.describe!(call(args)).object;
		assert.deepEqual(
			[
				object({ kind: "object", value: { name: "Release plan" } }),
				object({ kind: "object", value: { name: 7 } }),
				object({ kind: "cut", text: '{"name":"Release plan"}' }),
				object({ kind: "cut", text: '{"name":"Release pl...' }),
			],
			["Release plan", undefined, undefined, undefined],
		);
	});
});
