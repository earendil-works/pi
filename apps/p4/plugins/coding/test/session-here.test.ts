// Who else is here (`session-here.tsx`): a chip in the conversation's dock above the composer, on the coding app's own
// session screen, at the phone's width (400 px) and a desktop's (1300 px): the owner's page on Deploy fix shows the
// share stand-in while alone (a person-add glyph, its label and tooltip "Invite people to this session", shown
// on hover), its press opening the Share sheet; a Viewer alone sees nothing; Leo and Kim, each with a tab of their own (a host linked to the page's server, holding the session's
// `SessionPresence` as a page does), show as "Kim, Leo · 2 with access", its label "Kim and Leo are here · …"; its press opens the Share sheet,
// one list with the people here first and marked (the owner first, "(you)"), Ann, not here, after them (then the
// session's own agents); Leo's tab closing (its link dropped) takes him out, and Kim losing her role takes her out and
// hides it. The last other person leaving while Share is open leaves the sheet open, Back closing it. A reader without
// Send (a Viewer: no composer) sees it too. Share for 30 people: the actions on top, a filter by name, the people here
// first then by role and name, the list's own scroll. With 1, 3 and 300 others (each with a tab of theirs): two names
// at most and "+N more", the label likewise. Shots of each, looked at.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type P4Principal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SessionPresence } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport, within } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
];

/** The world at `viewport`, its page the owner's (`role`: a Viewer of Deploy fix's, Kim, for `guest`). */
function world(viewport: Viewport, role: "owner" | "guest" = "owner"): Promise<CodingWorld> {
	return codingWorld(viewport, "light", role);
}

/** Deploy fix on the coding app's own session screen. */
const deployFix = (w: CodingWorld) => pathTo([w.pi, w.p3, w.deployFix]);

/** Once the session's dock shows (its transcript's foot). */
const DOCK = `document.querySelector("[data-coding-session] [data-main-foot]") !== null`;

/** Once the composer shows in the dock (a reader with Send). */
const COMPOSER = `document.querySelector("[data-coding-session] [data-main-foot] [data-composer]") !== null`;

/**
 * A person named `name` with a role (`role`, Participant unless given) in Deploy fix, or at `at` (p3: from above);
 * their principal.
 */
async function guest(
	w: CodingWorld,
	name: string,
	role: "viewer" | "participant" | "editor" | "admin" = "participant",
	at: WorkspaceId = w.deployFix,
): Promise<Extract<P4Principal, { kind: "person" }>> {
	const person = await w.store(async (store, ctx) => {
		const made = await store.createPerson({ name, madeBy: BY }, ctx);
		await store.setRole({ workspace: at, party: { kind: "person", person: made }, role, source: BY, by: BY }, ctx);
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

/** The people the chip counts, as its attribute says (`null`: not shown). */
const shown = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(`document.querySelector("[data-coding-here]")?.dataset.codingHere ?? null`);

/** The chip's names of the others here and its "+N more" ("Ann, Kim +2 more"), if shown. */
const herePart = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(
		`(() => { const part = document.querySelector('[data-coding-here-part="here"]'); return part === null ? null :
			[...part.children].map((e) => e.textContent).filter((text) => text !== "").join(" "); })()`,
	);

/** Whether the chip shows its share stand-in. */
const standIn = (w: CodingWorld) =>
	w.page.browser.evaluate<boolean>(`document.querySelector("[data-coding-here-share]") !== null`);

/** The chip's label. */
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

for (const { name, viewport } of LOOKS) {
	describe(`who else is here at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("shows the others here, opens Share with Here now, and follows them leaving", async () => {
			const w = await world(viewport);
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Alone, nobody given a role: the share stand-in.
				await browser.wait(`document.querySelector("[data-coding-here-share]") !== null`);
				assert.equal(await label(w), "Invite people to this session");
				await browser.wait(COMPOSER);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `here-alone-${name}.png`));
				const leo = await guest(w, "Leo");
				const kim = await guest(w, "Kim");
				const leos = await tab(w, leo, w.deployFix);
				tabs.push(leos, await tab(w, kim, w.deployFix));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "2"`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-here]").getAttribute("aria-label")`),
					"Kim and Leo are here · Shared with 2 people or groups",
				);
				assert.equal(await herePart(w), "Kim, Leo");
				assert.equal(await standIn(w), false, "the stand-in gives way to the people");
				await browser.wait(COMPOSER);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `here-dock-${name}.png`));
				// Ann has an Editor role but isn't here: after the people here, though her role is higher than theirs.
				const ann = await guest(w, "Ann", "editor");
				await browser.click("[data-coding-here]");
				// One list, no "Here now" of its own: the three here first (the reader, the owner, "(you)"; then Kim and Leo
				// by name), each with the here mark, then Ann.
				await browser.wait(`document.querySelectorAll("[data-things-share-here]").length === 3`);
				await browser.wait(`document.querySelector('[data-things-share-row="person/${ann.person}"]') !== null`);
				const rows = await browser.evaluate<{ key: string; here: boolean; name: string; mark: string | null }[]>(
					`[...document.querySelectorAll("[data-things-share-row]")].map((row) => ({ key: row.dataset.thingsShareRow,
						here: row.dataset.thingsShareHere !== undefined, name: row.textContent,
						mark: row.querySelector('[role="img"]')?.getAttribute("aria-label") ?? null }))`,
				);
				// The session's own agents (Editor, named after the session) come after Ann, by name.
				assert.deepEqual(
					rows.slice(0, 4).map((row) => [row.key, row.here]),
					[
						[`person/${w.page.as.person}`, true],
						[`person/${kim.person}`, true],
						[`person/${leo.person}`, true],
						[`person/${ann.person}`, false],
					],
				);
				assert.ok(rows[0]!.name.includes("(you)"), `the reader's row: ${rows[0]!.name}`);
				assert.deepEqual(
					rows.map((row) => row.mark),
					["Here now", "Here now", "Here now", null, null],
				);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector("[data-coding-here-now]") === null`),
					true,
					"no Here now list of its own",
				);
				await browser.settled("[data-things-share]");
				await browser.screenshot(join(SHOTS, `here-sheet-${name}.png`));
				await browser.click("[data-sheet-close]");
				await browser.wait(`document.querySelector("[data-things-share]") === null`);
				// Leo's tab closes: his link drops.
				await leos.close(context);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "1"`);
				// Kim loses her role in Deploy fix: her hold is denied, she is gone; Leo and Ann keep theirs, not here.
				await w.store((store, ctx) =>
					store.unsetRole({ workspace: w.deployFix, party: { kind: "person", person: kim.person } }, ctx),
				);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "0"`);
				assert.equal(await label(w), "Shared with 2 people or groups");
				assert.deepEqual(browser.errors, []);
			} finally {
				await Promise.all(tabs.map((each) => each.close(context)));
				await w.close();
			}
		});

		// Page audit round 2 (coding-2 P1): the sheet was drawn only while someone else was here, so it vanished under the
		// reader with its history entry kept, and the next Back closed an invisible sheet.
		it("keeps the Share sheet open, with its entry, when the last other person leaves", async () => {
			const w = await world(viewport);
			let leos: ReturnType<typeof createHost<P4Principal>> | undefined;
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Leo comes in from p3: the session itself gives him nothing, so the chip goes with him.
				leos = await tab(w, await guest(w, "Leo", "participant", w.p3), w.deployFix);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "1"`);
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelector("[data-things-share]") !== null`);
				await leos.close(context);
				leos = undefined;
				// The chip gives way to the stand-in: the owner alone again, the session giving nobody a role.
				await browser.wait(`document.querySelector("[data-coding-here-share]") !== null`);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector("[data-things-share]") !== null`),
					true,
					"the Share sheet stays open once nobody else is here",
				);
				// Back closes the sheet it shows, and nothing else.
				const path = await browser.evaluate<string>("location.pathname + location.search");
				await browser.back();
				await browser.wait(`document.querySelector("[data-things-share]") === null`);
				assert.equal(await browser.evaluate<string>("location.pathname + location.search"), path);
				assert.deepEqual(browser.errors, []);
			} finally {
				await leos?.close(context);
				await w.close();
			}
		});

		it("opens Share from the stand-in while alone", async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(`document.querySelector("[data-coding-here-share]") !== null`);
				await browser.wait(COMPOSER);
				await browser.settled("[data-coding-session]");
				const box = await browser.evaluate<{ x: number; y: number; width: number; height: number }>(
					`(() => { const { x, y, width, height } = document.querySelector("[data-coding-here]").getBoundingClientRect();
						return { x, y, width, height }; })()`,
				);
				// Its glyph alone, in a square.
				assert.equal(box.width, box.height, `the stand-in is square: ${JSON.stringify(box)}`);
				// Hovered, its tooltip says what it does.
				const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
				// Shown once it faded in: its words there, at full opacity, no animation left.
				await browser.wait(`[...document.querySelectorAll("[data-side]")].some((e) =>
					e.textContent === "Invite people to this session" && getComputedStyle(e).opacity === "1" &&
					e.getAnimations({ subtree: true }).length === 0)`);
				await browser.screenshot(join(SHOTS, `here-alone-tooltip-${name}.png`));
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelector("[data-things-share]") !== null`);
				await browser.wait(`document.querySelector("[data-things-add-people]") !== null`);
				await browser.settled("[data-things-share]");
				await browser.screenshot(join(SHOTS, `here-alone-sheet-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Mario: dozens of people in the Share sheet. The actions on top, a filter above the list, the people here first
		// then by role and name, the list scrolling in its own box.
		it("Share for 30 people: actions on top, a filter, here first then by role and name, its own scroll", async () => {
			const w = await world(viewport);
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				const roles = ["viewer", "participant", "editor", "admin"] as const;
				const people = await Promise.all(
					Array.from({ length: 30 }, (_, i) => guest(w, `Guest ${String(i + 1).padStart(2, "0")}`, roles[i % 4]!)),
				);
				// Two of them here: Guest 01 (a Viewer) and Guest 30 (a Participant).
				for (const here of [people[0]!, people[29]!]) tabs.push(await tab(w, here, w.deployFix));
				await w.page.open(deployFix(w));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "2"`);
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelectorAll("[data-things-share-row]").length >= 31`);
				await browser.wait(`document.querySelectorAll("[data-things-share-here]").length === 3`);
				const rows = await browser.evaluate<{ here: boolean; name: string; role: string }[]>(
					`[...document.querySelectorAll("[data-things-share-row]")].map((row) => ({
						here: row.dataset.thingsShareHere !== undefined,
						name: row.firstElementChild?.nextElementSibling?.textContent ?? row.textContent,
						role: row.lastElementChild.textContent }))`,
				);
				// The reader (the owner), then Guest 01 and Guest 30 by role (Participant before Viewer), all here.
				assert.deepEqual(
					rows.slice(0, 3).map((row) => [row.here, row.role.split(" ")[0]]),
					[
						[true, "Owner"],
						[true, "Participant"],
						[true, "Viewer"],
					],
				);
				assert.deepEqual(
					rows.slice(1, 3).map((row) => row.name),
					["Guest 30", "Guest 01"],
				);
				// The rest: by role, then by name.
				const rank = ["Owner", "Admin", "Editor", "Participant", "Viewer"];
				const rest = rows.slice(3);
				assert.ok(
					rest.every((row) => !row.here),
					"nobody else marked",
				);
				for (let i = 1; i < rest.length; i++) {
					const [a, b] = [rest[i - 1]!, rest[i]!];
					const order = rank.indexOf(a.role.split(" ")[0]!) - rank.indexOf(b.role.split(" ")[0]!);
					assert.ok(
						order < 0 || (order === 0 && a.name.localeCompare(b.name) <= 0),
						`${a.name} (${a.role}) before ${b.name} (${b.role})`,
					);
				}
				// The actions and the filter above the list; the list scrolls in its own box.
				const boxes = await browser.evaluate<{ add: number; search: number; list: number; scrolls: boolean }>(
					`(() => { const list = document.querySelector("[data-things-share-list]"); return {
						add: document.querySelector("[data-things-add-people]").getBoundingClientRect().bottom,
						search: document.querySelector("[data-things-share-search]").getBoundingClientRect().bottom,
						list: list.getBoundingClientRect().top, scrolls: list.scrollHeight > list.clientHeight }; })()`,
				);
				assert.ok(boxes.add <= boxes.search && boxes.search <= boxes.list, JSON.stringify(boxes));
				assert.equal(boxes.scrolls, true, "the list scrolls in its own box");
				await browser.settled("[data-things-share-list]");
				await browser.screenshot(join(SHOTS, `here-share-30-${name}.png`));
				// The filter by name.
				await browser.click("[data-things-share-search]");
				await browser.call("Input.insertText", { text: "guest 17" });
				await browser.wait(`document.querySelectorAll("[data-things-share-row]").length === 1`);
				assert.match(
					await browser.evaluate<string>(`document.querySelector("[data-things-share-row]").textContent`),
					/Guest 17/,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await Promise.all(tabs.map((each) => each.close(context)));
				await w.close();
			}
		});

		it("shows to a reader without Send, who has no composer", async () => {
			const w = await world(viewport, "guest");
			let leos: ReturnType<typeof createHost<P4Principal>> | undefined;
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Alone: no stand-in for a reader who may not share.
				await browser.wait(`document.querySelector("[data-transcript-loading]") === null`);
				await browser.settled("[data-coding-session]");
				assert.equal(await shown(w), null, "alone without Share: nothing");
				leos = await tab(w, await guest(w, "Leo"), w.deployFix);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "1"`);
				assert.equal(await label(w), "Leo is here · Shared with 1 person or group");
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector("[data-composer]") === null`),
					true,
					"a Viewer gets no composer",
				);
				await browser.wait(`document.querySelector("[data-transcript-loading]") === null`);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `here-viewer-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await leos?.close(context);
				await w.close();
			}
		});

		it("stays one line with 1, 3 and 300 others", async () => {
			const w = await world(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Each step's crowd stays while the next one joins: 1, then 3, then 300 in all.
				const steps = [
					{
						others: 1,
						joining: 1,
						shown: "Guest 001",
						named: "Guest 001 is here · Shared with 1 person or group",
					},
					{
						others: 3,
						joining: 2,
						shown: "Guest 001, Guest 002 +1 more",
						named: "Guest 001, Guest 002, and 1 more are here · Shared with 3 people or groups",
					},
					{
						others: 300,
						joining: 297,
						shown: "Guest 001, Guest 002 +298 more",
						named: "Guest 001, Guest 002, and 298 more are here · Shared with 300 people or groups",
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
						assert.equal(await herePart(w), step.shown);
						await browser.wait(COMPOSER);
						await browser.settled("[data-coding-session]");
						await browser.screenshot(join(SHOTS, `here-${step.others}-${name}.png`));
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
