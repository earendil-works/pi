// The terminal tools' cards in the steps view of the coding app's session area on page stand-ins
// (`test/coding-stand-ins.tsx`, the terminals plugin's real page facet), at a phone's width and a desktop's
// (`tool-cards.tsx`), on a call written into the session's conversation as Durable writes it
// (`test/conversation-stand-in.ts`): a failed open that returned no text of its own says so on its row (its error's
// every line its step's, in the steps view; ERNDL-1768: moved from the browser, the card drawn from the raw result).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { OPEN_TOOL } from "../tool-names.ts";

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
		async function opened() {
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
			return { page, conversations };
		}

		it("names the terminal on the open icon and shows that name on keyboard focus until Escape", async () => {
			const { page, conversations } = await opened();
			await conversations.writes.call(
				{
					tool: OPEN_TOOL,
					what: "",
					result: "ok",
					args: "{}",
					details: JSON.stringify({ terminal: "dev", window: 3 }),
				},
				context,
			);
			await conversations.writes.answer({ text: "Opened." }, context);
			const icon = await present('[data-terminals-open="dev"]');
			assert.equal(icon.getAttribute("aria-label"), "Open Terminal 3");
			// On desktop the composer takes focus as the session opens.
			if (!viewport.phone) await present("[data-message]:focus-within");
			page.screen.getByRole("button", { name: "Terminal 3" }).focus();
			await page.user.tab();
			assert.ok(document.activeElement === icon);
			await page.screen.findByText("Open Terminal 3");
			await page.user.keyboard("{Escape}");
			await waitFor(() => assert.ok(page.screen.queryByText("Open Terminal 3") === null));
			assert.ok(document.activeElement === icon);
		});

		// Astra must 5: with the output only the tool's own text, a failure without any opened to its input alone.
		it("a failed call without output of its own says so on its row", async () => {
			const { conversations } = await opened();
			const message = "Could not open terminal\nNo window 2 in this workspace.";
			await conversations.writes.call(
				{
					tool: OPEN_TOOL,
					what: "",
					result: "",
					args: JSON.stringify({ name: "build" }),
					isError: true,
					diagnostics: JSON.stringify([{ severity: "error", code: "tool_error", message }]),
				},
				context,
			);
			await conversations.writes.answer({ text: "Ended." }, context);
			// The call is a row of its own (the card is `standalone`): its line says it failed; the error's every line is its
			// step's, in the steps view the line opens.
			const line = await present('[data-transcript-call][data-status="error"] [data-transcript-step-row]');
			assert.ok(line.textContent?.includes("Failed"), "the line says it failed");
		});
	});
