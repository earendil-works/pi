// The agents' `archive` and `restore` tools' cards (`archive-card.ts`): "Archived a place" and "Restored a place", with
// their running verbs and their summaries counted.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageData, SessionId } from "@earendil-works/pi-roam/v1";
import type { CardCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { ARCHIVE_CARD, ARCHIVE_TOOL, RESTORE_CARD, RESTORE_TOOL } from "../archive-card.ts";

/** A done call of tool `name`. */
const call = (name: string): CardCall => ({
	name,
	args: { kind: "object", value: { workspace: "w1" } },
	status: "done",
	session: "s1" as SessionId,
});

/** The message keys of `card`'s verb, running verb and summary of two calls. */
function keys(card: ToolCard, name: string): string[] {
	return [
		(card.describe!(call(name)).verb as MessageData).key,
		(card.running!(call(name)).verb as MessageData).key,
		(card.summary!(2, "first").message as MessageData).key,
	];
}

describe("the archive and restore cards", () => {
	it("say archived or restored a place, while running and counted", () => {
		assert.deepEqual(
			[keys(ARCHIVE_CARD, ARCHIVE_TOOL), keys(RESTORE_CARD, RESTORE_TOOL)],
			[
				["cardArchivedPlace", "cardArchiving", "cardArchivedTimes"],
				["cardRestoredPlace", "cardRestoring", "cardRestoredTimes"],
			],
		);
	});
});
