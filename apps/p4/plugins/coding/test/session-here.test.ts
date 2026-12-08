// Who else is here in a session's header (`session-here.tsx`, D982), on the coding world at the phone's width (400 px)
// and a desktop's (1300 px): the owner's page on Deploy fix shows nothing while alone; Leo and Kim, each with a tab of
// their own (a host linked to the page's server, holding the session's `SessionPresence` as a page does), show as two
// initials named "Kim and Leo are here"; its press opens the Share sheet with Here now on top (the owner first, "you")
// above the session's Share rows; Leo's tab closing (its link dropped) takes him out, and Kim losing her role takes her
// out and hides it. Shots of the header and the sheet, looked at.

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
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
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

for (const { name, viewport } of LOOKS) {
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
				assert.equal(
					await browser.evaluate(`document.querySelectorAll("[data-coding-here] [data-person-initial]").length`),
					2,
				);
				await browser.screenshot(join(SHOTS, `here-header-${name}.png`));
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelector("[data-coding-here-now]") !== null`);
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
	});
}
