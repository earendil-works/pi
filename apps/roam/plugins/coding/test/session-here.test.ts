// Share above the composer on a phone and a desktop. The owner's invitation, the session's own access count and
// live presence all open the same sheet. A guest has a tab of their own (a host holding SessionPresence), so closing
// it or losing access changes the button while the sheet stays open. Also exercise a Viewer without a composer,
// large lists, long names beside the subagents' summary and the live dot with and without reduced motion.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	memoryLinkPair,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport, within } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { addView, pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport }[] = [
	{ name: "400", viewport: PHONE },
	{ name: "1300", viewport: DESKTOP },
];

/** The world at `viewport`, its page the owner's (`role`: a Viewer of Deploy fix's, Kim, for `guest`). */
async function world(viewport: Viewport, role: "owner" | "guest" = "owner"): Promise<CodingWorld> {
	const w = await codingWorld(viewport, "light", role);
	// A session with a continuously pulsing dot never passes browser.settled. Exercise motion explicitly below.
	await motion(w, "reduce");
	return w;
}

function motion(w: CodingWorld, value: "reduce" | "no-preference") {
	return w.page.browser.call("Emulation.setEmulatedMedia", {
		features: [
			{ name: "prefers-color-scheme", value: "light" },
			{ name: "prefers-reduced-motion", value },
		],
	});
}

/** Check the drawn shoulder, not the SVG box: the path's bounds exclude half a stroke on the right. */
async function checkShare(w: CodingWorld, viewport: Viewport, state: "alone" | "shared" | "here") {
	const { browser } = w.page;
	await browser.wait(`document.querySelector('[data-figure="cost"] [data-figure-value]') !== null`);
	const look = await browser.evaluate<{
		offset: number;
		above: boolean;
		colored: boolean;
		size: string;
		width: number;
		height: number;
		lineHeight: number;
		glyphHeight: number;
		background: string;
		canvas: string;
		border: string;
		shadow: string;
	}>(`(() => {
		const chip = document.querySelector("[data-coding-here]");
		const glyph = chip.querySelector('[data-coding-here-glyph="share"] svg');
		const shoulder = glyph.querySelector("path");
		const stroke = parseFloat(getComputedStyle(shoulder).strokeWidth) * shoulder.getScreenCTM().a;
		const right = shoulder.getBoundingClientRect().right + stroke / 2;
		const cost = document.querySelector('[data-figure="cost"] [data-figure-value]');
		const blue = document.createElement("span");
		blue.style.color = "var(--semantic-color-icon-information)";
		document.body.append(blue);
		const information = getComputedStyle(blue).color;
		blue.remove();
		const page = document.createElement("span");
		page.style.backgroundColor = "var(--semantic-color-background-canvas)";
		document.body.append(page);
		const canvas = getComputedStyle(page).backgroundColor;
		page.remove();
		const style = getComputedStyle(chip);
		return {
			offset: right - cost.getBoundingClientRect().right,
			above: chip.getBoundingClientRect().bottom <= document.querySelector("[data-composer]").getBoundingClientRect().top,
			colored: getComputedStyle(glyph).color === (${state === "alone"} ? getComputedStyle(cost).color : information),
			size: style.fontSize,
			width: chip.getBoundingClientRect().width,
			height: chip.getBoundingClientRect().height,
			lineHeight: chip.parentElement.getBoundingClientRect().height,
			glyphHeight: glyph.getBoundingClientRect().height,
			background: style.backgroundColor,
			canvas,
			border: style.borderWidth,
			shadow: style.boxShadow,
		};
	})()`);
	assert.ok(Math.abs(look.offset) < 0.5, `${state}: shoulder ${look.offset}px from cost`);
	assert.ok(look.above, `${state}: above the composer`);
	assert.ok(look.colored, `${state}: glyph color`);
	assert.equal(look.size, "14px");
	if (state === "alone" && viewport.phone) {
		assert.ok(Math.abs(look.width - 21.2) < 0.1, "invitation hugs its glyph");
		assert.ok(Math.abs(look.height - 22.4) < 0.1, "invitation has the same padding on all sides");
	} else {
		if (state === "alone") assert.equal(look.width, 24);
		assert.equal(look.height, 24, `${state}: compact fill`);
	}
	assert.equal(look.lineHeight, look.height, `${state}: no extra space around the button`);
	if (viewport.phone) await checkPhoneTargets(w);
	assert.ok(Math.abs(look.glyphHeight - 17.2) < 0.1, `${state}: same glyph size`);
	// At rest filled with the canvas: it stands over the dock's rows, its words never on theirs.
	assert.equal(look.background, look.canvas, `${state}: the canvas's fill at rest`);
	assert.equal(look.border, "0px");
	// Elanor draws the chip's edge as an inset shadow, not a CSS border.
	assert.match(look.shadow, /^(none|rgba\(0, 0, 0, 0\) [^,]+)$/, "no painted chip edge");
}

/** Hit-test either side of each edge, away from the rounded corners and without touch correction. */
async function checkPhoneTargets(w: CodingWorld) {
	const hits = await w.page.browser.evaluate(`(() => {
		const buttons = document.querySelectorAll("[data-coding-here], [data-subagents-summary]");
		return matchMedia("(pointer: coarse)").matches && [...buttons].every(button => {
			const { left, right, top, bottom } = button.getBoundingClientRect();
			const x = (left + right) / 2;
			const y = (top + bottom) / 2;
			const hit = (x, y) => button.contains(document.elementFromPoint(x, y));
			return hit(left + 1, y) && hit(right - 1, y) && hit(x, top + 1) && hit(x, bottom - 1) &&
				!hit(left - 2, y) && !hit(right + 2, y) && !hit(x, top - 2) && !hit(x, bottom + 2);
		});
	})()`);
	assert.equal(hits, true, "Share and the subagent summary take taps only inside their edges");
}

/** With reduced motion the dot stays lit. Otherwise sample the pulse through the next cycle without waiting. */
async function checkPulse(w: CodingWorld) {
	const { browser } = w.page;
	const dot = 'document.querySelector("[data-coding-here-live]")';
	assert.equal(await browser.evaluate(`getComputedStyle(${dot}).animationName`), "none");
	assert.equal(await browser.evaluate(`getComputedStyle(${dot}).opacity`), "1");
	await motion(w, "no-preference");
	const pulse = await browser.evaluate(`(() => {
		const dot = ${dot};
		const style = getComputedStyle(dot);
		const glyph = document.querySelector('[data-coding-here-glyph="share"]');
		const animation = dot.getAnimations()[0];
		const { iterations, duration } = animation.effect.getTiming();
		const box = dot.getBoundingClientRect();
		const names = dot.nextElementSibling.getBoundingClientRect();
		const samples = [0, 0.5, 1, 1.5].map(cycle => {
			animation.currentTime = cycle * duration;
			return { opacity: style.opacity, rect: dot.getBoundingClientRect() };
		});
		return {
			continuous: iterations === Infinity, duration, size: box.width,
			opacity: samples.map(sample => sample.opacity),
			stable: samples.every(({ rect }) => rect.x === box.x && rect.y === box.y &&
				rect.width === box.width && rect.height === box.height),
			capCentered: Math.abs(box.top + box.height / 2 - (names.top + names.height / 2 - 1)) < 0.1,
			blue: style.backgroundColor === getComputedStyle(glyph).color,
			glyph: getComputedStyle(glyph).animationName,
		};
	})()`);
	await motion(w, "reduce");
	assert.deepEqual(pulse, {
		continuous: true,
		duration: 2400,
		opacity: ["1", "0.1", "1", "0.1"],
		size: 6.5,
		stable: true,
		capCentered: true,
		blue: true,
		glyph: "none",
	});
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
): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	const person = await w.store(async (store, ctx) => {
		const made = await store.createPerson({ name, madeBy: BY }, ctx);
		await store.setRole({ workspace: at, party: { kind: "person", person: made }, role, source: BY, by: BY }, ctx);
		return made;
	});
	return { kind: "person", person, name };
}

/** A tab of `principal`'s on session `session`: a host linked to the page's server holding its presence, live. */
async function tab(w: CodingWorld, principal: PiRoamPrincipal, session: SessionId) {
	const [toServer, fromClient] = memoryLinkPair();
	const page = createHost<PiRoamPrincipal>({ onError: () => {} });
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

/** The names and any separate "+ N others" suffix, if shown. */
const herePart = (w: CodingWorld) =>
	w.page.browser.evaluate<string | null>(
		`(() => { const part = document.querySelector('[data-coding-here-part="here"]'); return part === null ? null :
			[...part.children].map((e) => e.textContent).filter((text) => text !== "").join(" "); })()`,
	);

/** Whether the chip shows its share stand-in. */
const standIn = (w: CodingWorld) =>
	w.page.browser.evaluate<boolean>(`document.querySelector("[data-coding-here-share]") !== null`);

/** Presence and access arrive separately. Wait for both counts before reading the combined label. */
const counts = (here: number, granted: number) =>
	`document.querySelector('[data-coding-here="${here}"][data-coding-here-granted="${granted}"]') !== null`;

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
			const tabs: ReturnType<typeof createHost<PiRoamPrincipal>>[] = [];
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Alone, nobody given a role: the share stand-in.
				await browser.wait(`document.querySelector("[data-coding-here-share]") !== null`);
				assert.equal(await label(w), "Invite people to this session");
				await browser.wait(COMPOSER);
				await browser.settled("[data-coding-session]");
				await checkShare(w, viewport, "alone");
				await browser.screenshot(join(SHOTS, `here-alone-${name}.png`));
				const leo = await guest(w, "Leo");
				const kim = await guest(w, "Kim");
				await browser.wait(
					`document.querySelector('[data-coding-here-part="access"]')?.textContent === "2 with access"`,
				);
				await checkShare(w, viewport, "shared");
				const leos = await tab(w, leo, w.deployFix);
				tabs.push(leos, await tab(w, kim, w.deployFix));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "2"`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-here]").getAttribute("aria-label")`),
					"Kim and Leo are here · Shared with 2 people or groups",
				);
				assert.equal(await herePart(w), "Kim and Leo");
				assert.equal(await standIn(w), false, "the stand-in gives way to the people");
				await browser.wait(COMPOSER);
				await browser.settled("[data-coding-session]");
				await checkShare(w, viewport, "here");
				assert.equal(
					await browser.evaluate(`document.querySelector('[data-coding-here-part="access"]') === null`),
					true,
				);
				await browser.screenshot(join(SHOTS, `here-dock-${name}.png`));
				await checkPulse(w);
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
				await browser.wait(counts(0, 2));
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
			let leos: ReturnType<typeof createHost<PiRoamPrincipal>> | undefined;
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
				const box = await browser.box("[data-coding-here]");
				// Hovered, its tooltip says what it does.
				const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
				// Shown once it faded in: its words there, at full opacity, no animation left.
				await browser.wait(`[...document.querySelectorAll("[data-side]")].some((e) =>
					e.textContent === "Invite people to this session" && getComputedStyle(e).opacity === "1" &&
					e.getAnimations({ subtree: true }).length === 0)`);
				if (!viewport.phone) {
					const hover = await browser.evaluate(
						`getComputedStyle(document.querySelector("[data-coding-here]")).backgroundColor`,
					);
					assert.notEqual(hover, "rgba(0, 0, 0, 0)", "hover reveals the button");
				}
				await browser.screenshot(join(SHOTS, `here-alone-tooltip-${name}.png`));
				if (viewport.phone) {
					const point = { x: box.x + 1, y: at.y };
					await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
					await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				} else {
					await browser.click("[data-coding-here]");
				}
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
			const tabs: ReturnType<typeof createHost<PiRoamPrincipal>>[] = [];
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
			let leos: ReturnType<typeof createHost<PiRoamPrincipal>> | undefined;
			try {
				const { browser } = w.page;
				await w.page.open(deployFix(w));
				await browser.wait(DOCK);
				// Alone: no stand-in for a reader who may not share.
				await browser.wait(`document.querySelector("[data-transcript-loading]") === null`);
				await browser.settled("[data-coding-session]");
				assert.equal(await shown(w), null, "alone without Share: nothing");
				leos = await tab(w, await guest(w, "Leo"), w.deployFix);
				await browser.wait(counts(1, 1));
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
						shown: "Guest 001 + 2 others",
						named: "Guest 001, Guest 002, and 1 more are here · Shared with 3 people or groups",
					},
					{
						others: 300,
						joining: 297,
						shown: "Guest 001 + 299 others",
						named: "Guest 001, Guest 002, and 298 more are here · Shared with 300 people or groups",
					},
				];
				const crowds: { leave: () => Promise<void> }[] = [];
				let joined = 0;
				try {
					for (const step of steps) {
						crowds.push(await crowd(w, step.joining, joined));
						joined += step.joining;
						await browser.wait(counts(step.others, step.others));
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

/** Drag an actual split to 200px, where the bar and a private session's presence cannot fit side by side. */
async function narrowSplit(w: CodingWorld) {
	const { browser } = w.page;
	await addView(w.page, "pi.files.pane");
	const divider = "[data-coding-area] [data-pane-divider]";
	const pane = '[data-pane-body][data-pane="transcript"]';
	await browser.settled(divider);
	// Focus Chat before opening its popup: leaving Files traverses history, which closes popups.
	await browser.click(pane);
	await browser.wait('!location.pathname.includes("~side")');
	const grip = await browser.box(divider);
	const before = await browser.box(pane);
	await browser.drag(divider, grip.x + grip.width / 2 + 200 - before.width, grip.y + grip.height / 2);
	await browser.wait(`Math.abs(document.querySelector('${pane}').getBoundingClientRect().width - 200) < 2`);
}

/** Narrow panes stack the controls. A phone keeps them beside one another on a single line. */
async function checkDock(w: CodingWorld, viewport: Viewport) {
	const { browser } = w.page;
	const layout = await browser.evaluate(`(() => {
		const chip = document.querySelector("[data-coding-here]");
		const button = chip.getBoundingClientRect();
		const dock = chip.closest("[data-main-foot]").getBoundingClientRect();
		const summary = document.querySelector("[data-subagents-summary]").getBoundingClientRect();
		const lock = chip.querySelector('[data-coding-here-glyph="lock"]').getBoundingClientRect();
		const dot = chip.querySelector("[data-coding-here-live]");
		const names = dot.nextElementSibling;
		const suffix = names.nextElementSibling;
		const nameBox = names.getBoundingClientRect();
		const box = suffix.getBoundingClientRect();
		const glyph = chip.querySelector('[data-coding-here-glyph="share"]').getBoundingClientRect();
		const parts = [lock, dot.getBoundingClientRect(), nameBox, box, glyph];
		return {
			beside: summary.right <= button.left && summary.top < button.bottom && summary.bottom > button.top,
			stacked: summary.bottom <= button.top,
			inside: summary.left >= dock.left && summary.right <= dock.right &&
				button.left >= dock.left && glyph.right <= dock.right && glyph.right <= button.right,
			ordered: parts.every((part, i) => part.width > 0 && (i === 0 || parts[i - 1].right <= part.left)),
			ellipsis: names.scrollWidth > names.clientWidth && getComputedStyle(names).textOverflow === "ellipsis",
			whole: suffix.scrollWidth <= suffix.clientWidth && box.height === nameBox.height && box.top === nameBox.top,
		};
	})()`);
	assert.deepEqual(layout, {
		beside: viewport.phone,
		stacked: !viewport.phone,
		inside: true,
		ordered: true,
		ellipsis: true,
		whole: true,
	});
	if (viewport.phone) await checkShare(w, viewport, "here");
}

for (const { viewport } of LOOKS) {
	const where = viewport.phone ? "a phone" : "a 200px split";
	it(
		`keeps the German suffix, lock and subagent summary usable with a long name in ${where}`,
		{ skip: BROWSER_SKIP },
		async () => {
			const w = await codingWorld(viewport, "light", "owner", ["test/plugins/transcript-answer"]);
			const tabs: ReturnType<typeof createHost<PiRoamPrincipal>>[] = [];
			try {
				const { browser, server } = w.page;
				await browser.call("Page.addScriptToEvaluateOnNewDocument", {
					source: 'Object.defineProperty(Navigator.prototype, "languages", { get: () => ["de"] })',
				});
				await motion(w, "reduce");
				await w.store((store, ctx) => store.setPrivate({ workspace: w.deployFix, private: true }, ctx));
				const first = "A".repeat(80);
				const people = await Promise.all([first, "Kim", "Leo"].map((name) => guest(w, name)));
				await w.page.open(deployFix(w));
				await browser.wait(
					`document.querySelector('[data-coding-here-part="access"]')?.textContent === "3 mit Zugriff"`,
				);
				await server.host.root(async (ctx) => {
					const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					const conversation = await writer.branch({}, ctx);
					await asAgents(
						server.host,
						w.deployFix,
						(agent, actx) => agent.addAgent!({ conversation, name: "Reviewer" }, actx),
						ctx,
					);
					await writer.answer({ conversation, text: "Done." }, ctx);
				}, context);
				for (const person of people) tabs.push(await tab(w, person, w.deployFix));
				await browser.wait(`document.querySelector("[data-coding-here]")?.dataset.codingHere === "3"`);
				await browser.wait(
					`document.querySelector("[data-subagents-summary]")?.dataset.subagentsSummaryState === "resting"`,
				);
				assert.equal(await herePart(w), `${first} + 2 weitere`);
				assert.ok((await label(w)).includes(first), "the full name is accessible");
				if (!viewport.phone) await narrowSplit(w);
				await browser.settled("[data-coding-here]");
				await checkDock(w, viewport);
				if (viewport.phone) {
					const narrow = { ...PHONE, width: 320 };
					await browser.size(narrow);
					await browser.settled("[data-coding-here]");
					await checkDock(w, narrow);
				}
				await browser.click("[data-subagents-summary]");
				await browser.settled("[data-subagents-list]");
				const popup = await browser.box("[data-subagents-list]");
				const summary = await browser.box("[data-subagents-summary]");
				const bar = await browser.box("[data-subagents-bar]");
				if (!viewport.phone) assert.ok(bar.width >= 170, "the stacked bar keeps the split's width");
				assert.ok(popup.width >= 170 && popup.width >= bar.width - 1, "a short bar never squeezes the list");
				assert.ok(popup.y + popup.height <= summary.y, "the list stays above both controls");
				await browser.settled('[data-subagents-row="Reviewer"] button');
				await browser.escape();
				await browser.wait(`document.querySelector("[data-subagents-list]") === null`);
				await browser.click("[data-coding-here]");
				await browser.settled("[data-things-share]");
				assert.deepEqual(browser.errors, []);
			} finally {
				await Promise.all(tabs.map((each) => each.close(context)));
				await w.close();
			}
		},
	);
}
