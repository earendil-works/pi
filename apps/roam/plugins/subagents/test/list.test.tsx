// The subagents' list (`agent-list.tsx`, `agents.ts`) on page stand-ins: a row's Archive and Archive all wait while one
// is under way; Archive all archives every done one; the groups (failed first, its reason); a row's press opens its
// subagent; a name filter typed stays shown while it filters.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, type JsonValue, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList } from "../agent-list.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = agentOf(sessionOf(session));

/** Session's agent thing, with 10 subagents (`2` to `11`), fresh for each page. */
let lists: AgentLists;

/** Each archive call, held until the test settles it. */
const calls: { readonly settle: (answer: JsonValue | undefined) => void }[] = [];

/** The page: A with Read and Archive. */
function opened(): Promise<PageStandIns> {
	const agents = agentsStandIn([sessionOf(session)]);
	lists = agents.lists(sessionOf(session));
	withSubagents(lists, 10);
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read", "archive"] }],
					},
				],
			},
			serve: [...agents.standIns, sessionModels()],
			answers: (_call, _context: Context) =>
				new Promise<JsonValue | undefined>((settle) => {
					calls.push({ settle });
				}),
		},
		context,
	);
}

/** The list as the summary opens it, its row's press opening nothing here. */
function Listed() {
	return <AgentList onOpen={() => {}} session={sessionOf(session)} />;
}

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

const archiveButton = () => document.querySelector<HTMLButtonElement>(`[data-subagents-archive="agent-1"]`);

describe("the subagents' list", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		for (const call of calls.splice(0)) call.settle(null);
		await page?.close(context);
	});

	// P6: Archive stayed live while a call was out.
	it("lets Archive wait while one is under way", async () => {
		page = await opened();
		page.render(<Listed />);
		await waitFor(() => assert.ok(archiveButton() !== null));
		await page.user.click(archiveButton()!);
		await waitFor(() => assert.equal(calls.length, 1));
		// Waiting, they keep the focus (`aria-disabled`, not `disabled`): a pressed one never drops it.
		await waitFor(() => assert.equal(archiveButton()!.getAttribute("aria-disabled"), "true", "its own waits"));
		assert.equal(
			document.querySelector("[data-subagents-archive-done]")?.getAttribute("aria-disabled"),
			"true",
			"Archive all too",
		);
		await page.user.click(archiveButton()!);
		assert.equal(calls.length, 1, "no second call");
		assert.deepEqual(page.errors, []);
	});

	it("archives every done one with Archive all; a failed one first, under its heading, with its reason", async () => {
		page = await opened();
		const rows = withSubagents(lists, 4);
		for (let at = 6; at <= 11; at++) lists.archive(ids.conversation(String(at)));
		lists.report(
			rows.map((row) =>
				row.name === "agent-1"
					? { ...row, run: { kind: "failed" as const, reason: "Rate limited" } }
					: row.name === "agent-2"
						? { ...row, run: { kind: "busy" as const } }
						: row,
			),
		);
		page.render(<Listed />);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-subagents-group]")].map(
					(group) =>
						`${group.dataset.subagentsGroup}:${[...group.querySelectorAll<HTMLElement>("[data-subagents-row]")].map((row) => row.dataset.subagentsRow).join()}`,
				),
				["failed:agent-1", "running:agent-2", "done:agent-4,agent-3"],
			),
		);
		assert.ok(text('[data-subagents-row="agent-1"]').includes("Rate limited"), "its reason");
		await page.user.click(document.querySelector<HTMLElement>("[data-subagents-archive-done]")!);
		await waitFor(() => assert.equal(calls.length, 1));
		calls.shift()!.settle(null);
		await waitFor(() => assert.equal(calls.length, 1));
		calls.shift()!.settle(null);
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "archiveAgent").map(({ args }) => args),
			[
				{ conversation: rows[4]!.conversation, archived: true },
				{ conversation: rows[3]!.conversation, archived: true },
			],
		);
		assert.deepEqual(page.errors, []);
	});

	it("opens a row's subagent with its press", async () => {
		page = await opened();
		const pressed: string[] = [];
		page.render(<AgentList onOpen={(conversation) => pressed.push(conversation)} session={sessionOf(session)} />);
		await waitFor(() => assert.ok(document.querySelector('[data-subagents-row="agent-2"] button') !== null));
		await page.user.click(document.querySelector<HTMLElement>('[data-subagents-row="agent-2"] button')!);
		assert.deepEqual(pressed, [ids.conversation("3")]);
		assert.deepEqual(page.errors, []);
	});

	// Round 1's invisible filter: with a name typed and the list shrinking to the filter's threshold, the filter hid
	// while it still filtered.
	it("keeps a typed filter shown while it filters", async () => {
		page = await opened();
		page.render(<Listed />);
		const filter = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>(
				"[data-subagents-filter] input, input[data-subagents-filter]",
			);
			assert.ok(found !== null);
			return found;
		});
		await page.user.type(filter, "agent-1");
		for (let at = 5; at <= 11; at++) lists.archive(ids.conversation(String(at)));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 1));
		assert.ok(document.querySelector("[data-subagents-filter]") !== null, "the filter still shows");
		assert.deepEqual(page.errors, []);
	});
});
