// What a subagent's row and tab say in its states (target §9 "Subagents"; ERNDL-1428) in Chromium
// (`subagents-page.ts`), in the coding app's frame: with every subagent archived no summary, and its tab's composer
// says a send restores it (at both widths); the main agent's instructions stay as written in its tab after main
// moved. In a browser (`states.test.ts`): the archived one's composer showing its model, never the pickers' loading
// skeletons, one its worker never reported among the running ones of the list, and the desktop's run of main moved
// (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { HOSTS, opened } from "./subagents-page.ts";

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

describe("a subagent's states on the page", () => {
	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`with every subagent archived there is no summary; its tab's composer says a send restores it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[1];
			const { page, subagent, archive } = await opened(host, viewport);
			const reviewer = await subagent("reviewer");
			await present(`${host.root} [data-subagents-bar]`);
			await archive(reviewer);
			// Only archived ones left: no summary (Mario: "all archived" told nothing).
			await waitFor(() =>
				assert.ok(document.querySelector(`${host.root} [data-subagents-bar]`) === null, "no summary"),
			);
			await page.user.click(await present(`${host.root} [data-transcript-sender-open="${reviewer}"]`));
			await waitFor(() =>
				assert.ok(
					text(`[data-subagents-pane="${reviewer}"] [data-composer-state]`).includes(
						"Sending restores this subagent",
					),
					"a send restores it",
				),
			);
		});

	it("the last subagent archived with the list open: the summary and its list go; restored, the summary is back (desktop)", async () => {
		const host = HOSTS[1];
		const { page, subagent, archive } = await opened(host, DESKTOP);
		const reviewer = await subagent("reviewer");
		await page.user.click(await present(`${host.root} [data-subagents-summary]`));
		await present(`[data-subagents-list] [data-subagents-archived-fold]`);
		await archive(reviewer);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`${host.root} [data-subagents-summary]`) === null &&
					document.querySelector("[data-subagents-list]") === null,
				"the summary and its list gone",
			),
		);
		await archive(reviewer, false);
		await waitFor(() =>
			assert.equal(
				document.querySelector(`${host.root} [data-subagents-summary]`)?.getAttribute("aria-label"),
				"reviewer",
			),
		);
	});

	// The desktop's run stays in the browser.
	it("the main agent's instructions stay as written once main moved (phone)", async () => {
		const host = HOSTS[1];
		const { page, writes, subagent, setMain } = await opened(host, PHONE);
		const reviewer = await subagent("reviewer");
		const branch = await writes.branch({}, context);
		await setMain(branch);
		await present(`${host.root} [data-transcript="${branch}"]`);
		// The new main's composer loads separately, moving the summary as it comes in.
		await present(`${host.root} [data-composer] [data-message]`);
		await page.loaded();
		await page.user.click(await present(`${host.root} [data-subagents-summary]`));
		await page.user.click(await present(`[data-subagents-list] [data-subagents-row="reviewer"] button`));
		// Its tab: the subagent's transcript.
		await waitFor(() => assert.ok(location.href.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab"));
		const pane = `[data-subagents-pane="${reviewer}"]`;
		await waitFor(() =>
			assert.ok(text(`${pane} [data-transcript]`).includes("Review the diff in auth.ts"), "the instructions"),
		);
		assert.ok(
			document.querySelector(`${pane} [data-transcript-agent-output]`) === null,
			"written by the main agent of then: as written",
		);
	});
});
