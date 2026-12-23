// The conversations a side pane can show (`pane-conversations.ts`) and their picker (`conversation-picker.tsx`) in a page:
// the main conversation first, then each subagent not archived, newest first, by name; an archived one
// leaves the list and a new one joins it; a report changing only the subagents' runs answers the same list. The picker
// draws nothing while the main conversation is alone, else the conversation shown, and a pick reaches its holder.

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type SessionId,
	sessionOf,
	Translations,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { worldPage } from "../../../test/world-page.tsx";
import { ConversationPicker } from "../contract.web.ts";
import { ConversationPickerView } from "../conversation-picker.tsx";
import { messages } from "../messages.ts";
import { type PaneConversations, usePaneConversations } from "../pane-conversations.ts";
import { useSessionAgent } from "../session-agent.ts";

let session: SessionId;

/** A page on the session, its A with its main conversation alone. */
async function opened(): Promise<ComponentPage> {
	answers = [];
	const { page, made } = await worldPage(
		{
			builtIns: ["things"],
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
		async ({ place, team }) => ({ made: sessionOf(await place("Session", team, SessionWorkspace)) }),
	);
	session = made;
	return page;
}

/** Registers two conversations from the session's worker, `docs` the newer. */
async function twoSubagents(page: ComponentPage) {
	const writer = await written(page, session);
	const fix = await writer.branch({}, context);
	await asAgent(session, "addAgent", { conversation: fix, name: "fix-login" });
	const docs = await writer.branch({}, context);
	await asAgent(session, "addAgent", { conversation: docs, name: "docs" });
	// Ties go by the conversation's key, not the order they were made in.
	await writer.answer({ conversation: fix, text: "Fixed", at: 2 }, context);
	await writer.answer({ conversation: docs, text: "Documented", at: 3 }, context);
	return { writer, fix, docs };
}

const SUBAGENTS = ["subagents"] as const;

/** The worker's reports, beside the hook. Until they come a tie can put the rows in the opposite order. */
function Reports() {
	const hold = useSessionAgent(session, SUBAGENTS);
	if (hold.kind !== "ready") return null;
	const rows = hold.held.data.subagents.rows;
	return (
		<output data-reports="">
			{rows.map((row) => `${row.name} ${row.lastActivityAt} ${row.run.kind}`).join(", ")}
		</output>
	);
}

/** Both reports reached the page, the newer answer first. */
function reported(run: "idle" | "busy") {
	return waitFor(() =>
		assert.equal(document.querySelector("[data-reports]")?.textContent, `docs 3 idle, fix-login 2 ${run}`),
	);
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
	it("lists the main conversation, then each subagent not archived, newest first", async () => {
		const page = await opened();
		page.render(
			<>
				<Listed />
				<Reports />
			</>,
		);
		await waitFor(() => assert.equal(said(), "main 1"));
		const { fix, docs } = await twoSubagents(page);
		await reported("idle");
		await waitFor(() => assert.equal(said(), `main 1, docs ${docs}, fix-login ${fix}`));
		await asAgent(session, "archiveAgent", { conversation: fix, archived: true });
		await waitFor(() => assert.equal(said(), `main 1, docs ${docs}`, "an archived subagent leaves the list"));
	});

	it("answers the same list while a report changes only the subagents' runs", async () => {
		const page = await opened();
		const { fix, docs, writer } = await twoSubagents(page);
		page.render(
			<>
				<Listed />
				<Reports />
			</>,
		);
		await reported("idle");
		await waitFor(() => assert.equal(said(), `main 1, docs ${docs}, fix-login ${fix}`));
		await page.loaded();
		const before = answers.at(-1);
		const drawn = answers.length;
		await writer.run({ conversation: fix, running: true }, context);
		await reported("busy");
		await waitFor(() => assert.ok(answers.length > drawn, "the report reached the hook"));
		await page.loaded();
		for (const answer of answers.slice(drawn)) assert.equal(answer, before, "the same answer");
	});
});

describe("the conversation picker", () => {
	/** Each conversation picked. */
	let picked: ConversationKey[];

	/** The picker over the session showing `value`. */
	function Picker({ value }: { readonly value: ConversationKey }) {
		return <ConversationPicker onPick={(next) => picked.push(next)} session={session} value={value} />;
	}

	it("draws nothing while the main conversation is alone", async () => {
		const page = await opened();
		page.render(
			<>
				<Listed />
				<Picker value={ROOT_CONVERSATION} />
			</>,
		);
		await waitFor(() => assert.equal(said(), "main 1"));
		await page.loaded();
		assert.ok(document.querySelector("[data-pane-conversation]") === null);
	});

	it("shows the conversation shown, and a pick reaches its holder", async () => {
		const page = await opened();
		picked = [];
		const { fix } = await twoSubagents(page);
		page.render(
			<>
				<Picker value={ROOT_CONVERSATION} />
				<Reports />
			</>,
		);
		await reported("idle");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-pane-conversation]")?.textContent, "Main conversation"),
		);
		await page.loaded();
		await page.user.click(document.querySelector<HTMLElement>("[data-pane-conversation]")!);
		// Base UI's select keeps its popup in the document while closed, taking no pointer: an item is picked once the
		// popup is open (`data-open`).
		const item = `[data-open] [data-pane-conversation-item="${fix}"]`;
		await waitFor(() => assert.ok(document.querySelector(item) !== null));
		await page.user.click(document.querySelector<HTMLElement>(item)!);
		await waitFor(() => assert.deepEqual(picked, [fix]));
	});
});
