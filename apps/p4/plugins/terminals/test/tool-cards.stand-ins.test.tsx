// The terminal tools' cards in the steps view of the coding app's session area on page stand-ins
// (`test/coding-stand-ins.tsx`, the terminals plugin's real page facet), at a phone's width and a desktop's
// (`tool-cards.tsx`), on a call written into the session's conversation as Durable writes it
// (`test/conversation-stand-in.ts`): a failed call that returned no text of its own opens to its error's words, every
// line of them, not to its input alone (ERNDL-1768: moved from the browser, the card drawn from the raw result).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { LINE, step } from "../../../test/steps-page.ts";
import { SEND_TOOL } from "../tool-names.ts";

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	const previous = conversations;
	conversations = undefined;
	try {
		if (page !== undefined) assert.deepEqual(page.errors, []);
	} finally {
		try {
			await page?.close(context);
		} finally {
			page = undefined;
			await previous?.close(context);
		}
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

for (const viewport of [PHONE, DESKTOP])
	describe(`the terminal tools' cards on stand-ins (${viewport.phone ? "phone" : "desktop"})`, () => {
		// Astra must 5: with the output only the tool's own text, a failure without any opened to its input alone.
		it("a failed call without output of its own opens to its whole error", async () => {
			conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
			page = await codingStandIns(
				{
					address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
					viewport,
					conversations: [conversations],
					serve: [sessionModels()],
					builtIns: ["environments", "terminals"],
				},
				context,
			);
			const message = "Could not open terminal\nNo window 2 in this workspace.";
			await conversations.writes.call(
				{
					tool: SEND_TOOL,
					what: "",
					result: "",
					args: JSON.stringify({ window: 2, keys: ["Enter"] }),
					isError: true,
					diagnostics: JSON.stringify([{ severity: "error", code: "tool_error", message }]),
				},
				context,
			);
			await conversations.writes.answer({ text: "Ended." }, context);
			await page.user.click(await present(LINE));
			await page.user.click(await present(`${step(0)} button`));
			const failed = await present(`${step(0)} [data-terminals-failed]`);
			assert.equal(failed.textContent, message, "the error's every line");
		});
	});
