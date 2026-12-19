// Coding's command menu search against the real index, with committed Durable targets and ordinary transcript admission.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { DocumentKind } from "@earendil-works/p4/v1/markdown-documents";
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
	SHOTS,
} from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { agentThingOf, asAgents } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { backToTheEnd, wheel } from "../../../test/transcript-page.ts";
import { eventually } from "../../../test/until.ts";

const ANSWER = "test/plugins/transcript-answer";
const INPUT = "[data-command-menu] input";
const TOGGLE = "[data-command-menu-button]";
const NEW = "[data-coding-new]";
const MENU = "[data-coding-new-more]";
const HIT = "[data-coding-search-hit]";
const HERE = "location.pathname + location.search";
const NEEDLE = "rollout";
const LONG_TITLE =
	"Marigold release planning and follow-up on the remaining issues from last week’s design review of the notifications and integrations pages";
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

async function searchMessages(browser: Browser, query: string) {
	await openSearch(browser);
	await browser.type(INPUT, query);
	await chooseMessages(browser, query);
}

async function chooseMessages(browser: Browser, query: string) {
	const row = `[data-command-row="Search messages for “${query}”"]`;
	await browser.wait(`document.querySelector(${JSON.stringify(row)}) !== null`);
	await browser.settled(row);
	await browser.click(row);
	await browser.wait(`document.querySelector("[data-command-chip]")?.textContent === "Search messages"
		&& document.querySelector("${INPUT}")?.value === ${JSON.stringify(query)}`);
}

async function pick(browser: Browser, hit: SearchHit, expected: string) {
	await browser.wait(`document.querySelector(${JSON.stringify(hitLink(hit))}) !== null`);
	await browser.click(hitLink(hit));
	await browser.wait(`document.querySelector("${INPUT}") === null`);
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
			const now = new Date();
			const year = now.getFullYear();
			const first = new Date(year - 1, 11, 16, 9, 15).getTime();
			// A different month within the same local year, even when the test runs in January.
			const january = now.getMonth() === 0;
			const other = new Date(year, january ? 1 : 0, 8, 13, 25).getTime();
			const second = new Date(year, now.getMonth(), now.getDate(), 10, 42).getTime();
			const message = `The deployment checklist still needs an owner for the ${NEEDLE}. Please confirm the staging build passed before scheduling the release.`;
			const branch = await server.host.root(async (ctx) => {
				const prior = await ctx.get(TranscriptAnswer, { session: w.loose });
				await prior.answer(
					{ text: `Can we pause the ${NEEDLE} until we’ve reviewed the crash reports?`, at: other },
					ctx,
				);
				for (let i = 1; i <= 36; i++) {
					await prior.answer({ text: `Prior screen line ${i}.`, at: other + i }, ctx);
				}
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: message, at: first }, ctx);
				for (let i = 1; i <= 160; i++) {
					await writer.answer({ text: `Ordinary conversation line ${i}.`, at: first + i }, ctx);
				}
				await writer.answer({ text: message, at: second }, ctx);
				await writer.answer({ text: "A distinct answer shares the old timestamp.", at: first }, ctx);
				const conversation = await writer.branch({}, ctx);
				await writer.answer({ text: "separatebranch", conversation }, ctx);
				return conversation;
			}, context);
			const hits = await indexed(w, NEEDLE, 3);
			const [newest, oldest] = hits.filter((hit) => hit.session === w.deployFix);
			const otherSession = hits.find((hit) => hit.session === w.loose);
			assert.ok(otherSession && oldest && newest && oldest.entry < newest.entry);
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
			const startIndex = (await browser.history()).index;
			await searchMessages(browser, NEEDLE);
			await browser.wait(`document.querySelectorAll('${HIT}').length === 3`);
			assert.equal(await browser.text(`${hitLink(newest)} [data-coding-search-excerpt]`), message);
			assert.equal(await browser.text(`${hitLink(newest)} [data-coding-search-title]`), "Deploy fix · p3");
			assert.equal(await browser.text(`${hitLink(otherSession)} [data-coding-search-title]`), "Loose ends");
			for (const [hit, at, label] of [
				[newest, second, "10:42"],
				[otherSession, other, january ? "Feb 8" : "Jan 8"],
				[oldest, first, `Dec 16, ${year - 1}`],
			] as const) {
				const time = `${hitLink(hit)} time`;
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(time)})?.dateTime`),
					new Date(at).toISOString(),
				);
				assert.equal((await browser.text(time)).replaceAll("\u00a0", " "), label);
			}
			assert.ok(
				await browser.evaluate(`(() => {
				const hit = document.querySelector(${JSON.stringify(hitLink(newest))});
				const excerpt = hit.querySelector("[data-coding-search-excerpt]");
				const match = excerpt.querySelector("strong");
				const heading = hit.querySelector("[data-coding-search-title]");
				return heading.getBoundingClientRect().bottom <= excerpt.getBoundingClientRect().top &&
					getComputedStyle(heading).color === getComputedStyle(hit).color &&
					getComputedStyle(match).color === getComputedStyle(hit).color &&
					getComputedStyle(match).color !== getComputedStyle(excerpt).color &&
					getComputedStyle(excerpt).color === getComputedStyle(hit.querySelector("[data-coding-search-path]")).color &&
					excerpt.scrollHeight <= excerpt.clientHeight + 1;
			})()`),
				"the whole short snippet fits, with a primary match in secondary text",
			);
			assert.equal(runner.state()[w.deployFix], undefined, "search leaves a cold worker stopped");
			const prior = await browser.evaluate<ScrollAnchor | null>(TOP_ANCHOR);
			assert.ok(prior);
			await browser.settled("[data-command-menu]");
			await browser.screenshot(`${SHOTS}search-messages-desktop.png`);
			await pick(browser, oldest, NEEDLE);
			assert.equal((await browser.history()).index, startIndex + 1);
			await backToTheEnd(browser);
			const beforeRepeat = await browser.evaluate(HERE);
			await searchMessages(browser, NEEDLE);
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
			await searchMessages(browser, NEEDLE);
			await pick(browser, newest, NEEDLE);
			await browser.back();
			await browser.wait(
				`location.pathname.endsWith("/~entry/${oldest.entry}") && ${SCROLLER} && ${END_DISTANCE} < 4`,
			);
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer({ text: "An answer after restoring the end.", at: second + 60_000 }, ctx);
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
			await searchMessages(browser, NEEDLE);
			// At phone width the long date leaves too little room to show the match after the full opening.
			const excerpt = `document.querySelector(${JSON.stringify(`${hitLink(oldest)} [data-coding-search-excerpt]`)})`;
			await browser.wait(`${excerpt}?.textContent === ${JSON.stringify(message)}`);
			await browser.size({ ...PHONE, width: 375 });
			await browser.wait(`${excerpt}?.textContent.startsWith("…")`);
			await browser.settled("[data-command-menu]");
			await browser.screenshot(`${SHOTS}search-messages-narrow.png`);
			await browser.size(DESKTOP);
			await browser.wait(`${excerpt}?.textContent === ${JSON.stringify(message)}`);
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
			await searchMessages(browser, "separatebranch");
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
			await w.store(async (store, ctx) => {
				await store.renameWorkspace({ workspace: w.deployFix, name: LONG_TITLE }, ctx);
			});
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				await writer.answer(
					{
						text: `Let’s schedule the ${NEEDLE} after we’ve reviewed the new notification settings.`,
						at: Date.now(),
					},
					ctx,
				);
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
			await searchMessages(browser, NEEDLE);
			await browser.wait(`document.querySelectorAll('${HIT}').length === 1`);
			await browser.settled("[data-command-menu]");
			assert.ok(
				await browser.evaluate(`(() => {
					const heading = document.querySelector("${HIT} [data-coding-search-title]");
					const time = document.querySelector("${HIT} time");
					return heading.title === ${JSON.stringify(`${LONG_TITLE} · p3`)} &&
						heading.scrollWidth > heading.clientWidth &&
						heading.getBoundingClientRect().right < time.getBoundingClientRect().left;
				})()`),
				"a long session name keeps its full title and project on hover and leaves room for the timestamp",
			);
			await browser.screenshot(`${SHOTS}search-messages-long-title.png`);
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

	it("Enter opens a better session match even when commands are available first", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner");
		try {
			const { browser } = w.page;
			await w.store(async (store, ctx) => {
				await store.renameWorkspace({ workspace: w.deployFix, name: "Session" }, ctx);
				await store.renameWorkspace({ workspace: w.p3, name: "Atlas" }, ctx);
				await store.make(
					{ kind: DocumentKind.name, workspace: w.loose, name: "Session notes", input: {}, by: BY },
					ctx,
				);
			});
			await w.page.open(w.at([w.pi, w.loose]));
			await browser.wait(`document.querySelector('[data-coding-session="${w.loose}"] [data-composer]') !== null`);
			await openSearch(browser);
			await browser.type(INPUT, "session");
			await browser.wait(`document.querySelector('[data-command-row="Session"]') !== null`);
			await browser.wait(
				`document.querySelector('[data-command-row="Session notes"] [data-command-hint]') !== null`,
			);
			await browser.settled("[data-command-menu]");
			assert.equal(await browser.text('[data-command-row="Session"] [data-command-hint]'), "Atlas");
			assert.ok(
				await browser.evaluate(`(() => {
					const color = (name, part) => getComputedStyle(document.querySelector(
						'[data-command-row="' + name + '"] [data-command-' + part + ']'
					)).color;
					return color("Session", "hint") === color("Session notes", "hint") &&
						color("Session", "hint") !== color("Session", "label");
				})()`),
				"the workspace name has the same secondary text color as the document type",
			);
			const titles = await browser.evaluate<string[]>(
				`Array.from(document.querySelectorAll("[data-command-row]"), row => row.dataset.commandRow)`,
			);
			assert.equal(titles[0], "Session");
			assert.deepEqual(
				titles.filter((title) => ["New session", "Switch session…", "Archive session"].includes(title)),
				["New session", "Switch session…", "Archive session"],
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-command-row][data-highlighted]")?.dataset.commandRow`,
				),
				"Session",
			);
			await browser.screenshot(`${SHOTS}search-session-commands.png`);
			await browser.enter();
			await browser.wait(`document.querySelector('[data-coding-session="${w.deployFix}"]') !== null`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("ranks session titles from outside the current session and keeps the message action last", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner");
		try {
			const { browser } = w.page;
			await w.store(async (store, ctx) => {
				for (let i = 1; i <= 13; i++)
					await store.makeWorkspace(
						{
							kind: SessionWorkspace.name,
							workspace: i % 2 === 0 ? w.pi : w.p3,
							name: i === 13 ? LONG_TITLE : `Marigold ${i}`,
							input: {},
							by: BY,
						},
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
			const titles = "document.querySelectorAll('[data-command-row^=\"Marigold \"]')";
			await browser.wait(`${titles}.length === 13`);
			assert.ok(await browser.evaluate(`[...${titles}].every((row) => row.querySelector("time") === null)`));
			const nested = '[data-command-row="Marigold 11"]';
			assert.equal(await browser.text(`${nested} [data-command-hint]`), "p3");
			const title = await browser.box(`${nested} [data-command-label]`);
			const hint = await browser.box(`${nested} [data-command-hint]`);
			assert.ok(hint.x > title.x + title.width && Math.abs(hint.y - title.y) < 1, "the workspace name is inline");
			assert.equal(
				await browser.evaluate(`document.querySelector('[data-command-row="Marigold 12"] [data-command-hint]')`),
				null,
			);
			assert.equal(
				await browser.evaluate("document.querySelector('[data-command-row^=\"Search messages\"] time')"),
				null,
			);
			assert.equal(
				await browser.evaluate('document.querySelector("[data-command-group], [data-command-more]")'),
				null,
			);
			assert.equal(
				await browser.evaluate(
					'Array.from(document.querySelectorAll("[data-command-row]")).at(-1).dataset.commandRow',
				),
				"Search messages for “marigold”",
			);
			await browser.wait(
				`document.querySelector('[data-command-row][data-highlighted]')?.dataset.commandRow.startsWith("Marigold ")`,
			);
			await browser.settled("[data-command-menu]");
			await browser.screenshot(`${SHOTS}search-sessions-desktop.png`);
			assert.ok(
				await browser.evaluate(`(() => {
				const row = document.querySelector('[data-command-row^="Marigold release"]');
				const icon = row.querySelector("svg").getBoundingClientRect();
				const label = row.querySelector("[data-command-label]");
				const box = label.getBoundingClientRect();
				const line = parseFloat(getComputedStyle(label).lineHeight);
				return box.height <= line && label.scrollWidth > label.clientWidth &&
					getComputedStyle(label).textOverflow === "ellipsis" &&
					box.right <= row.getBoundingClientRect().right && label.closest("[title]")?.title === row.dataset.commandRow + " · p3" &&
					Math.abs(icon.top + icon.height / 2 - box.top - line / 2) < 1;
			})()`),
				"a long session title truncates on one line beside its icon",
			);
			await browser.enter();
			await browser.wait(`document.querySelector("${INPUT}") === null`);
			await browser.wait(
				`document.querySelector('[data-coding-session]:not([data-coding-session="${w.loose}"])') !== null`,
			);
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
			await searchMessages(browser, keyword);
			await browser.wait(drawerClosed);
			const link = hitLink(hit);
			await browser.wait(`document.querySelector(${JSON.stringify(link)}) !== null`);
			await browser.settled("[data-command-menu]");
			await browser.screenshot(`${SHOTS}search-messages-phone.png`);
			assert.equal(await browser.text(`${link} [data-coding-search-excerpt] strong`), keyword);
			assert.ok(
				await browser.evaluate(`(() => {
				const hit = document.querySelector(${JSON.stringify(link)});
				const field = document.querySelector("${INPUT}");
				const icon = hit.querySelector("svg").getBoundingClientRect();
				const excerpt = hit.querySelector("[data-coding-search-excerpt]");
				const match = excerpt.querySelector("strong").getClientRects()[0];
				const heading = hit.querySelector("[data-coding-search-title]");
				const box = heading.getBoundingClientRect();
				const time = hit.querySelector("time").getBoundingClientRect();
				const text = excerpt.getBoundingClientRect();
				return heading.title === ${JSON.stringify(`${title} · p3`)} && heading.scrollWidth > heading.clientWidth &&
					getComputedStyle(heading).textOverflow === "ellipsis" && box.height <= parseFloat(getComputedStyle(heading).lineHeight) &&
					box.bottom <= text.top && time.width > 0 && time.left > box.right && Math.abs(time.top - box.top) < 1 && time.height <= box.height &&
					Math.abs(time.right - hit.getBoundingClientRect().right + parseFloat(getComputedStyle(hit).paddingRight)) < 1 &&
					hit.getBoundingClientRect().right <= innerWidth && field.getBoundingClientRect().width > 40 &&
					icon.width >= 16 && icon.right < box.left &&
					Math.abs(icon.top + icon.height / 2 - box.top - box.height / 2) < 1 &&
					text.height <= 2 * parseFloat(getComputedStyle(excerpt).lineHeight) && excerpt.scrollHeight > excerpt.clientHeight &&
					match && match.top >= text.top && match.bottom <= text.bottom;
			})()`),
				"a long name truncates on one line beside the icon and timestamp, with the first match visible below",
			);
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
			await searchMessages(browser, keyword);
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
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await openSearch(browser);
			await browser.type(INPUT, "tourmaline");
			await browser.wait(`document.querySelector('[data-command-row="Tourmaline planning"]') !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector('[data-command-row="Tourmaline private"]') === null`),
				true,
			);
			await chooseMessages(browser, "tourmaline");
			await browser.wait(`document.querySelectorAll('${HIT}').length === 1`);
			await pick(browser, readable, "tourmaline permissions fixture");
			assert.equal(await browser.evaluate('document.querySelector("[data-composer]") === null'), true);
			await browser.back();
			await browser.wait(`${HERE} === ${JSON.stringify(w.at([w.pi, w.p3, w.deployFix]))}`);
			await searchMessages(browser, "tourmaline");
			await browser.wait(`document.querySelectorAll('${HIT}').length === 1`);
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
			await searchMessages(browser, "gapchartreuse");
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
			await browser.wait(
				`document.querySelector('[data-command-row][data-highlighted]')?.dataset.commandRow === "Search messages for “clampedchartreuse”"`,
			);
			await browser.enter();
			await browser.wait(`document.querySelectorAll('${HIT}').length === 1`);
			assert.equal(await browser.evaluate(`document.activeElement.matches("${INPUT}")`), true);
			if (!(await browser.evaluate(`!!document.querySelector('${HIT}[data-highlighted]')`))) {
				for (const type of ["keyDown", "keyUp"])
					await browser.call("Input.dispatchKeyEvent", {
						type,
						key: "ArrowDown",
						code: "ArrowDown",
						windowsVirtualKeyCode: 40,
					});
			}
			await browser.enter();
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
			await searchMessages(browser, "clampedchartreuse");
			await browser.click(hitLink(hit));
			await browser.wait(`document.querySelector(${JSON.stringify(expanded)})`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
