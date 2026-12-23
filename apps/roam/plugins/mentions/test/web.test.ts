// Mentions on a page in a browser (ERNDL-1496, ERNDL-1430), a world per case (`mentionsWorld`). At both widths: a
// workspace is offered by its name and its sent chip, in the transcript, opens it; a click on a person's sent chip opens
// their page; Escape closes the list and cancels the running search (the list takes keys only while its anchor is in
// view: layout); a reload of a page facet with the composer open keeps the draft (the list closes as the page is mounted
// anew at the apply's end, page.md "A plugin apply") and a retired source's report reaches nothing.
// On a desktop, the real editor's picks and edits (their phone runs and every other rule of the composer's mentions are
// `web.component.test.tsx`'s, in component tests): a picked mention is sent as a part and its message shows its chip, drawn from
// the input's data (words that read `@Leo` without a mention stay words); the composer marks a mention the agent can't
// read once the check answered; a query holds two spaces (a name of words completes) and words matching nothing after an
// `@` show no list; a space typed after a mention's text makes its chip, a text naming none stays words; a refused send
// comes back with its chips.
// roam-test: service worker (reloading the facet with the composer open)
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import {
	closing,
	fieldReads,
	MENTION_LOOKS,
	type MentionsWorld,
	mentionsWorld,
	pick,
} from "../../../test/mentions-world.ts";
import { PlanMention } from "../../../test/plugins/mention-probe/contract.ts";
import { manifestOf } from "../../../test/support.ts";

/** How many elements `selector` matches. */
const count = (w: MentionsWorld, selector: string) =>
	w.world.page.browser.evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);

describe("mentions", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
			});
			afterEach(() => closing(w));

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

			it("Escape closes the list and cancels the running search", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "@zz");
				await browser.wait(`window.probeSearches?.zz !== undefined`);
				// The search can start before Elanor shows the popup and gives it the prompt's keys.
				await w.world.shows("[data-message][data-popup-open]");
				await browser.escape();
				await browser.wait(`window.probeSearches.zz.aborted === true`);
				assert.equal(await w.world.gone("[data-suggestions]"), true);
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
				// The apply's end mounts the page anew: the composer is another node, its open list closed, its draft back.
				await browser.evaluate(`void (window.composerBefore = document.querySelector("[data-composer]"))`);
				await writeLate(server.userRoot, "two");
				await server.apply(context);
				await browser.wait(
					`window.composerBefore.isConnected === false && document.querySelector("[data-composer]") !== null`,
				);
				await fieldReads(w.world, "keep &q");
				await browser.evaluate(`window.lateRetired("q", ["Ghost"])`);
				// Typed on: the list opens on the current source.
				await browser.type("[data-message]", "u");
				await browser.wait(`window.lateDirect?.two?.query === "qu"`);
				await browser.evaluate(`window.lateDirect.two.report("qu", ["Fresh"])`);
				await w.world.shows('[data-suggestion="Fresh"]');
				assert.equal(await w.world.gone('[data-suggestion="Ghost"]'), true, "the retired source's report dropped");
				await browser.escape();
				await fieldReads(w.world, "keep &qu");
			});
		});
	}

	// The real editor's picks and edits, one run (desktop): their phone runs are `web.component.test.tsx`'s, in component tests.
	for (const look of MENTION_LOOKS.filter(({ name }) => name === "desktop")) {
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
		});
	}
});

/**
 * Writes the user root's `late` plugin, generation `generation`: a `&` plain completion whose source reports only when
 * the test says (`window.lateDirect[generation].report(query, labels)`).
 */
async function writeLate(root: string, generation: string): Promise<void> {
	await mkdir(join(root, "late"), { recursive: true });
	await writeFile(join(root, "late", "plugin.json"), manifestOf("roam-test-late"));
	await writeFile(
		join(root, "late", "web.tsx"),
		`import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";

const late = plugin("roam-test-late");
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
