// Coding's rail search against the real index, with committed Durable targets and ordinary transcript admission.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { type SearchHit, SessionSearch } from "@earendil-works/p4/v1/search";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	ids,
	owner,
	PHONE,
	ROOT_CONVERSATION,
} from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { agentThingOf, asAgents } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { backToTheEnd, wheel } from "../../../test/transcript-page.ts";
import { eventually } from "../../../test/until.ts";

const ANSWER = "test/plugins/transcript-answer";
const INPUT = "[data-coding-search]";
const TOGGLE = "[data-coding-search-toggle]";
const NEW = "[data-coding-new]";
const MENU = "[data-coding-new-more]";
const HIT = "[data-coding-search-hit]";
const HERE = "location.pathname + location.search";
const NEEDLE = "quartzcompass";
const SCROLLER = "document.querySelector('[data-transcript-scroller]')";
const END_DISTANCE = `(${SCROLLER}.scrollHeight - ${SCROLLER}.clientHeight - ${SCROLLER}.scrollTop)`;

type ScrollAnchor = { readonly key: string; readonly offset: number; readonly text: string };
const TOP_ANCHOR = `(() => {
	const viewport = ${SCROLLER};
	if (!viewport) return null;
	const top = viewport.getBoundingClientRect().top;
	const row = [...viewport.querySelectorAll('[data-row-key][data-scroll-anchor]')].find(
		(el) => el.getBoundingClientRect().bottom > top + 1
	);
	return row ? { key: row.dataset.scrollAnchor, offset: row.getBoundingClientRect().top - top, text: row.textContent } : null;
})()`;

function restoredTo(anchor: ScrollAnchor): string {
	return `(() => {
		const row = ${TOP_ANCHOR};
		return row?.key === ${JSON.stringify(anchor.key)} && Math.abs(row.offset - (${anchor.offset})) < 12;
	})()`;
}

async function indexed(w: CodingWorld, query: string, count: number): Promise<SearchHit[]> {
	const server = w.page.server;
	const client = await server.client(await owner(server, context), context);
	try {
		const search = await client.get(SessionSearch, {}, context);
		return await eventually(
			() => search.search({ query, limit: 10 }, context),
			(hits) => hits.length === count,
		);
	} finally {
		await client.close(context);
	}
}

function hitLink(hit: SearchHit): string {
	return `${HIT}[href*="/${hit.session}/-/~c/${hit.conversation}/~entry/${hit.entry}?"]`;
}

async function openSearch(browser: Browser) {
	await browser.click(TOGGLE);
	await browser.wait(`document.activeElement?.matches("${INPUT}")`);
}

async function pick(browser: Browser, hit: SearchHit, expected: string) {
	await browser.click(hitLink(hit));
	await revealed(browser, hit, expected);
}

async function revealed(browser: Browser, hit: SearchHit, expected: string) {
	await browser.wait(
		`(() => {
			const transcript = document.querySelector('[data-coding-session="${hit.session}"] [data-transcript="${hit.conversation}"]');
			const row = transcript?.querySelector('[data-reveal-entry="${hit.entry}"]');
			if (!row || !row.textContent.includes(${JSON.stringify(expected)})) return false;
			const area = row.closest('[data-transcript-scroller]').getBoundingClientRect();
			const r = row.getBoundingClientRect();
			return r.top >= area.top && r.top < area.bottom && r.bottom > area.top;
		})()`,
	);
}

describe("message search in Coding", { skip: BROWSER_SKIP }, () => {
	it("opens the older and newer identical entries across sessions, and a hit in a conversation no longer main in its tab", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser, server } = w.page;
			const branch = await server.host.root(async (ctx) => {
				const prior = await ctx.get(TranscriptAnswer, { session: w.loose });
				for (let i = 1; i <= 36; i++) {
					await prior.answer({ text: `Prior screen line ${i}.`, at: 1_000_000 + i }, ctx);
				}
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: NEEDLE, at: 1_000_000 }, ctx);
				for (let i = 1; i <= 160; i++) {
					await writer.answer({ text: `Ordinary conversation line ${i}.`, at: 1_000_000 + i }, ctx);
				}
				await writer.answer({ text: NEEDLE, at: 2_000_000 }, ctx);
				await writer.answer({ text: "A distinct answer shares the old timestamp.", at: 1_000_000 }, ctx);
				const conversation = await writer.branch({}, ctx);
				await writer.answer({ text: "separatebranch", conversation }, ctx);
				return conversation;
			}, context);
			const [newest, oldest] = await indexed(w, NEEDLE, 2);
			assert.ok(oldest && newest && oldest.entry < newest.entry);
			const [branchHit] = await indexed(w, "separatebranch", 1);
			assert.ok(branchHit);
			const runner = await (await server.host.registry(ServerRuntime, context)).value.runner(context);
			assert.ok(runner);
			await runner.stop(w.deployFix);
			const start = w.at([w.pi, w.loose]);
			await w.page.open(start);
			await browser.wait(`document.body.textContent.includes("Prior screen line 36.") && ${END_DISTANCE} < 4`);
			await wheel(browser, -560);
			await browser.wait(`${END_DISTANCE} > 500`);
			await openSearch(browser);
			await browser.type(INPUT, NEEDLE);
			await browser.wait(`document.querySelectorAll('${HIT}').length === 2`);
			assert.equal(runner.state()[w.deployFix], undefined, "search leaves a cold worker stopped");
			const prior = await browser.evaluate<ScrollAnchor | null>(TOP_ANCHOR);
			assert.ok(prior);
			const startIndex = (await browser.history()).index;
			await pick(browser, oldest, NEEDLE);
			assert.equal((await browser.history()).index, startIndex + 1);
			await backToTheEnd(browser);
			const beforeRepeat = await browser.evaluate(HERE);
			await pick(browser, oldest, NEEDLE);
			assert.equal(await browser.evaluate(HERE), beforeRepeat);
			assert.equal((await browser.history()).index, startIndex + 1, "reopening a hit renews its visit in place");
			await backToTheEnd(browser);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(start)}`);
			await browser.wait(restoredTo(prior));
			await browser.forward();
			await browser.wait(`document.querySelector('[data-coding-session="${w.deployFix}"] [data-transcript-scroller]') &&
				${END_DISTANCE} < 4`);
			// A second result in the same conversation changes the destination without replacing the session frame.
			await pick(browser, newest, NEEDLE);
			await browser.back();
			await browser.wait(
				`location.pathname.endsWith("/~entry/${oldest.entry}") && ${SCROLLER} && ${END_DISTANCE} < 4`,
			);
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: "An answer after restoring the end.", at: 3_000_000 }, ctx);
			}, context);
			await browser.wait(
				`document.querySelector('[data-transcript]').textContent.includes("An answer after restoring the end.") &&
					${END_DISTANCE} < 4`,
			);
			await browser.forward();
			await browser.wait(`location.pathname.endsWith("/~entry/${newest.entry}")`);
			assert.equal(
				await browser.evaluate("document.querySelector('[data-transcript]').dataset.transcript"),
				ROOT_CONVERSATION,
			);
			await pick(browser, oldest, NEEDLE);
			// With the rail collapsed the title bar names the session.
			const collapse = "[data-coding-rail-collapse]";
			await browser.click(collapse);
			await browser.wait('document.querySelector("[data-coding-title-mark]") !== null');
			await asAgents(
				server.host,
				w.deployFix,
				(agent, ctx) => agent.setMain!({ conversation: branch }, ctx),
				context,
			);
			// Main moved: the original conversation's tab must place the old entry in its new scroller.
			await browser.wait(
				`document.querySelector('[data-subagents-pane="${ROOT_CONVERSATION}"] [data-transcript]') !== null`,
			);
			await revealed(browser, oldest, NEEDLE);
			assert.equal(await browser.evaluate(HERE), beforeRepeat);
			await browser.click(collapse);
			await browser.click("[data-coding-search-close]");
			await openSearch(browser);
			await browser.type(INPUT, "separatebranch");
			await pick(browser, branchHit, "separatebranch");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("opens a hit in a session that is the root of Coding", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser, server } = w.page;
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: NEEDLE, at: 1_000_000 }, ctx);
			}, context);
			const [hit] = await indexed(w, NEEDLE, 1);
			assert.ok(hit);
			await w.store(async (store, ctx) => {
				await store.setOpensWith(
					{ workspace: w.p3, opensWith: { kind: "app", app: ids.view("pi.home.app") } },
					ctx,
				);
				await store.setOpensWith({ workspace: w.deployFix, opensWith: { kind: "app", app: CodingApp } }, ctx);
			});
			await w.page.open(w.at([w.pi, w.loose]));
			await openSearch(browser);
			await browser.type(INPUT, NEEDLE);
			await browser.wait(`document.querySelectorAll('${HIT}').length === 1`);
			await pick(browser, hit, NEEDLE);
			const address = await browser.evaluate<string>(HERE);
			assert.ok(address.startsWith(`/w/${w.pi}/${w.p3}/${w.deployFix}/-/`));
			await w.page.open(address);
			await browser.wait(
				`document.querySelector('[data-reveal-entry="${hit.entry}"]')?.textContent.includes("${NEEDLE}")`,
			);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector('[data-coding-start]') !== null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("aligns More sessions with the search titles and reveals the remaining matches", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner");
		try {
			const { browser } = w.page;
			await w.store(async (store, ctx) => {
				for (let i = 1; i <= 13; i++)
					await store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: w.pi, name: `Marigold ${i}`, input: {}, by: BY },
						ctx,
					);
			});
			await w.page.open(w.at([w.pi, w.loose]));
			await browser.wait(`document.querySelector("${NEW}") !== null`);
			const create = await browser.box(NEW);
			const menu = await browser.box(MENU);
			await openSearch(browser);
			assert.deepEqual(await browser.box(NEW), create);
			assert.deepEqual(await browser.box(MENU), menu);
			await browser.type(INPUT, "marigold");
			const more = "[data-coding-more-sessions]";
			const count = 'document.querySelectorAll("[data-coding-session-match]").length';
			await browser.wait(`document.querySelector("${more}") !== null && ${count} === 12`);
			assert.equal(await browser.evaluate(`document.querySelector("${NEW}, ${MENU}") === null`), true);
			assert.ok((await browser.box("[data-coding-session-match]")).y < create.y + create.height);
			assert.ok(
				await browser.evaluate(`(() => {
					const label = (element) => {
						const range = document.createRange();
						range.selectNodeContents(document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode());
						return range.getBoundingClientRect();
					};
					const title = label(document.querySelector("[data-coding-session-match]"));
					const button = document.querySelector("${more}");
					const text = label(button);
					return button.textContent === "More sessions" && Math.abs(text.left - title.left) < 1 &&
						button.querySelector("svg")?.getBoundingClientRect().left >= text.right;
				})()`),
				"the label starts under the titles, with the chevron after it",
			);
			await browser.click(more);
			await browser.wait(`${count} === 13 && document.querySelector("${more}") === null`);
		} finally {
			await w.close();
		}
	});

	it("an old subagent hit from the phone drawer keeps its exact address and reload reveals the same message", async () => {
		const w = await codingWorld({ ...PHONE, width: 375, height: 480 }, "dark", "owner", [ANSWER]);
		try {
			const { browser, server } = w.page;
			const title = "W".repeat(125);
			const keyword = `${"W".repeat(48)}opalreview`;
			await w.store(async (store, ctx) => {
				await store.renameWorkspace({ workspace: w.deployFix, name: title }, ctx);
				for (let i = 1; i <= 10; i++)
					await store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: w.pi, name: `Session ${i}`, input: {}, by: BY },
						ctx,
					);
			});
			const branch = await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				const conversation = await writer.branch({}, ctx);
				await asAgents(
					server.host,
					w.deployFix,
					(agent, actx) => agent.addAgent!({ conversation, name: "Reviewer" }, actx),
					ctx,
				);
				await writer.answer(
					{ text: `${"W".repeat(500)} ${keyword} from the Reviewer`, conversation, at: 1_000_000 },
					ctx,
				);
				for (let i = 1; i <= 105; i++)
					await writer.answer({ text: `Ordinary review line ${i}.`, conversation, at: 1_000_000 + i }, ctx);
				return conversation;
			}, context);
			const [hit] = await indexed(w, keyword, 1);
			assert.ok(hit && hit.conversation === branch);
			assert.equal(hit.place.title, title);
			const start = w.at([w.pi, w.loose]);
			const drawer = "[data-coding-drawer]";
			const drawerClosed = `document.querySelector("${drawer}") === null`;
			const openDrawer = async () => {
				await browser.click("[data-coding-rail-open]");
				await browser.settled(drawer);
			};
			await w.page.open(start);
			const before = (await browser.history()).index;
			await openDrawer();
			const outsideSearch = `${drawer} [data-coding-rail-foot]`;
			const create = await browser.box(NEW);
			const menu = await browser.box(MENU);
			await openSearch(browser);
			assert.deepEqual(await browser.box(NEW), create);
			assert.deepEqual(await browser.box(MENU), menu);
			await browser.click(outsideSearch);
			await browser.wait(
				`document.querySelector("${INPUT}") === null && document.querySelector("${drawer}") !== null`,
			);
			const scroll = `document.querySelector("${drawer} [data-coding-rail-scroll]")`;
			await browser.wait(`${scroll}.scrollHeight - ${scroll}.clientHeight > 16`);
			// Activate a partially visible control, without the browser test helper scrolling it into view first.
			await browser.evaluate(`void (${scroll}.scrollTop = 16), document.querySelector("${TOGGLE}").click()`);
			await browser.wait(`document.activeElement?.matches("${INPUT}")`);
			assert.equal(
				await browser.evaluate(`${scroll}.scrollTop`),
				16,
				"opening blank search keeps the list in place",
			);
			// Type in the field that already has focus, so the helper doesn't scroll it into view with a second click.
			await browser.call("Input.insertText", { text: keyword });
			await browser.wait(`document.querySelector("${HIT}") !== null`);
			assert.equal(await browser.evaluate(`document.querySelector("${NEW}, ${MENU}") === null`), true);
			await browser.escape();
			await browser.wait(
				`document.querySelector("${INPUT}") === null && document.activeElement?.matches("${TOGGLE}")`,
			);
			assert.equal(
				await browser.evaluate(`${scroll}.scrollTop`),
				16,
				"Escape restores the session list's scroll position",
			);
			await browser.wait(`document.querySelector("${NEW}") && document.querySelector("${MENU}")`);
			assert.ok(
				await browser.evaluate(`document.querySelector("${drawer}") !== null`),
				"Escape closes search inside the drawer",
			);
			await openSearch(browser);
			await browser.type(INPUT, keyword);

			const link = hitLink(hit);
			await browser.wait(`document.querySelector(${JSON.stringify(link)}) !== null`);
			await browser.click(outsideSearch);
			assert.equal(await browser.evaluate(`document.querySelector("${INPUT}")?.value`), keyword);
			const geometry = await browser.evaluate<{
				hitRight: number;
				timeRight: number;
				ellipsized: boolean;
				excerptVisible: boolean;
				matchVisible: boolean;
				inlineCount: boolean;
			}>(`(() => {
				const hit = document.querySelector(${JSON.stringify(link)});
				const title = hit.querySelector("[data-coding-search-title]");
				const time = hit.querySelector("[data-coding-search-time]");
				const excerpt = hit.querySelector("[data-coding-search-excerpt]");
				const match = excerpt.querySelector("strong");
				const count = document.querySelector("${drawer} [data-coding-rail] [role='status']");
				const label = count.previousElementSibling;
				const labelBox = label.getBoundingClientRect();
				const countBox = count.getBoundingClientRect();
				const { left, top, height } = excerpt.getBoundingClientRect();
				const matchRects = match ? [...match.getClientRects()] : [];
				return { hitRight: hit.getBoundingClientRect().right, timeRight: time.getBoundingClientRect().right,
					ellipsized: title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis',
					excerptVisible: excerpt.contains(document.elementFromPoint(left + 1, top + height / 2)),
					matchVisible: match?.textContent === ${JSON.stringify(keyword)} && matchRects.length > 1 &&
						matchRects.every(box => box.top >= top && box.bottom <= top + height + 1 &&
							match.contains(document.elementFromPoint(box.left + 1, (box.top + box.bottom) / 2))),
					inlineCount: label.textContent === "Messages" && count.textContent === "1 result" &&
						countBox.left > labelBox.right && countBox.top < labelBox.bottom };
			})()`);
			assert.ok(geometry.timeRight <= geometry.hitRight, "the timestamp fits inside the result");
			assert.ok(geometry.ellipsized, "the long title ellipsizes");
			assert.ok(geometry.excerptVisible, "the rail link leaves room for the excerpt");
			assert.ok(geometry.matchVisible, "the bold keyword stays inside the clipped excerpt");
			assert.ok(geometry.inlineCount, "the result count fits beside Messages in the phone drawer");

			const answer = `${keyword} from the Reviewer`;
			await pick(browser, hit, answer);
			await browser.wait(drawerClosed);
			assert.equal((await browser.history()).index, before + 1);
			const pane = `[data-subagents-pane="${branch}"]`;
			assert.ok(await browser.evaluate(`document.querySelector('${pane}') !== null`), "in the Reviewer's tab");
			assert.ok(await browser.evaluate('document.activeElement?.closest("[data-composer]") === null'));
			const copied = await browser.evaluate<string>(HERE);
			assert.equal(
				copied,
				pathTo([w.pi, w.p3, w.deployFix], `/-/~c/${branch}/~entry/${hit.entry}?app=${CodingApp}`),
			);
			// Picked again with the tab at its end: the tab reveals the message again, in the same history entry (on a phone
			// the tab's list mounts anew, and the chrome's say-so to put it at its end doesn't take the visit's place).
			await backToTheEnd(browser);
			await openDrawer();
			await pick(browser, hit, answer);
			await browser.wait(drawerClosed);
			assert.equal(await browser.evaluate(HERE), copied);
			assert.equal((await browser.history()).index, before + 1, "re-picking uses the existing history entry");

			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(start)} && ${drawerClosed}`);
			await browser.forward();
			await browser.wait(`${HERE} === ${JSON.stringify(copied)} && document.querySelector('${pane}') !== null`);
			await browser.reload();
			await revealed(browser, hit, answer);
			assert.equal(await browser.evaluate(HERE), copied);

			// Leaving and selecting Reviewer normally opens the same tab, not another exact-message visit.
			await browser.click('[data-coding-chip="transcript"] [role="tab"]');
			const subagentTab = '[data-coding-strip-views] [role="tab"]';
			assert.equal(await browser.evaluate(`document.querySelectorAll('${subagentTab}').length`), 1);
			await browser.click(subagentTab);
			await browser.wait(`location.pathname.endsWith("/~side/pi.subagents.pane/${branch}") &&
				document.querySelector('${pane} [data-transcript]') !== null`);
			assert.ok(await browser.evaluate(`document.querySelector('${pane} [data-reveal-entry]') === null`));

			await w.page.open(copied);
			await revealed(browser, hit, answer);
			assert.equal(await browser.evaluate(HERE), copied);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a viewer finds and opens only readable messages, and a revoked stale hit becomes unavailable", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest", [ANSWER]);
		try {
			const { browser, server } = w.page;
			await w.store(async (store, ctx) => {
				await store.renameWorkspace({ workspace: w.deployFix, name: "Tourmaline planning" }, ctx);
				await store.renameWorkspace({ workspace: w.loose, name: "Tourmaline private" }, ctx);
			});
			await server.host.root(async (ctx) => {
				for (const session of [w.deployFix, w.loose]) {
					const writer = await ctx.get(TranscriptAnswer, { session });
					await writer.answer({ text: "tourmaline permissions fixture" }, ctx);
				}
			}, context);
			const hits = await indexed(w, "tourmaline", 2);
			const readable = hits.find((hit) => hit.session === w.deployFix);
			assert.ok(readable);
			const setLastActive = (minutes: number) =>
				w.store((store, ctx) =>
					store.setFacts(
						{
							row: w.deployFix,
							kind: SessionWorkspace.name,
							touchedAt: ids.epochMs(Date.now() - minutes * 60_000),
						},
						ctx,
					),
				);
			await setLastActive(130);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await openSearch(browser);
			await browser.type(INPUT, "tourmaline");
			await browser.wait(
				`document.querySelector('[data-coding-session-match]')?.textContent.includes("Tourmaline planning")`,
			);
			assert.deepEqual(
				await browser.evaluate(
					'[...document.querySelectorAll("[data-coding-session-match]")].map((link) => link.textContent.includes("Tourmaline planning"))',
				),
				[true],
			);
			const sessionTime = 'document.querySelector("[data-coding-session-match-time]")?.textContent';
			await browser.wait(`${sessionTime} === "2h"`);
			await setLastActive(70);
			await browser.wait(`${sessionTime} === "1h"`);
			await pick(browser, readable, "tourmaline permissions fixture");
			assert.equal(await browser.evaluate(`document.querySelectorAll('${HIT}').length`), 1);
			assert.equal(await browser.evaluate('document.querySelector("[data-composer]") === null'), true);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.p3, w.deployFix]))}`);
			const thing = await agentThingOf(server.host, w.deployFix, context);
			await w.store((store, ctx) =>
				store.setRole(
					{
						workspace: w.deployFix,
						thing,
						party: { kind: "person", person: w.page.as.person },
						role: "none",
						source: BY,
						by: BY,
					},
					ctx,
				),
			);
			await browser.wait('document.querySelector("[data-transcript-scroller]") === null');
			const stale = hitLink(readable);
			assert.ok(await browser.evaluate(`!!document.querySelector(${JSON.stringify(stale)})`));
			await browser.click(stale);
			await browser.wait(
				`location.pathname.endsWith("/~entry/${readable.entry}") && document.body.textContent.includes("Not available")`,
			);
			assert.equal(await browser.evaluate('document.querySelector("[data-reveal-entry]") === null'), true);
			assert.equal(await browser.evaluate('document.querySelector("[data-transcript-scroller]") === null'), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("reload restores the visible committed row inside a manually loaded gap", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser, server } = w.page;
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: "gapchartreuse", at: 1_000_000 }, ctx);
				for (let i = 1; i <= 275; i++) await writer.answer({ text: `Review line ${i}.`, at: 1_000_000 + i }, ctx);
			}, context);
			const [hit] = await indexed(w, "gapchartreuse", 1);
			assert.ok(hit);
			await w.page.open(w.at([w.pi, w.loose]));
			await openSearch(browser);
			await browser.type(INPUT, "gapchartreuse");
			await pick(browser, hit, "gapchartreuse");
			const seek = (predicate: string) =>
				browser.evaluate<boolean>(`(async () => {
				const scroller = document.querySelector('[data-transcript-scroller]');
				scroller.scrollTop = 0;
				for (let i = 0; i < 80; i++) {
					await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
					const goal = [...scroller.querySelectorAll('[data-scroll-anchor]')].find(row => ${predicate});
					if (goal) { goal.scrollIntoView({block: 'start'}); return true; }
					scroller.scrollTop += scroller.clientHeight / 2;
				}
				return false;
			})()`);
			assert.ok(await seek("row.querySelector('[data-transcript-gap] button')"));
			await browser.click("[data-transcript-gap] button");
			await browser.wait('!document.body.textContent.includes("Loading earlier")');
			assert.ok(await seek('row.textContent.includes("Review line 85.")'));
			await browser.wait(`${TOP_ANCHOR}?.text.includes("Review line 85.")`);
			const saved = await browser.evaluate<ScrollAnchor>(TOP_ANCHOR);
			await browser.reload();
			await browser.wait(restoredTo(saved));
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a hit below a long input's clamp can be read in the transcript", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser, server } = w.page;
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.input(
					{
						text: `${"A line before the match.\n".repeat(30)}clampedchartreuse`,
						author: { kind: "person", person: w.page.as.person, name: "Reader" },
					},
					ctx,
				);
			}, context);
			const [hit] = await indexed(w, "clampedchartreuse", 1);
			assert.ok(hit);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait('document.querySelector("[data-transcript-user] [data-truncated]:not([data-expanded])")');
			await openSearch(browser);
			await browser.type(INPUT, "clampedchartreuse");
			await browser.click(hitLink(hit));
			const expanded = `[data-reveal-entry="${hit.entry}"] [data-truncated][data-expanded]`;
			await browser.wait(`document.querySelector(${JSON.stringify(expanded)})`);
			const phraseInView = `(() => {
				const text = document.querySelector(${JSON.stringify(expanded)});
				const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					const match = 'clampedchartreuse';
					const start = node.textContent.indexOf(match);
					if (start < 0) continue;
					const range = document.createRange();
					range.setStart(node, start);
					range.setEnd(node, start + match.length);
					const clip = text.getBoundingClientRect();
					const scroller = text.closest('[data-transcript-scroller]');
					const view = scroller.getBoundingClientRect();
					const phrase = range.getBoundingClientRect();
					if (phrase.bottom > clip.bottom + 1) return false;
					if (phrase.bottom > view.bottom) {
						scroller.scrollTop += phrase.bottom - view.bottom + 8;
						return false;
					}
					return phrase.height > 0 && phrase.top >= view.top;
				}
				return false;
			})()`;
			await browser.wait(phraseInView);
			await browser.click(`[data-reveal-entry="${hit.entry}"] button[aria-expanded="true"]`);
			await browser.wait(`!document.querySelector(${JSON.stringify(expanded)})`);
			await browser.click(hitLink(hit));
			await browser.wait(`document.querySelector(${JSON.stringify(expanded)})`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
