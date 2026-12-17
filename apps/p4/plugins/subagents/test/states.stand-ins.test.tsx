// What a subagent's row and view say in its states (target §9 "Subagents"; ERNDL-1428) on page stand-ins
// (`subagents-stand-ins.tsx`): with every subagent archived no summary, and its composer says a send restores it (at
// both widths); the main agent's instructions stay as written in its
// transcript after main moved. In a browser (`states.test.ts`): the archived one's composer showing its model, never
// the pickers' loading skeletons (the providers' model lists aren't served on stand-ins), one its worker never reported
// saying starting in the list "+N" opens (the pills that fit the line are measured), an archived subagent's Files at
// its folder (a machine's), and the desktop's run of main moved (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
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
		it(`with every subagent archived there is no summary; its composer says a send restores it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[0]!;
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
			await present(`${host.root} [data-subagent-title="${reviewer}"]`);
			await waitFor(() =>
				assert.ok(
					text(`${host.root} [data-composer-state]`).includes("Sending restores this subagent"),
					"a send restores it",
				),
			);
		});

	it("the last subagent archived with the list open: the summary and its list go; restored, the summary is back (desktop)", async () => {
		const host = HOSTS[0]!;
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
		const { page, agent, conversations, subagent } = w;
		await present(`${host.root} [data-composer]`);
		const reviewer = await subagent("reviewer");
		const branch = await conversations.writes.branch({}, context);
		agent.setMain(branch);
		await present(`${host.root} [data-transcript="${branch}"]`);
		await page.user.click(await present(`${host.root} [data-subagents-summary]`));
		await page.user.click(await present(`[data-subagents-list] [data-subagents-full="reviewer"]`));
		// The coding app's frame has no header: the subagent's transcript at its address.
		await waitFor(() => assert.ok(page.history.url.includes(`/-/~c/${reviewer}`), "at the subagent's address"));
		await waitFor(() =>
			assert.ok(text(`${host.root} [data-transcript]`).includes("Review the diff in auth.ts"), "the instructions"),
		);
		assert.ok(
			document.querySelector(`${host.root} [data-transcript-agent-output]`) === null,
			"written by the main agent of then: as written",
		);
	});
});
