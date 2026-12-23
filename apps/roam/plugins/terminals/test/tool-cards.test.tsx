// The terminal tools' cards in the steps view of the coding app's session area in a page (`test/coding-page.tsx`, the
// terminals plugin's real page facet), at a phone's width and a desktop's (`tool-cards.tsx`), on a call written into the
// session's conversation by its worker as Durable writes it (`test/plugins/transcript-answer`): a failed open that returned
// no text of its own says so on its row (its error's every line its step's, in the steps view).
// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { present } from "../../../test/world-page.tsx";
import { OPEN_TOOL } from "../tool-names.ts";

for (const viewport of [PHONE, DESKTOP])
	describe(`the terminal tools' cards (${viewport.phone ? "phone" : "desktop"})`, () => {
		async function opened() {
			const { page, deployFix } = await codingPage(
				{ conversations: true, viewport, builtIns: ["environments", "terminals"] },
				({ pi, p3, deployFix }) => ({ address: at([pi, p3, deployFix]) }),
			);
			return { page, writes: await written(page, deployFix) };
		}

		it("names the terminal on the open icon and shows that name on keyboard focus until Escape", async () => {
			const { page, writes } = await opened();
			await writes.call(
				{
					tool: OPEN_TOOL,
					what: "",
					result: "ok",
					args: "{}",
					details: JSON.stringify({ terminal: "dev", window: 3 }),
				},
				context,
			);
			await writes.answer({ text: "Opened." }, context);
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
			const { writes } = await opened();
			const message = "Could not open terminal\nNo window 2 in this workspace.";
			await writes.call(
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
			await writes.answer({ text: "Ended." }, context);
			// The call is a row of its own (the card is `standalone`): its line says it failed; the error's every line is its
			// step's, in the steps view the line opens.
			const line = await present('[data-transcript-call][data-status="error"] [data-transcript-step-row]');
			assert.ok(line.textContent?.includes("Failed"), "the line says it failed");
		});
	});
