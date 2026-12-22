// What a subagent's row and tab say in its states (target §9 "Subagents"; ERNDL-1428) on page stand-ins
// (`subagents-stand-ins.tsx`), in the coding app's frame: with every subagent archived no summary, and its tab's
// composer says a send restores it (at both widths); the main agent's instructions stay as written in its
// tab after main moved. In a browser (`states.test.ts`): the archived one's composer showing its model, never the
// pickers' loading skeletons (the providers' model lists aren't served on stand-ins), one its worker never reported
// among the running ones of the list, and the desktop's run of main moved (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { HOSTS, type SubagentsWorld, subagentsStandIns } from "./subagents-stand-ins.tsx";

let w: SubagentsWorld | undefined;

afterEach(async () => {
	const opened = w;
	w = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.page.errors, []);
	} finally {
		await opened.close(context);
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

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

describe("a subagent's states on the page, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`with every subagent archived there is no summary; its tab's composer says a send restores it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[1]!;
			w = await subagentsStandIns({ address: host.address(""), viewport }, context);
			const { page, subagent, agent } = w;
			await present(`${host.root} [data-composer]`);
			const reviewer = await subagent("reviewer");
			await present(`${host.root} [data-subagents-bar]`);
			agent.archive(reviewer);
			// Only archived ones left: no summary (Mario: "all archived" told nothing).
			await waitFor(() =>
				assert.ok(document.querySelector(`${host.root} [data-subagents-bar]`) === null, "no summary"),
			);
			await page.user.click(await present(`${host.root} [data-transcript-sender-open="${reviewer}"]`));
			await waitFor(() =>
				assert.ok(
					text(`[data-subagents-pane="${reviewer}"] [data-composer-state]`).includes(
						"This subagent is archived. Sending a message restores it.",
					),
					"a send restores it",
				),
			);
		});

	it("the last subagent archived with the list open: the summary and its list go; restored, the summary is back (desktop)", async () => {
		const host = HOSTS[1]!;
		w = await subagentsStandIns({ address: host.address(""), viewport: DESKTOP }, context);
		const { page, subagent, agent } = w;
		await present(`${host.root} [data-composer]`);
		const reviewer = await subagent("reviewer");
		await page.user.click(await present(`${host.root} [data-subagents-summary]`));
		await present(`[data-subagents-list] [data-subagents-archived-fold]`);
		agent.archive(reviewer);
		await waitFor(() =>
			assert.ok(
				document.querySelector(`${host.root} [data-subagents-summary]`) === null &&
					document.querySelector("[data-subagents-list]") === null,
				"the summary and its list gone",
			),
		);
		agent.archive(reviewer, false);
		await waitFor(() =>
			assert.equal(
				document.querySelector(`${host.root} [data-subagents-summary]`)?.getAttribute("aria-label"),
				"reviewer",
			),
		);
	});

	// The desktop's run stays in the browser.
	it("the main agent's instructions stay as written once main moved (phone)", async () => {
		const host = HOSTS[1]!;
		w = await subagentsStandIns({ address: host.address(""), viewport: PHONE }, context);
		const { page, conversations, subagent, setMain } = w;
		await present(`${host.root} [data-composer]`);
		const reviewer = await subagent("reviewer");
		const branch = await conversations.writes.branch({}, context);
		setMain(branch);
		await present(`${host.root} [data-transcript="${branch}"]`);
		await page.user.click(await present(`${host.root} [data-subagents-summary]`));
		await page.user.click(await present(`[data-subagents-list] [data-subagents-row="reviewer"] button`));
		// Its tab: the subagent's transcript.
		await waitFor(() => assert.ok(page.history.url.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab"));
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
