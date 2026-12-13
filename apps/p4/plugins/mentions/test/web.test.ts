// Mentions on a page (ERNDL-1496, ERNDL-1430), phone and desktop, a world per case (`mentionsWorld`): a picked mention
// is sent as a part and its message shows its chip, drawn from the input's data (words that read `@Leo` without a
// mention stay words); a click on a person's chip opens their page; a workspace is offered by its name and its sent
// chip opens it; the composer marks a mention the agent can't read
// once the check answered; a restored draft is checked again when its `check` comes or changes, with no focus or edit;
// at most `MENTIONS_MAX` chips are checked; a draft's mention whose subject its type refuses shows as its words; the
// suggestions' groups come in a fixed order (people and agents, things here, then the others in plugin order) and a
// late group joins below; a thing's hint says where it comes from; an answer for an older query never shows, from a
// source that reports directly too, and a changed query cancels its search; Escape closes the list and cancels the
// running search; the composer's parts: a button beside Send inserts, a `/` completion inserts its text, two `@`
// entries whose triggers match alike merge; a query holds two spaces (a name of words completes) and words matching
// nothing after an `@` show no list; a space typed after a mention's text makes its chip, a text naming none stays
// words; a refused send comes back with its chips; a stored draft of the old shape is dropped; a reload of a page facet
// with the composer open keeps the draft and drops a retired source's report.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import {
	closing,
	fieldReads,
	MENTION_LOOKS,
	type MentionsWorld,
	mentionsWorld,
	pick,
} from "../../../test/mentions-world.ts";
import { PlanMention } from "../../../test/plugins/mention-probe/contract.ts";
import { MENTIONS_MAX, PartyMention } from "../contract.ts";

/** The groups the suggestions show, in order. */
const groups = (w: MentionsWorld) =>
	w.world.page.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-suggestions] [data-suggestion-group]")].map((group) => group.dataset.suggestionGroup)`,
	);

/** How many elements `selector` matches. */
const count = (w: MentionsWorld, selector: string) =>
	w.world.page.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

/** A plan chip as a stored draft holds it. */
const planChip = (id: string, label: string, n = 0) => ({
	kind: "mention",
	id: `c${n}`,
	label,
	type: PlanMention.name,
	subject: { id },
});

describe("mentions", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

			it("a picked mention shows as its chip in the message, drawn from the input's data, not its words", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "ask @Le");
				await pick(w.world, "Leo");
				await browser.call("Input.insertText", { text: "now" });
				await browser.click("[data-composer-send]");
				await w.world.shows('[data-transcript-user] [data-mention-type="pi.mentions.party"]');
				assert.equal(await browser.text('[data-transcript-user] [data-mention-type="pi.mentions.party"]'), "@Leo");
				// Typed by hand in one go, no list answering `Leo` before the space: the words stay words.
				await browser.type("[data-message]", "@Leo by hand");
				await browser.click("[data-composer-send]");
				await browser.wait(`document.body.textContent.includes("@Leo by hand")`);
				assert.equal(await count(w, "[data-transcript-user] [data-chip-kind=mention]"), 1, "only the picked one");
			});

			it("a workspace the person has a role in is offered by its name, sent as its chip, which opens it", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "work in @Tea");
				await pick(w.world, "Team");
				await browser.click("[data-composer-send]");
				const chip = '[data-transcript-user] [data-mention-open="pi.mentions.workspace"]';
				await w.world.shows(chip);
				await browser.click(chip);
				await browser.wait(`location.pathname.endsWith("/${w.world.team}")`);
			});

			it("a click on a person's chip opens their page", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@Le");
				await pick(w.world, "Leo");
				await browser.click("[data-composer-send]");
				await w.world.shows("[data-transcript-user] [data-mention-open]");
				await browser.click("[data-transcript-user] [data-mention-open]");
				await browser.wait(`location.pathname.endsWith("/p/${w.leo}")`);
			});

			it("the composer marks a mention the agent can't read once the check answered, and only that one", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@open");
				await pick(w.world, "Open plan");
				await browser.call("Input.insertText", { text: "and @secret" });
				await pick(w.world, "Secret plan");
				// The answer that marks the secret plan covers the open one too: the marks are final.
				await w.world.shows("[data-message] [data-mention-unavailable]");
				assert.equal(await count(w, "[data-message] [data-mention-unavailable]"), 1, "the open plan unmarked");
			});

			// Astra, ERNDL-1496 review round 1 (must 8): a draft checked before the hold was live kept no marks, and a
			// `check` that came or changed later asked nothing. The controlled composer's first `check` never answers;
			// the test gives it one that does once the first was asked.
			it("a restored draft is checked again when its check comes or changes, with no focus or edit", async () => {
				const browser = w.world.page.browser;
				await w.showDraft(
					[planChip("secret", "Secret plan"), " later"],
					"&controlled&lateCheck",
					`controlled/${w.session}`,
				);
				await browser.wait("window.stuckChecks > 0");
				await browser.evaluate("window.giveCheck()");
				await w.world.shows("[data-message] [data-mention-unavailable]");
			});

			// Astra, ERNDL-1496 review round 1 (must 8): at 101 chips the check failed and its rejection was dropped.
			it(`checks the first ${MENTIONS_MAX} chips of a draft with more`, async () => {
				const open = Array.from({ length: MENTIONS_MAX - 1 }, (_, n) => [
					planChip("open", "Open plan", n + 1),
					" ",
				]);
				// The secret plan first and past the first ones: only the first is asked about.
				const secret = (n: number) => planChip("secret", "Secret plan", n);
				await w.showDraft([secret(0), " ", ...open.flat(), secret(MENTIONS_MAX)]);
				await w.world.shows("[data-message] [data-mention-unavailable]");
				assert.equal(await count(w, "[data-message] [data-chip-kind=mention]"), MENTIONS_MAX + 1);
				assert.equal(await count(w, "[data-message] [data-mention-unavailable]"), 1, "the last chip unasked");
			});

			// Astra and Opus, ERNDL-1496 review round 1 (must 7): a null subject reached the type's `describe`.
			it("a draft's mention whose subject its type refuses shows as its words", async () => {
				await w.showDraft([
					"ask ",
					{ kind: "mention", id: "m1", label: "Leo", type: PartyMention.name, subject: null },
				]);
				await w.world.shows("[data-message] [data-mention-words]");
				assert.equal(await w.world.page.browser.text("[data-message] [data-mention-words]"), "@Leo");
			});

			// Astra and Opus, ERNDL-1496 review round 1 (must 13).
			it("groups come in a fixed order: people and agents, things here, then the others in plugin order", async () => {
				await w.show();
				await w.world.page.browser.type("[data-message]", "@");
				await w.world.shows('[data-suggestion="Pick one"]');
				assert.deepEqual(
					await groups(w),
					[
						"people",
						"things",
						"p4-test-mention-probe.plan",
						"p4-test-mention-probe-2.pick",
						"pi.mentions.workspace",
						"pi.providers.thinking",
					],
					"in the fixed order",
				);
				await w.world.page.browser.escape();
			});

			// Astra, ERNDL-1496 review round 1 (should 8): same-name notebooks could not be told apart.
			it("a thing's hint says its kind and where it comes from", async () => {
				await w.show();
				await w.world.page.browser.type("[data-message]", "@Car");
				await w.world.shows('[data-suggestion="Card"]');
				await w.world.page.browser.wait(
					`document.querySelector('[data-suggestion="Card"]').textContent.includes("Cards · from Team")`,
				);
				await w.world.page.browser.escape();
			});

			it("a late group joins below the ones shown", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@plan");
				await w.world.shows('[data-suggestion="Open plan"]');
				assert.deepEqual(await groups(w), ["p4-test-mention-probe.plan"], "the slow group not there yet");
				await browser.wait(`window.probeSearches?.plan !== undefined`);
				await browser.evaluate(`window.probeSearches.plan.answer(["Plan B"])`);
				await w.world.shows('[data-suggestion="Plan B"]');
				// Registered before the plans, the slow group still comes below: it arrived late.
				assert.deepEqual(await groups(w), ["p4-test-mention-probe.plan", "p4-test-mention-probe.slow"]);
				await browser.escape();
			});

			it("an answer for an older query never shows; a changed query cancels its search", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@pl");
				await browser.wait(`window.probeSearches?.pl !== undefined`);
				await browser.call("Input.insertText", { text: "a" });
				await browser.wait(`window.probeSearches?.pla !== undefined`);
				assert.equal(
					await browser.evaluate<boolean>(`window.probeSearches.pl.aborted`),
					true,
					"the old search cancelled",
				);
				await browser.evaluate(`window.probeSearches.pl.answer(["Old find"])`);
				await browser.evaluate(`window.probeSearches.pla.answer(["Plan A"])`);
				await w.world.shows('[data-suggestion="Plan A"]');
				assert.equal(await w.world.gone('[data-suggestion="Old find"]'), true);
				await browser.escape();
			});

			// Astra, ERNDL-1496 review round 1 (must 9): a late report replaced a source's current one whatever its query.
			it("a late report for an older query, from a source reporting directly, never replaces the current one", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "#a");
				await browser.wait(`window.probeDirect?.x?.query === "a" && window.probeDirect?.y?.query === "a"`);
				await browser.call("Input.insertText", { text: "b" });
				await browser.wait(`window.probeDirect.x.query === "ab" && window.probeDirect.y.query === "ab"`);
				await browser.evaluate(`window.probeDirect.x.report("ab", ["X now"])`);
				await browser.evaluate(`window.probeDirect.x.report("a", ["X late"])`);
				await browser.evaluate(`window.probeDirect.y.report("ab", ["Y now"])`);
				await w.world.shows('[data-suggestion="X now"]');
				await w.world.shows('[data-suggestion="Y now"]');
				assert.equal(await w.world.gone('[data-suggestion="X late"]'), true, "the late report dropped");
				await browser.escape();
			});

			it("Escape closes the list and cancels the running search", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@zz");
				await browser.wait(`window.probeSearches?.zz !== undefined`);
				await browser.escape();
				await browser.wait(`window.probeSearches.zz.aborted === true`);
				assert.equal(await w.world.gone("[data-suggestions]"), true);
			});

			it("the composer's parts: a button inserts, `/` completes text, two `@` entries matching alike merge", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "/he");
				await pick(w.world, "hello");
				await fieldReads(w.world, "hello world");
				await browser.click('[data-probe-button="voice"]');
				await fieldReads(w.world, "hello world hello");
				await browser.call("Input.insertText", { text: " @open" });
				await w.world.shows('[data-suggestion="Open plan"]');
				assert.equal(
					await count(w, '[data-suggestion="Open plan"]'),
					1,
					"the plans once, though two entries complete them",
				);
				await browser.escape();
			});

			it("a query holds up to two spaces: a name of words completes; words matching nothing show no list", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "ask @open pl");
				await pick(w.world, "Open plan");
				await w.world.shows(`[data-message] [data-mention-type="${PlanMention.name}"]`);
				// Typed on after an `@` nobody picked from: the list Leo opened closes once the words match nothing, and no
				// "Nothing found" follows them.
				await browser.call("Input.insertText", { text: "then @Leo" });
				await w.world.shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
				await browser.call("Input.insertText", { text: " is" });
				await browser.wait(`document.querySelector("[data-suggestions]") === null`);
				assert.equal(await w.world.gone("[data-suggestions]"), true, "no list for words that match nothing");
				await browser.call("Input.insertText", { text: " here" });
				await browser.wait(`document.querySelector("[data-message]").textContent.endsWith("then @Leo is here")`);
			});

			it("a space typed after a mention's text makes its chip; a text naming none stays words", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "ask @Leo");
				await w.world.shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
				await browser.call("Input.insertText", { text: " " });
				await w.world.shows('[data-message] [data-mention-type="pi.mentions.party"]');
				await browser.call("Input.insertText", { text: "and @Le" });
				await w.world.shows('[data-suggestions]:not([data-stale]) [data-suggestion="Leo"]');
				await browser.call("Input.insertText", { text: " " });
				await browser.call("Input.insertText", { text: "too" });
				await browser.wait(`document.querySelector("[data-message]").textContent.endsWith("and @Le too")`);
				assert.equal(
					await count(w, '[data-message] [data-mention-type="pi.mentions.party"]'),
					1,
					"only Leo's chip",
				);
			});

			it("a refused send comes back with its chips", async () => {
				const browser = w.world.page.browser;
				await w.show("&controlled");
				await browser.type("[data-message]", "@Le");
				await pick(w.world, "Leo");
				await browser.call("Input.insertText", { text: "look" });
				await browser.click("[data-composer-send]");
				await browser.wait(`window.answerSend?.["@Leo look"] !== undefined`);
				await browser.evaluate(`window.answerSend["@Leo look"](true)`);
				await w.world.shows('[data-message] [data-mention-type="pi.mentions.party"]');
			});

			it("a stored draft of the old shape is dropped", async () => {
				// The store reads the draft at the composer's first render: an edit after it shows what was kept.
				await w.showDraft(["ask ", { kind: "mention", id: "m1", label: "Anna", party: "person" }]);
				await w.world.page.browser.type("[data-message]", "x");
				await fieldReads(w.world, "x");
			});

			// Astra and Opus, ERNDL-1496 review round 1 (musts 9 and 13): a page facet reloaded with the composer open.
			it("a page facet reloaded with the composer open keeps the draft and drops a retired source's report", async () => {
				const browser = w.world.page.browser;
				const server = w.world.page.server;
				await writeLate(server.userRoot, "one");
				await server.apply(context);
				await w.show();
				await browser.type("[data-message]", "keep &q");
				await browser.wait(`window.lateDirect?.one?.query === "q"`);
				await browser.evaluate(`window.lateRetired = window.lateDirect.one.report`);
				await writeLate(server.userRoot, "two");
				await server.apply(context);
				await browser.wait(`window.lateDirect?.two?.query === "q"`);
				await browser.evaluate(`window.lateRetired("q", ["Ghost"])`);
				await browser.evaluate(`window.lateDirect.two.report("q", ["Fresh"])`);
				await w.world.shows('[data-suggestion="Fresh"]');
				assert.equal(await w.world.gone('[data-suggestion="Ghost"]'), true, "the retired source's report dropped");
				await browser.escape();
				await fieldReads(w.world, "keep &q");
			});
		});
	}
});

/**
 * Writes the user root's `late` plugin, generation `generation`: a `&` plain completion whose source reports only when
 * the test says (`window.lateDirect[generation].report(query, labels)`).
 */
async function writeLate(root: string, generation: string): Promise<void> {
	await mkdir(join(root, "late"), { recursive: true });
	await writeFile(
		join(root, "late", "web.tsx"),
		`import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { composerPart, type TextSourceProps } from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";

const late = plugin("p4-test-late");
const messages = late.messages({ en: { late: "Late" } });

function Source({ query, report }: TextSourceProps) {
	useEffect(() => {
		const all = ((window as unknown as { lateDirect?: Record<string, unknown> }).lateDirect ??= {});
		all[${JSON.stringify(generation)}] = {
			query,
			report: (asked: string, labels: readonly string[]) =>
				report({ query: asked, items: labels.map((label) => ({ key: label, label, score: 50, insert: label })), done: true }),
		};
	}, [query, report]);
	return null;
}

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "suggestions", part: late.id("amp"), trigger: { character: "&" }, completes: { kind: "text", title: messages.message("late"), source: Source } });
	self.contribute(Translations, messages.translations);
});
`,
	);
}
