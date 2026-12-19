// The Coding Inbox in Chromium, using a fresh Things store and questions raised by the test server.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Question, Request, RequestInbox, withTicks } from "@earendil-works/p4/v1";
import { raiseAsServer, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";

const ENTRY = "[data-coding-inbox-entry]";
const BADGE = "[data-coding-inbox-badge]";
const COLLAPSE = "[data-coding-rail-collapse]";
const COUNT = "[data-coding-inbox-count]";
const EMPTY = "[data-coding-inbox-empty]";
const RAIL = "[data-coding-rail-open]";
const DRAWER = "[data-coding-drawer]";
const DETAIL = "[data-coding-inbox-detail]";
const ANSWER = `${DETAIL} [type=submit]`;
const visible = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`;
const absent = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;
const label = (selector: string, value: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-label") === ${JSON.stringify(value)}`;
const at = (path: string) => `(location.pathname + location.search) === ${JSON.stringify(path)}`;

describe("Coding Inbox in Chromium", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const phone = viewport.phone;
		it(`answers and persists a ${phone ? "free-text question on a phone" : "choice question on desktop"}`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			const { browser, server } = page;
			try {
				const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				const app = "?app=pi.coding.app";
				const start = pathTo([pi], app);
				const list = pathTo([pi], `/-/~inbox${app}`);
				await recordHistory(page);
				await page.open(start);
				await browser.wait(visible("[data-coding-start]"));
				let moves = (await historyMoves(page)).length;
				const moved = async (...expected: string[]) => {
					const history = await historyMoves(page);
					assert.deepEqual(history.slice(moves), expected);
					moves = history.length;
				};
				const openDrawer = async () => {
					await browser.click(RAIL);
					await browser.settled(DRAWER);
					const entry = await browser.box(ENTRY);
					assert.deepEqual([entry.width, entry.height], [32, 32], "Inbox target on a phone");
					await moved("pushState");
				};
				if (phone) await openDrawer();
				const rail = phone ? DRAWER : "[data-coding-sidebar]";
				const search = `${rail} [data-coding-search-toggle]`;
				await browser.wait(visible(`${search} + ${ENTRY}`));
				await browser.wait(visible(`${rail} [data-coding-archive-name]`));
				assert.equal(
					await browser.evaluate(
						`getComputedStyle(document.querySelector('[data-coding-archive-name]')).fontSize`,
					),
					// A phone's drawer reads its rows at the transcript's size, the desktop sidebar compact.
					phone ? "16px" : "14px",
				);
				await browser.wait(visible("[data-coding-new]"));
				assert.equal(await browser.evaluate(absent(`${rail} [data-coding-rail-foot] ${ENTRY}`)), true);
				const find = await browser.box(search);
				const inbox = await browser.box(ENTRY);
				const create = await browser.box("[data-coding-new]");
				const more = await browser.box("[data-coding-new-more]");
				assert.equal(inbox.x - (find.x + find.width), 8, "Search and Inbox spacing");
				assert.equal(find.y, inbox.y);
				assert.equal(inbox.x + inbox.width / 2, more.x + more.width / 2, "Inbox is centered over ⋯");
				const toolbar = await browser.box("[data-coding-rail-actions]");
				assert.equal(inbox.x + inbox.width, toolbar.x + toolbar.width);
				assert.equal(create.y - (toolbar.y + toolbar.height), 16, "Space between the icons and New");
				assert.ok(create.x + create.width <= more.x && create.y + create.height / 2 === more.y + more.height / 2);
				assert.equal(await browser.evaluate(absent(`[data-title-bar] ${ENTRY}`)), true);
				await browser.wait(label(ENTRY, "Inbox, 0 requests waiting"));
				const entryFill = () =>
					browser.evaluate(`(() => {
						const button = document.querySelector("${ENTRY}");
						return [getComputedStyle(button).backgroundColor, getComputedStyle(button, "::before").backgroundColor];
					})()`);
				const idle = await entryFill();
				await browser.click(ENTRY);
				await browser.wait(visible(EMPTY));
				assert.equal(await browser.evaluate(absent(COUNT)), true, "An empty Inbox has no count badge");
				const icon = await browser.box(`${EMPTY} svg`);
				const message = await browser.box(`${EMPTY} h3`);
				assert.ok(icon.y + icon.height < message.y, "The empty message sits below the icon");
				assert.ok(Math.abs(icon.x + (icon.width - message.width) / 2 - message.x) < 1, "The message is centered");
				const header = "[data-coding-inbox] [data-things-head]";
				const title = `${header} h2[data-things-name]`;
				if (phone) await browser.wait('document.querySelector("[data-coding-drawer-kept]")?.hidden === true');
				const tile = await browser.box(`${header} > span`);
				const heading = await browser.box(title);
				assert.equal(await browser.evaluate(absent(`${title}[tabindex]`)), true, "The page title is static");
				assert.equal(await browser.evaluate(absent(`${header} button`)), true, "Inbox cannot be renamed");
				const subtitle = await browser.box(`${header} p`);
				assert.equal(await browser.evaluate(visible(`${header} svg`)), true);
				assert.equal(await browser.evaluate(visible(`${header} p`)), true);
				assert.ok(tile.x > (await browser.box(header)).x, "The Inbox icon is inset");
				assert.ok(tile.x + tile.width < heading.x, "The icon precedes the title");
				assert.equal(subtitle.x, heading.x);
				assert.ok(subtitle.y >= heading.y + heading.height, "The subtitle sits below the title");
				const waiting = "[data-coding-inbox] h3";
				assert.equal((await browser.box(`${waiting} > span`)).x, tile.x, "Waiting aligns with the Inbox icon");
				assert.equal(await browser.evaluate(absent(`${waiting} [role="tab"]`)), true, "No tabs without History");
				await browser.screenshot(join(SHOTS, `coding-inbox-${phone ? "phone" : "desktop"}.png`));
				assert.equal(await browser.evaluate(absent("[data-sheet-frame]")), true);
				assert.equal(
					await browser.evaluate(
						`(() => { const size = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);` +
							` return size(${JSON.stringify(`${EMPTY} h3`)}) < size(${JSON.stringify(title)}); })()`,
					),
					true,
					"The empty message is smaller than the Inbox title",
				);
				await moved(phone ? "replaceState" : "pushState");
				await browser.wait(at(list));
				if (phone) await openDrawer();
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
				await browser.wait(visible(`${ENTRY}[aria-current="page"]`));
				assert.notDeepEqual(await entryFill(), idle, "Inbox stays highlighted when the pointer leaves");
				if (!phone) {
					await browser.click(COLLAPSE);
					await browser.wait(absent(ENTRY));
					assert.equal(await browser.evaluate(absent(BADGE)), true, "no dot on Expand with an empty Inbox");
					await browser.click(COLLAPSE);
				}
				await browser.click(`${ENTRY}[aria-pressed="true"]`);
				await browser.wait(`${at(start)} && ${absent(EMPTY)} && ${absent(DRAWER)}`);
				// Closing from a drawer leaves its entry first. The return link resolves to the previous screen.
				await moved(...(phone ? ["traverseTo"] : []), "replaceState", "traverseTo");
				if (phone) await openDrawer();
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
				await browser.wait(visible(`${ENTRY}[aria-pressed="false"]`));
				assert.deepEqual(await entryFill(), idle, "closing Inbox clears its highlight");

				const { request } = await server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					return raiseAsServer(
						things,
						Question,
						{
							workspace: pi,
							by: { kind: "plugin", plugin: ids.plugin("test.requests-inbox") },
							to: [page.as.person],
							why: "Review the QA fixture",
							lasts: 60 * 60_000,
							input: phone
								? { question: "Proceed with QA?" }
								: { question: "Proceed with QA?", choices: ["Yes", "No"] },
						},
						ctx,
					);
				}, context);
				const checkInboxDot = async () => {
					await browser.wait(visible(`${ENTRY} ${BADGE}`));
					const glyph = await browser.box(`${ENTRY} svg`);
					const dot = await browser.box(BADGE);
					const x = dot.x + dot.width / 2;
					const y = dot.y + dot.height / 2;
					assert.deepEqual([dot.width, dot.height], [6, 6]);
					assert.equal(x, glyph.x + glyph.width - 4);
					assert.equal(y, glyph.y + 4);
					assert.equal(await browser.evaluate(`document.querySelector("${BADGE}").textContent`), "");
					assert.equal(
						await browser.evaluate(
							`document.elementFromPoint(${x}, ${y})?.closest("button")?.matches("${ENTRY}")`,
						),
						true,
						"The dot leaves the underlying button clickable",
					);
				};
				await checkInboxDot();
				assert.deepEqual(await browser.box(ENTRY), inbox, "A new request leaves the toolbar in place");
				if (!phone) {
					await browser.click(COLLAPSE);
					await browser.wait(absent(ENTRY));
					assert.equal(await browser.evaluate(absent(BADGE)), true, "pending requests only mark Inbox");
					await browser.click(COLLAPSE);
					await checkInboxDot();
					await browser.wait(at(start));
				}
				await browser.click(ENTRY);
				const row = `[data-coding-inbox-row="${request}"]`;
				await browser.wait(visible(row));
				await browser.wait(`document.querySelector('${row}')?.textContent.includes("Global")`);
				if (phone) await browser.wait('document.querySelector("[data-coding-drawer-kept]")?.hidden === true');
				if (phone) assert.ok((await browser.box(row)).height >= 48, "Requests are phone-sized targets");
				await browser.wait(`document.querySelector('${waiting} ${COUNT}')?.textContent === "1"`);
				const headingBox = await browser.box(waiting);
				const count = await browser.box(COUNT);
				assert.ok(
					count.x >= headingBox.x && count.x + count.width <= headingBox.x + headingBox.width,
					"Count stays in the heading",
				);
				await browser.screenshot(join(SHOTS, `coding-inbox-waiting-${phone ? "phone" : "desktop"}.png`));
				await moved(phone ? "replaceState" : "pushState");
				// The question lasts one server hour. The phone's clock is two hours ahead.
				if (phone) await browser.evaluate("void (Date.now = ((now) => () => now() + 7_200_000)(Date.now))");
				await browser.click(row);
				// The textarea can stay visible while the deadline prompts a fresh read.
				await browser.wait(
					`document.querySelector(${JSON.stringify(ANSWER)})?.disabled === false && ` +
						`document.querySelector(${JSON.stringify(DETAIL)})?.textContent.includes("Review the QA fixture")`,
				);
				const detailAddress = phone ? pathTo([pi], `/-/~inbox/${request}${app}`) : list;
				await browser.wait(at(detailAddress));
				await moved("pushState");
				if (!phone) await browser.wait(visible(`[data-sheet-frame="modal"] ${DETAIL}`));
				const text = phone ? "Proceed from the phone." : "Yes";
				const field = phone ? `${DETAIL} textarea` : `${DETAIL} [role=radio][data-coding-answer=Yes]`;
				if (phone) {
					await browser.click(field);
					await browser.type(field, text);
				} else await browser.click(field);
				// Crossing the responsive breakpoint keeps the same address, request, and draft.
				const draft = phone ? `.value === ${JSON.stringify(text)}` : '.getAttribute("aria-checked") === "true"';
				for (const size of [phone ? DESKTOP : PHONE, viewport]) {
					await browser.size(size);
					await browser.wait(`${visible(field)} && document.querySelector(${JSON.stringify(field)})${draft}`);
					await browser.wait(at(detailAddress));
					await moved();
				}
				if (phone) {
					const textbox = `document.querySelector(${JSON.stringify(field)})`;
					await browser.evaluate(`void (${textbox}.focus(), ${textbox}.setSelectionRange(3, 3))`);
					const unrelated = await server.host.root(async (ctx) => {
						const things = await ctx.get(Things, {});
						return raiseAsServer(
							things,
							Question,
							{
								workspace: pi,
								by: { kind: "person", person: page.as.person },
								to: [page.as.person],
								why: "Exercise live Inbox refresh",
								input: { question: "An unrelated question" },
							},
							ctx,
						);
					}, context);
					await browser.wait(label(ENTRY, "Inbox, 2 requests waiting"));
					assert.equal(
						await browser.evaluate(`document.activeElement === ${textbox} && ${textbox}.selectionStart === 3`),
						true,
					);
					await server.host.root(
						async (ctx) => {
							const ask = withTicks(await ctx.get(Request, { request: unrelated.request }), "ask");
							assert.ok(ask);
							await ask.withdraw({}, ctx);
						},
						context,
						{ principal: page.as },
					);
					await browser.wait(label(ENTRY, "Inbox, 1 request waiting"));
				}
				await browser.click(ANSWER);
				await browser.wait(
					`document.querySelector(${JSON.stringify(`${DETAIL} output`)})?.textContent === "You already answered"`,
				);
				assert.equal(await browser.evaluate(absent(ANSWER)), true);
				if (phone) await browser.back();
				else await browser.click(`${DETAIL} button:first-child`);
				await browser.wait(`${visible(EMPTY)} && ${absent(DETAIL)}`);
				assert.equal(await browser.evaluate(absent(row)), true);
				await moved(...(phone ? [] : ["traverseTo"]));
				await browser.wait(at(list));
				const history = `${waiting} [role="tab"]:nth-child(2)`;
				if (phone) assert.ok((await browser.box(history)).height >= 48, "History is a phone-sized target");
				await browser.click(history);
				await browser.wait(visible(row));
				await browser.settled(`${waiting} [role="tablist"]`);
				await browser.screenshot(join(SHOTS, `coding-inbox-history-${phone ? "phone" : "desktop"}.png`));
				await browser.click(`${waiting} [role="tab"]:first-child`);
				await browser.wait(visible(EMPTY));
				await moved();
				if (!phone) await browser.wait(`${absent(BADGE)} && ${label(ENTRY, "Inbox, 0 requests waiting")}`);
				assert.equal(await browser.evaluate(absent(COUNT)), true, "The badge disappears after the last answer");
				await server.host.root(
					async (ctx) => {
						const view = withTicks(await ctx.get(Request, { request }), "view");
						assert.ok(view);
						const read = await view.read({}, ctx);
						assert.equal(read.youAnswered, true);
						assert.deepEqual(read.yourAnswer, { text });
						assert.equal(read.outcome?.kind, "resolved");
						assert.equal(await (await ctx.get(RequestInbox, {})).count({}, ctx), 0);
					},
					context,
					{ principal: page.as },
				);
				await browser.back();
				await browser.wait(
					`${at(start)} && ${visible("[data-coding-start]")} && ${absent(DRAWER)} && ${absent(EMPTY)}`,
				);
				await moved();
				if (phone) await openDrawer();
				await browser.wait(`${absent(BADGE)} && ${label(ENTRY, "Inbox, 0 requests waiting")}`);
				await browser.leave();
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
