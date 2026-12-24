// The subagents' list (`agent-list.tsx`, `agents.ts`) in a page with the session's real agents: a row's Archive and
// Archive all wait while one is under way; Archive all archives every done one; the groups (failed first); what a failed
// row says for each way a run fails; a row's press opens its subagent; a name filter typed stays shown while it filters.

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { asAgent } from "../../../test/component-world.node.ts";
import { present } from "../../../test/world-page.tsx";
import { AgentList } from "../agent-list.tsx";
import { agentsPage, numbered } from "./agents-page.ts";

/** Each archive asked for by the reader. */
const calls = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "archiveAgent").map(({ args }) => args[0]);

/** The list as the summary opens it. */
async function opened(count: number, onOpen: (conversation: string) => void = () => {}) {
	const made = await agentsPage(numbered(count));
	made.page.render(<AgentList onOpen={onOpen} session={made.session} />);
	await waitFor(() =>
		assert.equal(document.querySelectorAll('[data-subagents-group="done"] [data-subagents-row]').length, count),
	);
	await made.page.loaded();
	return made;
}

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

const archiveButton = () => document.querySelector<HTMLButtonElement>(`[data-subagents-archive="agent-1"]`);

describe("the subagents' list", () => {
	// P6: Archive stayed live while a call was out.
	it("lets Archive wait while one is under way", async () => {
		const { page } = await opened(10);
		const call = page.calls.hold(AgentKind, "archiveAgent");
		await page.user.hover(await present('[data-subagents-row="agent-1"]'));
		await page.user.click(archiveButton()!);
		await call.made;
		// Waiting, they keep the focus (`aria-disabled`, not `disabled`): a pressed one never drops it.
		await waitFor(() => assert.equal(archiveButton()!.getAttribute("aria-disabled"), "true", "its own waits"));
		assert.equal(
			document.querySelector("[data-subagents-archive-done]")?.getAttribute("aria-disabled"),
			"true",
			"Archive all too",
		);
		await page.user.click(archiveButton()!);
		assert.equal(calls(page).length, 1, "no second call");
		call.release();
		await page.loaded();
		await waitFor(() => assert.ok(archiveButton() === null, "archived"));
	});

	it("archives every done one with Archive all; a failed one first, under its heading", async () => {
		const { page, agents, writer } = await opened(4);
		await writer.failed({ conversation: agents[0]!, detail: "Rate limited" }, context);
		await writer.run({ conversation: agents[1]!, running: true }, context);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-subagents-group]")].map(
					(group) =>
						`${group.dataset.subagentsGroup}:${[...group.querySelectorAll<HTMLElement>("[data-subagents-row]")].map((row) => row.dataset.subagentsRow).join()}`,
				),
				["failed:agent-1", "running:agent-2", "done:agent-4,agent-3"],
			),
		);
		const first = page.calls.hold(AgentKind, "archiveAgent");
		await page.user.click(await present("[data-subagents-archive-done]"));
		await first.made;
		assert.equal(calls(page).length, 1, "one at a time");
		const second = page.calls.hold(AgentKind, "archiveAgent");
		first.release();
		await second.made;
		second.release();
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 2, "both archived"));
		await page.loaded();
		assert.deepEqual(calls(page), [
			{ conversation: agents[3], archived: true },
			{ conversation: agents[2], archived: true },
		]);
	});

	it("says why one failed: the words that came with it, its reason's where none did, never a code", async () => {
		const { agents, writer } = await opened(10);
		const failures = [
			["model_error", "Rate limited", "Rate limited"],
			["model_error", "", "The model's answer failed"],
			["no_model", "Model acme/one is not available", "Model acme/one is not available"],
			["faulted", undefined, "An internal error ended it"],
			// These two come with a code and with a bare count.
			["orphaned", "missing_task", "Couldn't be continued"],
			["turn_limit", "3 turns", "Reached its turn limit"],
			["interrupted", undefined, "Interrupted while the model answered"],
			["restart_limit", undefined, "Interrupted too often"],
			["nothing_to_answer", undefined, "Nothing to answer"],
			["reset", undefined, "Its context was cleared before it answered"],
		] as const;
		for (const [at, [reason, detail]] of failures.entries())
			await writer.failed(
				{ conversation: agents[at]!, reason, ...(detail === undefined ? {} : { detail }) },
				context,
			);
		const said = () =>
			failures.map((_, at) => text(`[data-subagents-row="agent-${at + 1}"] [data-subagents-failure]`));
		await waitFor(() =>
			assert.deepEqual(
				said(),
				failures.map(([, , words]) => words),
			),
		);
		// One a later Pi reports, which this page has no words for.
		await writer.failed({ conversation: agents[0]!, reason: "a_new_reason" }, context);
		await waitFor(() => assert.equal(said()[0], "Ended without an answer"));
	});

	it("opens a row's subagent with its press", async () => {
		const pressed: string[] = [];
		const { page, agents } = await opened(10, (conversation) => pressed.push(conversation));
		await page.user.click(await present('[data-subagents-row="agent-2"] button'));
		assert.deepEqual(pressed, [agents[1]]);
	});

	// Round 1's invisible filter: with a name typed and the list shrinking to the filter's threshold, the filter hid
	// while it still filtered.
	it("keeps a typed filter shown while it filters", async () => {
		const { page, session, agents } = await opened(10);
		const filter = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>(
				"[data-subagents-filter] input, input[data-subagents-filter]",
			);
			assert.ok(found !== null);
			return found;
		});
		await page.user.type(filter, "agent-1");
		for (const conversation of agents.slice(3))
			await asAgent(session, "archiveAgent", { conversation, archived: true });
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 1));
		assert.ok(document.querySelector("[data-subagents-filter]") !== null, "the filter still shows");
	});
});
