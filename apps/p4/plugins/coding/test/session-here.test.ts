// Who else is here in a session's header (`session-here.tsx`, D982, D996), on the coding world at the phone's width
// (400 px) and a desktop's (1300 px): the owner's page on Deploy fix shows nothing while alone; Leo and Kim, each with a
// tab of their own (a host linked to the page's server, holding the session's `SessionPresence` as a page does), show
// as two initials on a desktop, a people icon and "2" on a phone, named "Kim and Leo are here"; its press opens the
// Share sheet with Here now on top (the owner first, "you") above the session's Share rows; Leo's tab closing (its link
// dropped) takes him out, and Kim losing her role takes her out and hides it. With 1, 3 and 300 others (each with a
// tab of theirs): a desktop's initials at most three and "+N" (two and "+N" in a narrow frame, at 900 px), a phone's
// count, the label naming two and "N more". Shots of each, looked at.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P4Principal,
	type PersonId,
	type SessionId,
	SessionPresence,
	until,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { BY, type CodingWorld, codingWorld } from "./world.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** A person named `name` with a role (Participant) in Deploy fix; their principal. */
async function guest(w: CodingWorld, name: string): Promise<Extract<P4Principal, { kind: "person" }>> {
	const person = await w.store(async (store, ctx) => {
		const made = await store.createPerson({ name, madeBy: BY }, ctx);
		await store.setRole(
			{ workspace: w.deployFix, party: { kind: "person", person: made }, role: "participant", source: BY, by: BY },
			ctx,
		);
		return made;
	});
	return { kind: "person", person, name };
}

/** A tab of `principal`'s on session `session`: a host linked to the page's server holding its presence, live. */
async function tab(w: CodingWorld, principal: P4Principal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const page = createHost<P4Principal>({ onError: () => {} });
	w.page.server.host.accept(fromClient, { principal }, context);
	page.connect(toServer, { principal: { kind: "server" } }, context);
	await page.load([], context);
	const presence = page.hold(SessionPresence, { session }, context);
	await until(
		presence.state,
		(state) => state.kind === "live",
		within(`${String(principal.kind)}'s presence`, context),
	);
	return page;
}

/** The people the header's indicator counts, as its attribute says (`null`: not shown). */
const shown = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(`document.querySelector("[data-coding-here]")?.dataset.codingHere ?? null`);

/** The initials the indicator shows (those its frame's container query hides not counted). */
const initials = (w: CodingWorld) =>
	w.page.browser.evaluate<number>(
		`[...document.querySelectorAll("[data-coding-here] [data-person-initial]")].filter((e) => e.checkVisibility()).length`,
	);

/** The indicator's "+N" shown, if any. */
const more = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(
		`[...document.querySelectorAll("[data-coding-here] span")].find((e) => e.textContent.startsWith("+") && e.checkVisibility())?.textContent ?? null`,
	);

/** A phone's count, if shown. */
const countText = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(`document.querySelector("[data-coding-here-count]")?.textContent ?? null`);

/** The indicator's label. */
const label = (w: CodingWorld) =>
	w.page.browser.evaluate<string>(`document.querySelector("[data-coding-here]").getAttribute("aria-label")`);

/**
 * `count` people with a role in Deploy fix, named "Guest 001"... after the `from` made before, each with a tab of
 * theirs holding its `SessionPresence` (`tab`) until `leave()`.
 */
async function crowd(w: CodingWorld, count: number, from: number): Promise<{ readonly leave: () => Promise<void> }> {
	const people = await Promise.all(
		Array.from({ length: count }, (_, i) => guest(w, `Guest ${String(from + i + 1).padStart(3, "0")}`)),
	);
	const tabs = await Promise.all(people.map((principal) => tab(w, principal, w.deployFix)));
	return { leave: async () => void (await Promise.all(tabs.map((each) => each.close(context)))) };
}

for (const { name, viewport, phone } of LOOKS) {
	describe(`who else is here at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("shows the others here, opens Share with Here now, and follows them leaving", async () => {
			const w = await codingWorld(viewport);
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
				assert.equal(await shown(w), null, "alone: nothing");
				const leo = await guest(w, "Leo");
				const kim = await guest(w, "Kim");
				const leos = await tab(w, leo, w.deployFix);
				tabs.push(leos, await tab(w, kim, w.deployFix));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "2"`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-here]").getAttribute("aria-label")`),
					"Kim and Leo are here",
				);
				assert.equal(await initials(w), phone ? 0 : 2);
				if (phone) assert.equal(await countText(w), "2");
				await browser.screenshot(join(SHOTS, `here-header-${name}.png`));
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelectorAll("[data-coding-here-person]").length === 3`);
				const rows = await browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-coding-here-person]")].map((row) => row.dataset.codingHerePerson)`,
				);
				assert.deepEqual(rows, [w.page.as.person, kim.person, leo.person] satisfies PersonId[]);
				// The session's Share rows below Here now: its people (Leo, Kim and the owner among them).
				await browser.wait(`document.querySelector("[data-things-share-row]") !== null`);
				await browser.settled("[data-coding-here-now]");
				await browser.screenshot(join(SHOTS, `here-sheet-${name}.png`));
				await browser.click("[data-sheet-close]");
				await browser.wait(`document.querySelector("[data-coding-here-now]") === null`);
				// Leo's tab closes: his link drops.
				await leos.close(context);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "1"`);
				// Kim loses her role in Deploy fix: her hold is denied, she is gone.
				await w.store((store, ctx) =>
					store.unsetRole({ workspace: w.deployFix, party: { kind: "person", person: kim.person } }, ctx),
				);
				await browser.wait(`document.querySelector("[data-coding-here]") === null`);
				assert.deepEqual(browser.errors, []);
			} finally {
				await Promise.all(tabs.map((each) => each.close(context)));
				await w.close();
			}
		});

		it("stays compact with 1, 3 and 300 others", async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
				// Each step's crowd stays while the next one joins: 1, then 3, then 300 in all.
				const steps = [
					{ others: 1, joining: 1, initials: 1, more: null, named: "Guest 001 is here" },
					{ others: 3, joining: 2, initials: 3, more: null, named: "Guest 001, Guest 002, and 1 more are here" },
					{
						others: 300,
						joining: 297,
						initials: 3,
						more: "+297",
						named: "Guest 001, Guest 002, and 298 more are here",
					},
				];
				const crowds: { leave: () => Promise<void> }[] = [];
				let joined = 0;
				try {
					for (const step of steps) {
						crowds.push(await crowd(w, step.joining, joined));
						joined += step.joining;
						await browser.wait(
							`document.querySelector("[data-coding-here]")?.dataset.codingHere === "${step.others}"`,
						);
						assert.equal(await label(w), step.named);
						if (phone) assert.deepEqual([await initials(w), await countText(w)], [0, String(step.others)]);
						else assert.deepEqual([await initials(w), await more(w)], [step.initials, step.more]);
						await browser.settled("[data-coding-session-header]");
						await browser.screenshot(join(SHOTS, `here-${step.others}-${name}.png`));
					}
					if (!phone) {
						// A narrow frame (a desktop 900 px wide: the frame beside the rail under 40rem): two and "+298".
						await browser.size({ ...DESKTOP, width: 900 });
						await browser.wait(
							`[...document.querySelectorAll("[data-coding-here] [data-person-initial]")].filter((e) => e.checkVisibility()).length === 2`,
						);
						assert.equal(await more(w), "+298");
						await browser.settled("[data-coding-session-header]");
						await browser.screenshot(join(SHOTS, `here-300-narrow.png`));
					}
					assert.deepEqual(browser.errors, []);
				} finally {
					for (const each of crowds) await each.leave();
				}
			} finally {
				await w.close();
			}
		});
	});
}
