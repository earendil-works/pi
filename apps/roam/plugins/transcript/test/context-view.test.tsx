// A committed context marker opens its own read-only tab in the coding app, by conversation and entry, from the entries
// the transcript holds; only an entry no model holds is read, just that one.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, PHONE, ROOT_CONVERSATION, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { contextRoute } from "../context-route.ts";
import { ContextView } from "../context-view.tsx";
import { ConversationModels } from "../conversation-model.ts";
import { FRAMES } from "../live-store.ts";
import { transcriptPage } from "./transcript-page.tsx";

const SUMMARY =
	"The conversation history before this point was compacted into the following summary:\n\n<summary>\n**Keep the tests.**\n</summary>";
const NOTE = "Next: fix the build.\n\n![an image](https://example.org/photo.jpg)";
// A marker's words are its button; its name says what it opens.
const SUMMARY_BUTTON = "Context compacted, view summary";
const NOTE_BUTTON = "Context handed off, view note";

/** What this page read beside the feed. */
const reads = (page: ComponentPage) =>
	page.calls.log
		.filter((call) => call.contract === AgentConversation.name && call.method === "entries")
		.map((call) => call.args[0]);

/** The real coding app on the session for a reader with Read only. */
async function coding(viewport: Viewport) {
	const { page, deployFix } = await codingPage(
		{ as: "outsider", viewport, builtIns: ["subagents"], conversations: true },
		async ({ pi, p3, deployFix, role }) => {
			await role(pi, "viewer");
			return { address: at([pi, p3, deployFix]) };
		},
	);
	const probe = await page.host.get(TranscriptProbe, { session: deployFix }, context);
	return { page, probe };
}

it("opens the committed text the transcript holds without a read, reuses its tab, and keeps others open", async () => {
	const { page, probe } = await coding(DESKTOP);
	const [, , summary, note, overflow] = await probe.markers(
		{
			entries: [
				{ kind: "reset" },
				{ kind: "reset", text: "  " },
				{ kind: "manual", text: SUMMARY },
				{ kind: "reset", text: NOTE },
				{ kind: "overflow", text: "Another summary." },
			],
		},
		context,
	);
	const { screen, user } = page;
	const viewNote = await screen.findByRole("button", { name: NOTE_BUTTON });
	await page.loaded();
	const summaries = screen.getAllByRole("button", { name: SUMMARY_BUTTON });
	assert.equal(summaries.length, 2);
	assert.equal(document.querySelectorAll("[data-transcript-marker=reset]").length, 2);
	assert.ok(document.querySelector("[data-transcript-marker=reset] button") === null);
	assert.ok(!document.body.textContent.includes("fix the build"));
	assert.ok(!document.body.textContent.includes("Keep the tests"));
	assert.deepEqual(reads(page), []);
	summaries[0]!.focus();
	await user.keyboard("{Enter}");
	const article = await screen.findByRole("article", { name: "Compaction summary" });
	assert.equal(article.textContent, "Keep the tests.");
	assert.ok(article.querySelector("strong"));
	assert.ok(location.href.includes(`/~side/pi.transcript.summary/${ROOT_CONVERSATION}/${summary}`));
	// The transcript holds the entry: the tab takes it from there and asks the worker for nothing.
	assert.deepEqual(reads(page), []);
	await user.click(viewNote);
	const handoff = await screen.findByRole("article", { name: "Handoff note" });
	assert.ok(location.href.includes(`/~side/pi.transcript.note/${ROOT_CONVERSATION}/${note}`));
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
	assert.deepEqual(reads(page), [], "no tab read an entry the transcript holds");
	await probe.stopped({ text: "" }, context);
	await probe.compaction({ step: "start" }, context);
	await screen.findByText("Compacting context…");
	assert.ok(document.querySelector("[data-transcript-marker=stopped] button") === null);
	assert.equal(screen.getAllByRole("button", { name: SUMMARY_BUTTON }).length, 2);
	await probe.compaction({ step: "end" }, context);
	await waitFor(() => assert.equal(screen.getAllByRole("button", { name: SUMMARY_BUTTON }).length, 3));
});

it("on a phone, a marker's press opens its text in a sheet, as a run's line opens its steps", async () => {
	const { page, probe } = await coding(PHONE);
	await probe.markers(
		{
			entries: [
				{ kind: "manual", text: SUMMARY },
				{ kind: "reset", text: NOTE },
			],
		},
		context,
	);
	await page.loaded();
	const { screen, user } = page;
	const before = location.href;
	await user.click(await screen.findByRole("button", { name: SUMMARY_BUTTON }));
	const sheet = await screen.findByRole("dialog", { name: "Compaction summary" });
	await waitFor(() => assert.equal(sheet.querySelector("article")?.textContent, "Keep the tests."));
	assert.ok(!location.href.includes("/~side/"), "a sheet, not a tab");
	assert.ok(location.href.startsWith(before));
	await user.click(within(sheet).getByRole("button", { name: "Close" }));
	await waitFor(() => assert.ok(screen.queryByRole("dialog") === null, "the sheet closed"));
	await user.click(screen.getByRole("button", { name: NOTE_BUTTON }));
	const note = await screen.findByRole("dialog", { name: "Handoff note" });
	await waitFor(() => assert.match(note.querySelector("article")?.textContent ?? "", /fix the build/));
	assert.deepEqual(reads(page), [], "the sheet takes the entries the transcript holds");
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
	const { page, session, probe, other } = await transcriptPage(
		{ as: "viewer", name: "Build" },
		async ({ pi, place }) => ({ other: sessionOf(await place("Private", pi, SessionWorkspace)) }),
	);
	const writer = await probe();
	const [note, wrong, empty, latest] = await writer.markers(
		{
			entries: [
				{ kind: "reset", text: "A note." },
				{ kind: "manual", text: "A note." },
				{ kind: "reset", text: "  " },
				{ kind: "reset", text: "Latest note." },
			],
		},
		context,
	);
	// The child holds the parent's entry through its inherited prefix. Only the original conversation owns it.
	const child = await writer.fork({ at: note! }, context);
	// Models no transcript fills: every entry is one no model holds.
	const models = new ConversationModels(FRAMES);
	const show = (entry: number, conversation = ROOT_CONVERSATION, of = session) =>
		page.render(
			<ContextView
				kind="pi.reset"
				models={models}
				session={of}
				conversation={conversation}
				route={{
					value: { conversation, entry: ids.entry(entry) },
					inner: [],
					go: () => assert.fail("a read never navigates"),
					replace: () => assert.fail("a read never replaces the address"),
				}}
			/>,
		);
	// StrictMode mounts twice. Neither read gets through while offline.
	for (const _ of [1, 2]) page.calls.refuse(AgentConversation, "entries", new Error("Temporarily offline"));
	show(note!);
	const retry = await page.screen.findByRole("button", { name: "Retry" });
	await page.user.click(retry);
	for (const [id, conversation] of [
		[latest! + 1, ROOT_CONVERSATION],
		[wrong!, ROOT_CONVERSATION],
		[note!, child],
		[empty!, ROOT_CONVERSATION],
	] as const) {
		// Start each case from a visible note, never the previous case's unavailable message.
		await page.screen.findByText("A note.");
		show(id, conversation);
		await page.screen.findByText("This message is unavailable.");
		assert.ok(page.screen.queryByText("A note.") === null);
		show(note!);
	}
	await page.screen.findByText("A note.");
	// The first read fails after the mount's replay succeeded. Its failure must not cover the current answer.
	const first = page.calls.hold(AgentConversation, "entries");
	show(latest!);
	await first.made;
	await page.screen.findByText("Latest note.");
	first.refuse(new Error("First read failed"));
	await page.loaded();
	assert.ok(page.screen.queryByText("Latest note."));
	assert.deepEqual(
		reads(page).slice(-2),
		[1, 2].map(() => ({ minEntry: latest, maxEntry: latest, limit: 1 })),
	);
	show(latest!, ROOT_CONVERSATION, other);
	await page.screen.findByText("You can't read this conversation.");
	assert.ok(page.screen.queryByText("Latest note.") === null);
});
