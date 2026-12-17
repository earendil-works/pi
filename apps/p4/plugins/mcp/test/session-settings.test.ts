// Session Settings groups MCP servers by source and disables inherited servers only in that session.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { McpServerKind } from "@earendil-works/p4/v1/mcp";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { httpMcp } from "./http-server.ts";

describe("MCP servers in session Settings", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`keeps an inherited server in its group when turned off here (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const http = await httpMcp();
			const signIn = await httpMcp();
			signIn.refuse(401);
			try {
				const w = await codingWorld(viewport);
				try {
					const { browser, server, as } = w.page;
					const { global, project, local } = await server.host.root(async (ctx) => {
						const things = await ctx.get(Things, {});
						const make = (workspace: typeof w.pi, name: string, url = http.url) =>
							makeThing(
								things,
								McpServerKind,
								{
									workspace,
									name,
									input: { transport: { kind: "http", url } },
									by: { kind: "person", person: as.person },
								},
								ctx,
							);
						const global = await make(w.pi, "Shared server");
						const project = await make(w.p3, "Project server");
						return { global, project, local: await make(w.deployFix, "Local server", signIn.url) };
					}, context);
					const openMcp = (path: Parameters<typeof w.at>[0]) =>
						w.page.open(pathTo(path, "/-/~side/pi.coding.loadout/mcp?app=pi.coding.app"));
					const serverRow = `[data-loadout-mcp-server="${global.thing}"]`;
					const toggle = `[data-loadout-mcp-switch="${global.thing}"]`;
					const fromGlobal = `[data-loadout-mcp-source][aria-label="From Global"] ${serverRow}`;
					const overviewRow = "[data-loadout-mcp]";
					const overviewValue = `${overviewRow} > span:last-child > span:first-child`;
					await w.page.open(pathTo([w.pi, w.p3, w.deployFix], "/-/~side/pi.coding.loadout?app=pi.coding.app"));
					await browser.wait(`document.querySelector('${overviewValue}')?.textContent === '3'`);
					await browser.click(overviewRow);
					await browser.wait(`document.querySelector('${fromGlobal}')?.textContent.includes('1 tool')`);
					const localRow = `[aria-label="From here"] [data-loadout-mcp-server="${local.thing}"]`;
					await browser.wait(
						`document.querySelector('${localRow}')?.textContent.includes('Needs you to sign in')`,
					);
					assert.equal(
						await browser.evaluate(`(() => {
							const row = document.querySelector('${localRow}');
							const name = row.querySelector('[data-loadout-mcp-open]');
							const subtitle = Array.from(row.querySelectorAll('span')).find(span => span.textContent === 'Needs you to sign in');
							const range = document.createRange();
							range.selectNodeContents(name);
							return range.getBoundingClientRect().left === subtitle.getBoundingClientRect().left;
						})()`),
						true,
					);
					await browser.wait(
						`document.querySelector('[aria-label="From a file"]')?.textContent.includes('mcp.json')`,
					);
					assert.deepEqual(
						await browser.evaluate(
							`Array.from(document.querySelectorAll('[data-loadout-mcp-list] section[aria-label]'), group => group.getAttribute('aria-label'))`,
						),
						["From Global", "From p3", "From here", "From a file"],
					);
					const location = await browser.evaluate("location.href");
					for (const { thing } of [global, project, local]) {
						const row = `[data-loadout-mcp-server="${thing}"] [data-loadout-mcp-open]`;
						await browser.settled(row);
						await browser.click(row);
						await browser.wait(
							`document.querySelector('[data-coding-loadout="mcp-server"] [data-mcp-settings]') !== null`,
						);
						const status = thing === local.thing ? "signIn" : "connected";
						const headerStatus = `[data-loadout-header] [data-mcp-status="${status}"]`;
						await browser.wait(`document.querySelector('${headerStatus}') !== null`);
						assert.equal(
							await browser.evaluate(
								`document.querySelector('${headerStatus}').getBoundingClientRect().left === document.querySelector('[data-loadout-header] h2').getBoundingClientRect().left`,
							),
							true,
						);
						assert.equal(await browser.evaluate(`location.pathname.endsWith('/mcp/server/${thing}')`), true);
						assert.equal(await browser.text("[data-loadout-back]"), "MCP servers");
						assert.equal(
							await browser.evaluate(`document.querySelector('[data-mcp-save]') !== null`),
							thing === local.thing,
						);
						if (thing === global.thing) {
							await browser.click("[data-mcp-tools-open]");
							await browser.wait(
								`document.querySelector('[data-coding-loadout="mcp-tools"] [data-mcp-tool="echo"]') !== null`,
							);
							assert.equal(await browser.text("[data-loadout-header] h2"), "Tools");
							assert.equal(await browser.text("[data-loadout-back]"), "Shared server");
							assert.equal(
								await browser.evaluate(`location.pathname.endsWith('/mcp/server/${thing}/tools')`),
								true,
							);
							assert.equal(
								await browser.evaluate(`document.querySelector('[data-sheet-frame]') === null`),
								true,
							);
							await browser.click("[data-loadout-back]");
							await browser.wait(
								`document.querySelector('[data-coding-loadout="mcp-server"] [data-mcp-tools-open]') !== null`,
							);
							assert.equal(await browser.text("[data-loadout-header] h2"), "Shared server");
						}
						await browser.click("[data-loadout-back]");
						await browser.wait(`document.querySelector('[data-loadout-mcp-list]') !== null`);
						assert.equal(await browser.evaluate("location.href"), location);
					}
					await browser.settled("[data-loadout-mcp-files]");
					await browser.click("[data-loadout-mcp-files]");
					await browser.wait(
						`document.querySelector('[data-coding-loadout="mcp-files"] [data-mcp-files-note]') !== null`,
					);
					assert.equal(await browser.text("[data-loadout-back]"), "MCP servers");
					await browser.click("[data-loadout-back]");
					await browser.wait(`document.querySelector('${fromGlobal}')?.textContent.includes('1 tool')`);
					await browser.click(toggle);
					await browser.wait(`document.querySelector('${toggle}[aria-checked="false"]') !== null`);
					assert.match(await browser.text(fromGlobal), /Disabled here/);
					assert.equal(await browser.evaluate("location.href"), location);
					await browser.click("[data-loadout-back]");
					await browser.wait(`document.querySelector('${overviewValue}')?.textContent === '2'`);
					assert.equal(
						await browser.evaluate(`(() => {
							const value = document.querySelector('${overviewValue}');
							return getComputedStyle(value).whiteSpace === 'nowrap' && value.scrollWidth <= value.clientWidth;
						})()`),
						true,
					);
					await openMcp([w.pi, w.loose]);
					await browser.wait(`document.querySelector('${toggle}[aria-checked="true"]') !== null`);
					await openMcp([w.pi, w.p3, w.deployFix]);
					await browser.wait(`document.querySelector('${toggle}[aria-checked="false"]') !== null`);
					await browser.click(toggle);
					await browser.wait(`document.querySelector('${toggle}[aria-checked="true"]') !== null`);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(server.errors, []);
				} finally {
					await w.close();
				}
			} finally {
				await Promise.all([http.close(), signIn.close()]);
			}
		});
		it(`opens a make screen and returns to the new server under From here (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const http = await httpMcp();
			try {
				const w = await codingWorld(viewport);
				try {
					const { browser, server } = w.page;
					const list = pathTo([w.pi, w.p3, w.deployFix], "/-/~side/pi.coding.loadout/mcp?app=pi.coding.app");
					const newServer = "[data-loadout-mcp-new]";
					const back = "[data-loadout-back]";
					const make = "[data-loadout-mcp-make]";
					await w.page.open(list);
					await browser.click(newServer);
					await browser.wait(`document.querySelector('[data-coding-loadout="mcp-new"] [data-mcp-make]') !== null`);
					assert.equal(await browser.text(back), "MCP servers");
					assert.equal(await browser.evaluate("location.pathname.endsWith('/mcp/new')"), true);
					await browser.click(back);
					await browser.wait(`document.querySelector('${newServer}') !== null`);
					assert.equal(await browser.evaluate("location.pathname.endsWith('/mcp')"), true);
					await browser.click(newServer);
					await browser.wait(`document.querySelector('${make}[disabled]') !== null`);
					await browser.type("[data-mcp-url]", http.url);
					await browser.wait(`document.querySelector('[data-loadout-mcp-name]')?.value === '127.0.0.1'`);
					await browser.click(`${make}:not([disabled])`);
					await browser.wait(
						`document.querySelector('[aria-label="From here"] [data-loadout-mcp-server]')?.textContent.includes('127.0.0.1')`,
					);
					assert.equal(await browser.evaluate("location.pathname.endsWith('/mcp')"), true);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(server.errors, []);
				} finally {
					await w.close();
				}
			} finally {
				await http.close();
			}
		});
	}
});
