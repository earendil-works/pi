// What a turn's calls made for the reader (`rows/results-row.tsx`) and `PathChip` (`answer-chips.tsx`) on page
// stand-ins: the results after the answer under one quiet heading in their cards' summary words, in order, a mix of
// tools joined; four or more folded under their heading, a button opening them, no card mounted while closed; a
// settled script's call's result at its place, by its tool's card, with its subject, its script's list read once for
// all its results; a result in place with no heading; `PathChip` the chip of what the path reader found the path names,
// opening it as an answer's chip does (the session's side), its words as plain text until then and outside a
// transcript. The written file's result in a browser: `plugins/files/test/pane.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	plugin,
	str,
	Translations,
} from "@earendil-works/p4/v1";
import { defineMentionType, type MentionWhere } from "@earendil-works/p4/v1/mentions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { DescriptionIcon, type EntryRecord } from "@earendil-works/p4/v1/web";
import { mentionType, type PathSubject } from "@earendil-works/p4/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { KnownMentionsContext, PathChipPart } from "../answer-chips.tsx";
import { resultPlacement } from "../cards.ts";
import { PathChip, type SessionSide, SessionSideProvider, type ToolCall, toolCard } from "../contract.web.ts";
import { KnownMentions } from "../known-mentions.ts";
import { LiveStore } from "../live-store.ts";
import { ChipsProvider } from "../mention-chip.tsx";
import { PathMentions, PathMentionsContext } from "../path-mentions.ts";
import { ResultsRow } from "../rows/results-row.tsx";
import type { CallRef, ResultRef } from "../rows.ts";
import { TranscriptContext, type TranscriptShared } from "../transcript-context.ts";

const probe = plugin("p4-results-probe");
const messages = probe.messages({
	en: {
		charts: (count: number) => (count === 1 ? "Made 1 chart" : `Made ${count} charts`),
		notes: (count: number) => (count === 1 ? "Noted 1 thing" : `Noted ${count} things`),
		made: "Made",
		file: "File",
	},
});

/** A path names a mention of this type (the files plugin's stands here). */
const Probed = defineMentionType(probe.id("file"), str());

/** Each card's result: its call's id, and its subject's path (a script's call's). */
function Made({ call }: { readonly call: ToolCall }) {
	return (
		<output data-made={call.toolCall} data-subject={String(call.subject?.path ?? "")}>
			{call.toolCall}
		</output>
	);
}

/** Two tools whose calls make results, each with its summary; the probe's mention type, opening at the side. */
const cards = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, "chart", {
		summary: (count) => ({ message: messages.message("charts", count), count }),
		result: Made,
	});
	toolCard(self, "note", {
		summary: (count) => ({ message: messages.message("notes", count), count }),
		hasResult: () => "inline",
		result: Made,
	});
	mentionType(self, Probed, {
		title: messages.message("file"),
		icon: DescriptionIcon,
		open: (subject) => ({ kind: "side", show: (side) => side.open(ids.thing(subject)) }),
	});
});

/** A settled call of `name`. */
function settled(toolCall: string, name: string): CallRef {
	const result = {
		id: 1,
		conversationId: 1,
		kind: "pi.tool-result",
		model: [{ role: "toolResult", toolCallId: toolCall, content: [], isError: false }],
	} as unknown as EntryRecord;
	return { kind: "call", toolCall, name, args: {}, entry: result, result };
}

/** The transcript's page facet and what it reads: the mention types, the preferences it adds a view to. */
const BUILT_INS = ["mentions", "preferences", "transcript"];

const session = ids.session("session");

const where: MentionWhere = { workspace: session, session };

/** The parts a transcript gives its rows, with no frames (nothing runs). */
const shared = {
	model: { live: new LiveStore(() => () => {}) },
	session,
} as unknown as TranscriptShared;

describe("a turn's results", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	async function opened(): Promise<PageStandIns> {
		page = await pageStandIns({ builtIns: BUILT_INS, facets: [{ name: "p4-results-probe", facet: cards }] }, context);
		return page;
	}

	it("heads the results after the answer with their cards' summaries, the results in order", async () => {
		const shown = await opened();
		const calls = [settled("c1", "chart"), settled("c2", "note"), settled("c3", "chart")];
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={calls.map((call) => ({ kind: "call", call }))} inline={false} />
			</TranscriptContext>,
		);
		const heading = await waitFor(() => {
			const found = document.querySelector("[data-transcript-results-heading]");
			assert.ok(found !== null);
			return found;
		});
		assert.equal(heading.tagName, "P", "three results stay open: the heading is no button");
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-made]")].map((each) => each.textContent),
				["c1", "c2", "c3"],
			),
		);
		assert.equal(heading.textContent, "Made 2 charts, noted 1 thing", "each tool's summary, in first-call order");
		assert.ok(heading === document.querySelector("[data-transcript-results]")?.firstElementChild, "above them");
		assert.deepEqual(shown.errors, []);
	});

	/** A settled script whose result lists `calls`. */
	const scriptListing = (calls: readonly object[]): CallRef => ({
		...settled("s1", "codemode"),
		result: {
			id: 2,
			conversationId: 1,
			kind: "pi.tool-result",
			model: [{ role: "toolResult", toolCallId: "s1", content: [], isError: false, details: { calls } }],
		} as unknown as EntryRecord,
	});

	/** Where the chart card places a script's calls' results (`resultPlacement`, as the rows ask it). */
	const placement = resultPlacement(
		new Map([["chart", { plugin: "p4-results-probe", value: { tool: "chart", card: { result: Made } } }]]),
		session,
	);

	/** Script `script`'s calls the chart card shows, as the rows carry them. */
	const nestedOf = (script: CallRef): readonly ResultRef[] =>
		placement.nested(script).map((nested) => ({ kind: "nested", call: script, nested }));

	it("shows a settled script's call's result at its place, counted under its own tool, with its subject", async () => {
		const shown = await opened();
		const script = scriptListing([
			{ id: 1, name: "chart", args: '{"data":"…', status: "ok", subject: { path: "c.svg" } },
		]);
		const results: readonly ResultRef[] = [{ kind: "call", call: settled("c1", "chart") }, ...nestedOf(script)];
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={results} inline={false} />
			</TranscriptContext>,
		);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-made]")].map((each) => [
					each.textContent,
					each.dataset.subject,
				]),
				[
					["c1", ""],
					["s1/c1", "c.svg"],
				],
			),
		);
		assert.equal(document.querySelector("[data-transcript-results-heading]")?.textContent, "Made 2 charts");
		assert.deepEqual(shown.errors, []);
	});

	it("reads a script's listed calls once for all its results, never per result", async () => {
		const shown = await opened();
		let reads = 0;
		const count = 30;
		const calls = Array.from({ length: count }, (_, at) => ({
			id: at + 1,
			name: "chart",
			get args() {
				reads++;
				return "{}";
			},
			status: "ok",
			subject: { path: `c${at}.svg` },
		}));
		const results = nestedOf(scriptListing(calls));
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={results} inline={false} />
			</TranscriptContext>,
		);
		const heading = await waitFor(() => {
			const button = document.querySelector<HTMLElement>("button[data-transcript-results-heading]");
			assert.ok(button !== null);
			return button;
		});
		assert.equal(reads, count, "each listed call read once, when its result is placed");
		await shown.user.click(heading);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-made]").length, count));
		assert.equal(reads, count, "opened, never read again");
		assert.deepEqual(shown.errors, []);
	});

	it("folds many results under their heading, which opens and closes them", async () => {
		const shown = await opened();
		const many = ["c1", "c2", "c3", "c4"].map((id) => ({ kind: "call" as const, call: settled(id, "chart") }));
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={many} inline={false} />
			</TranscriptContext>,
		);
		const heading = await waitFor(() => {
			const button = document.querySelector<HTMLElement>("button[data-transcript-results-heading]");
			assert.ok(button !== null);
			return button;
		});
		assert.equal(heading.textContent, "Made 4 charts");
		assert.equal(heading.getAttribute("aria-expanded"), "false");
		assert.equal(document.querySelectorAll("[data-made]").length, 0, "closed: no card mounted");
		await shown.user.click(heading);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-made]")].map((each) => each.textContent),
				["c1", "c2", "c3", "c4"],
			),
		);
		assert.equal(heading.getAttribute("aria-expanded"), "true");
		await shown.user.click(heading);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-made]").length, 0));
		assert.deepEqual(shown.errors, []);
	});

	it("shows a result in place with no heading", async () => {
		const shown = await opened();
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={[{ kind: "call", call: settled("c1", "note") }]} inline />
			</TranscriptContext>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-made]").length, 1));
		assert.ok(document.querySelector("[data-transcript-results-heading]") === null, "no heading in place");
		assert.deepEqual(shown.errors, []);
	});
});

describe("PathChip", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/** The paths' reader: `notes.md` names the thing `t-notes`, any other path nothing. */
	function paths(): PathMentions {
		const read = (path: string): Promise<PathSubject<JsonValue> | undefined> =>
			Promise.resolve(path === "notes.md" ? { subject: "t-notes", label: (written: string) => written } : undefined);
		const found = new PathMentions();
		found.setReader({ type: Probed.name, read });
		return found;
	}

	// The token's implementation from this source: the contexts a transcript provides are this module's (the built-in
	// facet's bundle has its own copies); the token itself, drawn by the built-in, below and in the browser.
	it("is the chip of what the path names, opening it at the session's side; its words until then", async () => {
		page = await pageStandIns({ builtIns: BUILT_INS, facets: [{ name: "p4-results-probe", facet: cards }] }, context);
		const opens: unknown[] = [];
		const side: SessionSide = { area: "area", open: (...args: unknown[]) => void opens.push(args) };
		page.render(
			<KnownMentionsContext value={new KnownMentions(where)}>
				<PathMentionsContext value={paths()}>
					<ChipsProvider>
						<SessionSideProvider value={side}>
							<PathChipPart path="notes.md" />
							<PathChipPart label="other" path="/no/such" />
						</SessionSideProvider>
					</ChipsProvider>
				</PathMentionsContext>
			</KnownMentionsContext>,
		);
		const chip = await waitFor(() => {
			const open = document.querySelector<HTMLElement>(`[data-mention-open="${Probed.name}"]`);
			assert.ok(open !== null);
			return open;
		});
		assert.equal(chip.querySelector(`[data-mention-type="${Probed.name}"]`)?.textContent, "@notes.md");
		assert.deepEqual(
			[...document.querySelectorAll("[data-path-written]")].map((each) => each.textContent),
			["other"],
			"a path naming nothing: its words",
		);
		await page.user.click(chip);
		assert.deepEqual(opens, [[ids.thing("t-notes")]], "opened at the side, as an answer's chip");
		assert.deepEqual(page.errors, []);
	});

	it("is its words outside a transcript, as the transcript's token", async () => {
		page = await pageStandIns({ builtIns: BUILT_INS }, context);
		page.render(<PathChip path="notes.md" />);
		await waitFor(() => assert.equal(document.querySelector("[data-path-written]")?.textContent, "notes.md"));
		assert.deepEqual(page.errors, []);
	});
});
