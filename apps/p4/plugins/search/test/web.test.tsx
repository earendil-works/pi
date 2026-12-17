// The history tools contribute labels under the names carried by nested script calls, not standalone rows.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type CardCall, ToolCards } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "../messages.ts";

it("names the search and read steps without adding transcript rows or results", async () => {
	const page = await pageStandIns({ builtIns: ["search", "transcript", "preferences"] }, context);
	try {
		const cards = (await page.host.registry(ToolCards, context)).value;
		for (const [name, kind, running, settled] of [
			["history__search", "search", "cardSearching", "cardSearched"],
			["history__read", "read", "cardReading", "cardRead"],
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
	} finally {
		await page.close(context);
	}
});
