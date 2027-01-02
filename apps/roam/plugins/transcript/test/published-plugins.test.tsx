// What published plugins look for in a conversation's page, each by the selector it was published with (npm, read on
// 2027-01-02), in Chromium. None of it is a contract, and nobody told us; but they were written for Pi Roam 1.12.0, work
// there, and a person who updates loses what they did without a word. Who changes the rows or a chip finds here whom it hits.
// A name that has to go: say so in the changelog, with the plugin's.

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MentionTypeName } from "@earendil-works/pi-roam/v1/mentions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { written } from "../../../test/coding-page.tsx";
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

describe("what published plugins look for in a conversation", () => {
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
