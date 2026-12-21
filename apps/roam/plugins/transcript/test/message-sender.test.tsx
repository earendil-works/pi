// A sender line (`message-sender.tsx`) on page stand-ins: a subagent's that opens its view names the subagent with its
// outcome for assistive technology too ("Open reviewer · failed"), never the name alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Message } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { OpenConversationProvider } from "../contract.web.ts";
import { MessageSenderLine } from "../message-sender.tsx";

describe("a subagent's sender line", () => {
	// Page audit round 2 (transcript-a P15): the button's label "Open reviewer" replaced the outcome it showed.
	it("names the outcome in its button's label", async () => {
		const page = await pageStandIns({}, context);
		try {
			page.render(
				<OpenConversationProvider value={() => {}}>
					<Message.Root>
						<MessageSenderLine
							sender={{
								kind: "subagent",
								name: "reviewer",
								conversation: "2" as ConversationKey,
								outcome: "failed",
							}}
						/>
					</Message.Root>
				</OpenConversationProvider>,
			);
			await waitFor(() =>
				assert.equal(
					document.querySelector("[data-transcript-sender-open]")?.getAttribute("aria-label"),
					"Open reviewer · failed",
				),
			);
		} finally {
			await page.close(context);
		}
	});
});
