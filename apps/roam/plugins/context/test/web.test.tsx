// The context tools' cards: the history tools' labels under the names nested script calls carry, not standalone rows,
// and the handoff's step.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type CardCall, ToolCards } from "@earendil-works/pi-roam/v1/web/transcript";
import { HANDOFF_CARD } from "../handoff-card.ts";
import { messages } from "../messages.ts";
import { HANDOFF_TOOL, READ_TOOL, SEARCH_TOOL } from "../own.ts";

it("names the search and read steps without adding transcript rows or results", async () => {
	const page = await pageStandIns({ builtIns: ["context", "transcript", "preferences"] }, context);
	try {
		const cards = (await page.host.registry(ToolCards, context)).value;
		for (const [name, kind, running, settled] of [
			[SEARCH_TOOL, "search", "cardSearching", "cardSearched"],
			[READ_TOOL, "read", "cardReading", "cardRead"],
		] as const) {
			const call: CardCall = {
				name,
				args: { kind: "object", value: {} },
				status: "done",
				session: ids.session("s"),
			};
			const card = cards.get(name)?.value.card;
			assert.ok(card !== undefined, name);
			assert.deepEqual(card.describe?.(call), { kind, verb: messages.message(settled) });
			assert.deepEqual(card.running?.({ ...call, status: "running" }), { kind, verb: messages.message(running) });
			assert.equal(card.standalone, undefined);
			assert.equal(card.result, undefined);
		}
		const handoff = cards.get(HANDOFF_TOOL)?.value.card;
		const call: CardCall = {
			name: HANDOFF_TOOL,
			args: { kind: "object", value: {} },
			status: "done",
			session: ids.session("s"),
		};
		const expected = HANDOFF_CARD.describe?.(call);
		assert.ok(expected, "the handoff card describes the step");
		assert.deepEqual(handoff?.describe?.(call), expected);
	} finally {
		await page.close(context);
	}
});
