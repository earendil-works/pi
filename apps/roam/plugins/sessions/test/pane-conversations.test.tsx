// The conversations a side pane can show (`pane-conversations.ts`) and their picker (`conversation-picker.tsx`) on page
// stand-ins: the main conversation first, then each subagent not archived, newest first, by name; an archived one
// leaves the list and a new one joins it; a report changing only the subagents' runs answers the same list. The picker
// draws nothing while the main conversation is alone, else the conversation shown, and a pick reaches its holder.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type AgentLists, agentOf, agentsStandIn, reportedRow } from "../../../test/agent-stand-in.ts";
import { ConversationPicker } from "../contract.web.ts";
import { ConversationPickerView } from "../conversation-picker.tsx";
import { messages } from "../messages.ts";
import { type PaneConversations, usePaneConversations } from "../pane-conversations.ts";

const pi = ids.workspace("pi");
const place = ids.workspace("session");
const session = sessionOf(place);
const FIX = ids.conversation("2");
const DOCS = ids.conversation("3");

/** The session's agent thing, fresh for each page. */
let lists: AgentLists;

/** A page on the session, its A with its main conversation alone. */
function opened(): Promise<PageStandIns> {
	const agents = agentsStandIn([session]);
	lists = agents.lists(session);
	return pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: place,
						kind: SessionWorkspace.name,
						name: "Session",
						things: [{ thing: agentOf(session), kind: AgentKind.name, name: "Agents", ticks: ["read"] }],
					},
				],
			},
			serve: [...agents.standIns],
			facets: [
				{
					name: "picker",
					facet: defineFacet((_host, self) => {
						self.contribute(Components, [componentOf(ConversationPicker, ConversationPickerView)]);
						self.contribute(Translations, messages.translations);
					}),
				},
			],
		},
		context,
	);
}

/** Subagents `fix-login` (`FIX`) and `docs` (`DOCS`) registered and reported, `docs` the newer. */
function twoSubagents(fixRun: "idle" | "busy" = "idle") {
	lists.register(FIX, "fix-login");
	lists.register(DOCS, "docs");
	lists.report([
		reportedRow(ROOT_CONVERSATION, "main", 1),
		{ ...reportedRow(FIX, "fix-login", 2), run: fixRun === "busy" ? { kind: "busy" } : { kind: "idle" } },
		reportedRow(DOCS, "docs", 3),
	]);
}

/** Each answer the hook gave, in order. */
let answers: PaneConversations[];

/** The hook's answer drawn as its rows' keys and names. */
function Listed() {
	const listed = usePaneConversations(session);
	answers.push(listed);
	if (listed.kind !== "ready") return <p data-listed={listed.kind} />;
	return (
		<p data-listed="ready">
			{listed.conversations
				.map((row) => (row.kind === "main" ? `main ${row.conversation}` : `${row.name} ${row.conversation}`))
				.join(", ")}
		</p>
	);
}

/** What the list says. */
const said = () => document.querySelector("[data-listed]")?.textContent ?? "";

describe("the conversations a pane can show", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("lists the main conversation, then each subagent not archived, newest first", async () => {
		page = await opened();
		answers = [];
		page.render(<Listed />);
		await waitFor(() => assert.equal(said(), "main 1"));
		twoSubagents();
		await waitFor(() => assert.equal(said(), "main 1, docs 3, fix-login 2"));
		lists.archive(FIX);
		await waitFor(() => assert.equal(said(), "main 1, docs 3", "an archived subagent leaves the list"));
		assert.deepEqual(page.errors, []);
	});

	it("answers the same list while a report changes only the subagents' runs", async () => {
		page = await opened();
		answers = [];
		twoSubagents();
		page.render(<Listed />);
		await waitFor(() => assert.equal(said(), "main 1, docs 3, fix-login 2"));
		const before = answers.at(-1);
		const drawn = answers.length;
		twoSubagents("busy");
		await waitFor(() => assert.ok(answers.length > drawn, "the report reached the hook"));
		assert.equal(answers.at(-1), before, "the same answer");
		assert.deepEqual(page.errors, []);
	});
});

describe("the conversation picker", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** Each conversation picked. */
	let picked: ConversationKey[];

	/** The picker over the session showing `value`. */
	function Picker({ value }: { readonly value: ConversationKey }) {
		return <ConversationPicker onPick={(next) => picked.push(next)} session={session} value={value} />;
	}

	it("draws nothing while the main conversation is alone", async () => {
		page = await opened();
		answers = [];
		page.render(
			<>
				<Listed />
				<Picker value={ROOT_CONVERSATION} />
			</>,
		);
		await waitFor(() => assert.equal(said(), "main 1"));
		assert.ok(document.querySelector("[data-pane-conversation]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("shows the conversation shown, and a pick reaches its holder", async () => {
		page = await opened();
		picked = [];
		twoSubagents();
		page.render(<Picker value={ROOT_CONVERSATION} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-pane-conversation]")?.textContent, "Main conversation"),
		);
		await page.user.click(document.querySelector<HTMLElement>("[data-pane-conversation]")!);
		// Base UI's select keeps its popup in the document while closed, taking no pointer: an item is picked once the
		// popup is open (`data-open`).
		const item = `[data-open] [data-pane-conversation-item="${FIX}"]`;
		await waitFor(() => assert.ok(document.querySelector(item) !== null));
		await page.user.click(document.querySelector<HTMLElement>(item)!);
		await waitFor(() => assert.deepEqual(picked, [FIX]));
		assert.deepEqual(page.errors, []);
	});
});
