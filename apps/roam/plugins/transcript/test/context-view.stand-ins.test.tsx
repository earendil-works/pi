// A committed context marker opens its own read-only tab in the coding app, by conversation and entry, from the entries
// the transcript holds; only an entry no model holds is read, just that one.

import assert from "node:assert/strict";
import { it } from "node:test";
import { CompactionEntry, BACKGROUND_CONTEXT as context, ResetEntry } from "@earendil-works/pi-roam/v1";
import { AgentConversation, type EntriesQuery } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { ROOT_CONVERSATION_ID as MAIN } from "@earendil-works/pi-roam/v1/worker";
import { waitFor, within } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { contextRoute } from "../context-route.ts";
import { ContextView } from "../context-view.tsx";
import { ConversationModels } from "../conversation-model.ts";
import { FRAMES } from "../live-store.ts";
import { transcriptWorld } from "./transcript-stand-ins.tsx";

const SUMMARY =
	"The conversation history before this point was compacted into the following summary:\n\n<summary>\n**Keep the tests.**\n</summary>";
const NOTE = "Next: fix the build.\n\n![an image](https://example.org/photo.jpg)";
// A marker's words are its button; its name says what it opens.
const SUMMARY_BUTTON = "Context compacted, view summary";
const NOTE_BUTTON = "Context handed off, view note";

it("opens the committed text the transcript holds without a read, reuses its tab, and keeps others open", async () => {
	const conversations = await conversationStandIn(DEPLOY_FIX, context, ["read"]);
	let page: PageStandIns | undefined;
	try {
		const root = await conversations.harness.root(context);
		const { summary, note, overflow } = await conversations.harness.commit(async (tx) => {
			await tx.appendEntry(ResetEntry, MAIN, { head: "self" });
			await tx.appendEntry(ResetEntry, MAIN, {
				head: "self",
				model: [{ role: "user", timestamp: 1, content: "  " }],
			});
			const summary = await tx.appendEntry(CompactionEntry, MAIN, {
				data: { reason: "manual" },
				model: [{ role: "user", timestamp: 2, content: [{ type: "text", text: SUMMARY }] }],
			});
			const note = await tx.appendEntry(ResetEntry, MAIN, {
				head: "self",
				model: [{ role: "user", timestamp: 3, content: NOTE }],
			});
			const overflow = await tx.appendEntry(CompactionEntry, MAIN, {
				data: { reason: "overflow" },
				model: [{ role: "user", timestamp: 4, content: "Another summary." }],
			});
			return { summary: summary.id, note: note.id, overflow: overflow.id };
		}, context);
		const reads: EntriesQuery[] = [];
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				builtIns: ["subagents"],
				conversations: [conversations],
				serve: [sessionModels()],
				answers: async (call) => {
					if (call.contract !== AgentConversation.name || call.method !== "entries") return null;
					// SAFETY: AgentConversation.entries checks this query against EntriesQuery.
					const query = call.args as EntriesQuery;
					reads.push(query);
					const found = await root.entries(
						{ minEntryId: query.minEntry!, maxEntryId: query.maxEntry! },
						query.limit,
						undefined,
						context,
					);
					return { items: found.items, more: false };
				},
			},
			context,
		);
		const { screen, user } = page;
		const viewNote = await screen.findByRole("button", { name: NOTE_BUTTON });
		const summaries = screen.getAllByRole("button", { name: SUMMARY_BUTTON });
		assert.equal(summaries.length, 2);
		assert.equal(document.querySelectorAll("[data-transcript-marker=reset]").length, 2);
		assert.ok(document.querySelector("[data-transcript-marker=reset] button") === null);
		assert.ok(!document.body.textContent.includes("fix the build"));
		assert.ok(!document.body.textContent.includes("Keep the tests"));
		assert.deepEqual(reads, []);
		summaries[0]!.focus();
		await user.keyboard("{Enter}");
		const article = await screen.findByRole("article", { name: "Compaction summary" });
		assert.equal(article.textContent, "Keep the tests.");
		assert.ok(article.querySelector("strong"));
		assert.ok(page.history.url.includes(`/~side/pi.transcript.summary/${ROOT_CONVERSATION}/${summary}`));
		// The transcript holds the entry: the tab takes it from there and asks the worker for nothing.
		assert.deepEqual(reads, []);
		await user.click(viewNote);
		const handoff = await screen.findByRole("article", { name: "Handoff note" });
		assert.ok(page.history.url.includes(`/~side/pi.transcript.note/${ROOT_CONVERSATION}/${note}`));
		assert.match(handoff.textContent, /fix the build/);
		assert.ok(handoff.querySelector("img") === null);
		assert.ok(handoff.querySelector('a[href="https://example.org/photo.jpg"]'));
		assert.ok(!document.querySelector("[data-transcript-scroller]")?.textContent.includes("fix the build"));
		await user.click(summaries[1]!);
		await waitFor(() => assert.equal(screen.getByRole("article").textContent, "Another summary."));
		await user.click(summaries[0]!);
		await waitFor(() => assert.equal(screen.getByRole("article").textContent, "Keep the tests."));
		assert.equal(
			document.querySelectorAll("[data-coding-area] [data-pane-tab]").length,
			4,
			"conversation, two summaries, note",
		);
		for (const title of [`Summary #${summary}`, `Summary #${overflow}`, `Handoff #${note}`]) {
			await screen.findByRole("tab", { name: title });
		}
		assert.deepEqual(reads, [], "no tab read an entry the transcript holds");
		await conversations.probe.stopped({ text: "" }, context);
		await conversations.probe.compaction({ step: "start" }, context);
		await screen.findByText("Compacting context…");
		assert.ok(document.querySelector("[data-transcript-marker=stopped] button") === null);
		assert.equal(screen.getAllByRole("button", { name: SUMMARY_BUTTON }).length, 2);
		await conversations.probe.compaction({ step: "end" }, context);
		await waitFor(() => assert.equal(screen.getAllByRole("button", { name: SUMMARY_BUTTON }).length, 3));
		assert.deepEqual(page.errors, []);
	} finally {
		await page?.close(context);
		await conversations.close(context);
	}
});

it("on a phone, a marker's press opens its text in a sheet, as a run's line opens its steps", async () => {
	const conversations = await conversationStandIn(DEPLOY_FIX, context, ["read"]);
	let page: PageStandIns | undefined;
	try {
		await conversations.harness.commit(async (tx) => {
			await tx.appendEntry(CompactionEntry, MAIN, {
				data: { reason: "manual" },
				model: [{ role: "user", timestamp: 1, content: [{ type: "text", text: SUMMARY }] }],
			});
			await tx.appendEntry(ResetEntry, MAIN, {
				head: "self",
				model: [{ role: "user", timestamp: 2, content: NOTE }],
			});
		}, context);
		const reads: unknown[] = [];
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: PHONE,
				builtIns: ["subagents"],
				conversations: [conversations],
				serve: [sessionModels()],
				answers: async (call) => {
					if (call.contract === AgentConversation.name && call.method === "entries") reads.push(call.args);
					return null;
				},
			},
			context,
		);
		const { screen, user } = page;
		const before = page.history.url;
		await user.click(await screen.findByRole("button", { name: SUMMARY_BUTTON }));
		const sheet = await screen.findByRole("dialog", { name: "Compaction summary" });
		await waitFor(() => assert.equal(sheet.querySelector("article")?.textContent, "Keep the tests."));
		assert.ok(!page.history.url.includes("/~side/"), "a sheet, not a tab");
		assert.ok(page.history.url.startsWith(before));
		await user.click(within(sheet).getByRole("button", { name: "Close" }));
		await waitFor(() => assert.ok(screen.queryByRole("dialog") === null, "the sheet closed"));
		await user.click(screen.getByRole("button", { name: NOTE_BUTTON }));
		const note = await screen.findByRole("dialog", { name: "Handoff note" });
		await waitFor(() => assert.match(note.querySelector("article")?.textContent ?? "", /fix the build/));
		assert.deepEqual(reads, [], "the sheet takes the entries the transcript holds");
		assert.deepEqual(page.errors, []);
	} finally {
		await page?.close(context);
		await conversations.close(context);
	}
});

it("rejects malformed or ambiguous entry addresses", () => {
	for (const segments of [
		["bad", "1"],
		["1"],
		["1", "0"],
		["1", "01"],
		["1", "1.5"],
		["1", "9007199254740992"],
		["1", "2", "extra"],
	]) {
		assert.ok(contextRoute.parse(segments) === undefined);
	}
});

it("reads an entry no model holds, retries a failed read, never shows a missing, mismatched or empty entry", async () => {
	let offline = true;
	let first = true;
	const note = { kind: "pi.reset", conversationId: MAIN, model: [{ role: "user", timestamp: 1, content: "A note." }] };
	const entries = new Map([
		[1, { ...note, id: 1 }],
		[3, { ...note, id: 1 }],
		[4, { ...note, id: 4, kind: "pi.compaction" }],
		[5, { ...note, id: 5, conversationId: MAIN + 1 }],
		[6, { ...note, id: 6, model: [{ role: "user", timestamp: 2, content: "  " }] }],
		[7, { ...note, id: 7, model: [{ role: "user", timestamp: 3, content: "Latest note." }] }],
	]);
	const world = await transcriptWorld(
		{
			sessions: [
				{ session: DEPLOY_FIX, name: "Build", ticks: ["read"] },
				{ session: LOOSE, name: "Private", ticks: [] },
			],
			query: "",
			answers: ({ args }) => {
				if (offline) throw new Error("Temporarily offline");
				// SAFETY: this tab calls only AgentConversation.entries, with the schema-checked query.
				const { minEntry: id } = args as EntriesQuery;
				// StrictMode replays the mount. A failed, superseded read must not cover the current answer.
				if (id === 7 && first) {
					first = false;
					throw new Error("First read failed");
				}
				const entry = entries.get(id!);
				return { items: entry === undefined ? [] : [entry], more: false };
			},
		},
		context,
	);
	const { page } = world;
	// Models no transcript fills: every entry is one no model holds.
	const models = new ConversationModels(FRAMES);
	const show = (entry: number, session = DEPLOY_FIX) =>
		page.render(
			<ContextView
				kind="pi.reset"
				models={models}
				session={session}
				conversation={ROOT_CONVERSATION}
				route={{
					value: { conversation: ROOT_CONVERSATION, entry: ids.entry(entry) },
					inner: [],
					go: () => assert.fail("a read never navigates"),
					replace: () => assert.fail("a read never replaces the address"),
				}}
			/>,
		);
	try {
		show(1);
		const retry = await page.screen.findByRole("button", { name: "Retry" });
		offline = false;
		await page.user.click(retry);
		for (const id of [2, 3, 4, 5, 6]) {
			// Start each case from a visible note, never the previous case's unavailable message.
			await page.screen.findByText("A note.");
			show(id);
			await page.screen.findByText("This message is unavailable.");
			assert.ok(page.screen.queryByText("A note.") === null);
			show(1);
		}
		await page.screen.findByText("A note.");
		show(7);
		await page.screen.findByText("Latest note.");
		show(7, LOOSE);
		await page.screen.findByText("You can't read this conversation.");
		assert.ok(page.screen.queryByText("Latest note.") === null);
	} finally {
		await world.close(context);
	}
});
