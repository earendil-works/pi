// The subagents' conversation commands (`conversation-commands.tsx`) on page stand-ins, two views of two sessions on
// one page (each session's agent thing the shared stand-in's, `test/agent-stand-in.ts`), each placing
// `ConversationCommands` inside its own conversation opener and command scope: Switch conversation… lists the session's
// conversations (Main first, the one shown checked, a working one saying so), ranked by the query, and a pick shows it
// through the opener of the view around the focus; with the focus in a view whose session has no subagents it isn't
// offered for the other one's; Back to main conversation and Archive subagent apply while a subagent's is shown, the
// archive the agent thing's `archiveAgent`, and not without the reader's Archive. The platform is Windows here, so
// `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { CommandScope } from "@earendil-works/p4/v1/web";
import { OpenConversationProvider } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { agentOf, agentsStandIn, reportedRow } from "../../../test/agent-stand-in.ts";
import { pickRow as pick, piKeysStandIn, menuRows as rows } from "../../../test/command-menu-rows.ts";
import { ConversationCommandsView } from "../conversation-commands.tsx";
import subagentsWeb from "../web.tsx";

const PI = ids.workspace("pi");
const A = ids.workspace("deploy-fix");
const B = ids.workspace("loose-ends");

const MAIN = ROOT_CONVERSATION;
const REVIEWER = ids.conversation("2");
const WRITER = ids.conversation("3");

/** The tree: Pi > A and B, the reader with `ticks` on each session's agent thing. */
const treeOf = (ticks: readonly string[]) => ({
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [A, B].map((workspace) => ({
		workspace,
		kind: SessionWorkspace.name,
		name: workspace,
		things: [{ thing: agentOf(sessionOf(workspace)), kind: AgentKind.name, name: "Agents", ticks: [...ticks] }],
	})),
});

/** The conversations each view's opener was asked to show, by session. */
const opened: { readonly session: WorkspaceId; readonly conversation: ConversationKey }[] = [];

/** A host of `session`'s conversations showing `shown`: its opener records, a button puts the focus inside. */
function View({ session, shown }: { readonly session: WorkspaceId; readonly shown: ConversationKey | undefined }) {
	const [open] = useState(() => (conversation: ConversationKey) => void opened.push({ session, conversation }));
	return (
		<OpenConversationProvider value={open}>
			<CommandScope>
				<button data-in={session} type="button" />
				<ConversationCommandsView conversation={shown} session={sessionOf(session)} />
			</CommandScope>
		</OpenConversationProvider>
	);
}

/**
 * The page with each session's agent thing (`test/agent-stand-in.ts`): A's subagents the reviewer, working, and the
 * writer, idle; B's none; the reader with `ticks` on both.
 */
function openedPage(ticks: readonly string[]): Promise<PageStandIns> {
	const agents = agentsStandIn([sessionOf(A), sessionOf(B)]);
	const lists = agents.lists(sessionOf(A));
	lists.register(REVIEWER, "reviewer");
	lists.register(WRITER, "writer");
	lists.report([
		reportedRow(MAIN, "main", 1),
		{ ...reportedRow(REVIEWER, "reviewer", 2), run: { kind: "busy" } },
		reportedRow(WRITER, "writer", 3),
	]);
	return pageStandIns(
		{
			tree: treeOf(ticks),
			builtIns: ["commands", "things", "mentions", "sessions", "transcript", "preferences"],
			facets: [{ name: "subagents", facet: subagentsWeb }],
			serve: [piKeysStandIn(), ...agents.standIns],
			answers: ({ method }) => (method === "archiveAgent" ? null : undefined),
		},
		context,
	);
}

/** Puts the focus in session `session`'s view, then opens the menu, once its rows are there. */
async function openIn(page: PageStandIns, session: WorkspaceId): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector(`[data-in="${session}"]`) !== null, "the view"));
	document.querySelector<HTMLElement>(`[data-in="${session}"]`)?.focus();
	await waitFor(async () => {
		if (document.querySelector("[data-command-menu]") === null) await page.user.keyboard("{Control>}k{/Control}");
		assert.ok(rows().length > 0, "the menu's rows");
	});
}

/** Closes the menu. */
async function closeMenu(page: PageStandIns): Promise<void> {
	while (document.querySelector("[data-command-menu]") !== null) await page.user.keyboard("{Escape}");
}

/** Opens the menu in `session`'s view until it offers `title`. */
async function offeredIn(page: PageStandIns, session: WorkspaceId, title: string): Promise<void> {
	await waitFor(async () => {
		await closeMenu(page);
		await openIn(page, session);
		assert.ok(rows().includes(title), rows().join(", "));
	});
}

/** The page's rows' texts: each row's title, its hint, and ✓ before the one checked (drawn with an icon). */
function choices(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"), (element) => {
		const mark = element.querySelector("svg") === null ? "" : "✓ ";
		return `${mark}${element.textContent}`;
	});
}

describe("the subagents' conversation commands", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});

	afterEach(async () => {
		const done = page;
		page = undefined;
		opened.length = 0;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("switches the conversation of the view around the focus, from a page of the session's conversations", async () => {
		page = await openedPage(["read", "archive"]);
		page.render(
			<>
				<View session={A} shown={undefined} />
				<View session={B} shown={undefined} />
			</>,
		);
		await offeredIn(page, A, "Switch conversation…");
		await pick(page, "Switch conversation…");
		await waitFor(() => assert.deepEqual(choices(), ["✓ Main conversation", "reviewerworking", "writer"]));
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "wri");
		await waitFor(() => assert.deepEqual(rows(), ["writer"]));
		await pick(page, "writer");
		await waitFor(() => assert.deepEqual(opened, [{ session: A, conversation: WRITER }]));
		await waitFor(() => assert.ok(document.querySelector("[data-command-menu]") === null, "the menu closed"));
	});

	it("isn't offered with the focus in a view whose session has no subagents", async () => {
		page = await openedPage(["read", "archive"]);
		page.render(
			<>
				<View session={A} shown={undefined} />
				<View session={B} shown={undefined} />
			</>,
		);
		await offeredIn(page, A, "Switch conversation…");
		await closeMenu(page);
		await openIn(page, B);
		assert.ok(!rows().includes("Switch conversation…"), rows().join(", "));
		assert.ok(!rows().includes("Back to main conversation"), "the main one shown");
	});

	it("goes back to the main conversation and archives the subagent shown", async () => {
		page = await openedPage(["read", "archive"]);
		page.render(<View session={A} shown={REVIEWER} />);
		await offeredIn(page, A, "Back to main conversation");
		await pick(page, "Back to main conversation");
		await waitFor(() => assert.deepEqual(opened, [{ session: A, conversation: MAIN }]));
		await offeredIn(page, A, "Archive subagent");
		await pick(page, "Archive subagent");
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.flatMap(({ contract, method, params, args }) =>
					contract === AgentKind.name && method === "archiveAgent" ? [{ thing: params.thing, args }] : [],
				),
				[{ thing: agentOf(sessionOf(A)), args: { conversation: REVIEWER, archived: true } }],
			),
		);
	});

	it("offers no Archive subagent without the reader's Archive", async () => {
		page = await openedPage(["read"]);
		page.render(<View session={A} shown={REVIEWER} />);
		await offeredIn(page, A, "Back to main conversation");
		assert.ok(!rows().includes("Archive subagent"), rows().join(", "));
	});
});
