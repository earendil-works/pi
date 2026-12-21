// Mentions in the composer on page stand-ins (`mentions-stand-ins.ts`: Anna in the session "Deploy fix" in Team, Leo
// beside her, a card in Team, the mention probes): a picked mention goes out as its part, a hand-typed `@Leo` as words;
// the composer marks a mention the agent can't read once the check answered, and a check that goes clears the marks; a
// restored draft is checked again when its `check` comes or changes, with no focus or edit; at most `MENTIONS_MAX`
// chips are checked; a draft's mention whose subject its type refuses shows as its words; the suggestions' groups come
// in a fixed order (people and agents, things here, then the others in plugin order) and a late group joins below; a
// thing's hint says where it comes from; an answer for an older query never shows, from a source that reports directly
// too, and a changed query cancels its search; a refused search says why in the list (the refusal's words), never
// "Nothing found"; the composer's parts: a button beside Send inserts, a `/` completion inserts its text, two `@`
// entries whose triggers match alike merge; a query holds two spaces and words matching nothing after an `@` show no
// list; a space typed after a mention's text makes its chip, a text naming none stays words; a refused send comes back
// with its chips; a stored draft of the old shape is dropped. The list while a search is out: what the search found
// before stays beside what is found now, stale (disabled, picking nothing), until it answers; with nothing found yet
// the last list stays, never "Searching…" between two keys; after a query that found nothing, what is found is there
// to pick at once; an item found for the query stays picked though another group shows its key stale; a group that
// left the list and comes back joins below the ones shown. Enter on the list (it waits on a stale list and picks the
// answer's first item) is the browser's. In a browser (`web.test.ts`): the sent message's chips in
// the transcript and what they open, one desktop run each of the cases the real editor's picks and edits need, Escape
// on the list (the list takes keys only while its anchor is in view, which jsdom, laying nothing out, never says), and
// a page facet reloaded with the composer open.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { Composer, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { DRAFT, LEO, mentionsStandIns, storedDraft, WHERE } from "../../../test/mentions-stand-ins.ts";
import { PlanMention } from "../../../test/plugins/mention-probe/contract.ts";
import { MENTIONS_MAX, PartyMention } from "../contract.ts";

/** A send the test answers: its parts, and how to settle it. */
type Sent = { readonly parts: readonly SendPart[]; readonly answer: (refused: boolean) => void };

/** The case's page, and every send the composer made, in order. */
type Opened = { readonly page: PageStandIns; readonly sent: Sent[] };

/** How the composer's `check` answers: the secret plan unavailable, every other mention readable. */
const answering: NonNullable<ComposerProps["check"]> = async (mentions) =>
	mentions.map(({ subject }) => ((subject as { id?: string } | null)?.id === "secret" ? "unavailable" : "readable"));

/** A `check` that never answers, counting its asks. */
function stuck(asked: { count: number }): NonNullable<ComposerProps["check"]> {
	return () => {
		asked.count += 1;
		return new Promise(() => undefined);
	};
}

let opened: Opened | undefined;

afterEach(async () => {
	const page = opened?.page;
	opened = undefined;
	if (page === undefined) return;
	try {
		assert.deepEqual(page.errors, []);
	} finally {
		await page.close(context);
	}
});

/**
 * Opens the session's composer at `viewport`, its draft stored as `draft` when given (drawn before the check comes,
 * unless the composer drops it: `dropped`), its sends kept in `sent` and answered by the test, checked by `check`
 * (`answering` by default; a setter in `setCheck` changes it).
 */
async function open(
	viewport: Viewport,
	options: { readonly draft?: unknown; readonly dropped?: true; readonly check?: ComposerProps["check"] } = {},
): Promise<Opened & { readonly setCheck: (check: ComposerProps["check"]) => void }> {
	const page = await mentionsStandIns(viewport, context, {
		storage: options.draft === undefined ? {} : storedDraft(DRAFT, options.draft),
	});
	const sent: Sent[] = [];
	// Given to the teardown at once, before anything that may fail (a first render throwing, a wait timing out): the page
	// and its recorders are closed whatever happens next.
	opened = { page, sent };
	const set: { check?: (check: ComposerProps["check"]) => void } = {};
	// The check comes after the composer drew its draft, as a session's composer gets it once the session's worker is
	// held (`session-composer.tsx`): the draft's chips are asked about when it comes, not as they are drawn.
	function Probe() {
		const [check, setCheck] = useState<{ readonly check: ComposerProps["check"] }>({ check: undefined });
		set.check = (next) => setCheck({ check: next });
		return (
			<Composer
				where={WHERE}
				draft={DRAFT}
				check={check.check}
				send={(parts) =>
					new Promise((resolve, reject) =>
						sent.push({ parts, answer: (refused) => (refused ? reject(new Error("refused")) : resolve(null)) }),
					)
				}
			/>
		);
	}
	page.render(<Probe />);
	await page.screen.findByRole("textbox", { name: "Message" });
	if (options.draft !== undefined && options.dropped === undefined)
		await waitFor(() => assert.notEqual(field().textContent, "", "the draft drawn"));
	set.check?.("check" in options ? options.check : answering);
	return { page, sent, setCheck: (check) => set.check?.(check) };
}

/** The composer's field. */
const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/**
 * Writes `text` into the field at its caret in one input (focusing it first if it isn't), as the browser cases'
 * `type` and `Input.insertText` do: no key events, so no list answers a prefix of it on the way.
 */
async function type(page: PageStandIns, text: string): Promise<void> {
	if (document.activeElement !== field()) await page.user.click(field());
	insertText(field(), text);
}

/** Picks suggestion `label` once the list answers the current query. */
async function pick(page: PageStandIns, label: string): Promise<void> {
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`;
	await waitFor(() => assert.ok(document.querySelector(item) !== null, `${label} offered`));
	await page.user.click(document.querySelector<HTMLElement>(item)!);
}

/** Waits until `selector` matches. */
const shows = (selector: string) => waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));

/** How many elements `selector` matches. */
const count = (selector: string) => document.querySelectorAll(selector).length;

/** The groups the suggestions show, in order. */
const groups = () =>
	[...document.querySelectorAll<HTMLElement>("[data-suggestions] [data-suggestion-group]")].map(
		(group) => group.dataset.suggestionGroup,
	);

/**
 * Watches the suggestions from now on; the function it answers stops the watch and says whether they ever read `text`
 * (a state between two waits, which a wait alone would miss).
 */
function watching(text: string): () => boolean {
	let read = false;
	const look = () => {
		read ||= document.querySelector("[data-suggestions]")?.textContent?.includes(text) === true;
	};
	const observer = new MutationObserver(look);
	observer.observe(document.body, { subtree: true, childList: true, characterData: true });
	return () => {
		look();
		observer.disconnect();
		return read;
	};
}

/** Waits until the field reads `text` (trimmed). */
const fieldReads = (text: string) => waitFor(() => assert.equal(field().textContent?.trim(), text));

/** The probe's window: its searches and direct sources (`test/plugins/mention-probe/web.tsx`). */
const probe = () => window as unknown as Pick<Window, "probeSearches" | "probeDirect">;

/** A plan chip as a stored draft holds it. */
const planChip = (id: string, label: string, n = 0) => ({
	kind: "mention",
	id: `c${n}`,
	label,
	type: PlanMention.name,
	subject: { id },
});

/** The case's sends' parts, a mention as `{type, label}`. */
const sentParts = (sent: readonly Sent[]) =>
	sent.map(({ parts }) =>
		parts.map((part) =>
			typeof part === "string" ? part : { type: part.type, label: part.label, subject: part.subject },
		),
	);

// The runs the browser keeps (`web.test.ts`): one desktop run each; the phone's move here.
describe("a picked mention and the field's edits (phone)", () => {
	it("a picked mention is sent as its part; words that read @Leo typed by hand stay words", async () => {
		const { page, sent } = await open(PHONE);
		await type(page, "ask @Le");
		await pick(page, "Leo");
		await type(page, "now");
		await page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
		await waitFor(() => assert.equal(sent.length, 1));
		sent[0]!.answer(false);
		await type(page, "@Leo by hand");
		await page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
		await waitFor(() => assert.equal(sent.length, 2));
		assert.deepEqual(sentParts(sent), [
			["ask ", { type: PartyMention.name, label: "Leo", subject: { kind: "person", person: LEO } }, " now"],
			["@Leo by hand"],
		]);
	});

	it("the composer marks a mention the agent can't read once the check answered, and only that one", async () => {
		const { page } = await open(PHONE);
		await type(page, "@open");
		await pick(page, "Open plan");
		await type(page, "and @secret");
		await pick(page, "Secret plan");
		await shows("[data-message] [data-mention-unavailable]");
		assert.equal(count("[data-message] [data-mention-unavailable]"), 1, "the open plan unmarked");
	});

	// Page audit round 2 (transcript-a P9): a check that went (Send withdrawn) left the marks of the last answer.
	it("a check that goes clears the marks", async () => {
		const { page, setCheck } = await open(PHONE);
		await type(page, "@secret");
		await pick(page, "Secret plan");
		await shows("[data-message] [data-mention-unavailable]");
		setCheck(undefined);
		await waitFor(() => assert.equal(count("[data-message] [data-mention-unavailable]"), 0, "no mark left"));
	});

	it("a query holds up to two spaces: a name of words completes; words matching nothing show no list", async () => {
		const { page } = await open(PHONE);
		await type(page, "ask @open pl");
		await pick(page, "Open plan");
		await shows(`[data-message] [data-mention-type="${PlanMention.name}"]`);
		await type(page, "then @Leo");
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		await type(page, " is");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-suggestions]") === null, "no list for words that match nothing"),
		);
		await type(page, " here");
		await waitFor(() => assert.ok(field().textContent?.endsWith("then @Leo is here"), field().textContent ?? ""));
	});

	it("a space typed after a mention's text makes its chip; a text naming none stays words", async () => {
		const { page } = await open(PHONE);
		await type(page, "ask @Leo");
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		await type(page, " ");
		await shows('[data-message] [data-mention-type="pi.mentions.party"]');
		await type(page, "and @Le");
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		await type(page, " ");
		await type(page, "too");
		await waitFor(() => assert.ok(field().textContent?.endsWith("and @Le too"), field().textContent ?? ""));
		assert.equal(count('[data-message] [data-mention-type="pi.mentions.party"]'), 1, "only Leo's chip");
	});

	it("a refused send comes back with its chips", async () => {
		const { page, sent } = await open(PHONE);
		await type(page, "@Le");
		await pick(page, "Leo");
		await type(page, "look");
		await page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
		await waitFor(() => assert.equal(sent.length, 1));
		assert.deepEqual(sentParts(sent), [
			[{ type: PartyMention.name, label: "Leo", subject: { kind: "person", person: LEO } }, " look"],
		]);
		await waitFor(() =>
			assert.ok(document.querySelector('[data-message] [data-mention-type="pi.mentions.party"]') === null),
		);
		sent[0]!.answer(true);
		await shows('[data-message] [data-mention-type="pi.mentions.party"]');
	});
});

// The list's rules while a search is out (`reported-list.ts`), which no viewport changes: one desktop run each.
describe("the suggestions while a search is out", () => {
	/** The `#` sources' groups (each plain completion its own). */
	const X = "roam-test-mention-probe.direct-x";
	const Y = "roam-test-mention-probe.direct-y";

	it("keeps what the search found before beside what is found now: stale, shown, never picked", async () => {
		const { page } = await open(DESKTOP);
		await type(page, "@pl");
		await waitFor(() => assert.ok(probe().probeSearches?.pl !== undefined));
		probe().probeSearches.pl!.answer(["Plan B"]);
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Plan B"]:not([data-disabled])');
		await type(page, "a");
		await waitFor(() => assert.ok(probe().probeSearches?.pla !== undefined));
		// The plans answer `pla` at once, so the list answers it; the search's item is `pl`'s until it answers.
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Open plan"]:not([data-disabled])');
		const stale = document.querySelector<HTMLElement>('[data-suggestion="Plan B"][data-disabled]');
		assert.ok(stale !== null, "the search's earlier item stays, disabled");
		await page.user.click(stale);
		assert.ok(field().textContent?.endsWith("@pla"), "a stale item picks nothing");
		assert.equal(count("[data-message] [data-mention-type]"), 0, "no chip of it");
		probe().probeSearches.pla!.answer(["Plan A"]);
		await shows('[data-suggestion="Plan A"]:not([data-disabled])');
		assert.equal(count('[data-suggestion="Plan B"]'), 0, "the answer in its place");
	});

	it("keeps the last list while nothing is found yet: no Searching… between two keys", async () => {
		const { page } = await open(DESKTOP);
		// Leo is found at once; the slow search has answered nothing yet, for neither query.
		await type(page, "@Le");
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
		const searching = watching("Searching");
		await type(page, "x");
		await waitFor(() => assert.ok(probe().probeSearches?.Lex !== undefined));
		assert.ok(
			document.querySelector('[data-suggestions][data-stale] [data-suggestion="Leo"]:not([data-disabled])') !== null,
			"the last list stays, stale whole (Elanor's: Enter waits on it)",
		);
		probe().probeSearches.Lex!.answer(["Lexicon"]);
		await shows('[data-suggestions]:not([data-stale]) [data-suggestion="Lexicon"]');
		assert.equal(searching(), false, "never Searching… between the two keys");
		assert.equal(count('[data-suggestion="Leo"]'), 0, "the answer in the last list's place");
	});

	// Enter on the offered item is the browser's (`web.test.ts`): jsdom lays nothing out, so the list takes no keys.
	it("offers what is found, to be picked at once, after a query every source answered with nothing", async () => {
		const { page } = await open(DESKTOP);
		await type(page, "ask @open plx");
		await waitFor(() => assert.ok(probe().probeSearches?.["open plx"] !== undefined));
		probe().probeSearches["open plx"]!.answer([]);
		assert.ok(document.querySelector("[data-suggestions]") === null, "nothing found: no list for the words");
		await page.user.keyboard("{Backspace}");
		await waitFor(() => assert.ok(probe().probeSearches?.["open pl"] !== undefined));
		// The plan is the query's own find: there to pick, not waited for behind the search that is out again.
		const offered = document.querySelector<HTMLElement>(
			'[data-suggestions]:not([data-stale]) [data-suggestion="Open plan"]:not([data-disabled])',
		);
		assert.ok(offered !== null, "found for the query and picked as such, the search still out");
		await page.user.click(offered);
		await shows(`[data-message] [data-mention-type="${PlanMention.name}"]`);
		assert.ok(field().textContent?.startsWith("ask "), "the message stays, with the plan's chip");
	});

	it("keeps an item found for the query picked, though another group shows the same key stale", async () => {
		const { page } = await open(DESKTOP);
		await type(page, "#a");
		await waitFor(() => assert.ok(probe().probeDirect?.x?.query === "a" && probe().probeDirect?.y?.query === "a"));
		probe().probeDirect.x!.report("a", []);
		probe().probeDirect.y!.report("a", ["Same"]);
		await shows(`[data-suggestion-group="${Y}"] [data-suggestion="Same"]`);
		await type(page, "b");
		await waitFor(() => assert.ok(probe().probeDirect.x!.query === "ab" && probe().probeDirect.y!.query === "ab"));
		// X finds it for `ab`; Y still searches, so its item is `a`'s.
		probe().probeDirect.x!.report("ab", ["Same"]);
		probe().probeDirect.y!.report("ab", [], false);
		await shows(`[data-suggestions]:not([data-stale]) [data-suggestion-group="${X}"] [data-suggestion="Same"]`);
		const found = document.querySelector<HTMLElement>(`[data-suggestion-group="${X}"] [data-suggestion="Same"]`)!;
		assert.ok(!found.hasAttribute("data-disabled"), "found for the query: not disabled by Y's stale item");
		assert.ok(
			document.querySelector(`[data-suggestion-group="${Y}"] [data-suggestion="Same"][data-disabled]`) !== null,
			"Y's stays, stale",
		);
		await page.user.click(found);
		await fieldReads("Same");
	});

	it("puts a group that left the list and comes back below the ones shown", async () => {
		const { page } = await open(DESKTOP);
		await type(page, "#a");
		await waitFor(() => assert.ok(probe().probeDirect?.x?.query === "a" && probe().probeDirect?.y?.query === "a"));
		probe().probeDirect.x!.report("a", ["X one"]);
		probe().probeDirect.y!.report("a", ["Y one"]);
		await shows('[data-suggestion="Y one"]');
		assert.deepEqual(groups(), [X, Y], "the fixed order");
		probe().probeDirect.x!.report("a", []);
		await waitFor(() => assert.deepEqual(groups(), [Y], "X left"));
		probe().probeDirect.x!.report("a", ["X two"]);
		await shows('[data-suggestion="X two"]');
		assert.deepEqual(groups(), [Y, X], "X back, below Y: what Enter picks stayed");
	});
});

for (const viewport of [PHONE, DESKTOP]) {
	describe(`mentions in the composer (${viewport.phone ? "phone" : "desktop"})`, () => {
		// Astra, ERNDL-1496 review round 1 (must 8): a draft checked before the hold was live kept no marks, and a `check`
		// that came or changed later asked nothing.
		it("a restored draft is checked again when its check comes or changes, with no focus or edit", async () => {
			const asked = { count: 0 };
			const { setCheck } = await open(viewport, {
				draft: [planChip("secret", "Secret plan"), " later"],
				check: stuck(asked),
			});
			await waitFor(() => assert.ok(asked.count > 0, "the stuck check asked"));
			setCheck(answering);
			await shows("[data-message] [data-mention-unavailable]");
		});

		// Astra, ERNDL-1496 review round 1 (must 8): at 101 chips the check failed and its rejection was dropped.
		it(`checks the first ${MENTIONS_MAX} chips of a draft with more`, async () => {
			const opens = Array.from({ length: MENTIONS_MAX - 1 }, (_, n) => [planChip("open", "Open plan", n + 1), " "]);
			const secret = (n: number) => planChip("secret", "Secret plan", n);
			await open(viewport, { draft: [secret(0), " ", ...opens.flat(), secret(MENTIONS_MAX)] });
			await shows("[data-message] [data-mention-unavailable]");
			assert.equal(count("[data-message] [data-chip-kind=mention]"), MENTIONS_MAX + 1);
			assert.equal(count("[data-message] [data-mention-unavailable]"), 1, "the last chip unasked");
		});

		// Astra and Opus, ERNDL-1496 review round 1 (must 7): a null subject reached the type's `describe`.
		it("a draft's mention whose subject its type refuses shows as its words", async () => {
			await open(viewport, {
				draft: ["ask ", { kind: "mention", id: "m1", label: "Leo", type: PartyMention.name, subject: null }],
			});
			await shows("[data-message] [data-mention-words]");
			assert.equal(document.querySelector("[data-message] [data-mention-words]")?.textContent, "@Leo");
		});

		// Astra and Opus, ERNDL-1496 review round 1 (must 13).
		it("groups come in a fixed order: people and agents, things here, then the others in plugin order", async () => {
			const { page } = await open(viewport);
			await type(page, "@");
			await shows('[data-suggestion="Pick one"]');
			assert.deepEqual(
				groups(),
				[
					"people",
					"things",
					"roam-test-mention-probe.plan",
					"roam-test-mention-probe-2.pick",
					"pi.mentions.workspace",
					"pi.providers.thinking",
				],
				"in the fixed order",
			);
		});

		// Astra, ERNDL-1496 review round 1 (should 8): same-name notebooks could not be told apart.
		it("a thing's hint says its kind and where it comes from", async () => {
			const { page } = await open(viewport);
			await type(page, "@Car");
			await shows('[data-suggestion="Card"]');
			await waitFor(() =>
				assert.ok(document.querySelector('[data-suggestion="Card"]')?.textContent?.includes("Cards · from Team")),
			);
		});

		it("a late group joins below the ones shown", async () => {
			const { page } = await open(viewport);
			await type(page, "@plan");
			await shows('[data-suggestion="Open plan"]');
			assert.deepEqual(groups(), ["roam-test-mention-probe.plan"], "the slow group not there yet");
			await waitFor(() => assert.ok(probe().probeSearches?.plan !== undefined));
			probe().probeSearches.plan!.answer(["Plan B"]);
			await shows('[data-suggestion="Plan B"]');
			assert.deepEqual(groups(), ["roam-test-mention-probe.plan", "roam-test-mention-probe.slow"]);
		});

		// Opus, ERNDL-710 path completion review: a failed search read as "Nothing found".
		it("a refused search says why in the list, not Nothing found", async () => {
			const { page } = await open(viewport);
			await type(page, "@yy");
			await waitFor(() => assert.ok(probe().probeSearches?.yy !== undefined));
			probe().probeSearches.yy!.refuse("the plans are away");
			await waitFor(() =>
				assert.ok(
					document.querySelector("[data-suggestions]")?.textContent?.includes("the plans are away") === true,
					"the refusal's words, not Nothing found",
				),
			);
		});

		it("an answer for an older query never shows; a changed query cancels its search", async () => {
			const { page } = await open(viewport);
			await type(page, "@pl");
			await waitFor(() => assert.ok(probe().probeSearches?.pl !== undefined));
			await type(page, "a");
			await waitFor(() => assert.ok(probe().probeSearches?.pla !== undefined));
			assert.equal(probe().probeSearches.pl!.aborted, true, "the old search cancelled");
			probe().probeSearches.pl!.answer(["Old find"]);
			probe().probeSearches.pla!.answer(["Plan A"]);
			await shows('[data-suggestion="Plan A"]');
			assert.equal(count('[data-suggestion="Old find"]'), 0);
		});

		// Astra, ERNDL-1496 review round 1 (must 9): a late report replaced a source's current one whatever its query.
		it("a late report for an older query, from a source reporting directly, never replaces the current one", async () => {
			const { page } = await open(viewport);
			await type(page, "#a");
			await waitFor(() => assert.ok(probe().probeDirect?.x?.query === "a" && probe().probeDirect?.y?.query === "a"));
			await type(page, "b");
			await waitFor(() => assert.ok(probe().probeDirect.x!.query === "ab" && probe().probeDirect.y!.query === "ab"));
			probe().probeDirect.x!.report("ab", ["X now"]);
			probe().probeDirect.x!.report("a", ["X late"]);
			probe().probeDirect.y!.report("ab", ["Y now"]);
			await shows('[data-suggestion="X now"]');
			await shows('[data-suggestion="Y now"]');
			assert.equal(count('[data-suggestion="X late"]'), 0, "the late report dropped");
		});

		it("the composer's parts: a button inserts, `/` completes text, two `@` entries matching alike merge", async () => {
			const { page } = await open(viewport);
			await type(page, "/he");
			await pick(page, "hello");
			await fieldReads("hello world");
			await page.user.click(document.querySelector<HTMLElement>('[data-probe-button="voice"]')!);
			await fieldReads("hello world hello");
			await type(page, " @open");
			await shows('[data-suggestion="Open plan"]');
			assert.equal(count('[data-suggestion="Open plan"]'), 1, "the plans once, though two entries complete them");
		});

		it("a stored draft of the old shape is dropped", async () => {
			const { page } = await open(viewport, {
				draft: ["ask ", { kind: "mention", id: "m1", label: "Anna", party: "person" }],
				dropped: true,
			});
			await type(page, "x");
			await fieldReads("x");
		});
	});
}
