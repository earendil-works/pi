// Who else is here in a session's header (`session-here.tsx`; the header of a frame another app places, here
// `test/plugins/coding-frame-probe`: the coding app's own session screen draws none), on the coding world at the
// phone's width (400 px) and a desktop's (1300 px): the owner's page on Deploy fix shows nothing while alone; Leo and Kim, each with a tab of their
// own (a host linked to the page's server, holding the session's `SessionPresence` as a page does), show as two
// initials on a desktop, a people icon and "2" on a phone, named "Kim and Leo are here"; its press opens the Share
// sheet, one list with the people here first and marked (the owner first, "(you)"), Ann, not here, after them (then the
// session's own agents); Leo's tab closing (its link dropped) takes him out, and Kim losing her role takes her out and
// hides it. The last other person leaving while Share is open leaves the sheet open, Back closing it. Share for 30
// people: the actions on top, a filter by name, the people here first then by role and name, the
// list's own scroll. With 1, 3 and 300 others (each with a tab of theirs): a desktop's initials at most three and "+N"
// (two and "+N" in a narrow frame: two frames side by side at 900 px), a phone's count, the label naming two and "N more". Shots of each,
// looked at.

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
} from "@earendil-works/p4/v1";
import { SessionPresence, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport, within } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** The app placing the session frame: a frame for each session right in the address's place. */
const FRAME_PROBE = "test/plugins/coding-frame-probe";

/** The world at `viewport` with the frame probe. */
function placing(viewport: Viewport): Promise<CodingWorld> {
	return codingWorld(viewport, "light", "owner", [FRAME_PROBE]);
}

/** The address of p3 in the frame probe: Deploy fix's frame, with its header. */
const placed = (w: CodingWorld) => pathTo([w.pi, w.p3], "?app=p4-coding-frame-probe.app");

/** A person named `name` with a role (`role`, Participant unless given) in Deploy fix; their principal. */
async function guest(
	w: CodingWorld,
	name: string,
	role: "viewer" | "participant" | "editor" | "admin" = "participant",
): Promise<Extract<P4Principal, { kind: "person" }>> {
	const person = await w.store(async (store, ctx) => {
		const made = await store.createPerson({ name, madeBy: BY }, ctx);
		await store.setRole(
			{ workspace: w.deployFix, party: { kind: "person", person: made }, role, source: BY, by: BY },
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
			const w = await placing(viewport);
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				await w.page.open(placed(w));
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

		// Page audit round 2 (coding-2 P1): the sheet was drawn only while someone else was here, so it vanished under the
		// reader with its history entry kept, and the next Back closed an invisible sheet.
		it("keeps the Share sheet open, with its entry, when the last other person leaves", async () => {
			const w = await placing(viewport);
			let leos: ReturnType<typeof createHost<P4Principal>> | undefined;
			try {
				const { browser } = w.page;
				await w.page.open(placed(w));
				await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
				leos = await tab(w, await guest(w, "Leo"), w.deployFix);
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "1"`);
				await browser.click("[data-coding-here]");
				await browser.wait(`document.querySelector("[data-things-share]") !== null`);
				await leos.close(context);
				leos = undefined;
				await browser.wait(`document.querySelector("[data-coding-here]") === null`);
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

		// Mario: dozens of people in the Share sheet. The actions on top, a filter above the list, the people here first
		// then by role and name, the list scrolling in its own box.
		it("Share for 30 people: actions on top, a filter, here first then by role and name, its own scroll", async () => {
			const w = await placing(viewport);
			const tabs: ReturnType<typeof createHost<P4Principal>>[] = [];
			try {
				const { browser } = w.page;
				const roles = ["viewer", "participant", "editor", "admin"] as const;
				const people = await Promise.all(
					Array.from({ length: 30 }, (_, i) => guest(w, `Guest ${String(i + 1).padStart(2, "0")}`, roles[i % 4]!)),
				);
				// Two of them here: Guest 01 (a Viewer) and Guest 30 (a Participant).
				for (const here of [people[0]!, people[29]!]) tabs.push(await tab(w, here, w.deployFix));
				await w.page.open(placed(w));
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

		it("stays compact with 1, 3 and 300 others", async () => {
			const w = await placing(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(placed(w));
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
						// A narrow frame (a second session's frame beside it, a desktop 900 px wide: each under 40rem): two and
						// "+298".
						await w.store((store, ctx) =>
							store.makeWorkspace(
								{ kind: SessionWorkspace.name, workspace: w.p3, name: "Second", input: {}, by: BY },
								ctx,
							),
						);
						await browser.wait(`document.querySelector('[data-test-frames="2"]') !== null`);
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
