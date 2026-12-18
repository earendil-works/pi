// The Coding Inbox in Chromium, using a fresh Things store and questions raised by the test server.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Question, Request, RequestInbox, withTicks } from "@earendil-works/p4/v1";
import { raiseAsServer, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE } from "@earendil-works/p4/v1/testing";
import { historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";

const ENTRY = "[data-coding-inbox-entry]";
const BADGE = "[data-coding-inbox-badge]";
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
					assert.ok(entry.width >= 48 && entry.height >= 48, "Inbox is a phone-sized target");
					await moved("pushState");
				};
				if (phone) await openDrawer();
				const rail = phone ? DRAWER : "[data-coding-sidebar]";
				const section = `${rail} [data-coding-section="pi.coding.inbox"]`;
				await browser.wait(visible(`${section} ${ENTRY}`));
				await browser.wait(visible(`${section} + [data-coding-archive] [data-coding-archive-name]`));
				for (const name of [`${ENTRY} > span`, "[data-coding-archive-name]"]) {
					assert.equal(
						await browser.evaluate(`getComputedStyle(document.querySelector('${name}')).fontSize`),
						"14px",
					);
				}
				await browser.wait(visible("[data-coding-new]"));
				assert.equal(await browser.evaluate(absent(`${rail} [data-coding-rail-foot] ${ENTRY}`)), true);
				assert.equal((await browser.box(ENTRY)).width, (await browser.box(section)).width);
				for (const part of ["svg", "span"]) {
					assert.equal(
						(await browser.box(`${ENTRY} > ${part}`)).x,
						(await browser.box(`[data-coding-new] > ${part}`)).x,
					);
				}
				assert.equal(await browser.evaluate(absent(`[data-title-bar] ${ENTRY}`)), true);
				await browser.wait(label(ENTRY, "Inbox, 0 requests waiting"));
				await browser.click(ENTRY);
				await browser.wait(visible(EMPTY));
				await browser.wait(`document.querySelector('${COUNT}[data-semantic=neutral]')?.textContent === "0"`);
				const icon = await browser.box(`${EMPTY} svg`);
				const message = await browser.box(`${EMPTY} h3`);
				assert.ok(icon.y + icon.height < message.y, "The empty message sits below the icon");
				assert.ok(Math.abs(icon.x + (icon.width - message.width) / 2 - message.x) < 1, "The message is centered");
				const title = "[data-coding-inbox] h1";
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
				await browser.back();
				await browser.wait(`${at(start)} && ${absent(EMPTY)}`);
				await moved();
				if (phone) await openDrawer();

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
				await browser.wait(visible(`${BADGE}[data-coding-inbox-badge="1"]`));
				await browser.click(ENTRY);
				const row = `[data-coding-inbox-row="${request}"]`;
				await browser.wait(visible(row));
				await browser.wait(`document.querySelector('${COUNT}')?.textContent === "1"`);
				if (!phone) {
					const fill = (selector: string) =>
						browser.evaluate(`getComputedStyle(document.querySelector('${selector}')).backgroundColor`);
					assert.equal(await fill(COUNT), await fill(BADGE), "Both Inbox counts use the same fill");
				}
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
				if (!phone) await browser.wait(`${absent(BADGE)} && ${label(ENTRY, "Inbox, 0 requests waiting")}`);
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
