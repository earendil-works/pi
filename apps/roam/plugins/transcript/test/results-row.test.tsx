// What a turn's calls made for the reader (`rows/results-row.tsx`) and `PathChip` (`answer-chips.tsx`) on page
// stand-ins: the results in place, in order, with no heading; a settled script's call's result at its place, by its
// tool's card, with its subject, its script's list read once for all its results; `PathChip` the chip of what the path reader found the path names,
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
} from "@earendil-works/pi-roam/v1";
import { defineMentionType, type MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { DescriptionIcon, type EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type PathCheck } from "@earendil-works/pi-roam/v1/web/mentions";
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

const probe = plugin("roam-results-probe");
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
		hasResult: () => true,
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
		page = await pageStandIns(
			{ builtIns: BUILT_INS, facets: [{ name: "roam-results-probe", facet: cards }] },
			context,
		);
		return page;
	}

	it("shows the results in place, in order, with no heading", async () => {
		const shown = await opened();
		const calls = [settled("c1", "chart"), settled("c2", "note"), settled("c3", "chart")];
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={calls.map((call) => ({ kind: "call", call }))} />
			</TranscriptContext>,
		);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-made]")].map((each) => each.textContent),
				["c1", "c2", "c3"],
			),
		);
		assert.ok(document.querySelector("[data-transcript-results-heading]") === null, "no heading");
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
		new Map([["chart", { plugin: "roam-results-probe", value: { tool: "chart", card: { result: Made } } }]]),
		session,
	);

	/** Script `script`'s calls the chart card shows, as the rows carry them. */
	const nestedOf = (script: CallRef): readonly ResultRef[] =>
		placement.nested(script).map((nested) => ({ kind: "nested", call: script, nested }));

	it("shows a settled script's call's result at its place, with its subject", async () => {
		const shown = await opened();
		const script = scriptListing([
			{ id: 1, name: "chart", args: '{"data":"…', status: "ok", subject: { path: "c.svg" } },
		]);
		const results: readonly ResultRef[] = [{ kind: "call", call: settled("c1", "chart") }, ...nestedOf(script)];
		shown.render(
			<TranscriptContext value={shared}>
				<ResultsRow results={results} />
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
				<ResultsRow results={results} />
			</TranscriptContext>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-made]").length, count));
		assert.equal(reads, count, "each listed call read once, when its result is placed, never again");
		assert.deepEqual(shown.errors, []);
	});
});

describe("PathChip", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	/**
	 * The paths' reader: every path placed as the thing named by it; a check finds `notes.md` the thing `t-notes`,
	 * `plan.md` in two places (`a/plan.md`, `b/plan.md`, the things `t-a` and `t-b`), and nothing else.
	 */
	function paths(): { readonly paths: PathMentions; readonly checks: string[] } {
		const checks: string[] = [];
		const label = (written: string) => written;
		const found = new PathMentions();
		found.setReader({
			type: Probed.name,
			reading: {
				place: (path) => ({ subject: path === "notes.md" ? "t-notes" : "t-other", label }),
				check: (path: string): Promise<PathCheck<JsonValue>> => {
					checks.push(path);
					if (path === "notes.md") return Promise.resolve({ kind: "found", subject: "t-notes", label });
					if (path === "plan.md")
						return Promise.resolve({
							kind: "several",
							found: [
								{ subject: "t-a", label, shown: "a/plan.md" },
								{ subject: "t-b", label, shown: "b/plan.md" },
							],
							partial: false,
						});
					return Promise.resolve({ kind: "none", searched: "/work", partial: false });
				},
			},
		});
		return { paths: found, checks };
	}

	// The token's implementation from this source: the contexts a transcript provides are this module's (the built-in
	// facet's bundle has its own copies); the token itself, drawn by the built-in, below and in the browser.
	it("is a chip at once, asking nothing; a press opens what it names, offers several, or says none was found", async () => {
		page = await pageStandIns(
			{ builtIns: BUILT_INS, facets: [{ name: "roam-results-probe", facet: cards }] },
			context,
		);
		const opens: unknown[] = [];
		const side: SessionSide = { area: "area", open: (...args: unknown[]) => void opens.push(args) };
		const read = paths();
		page.render(
			<KnownMentionsContext value={new KnownMentions(where)}>
				<PathMentionsContext value={read.paths}>
					<ChipsProvider>
						<SessionSideProvider value={side}>
							<PathChipPart path="notes.md" />
							<PathChipPart label="other" path="/no/such" />
							<PathChipPart path="plan.md" />
						</SessionSideProvider>
					</ChipsProvider>
				</PathMentionsContext>
			</KnownMentionsContext>,
		);
		const chips = await waitFor(() => {
			const open = [...document.querySelectorAll<HTMLElement>(`[data-mention-open="${Probed.name}"]`)];
			assert.equal(open.length, 3);
			return open;
		});
		assert.deepEqual(read.checks, [], "drawing asks nothing");
		assert.equal(chips[0]!.querySelector(`[data-mention-type="${Probed.name}"]`)?.textContent, "@notes.md");
		await page.user.click(chips[0]!);
		await waitFor(() => assert.deepEqual(opens, [[ids.thing("t-notes")]], "opened at the side, as an answer's chip"));
		await page.user.click(chips[1]!);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-path-none]")?.textContent ?? "",
				/other.*\/work/,
				"said, not struck",
			),
		);
		assert.equal(document.querySelectorAll(`[data-mention-open="${Probed.name}"]`).length, 3, "still a chip");
		await page.user.keyboard("{Escape}");
		await page.user.click(chips[2]!);
		const choice = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-path-choice="b/plan.md"]');
			assert.ok(found !== null, "the choices offered");
			return found;
		});
		await page.user.click(choice);
		await waitFor(() => assert.deepEqual(opens.at(-1), [ids.thing("t-b")], "the one picked opened"));
		assert.deepEqual(read.checks, ["notes.md", "/no/such", "plan.md"], "one check per press");
		assert.deepEqual(page.errors, []);
	});

	it("is its words outside a transcript, as the transcript's token", async () => {
		page = await pageStandIns({ builtIns: BUILT_INS }, context);
		page.render(<PathChip path="notes.md" />);
		await waitFor(() => assert.equal(document.querySelector("[data-path-written]")?.textContent, "notes.md"));
		assert.deepEqual(page.errors, []);
	});
});
