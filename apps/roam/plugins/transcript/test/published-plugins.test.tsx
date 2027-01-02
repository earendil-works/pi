// What published plugins look for in a conversation's page, each by the selector it was published with (npm, read on
// 2027-01-02), in Chromium. None of it is a contract, and nobody told us; but they were written for Pi Roam 1.12.0, work
// there, and a person who updates loses what they did without a word. Who changes the rows or a chip finds here whom it hits.
// A name that has to go: say so in the changelog, with the plugin's.

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
import { toolCard } from "../contract.web.ts";
import { sent, transcriptPage } from "./transcript-page.tsx";

const FILE = "pi.files.file";

/** A mention of file `label`, no upload, as the composer sends it. */
const file = (label: string) =>
	({
		kind: "mention",
		type: FILE as MentionTypeName,
		subject: { machine: ids.thing("devbox"), path: `/home/me/w/${label}` },
		label,
	}) as const;

/** An answer of several blocks, code among them. */
const ANSWER = [
	"Read `shots/b.png`.",
	"First.",
	"~~~ts\none();\n~~~",
	"Between.",
	"- a list\n- of two",
	"~~~ts\ntwo();\n~~~",
	"Last.",
].join("\n\n");

/** A person's message naming two pictures, then an answer naming one; drawn. A picture opens by itself: a quick look, no side pane needed. */
async function opened() {
	const world = await transcriptPage({ name: "Shots", viewport: DESKTOP, builtIns: ["files"] }, async () => ({}));
	const writes = await written(world.page, world.session);
	await writes.input({ author: world.reader, ...sent([file("shots/a.png"), " and ", file("shots/b.png")]) }, context);
	await (await world.probe()).stream({ text: ANSWER, deltas: 1 }, context);
	world.show();
	await world.page.loaded();
	await waitFor(() => {
		assert.equal(all(`[data-transcript-user] [data-mention-type="${FILE}"]`).length, 2, "the message's files");
		assert.equal(all(`[data-transcript-answer="final"] [data-mention-type="${FILE}"]`).length, 1, "the answer's");
	});
}

const all = (selector: string, root: ParentNode = document) => [...root.querySelectorAll<HTMLElement>(selector)];

function safari(t: it.TestContext) {
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
}

describe("what published plugins look for in a conversation", () => {
	// @apoapostolov/pi-roam-project-orchestrator 1.1.6 and @benvinegar/pi-roam-projects 0.9.1, src/chat/empty-chat.ts.
	it("shows a plugin's conversation starters in Safari, even before the first message", async (t) => {
		safari(t);
		const world = await transcriptPage({ name: "Starters", viewport: DESKTOP }, async () => ({}));
		const writer = await world.probe();
		world.show();
		await world.page.loaded();
		const column = document.querySelector<HTMLElement>("[data-transcript-scroller] > [data-selectable]")!;
		const edge = column.querySelector<HTMLElement>("[data-row-key]")!;
		const host = document.createElement("div");
		const button = document.createElement("button");
		button.textContent = "Start here";
		host.append(button);
		column.append(host);
		const visible = () => {
			const { left, top, width, height } = button.getBoundingClientRect();
			assert.ok(height > 0, "the plugin host is drawn");
			assert.ok(
				document.elementFromPoint(left + width / 2, top + height / 2) === button,
				"its starter can be pressed",
			);
		};
		await waitFor(visible, { timeout: 3000 });
		const slot = host.assignedSlot!;
		await writer.say({ from: world.reader, text: "Hello" }, context);
		await waitFor(() => assert.ok(column.querySelector("[data-transcript-user]")), { timeout: 5000 });
		const message = column.querySelector("[data-transcript-user]")!.closest<HTMLElement>("[data-row-key]")!;
		visible();
		assert.ok(
			host.assignedSlot === slot && edge.nextElementSibling === host && host.nextElementSibling === message,
			"the host between the edge and message",
		);
		assert.ok(
			message.getBoundingClientRect().height > 0 &&
				message.getBoundingClientRect().top >= host.getBoundingClientRect().bottom,
			"the message below it",
		);
		const top = message.getBoundingClientRect().top;
		const rowSlot = message.assignedSlot!;
		const edgeSlot = edge.assignedSlot!;
		// Changes to the column without a render of the list.
		const first = document.createElement("div");
		const last = document.createElement("div");
		first.textContent = "Before";
		last.textContent = "After";
		column.prepend(first);
		column.append(last);
		await waitFor(
			() => {
				assert.ok(
					first.getBoundingClientRect().height > 0 &&
						first.getBoundingClientRect().bottom <= edge.getBoundingClientRect().top,
				);
				assert.ok(
					last.getBoundingClientRect().height > 0 &&
						last.getBoundingClientRect().top >= message.getBoundingClientRect().bottom,
				);
			},
			{ timeout: 3000 },
		);
		const ends = [first.assignedSlot!, last.assignedSlot!];
		first.remove();
		last.remove();
		await waitFor(() => assert.ok(ends.every((s) => !s.isConnected)), { timeout: 3000 });
		assert.equal(message.getBoundingClientRect().top, top, "back where it was");
		host.remove();
		await waitFor(() => assert.ok(!slot.isConnected), { timeout: 3000 });
		assert.ok(edge.assignedSlot === edgeSlot && message.assignedSlot === rowSlot, "no row lost its slot");
		assert.ok(
			edge.nextElementSibling === message && message.getBoundingClientRect().height > 0,
			"no host left between the rows",
		);
	});

	it("ultimate and kurowire, in Safari: every row is a direct neighbour, all the way to the last", async (t) => {
		safari(t);
		const world = await transcriptPage(
			{
				name: "Neighbours",
				viewport: DESKTOP,
				facets: [
					{
						name: "neighbours",
						facet: defineFacet((_host, self) => {
							toolCard(self, "neighbour", {
								standalone: true,
								item: () => <span data-neighbour="">Photo</span>,
							});
						}),
					},
				],
			},
			async () => ({}),
		);
		const writer = await world.probe();
		await writer.seed({ from: world.reader, count: 48 }, context);
		await writer.say({ from: world.reader, text: "Two neighbours" }, context);
		await writer.call({ tool: "neighbour", what: "a picture", result: "blue" }, context);
		await writer.failed({ error: "Please retry" }, context);
		await writer.failed({ error: "Please retry" }, context);
		await writer.stream({ text: ANSWER, deltas: 1 }, context);
		world.show();
		await world.page.loaded();
		const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		await waitFor(() => assert.ok(all("[data-row-key]", list).length > 14, "more than two groups"), {
			timeout: 5000,
		});
		const rows = all("[data-row-key]", list);
		const column = list.firstElementChild!;
		// ultimate's callPlaceOf: the nearest message before the tool call.
		const card = list.querySelector("[data-neighbour]")!;
		const call = card.closest('[data-scroll-anchor^="c:"]')!;
		let before = call.previousElementSibling;
		while (before && !before.matches('[data-scroll-anchor^="entry:"]')) before = before.previousElementSibling;
		assert.ok(before?.textContent?.includes("Two neighbours"), "the message before the tool");
		// failures.tsx: tries are neighbours, a last answer and a run in the same column.
		const failures = all('[data-row-key^="fail:"], [data-row-key^="rf:"]', list);
		assert.equal(failures.length, 2);
		assert.ok(
			failures[1]!.previousElementSibling === failures[0] && failures[0]!.parentElement === column,
			"consecutive failures",
		);
		// chat-stays: binary search over the column's direct children for the first visible row.
		const view = list.getBoundingClientRect().top;
		const first = rows.find((row) => row.getBoundingClientRect().bottom > view);
		const children = column.children;
		assert.equal(children.length, rows.length, "one column of rows");
		let start = 0;
		let end = children.length;
		while (start < end) {
			const at = Math.floor((start + end) / 2);
			if (children[at]!.getBoundingClientRect().bottom > view) end = at;
			else start = at + 1;
		}
		assert.ok(first && children[start] === first, "the first visible row");
		assert.equal(all("[data-selectable] > [data-row-key] + [data-row-key]", list).length, rows.length - 1);
		// kurowire looks for the last message by this selector, even across a paint group's edge.
		const last = all("[data-row-key]:last-child, [data-kurowire-last]", list);
		assert.equal(last.length, 1, "only the last row");
		assert.ok(last[0] === rows.at(-1) && !!last[0]!.querySelector("[data-transcript-answer]"), "the answer");
	});

	it("inline-images (@apoapostolov 1.0.1, @codyde 0.1.1): the said text of a message's files, and the entry of their row", async () => {
		await opened();
		const chips = all(`[data-transcript-user] [data-mention-type="${FILE}"] [data-file-chip="said"]`);
		assert.deepEqual(
			chips.map((chip) => chip.textContent),
			["@shots/a.png", "@shots/b.png"],
		);
		const row = chips[0]!.closest<HTMLElement>("[data-row-key]");
		assert.match(row?.dataset.scrollAnchor ?? "", /^entry:\d+$/);
	});

	it("the conversation toolkit (@wc57242263 0.1.2): a message's files in order, the chip inside what opens it", async () => {
		await opened();
		const [message] = all('[data-transcript-user="own"]');
		const chips = all(`[data-mention-open="${FILE}"] [data-mention-type="${FILE}"]`, message!);
		assert.deepEqual(
			chips.map((chip) => chip.querySelector('[data-file-chip="said"]')?.textContent),
			["@shots/a.png", "@shots/b.png"],
		);
		assert.match(message!.closest<HTMLElement>('[data-scroll-anchor^="entry:"]')?.dataset.scrollAnchor ?? "", /\d$/);
	});

	it("kurowire (0.19.0): a file by the words that show, in a message and in an answer, inside what a press opens", async () => {
		await opened();
		const names = all("[data-file-chip='name']");
		assert.deepEqual(
			names.map((name) => name.textContent),
			["shots/a.png", "shots/b.png", "shots/b.png"],
		);
		for (const name of names) assert.ok(name.closest("button, a") !== null, "a press on it opens the file");
	});

	// Notes people stored: `{ row: "entry:<id>", start, end }`, counted in the text of the answer's one element.
	it("pi-roam-annotations (1.3.0) and pi-roam-cite (@dbachelder 0.1.0): an answer's whole text in one row's one element", async () => {
		await opened();
		const last = all('[data-transcript-answer="final"]').at(-1)!;
		const anchor = last.closest<HTMLElement>("[data-row-key]")!.dataset.scrollAnchor!;
		assert.match(anchor, /^entry:\d+$/);
		assert.equal(all(`[data-row-key][data-scroll-anchor="${anchor}"]`).length, 1, "one row with the answer's entry");
		const row = document.querySelector(`[data-row-key="${anchor}"], [data-row-key][data-scroll-anchor="${anchor}"]`)!;
		const bodies = all("[data-transcript-answer] [data-transcript-markdown]", row);
		assert.equal(bodies.length, 1, "one element holds its words");
		const text = bodies[0]!.textContent ?? "";
		const places = ["Read ", "First.", "one();", "Between.", "two();", "Last."].map((words) => text.indexOf(words));
		assert.ok(
			places.every((place, at) => place >= 0 && (at === 0 || place > places[at - 1]!)),
			`all of it, in order: ${places}`,
		);
	});

	it("pi-roam-message-actions (@firstpick 0.1.3): every code block of an answer from its foot, each with its Copy button", async () => {
		await opened();
		const foot = all("[data-transcript-answer-foot]").at(-1)!;
		const blocks = all("[data-transcript-markdown] [data-code-snippet]", foot.closest("[data-transcript-answer]")!);
		assert.deepEqual(
			blocks.map((block) => block.querySelector("pre")?.textContent?.trim()),
			["one();", "two();"],
		);
		for (const block of blocks)
			assert.ok(block.querySelector("button[data-copy-state]")?.parentElement, "its Copy button");
	});

	it("ultimate (2.202701.6) and pi-roam-fork (0.2.1): an answer's entry and time by the row its foot stands in", async () => {
		await opened();
		const [foot] = all("[data-transcript-answer-foot] > :first-child");
		assert.match(foot?.closest<HTMLElement>("[data-scroll-anchor]")?.dataset.scrollAnchor ?? "", /^entry:\d+$/);
		const anchor = foot!.closest<HTMLElement>("[data-scroll-anchor]")!.dataset.scrollAnchor!;
		const rows = all(`[data-row-key][data-scroll-anchor="${anchor}"]`);
		assert.ok(
			rows[0]?.querySelector("[data-transcript-markdown]") !== null,
			"the first with its entry begins the answer",
		);
		assert.equal(rows.filter((row) => row.querySelector("[data-transcript-answer-foot]") !== null).length, 1);
	});
});
