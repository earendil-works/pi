// The mcp plugin's page side (`web.tsx`, `server-make.tsx`, `server-settings.tsx`, the transport's fields) in a browser
// on the real store, against the fake MCP servers over HTTP. Making one: found in the add sheet, its Address typed, the
// name follows the address's host, Make makes it. Settings, at the phone's and the desktop's widths, light and dark:
// an Editor sees the status line (Connected · 1 tool), the tools in their sheet, the Address with Save once changed,
// and Reconnect; a server that can't be reached says so with its details; a server asking for a sign-in offers Sign in,
// Auth's sign-in form in a sheet, which connects it once the browser returns, then Sign in again and Sign out;
// read only (seen from a place below), an Editor sees the status, the tools and the address as values, nothing to
// press; a Viewer sees the status and the tools, no field. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, type PageWorld, PHONE, pageWorld, SHOTS } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
import { mcpPlugin } from "../plugin.ts";
import { McpStore } from "../store.ts";
import { httpMcp } from "./http-server.ts";
import { browse, oauthMcp } from "./oauth-server.ts";

/** The page's person. */
function personOf(w: PageWorld) {
	if (w.party.kind !== "person") throw new Error("the page's party is a person");
	return w.party.person;
}

/** Makes the MCP server "Fake" reached through `transport` in `w`'s team, as the page's person. */
function fake(w: PageWorld, transport: McpTransport): Promise<McpServerId> {
	return w.page.server.host.root(async (ctx) => {
		const by = { kind: "person", person: personOf(w) } as const;
		const things = await ctx.get(Things, {});
		return (
			await makeThing(things, McpServerKind, { workspace: w.team, name: "Fake", input: { transport }, by }, ctx)
		).thing;
	}, context);
}

/** Whether `selector`'s element is drawn and visible on `w`'s page. */
function visible(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

describe("making an MCP server", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`makes one from its address, named after its host (${look})`, async () => {
			const http = await httpMcp();
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await w.probe("add");
				await w.shows("[data-things-make-choices]");
				await w.page.browser.settled("[data-things-add-query]");
				await w.page.browser.type("[data-things-add-query]", "MCP");
				await w.page.browser.click(`[data-things-make="${McpServerKind.name}"]`);
				await w.shows("[data-mcp-make] [data-mcp-url]");
				await w.page.browser.type("[data-mcp-url]", http.url);
				await w.page.browser.wait(
					`document.querySelector("[data-things-make-name-open]")?.textContent === "127.0.0.1"`,
				);
				await w.page.browser.screenshot(join(SHOTS, `mcp-make-${look}.png`));
				await w.page.browser.click("[data-things-make-go]");
				const maker = { kind: "person", person: personOf(w) } as const;
				const made = await eventually(
					() => w.store(async (store, ctx) => (await store.madeBy(maker, McpServerKind.name, ctx))[0]),
					(row) => row !== undefined,
				);
				assert.equal(made?.name, "127.0.0.1", "named after the host");
				const stored = await (await w.page.server.host.get(McpStore, {}, context)).servers.get(
					made!.thing,
					context,
				);
				assert.deepEqual(stored?.transport, { kind: "http", url: http.url });
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await http.close();
			}
		});
	}
});

describe("an MCP server's Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`shows an Editor its status, tools, address and Reconnect, and saves a new address (${look})`, async () => {
			const http = await httpMcp();
			const gone = await httpMcp();
			await gone.close();
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport, colorScheme });
			try {
				const server = await fake(w, { kind: "http", url: http.url });
				await w.probe("settings-thing", { t: server });
				await w.shows(`[data-mcp-status="connected"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-mcp-status]")?.textContent?.includes("Connected · 1 tool") === true`,
				);
				for (const shown of ["[data-mcp-tools-open]", "[data-mcp-url]", "[data-mcp-reconnect]", "[data-mcp-save]"])
					assert.ok(await visible(w, shown), shown);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-mcp-save]").disabled`),
					true,
					"Save waits for a change",
				);
				await w.page.browser.screenshot(join(SHOTS, `mcp-settings-${look.replace(", ", "-")}.png`));
				await w.page.browser.click("[data-mcp-tools-open]");
				await w.shows(`[data-mcp-tool="echo"]`);
				assert.ok(await visible(w, `[data-mcp-tool="echo"]`), "the tool in its sheet");
				await w.page.browser.click("[data-sheet-close]");
				await w.page.browser.wait(`document.querySelector("[data-mcp-tool]") === null`);
				// The address replaced: clicked (focused), all of it selected, the new one typed over it.
				await w.page.browser.click("[data-mcp-url]");
				await w.page.browser.evaluate(`document.activeElement.select()`);
				await w.page.browser.call("Input.insertText", { text: gone.url });
				await w.page.browser.click("[data-mcp-save]");
				await w.shows(`[data-mcp-problem="unreachable"]`);
				await w.page.browser.click("[data-mcp-details-toggle]");
				await w.shows("[data-mcp-details]");
				assert.ok(await visible(w, "[data-mcp-details]"), "the details");
				await w.page.browser.screenshot(join(SHOTS, `mcp-problem-${look.replace(", ", "-")}.png`));
				assert.deepEqual(
					(await (await w.page.server.host.get(McpStore, {}, context)).servers.get(server, context))?.transport,
					{ kind: "http", url: gone.url },
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await http.close();
			}
		});
	}

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`signs in from Settings using Auth's sign-in form, and out (${look})`, async () => {
			const oauth = await oauthMcp();
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const server = await fake(w, { kind: "http", url: oauth.url });
				await w.probe("settings-thing", { t: server });
				await w.shows(`[data-mcp-status="signIn"]`);
				await w.shows(`[data-mcp-problem="signInNeeded"]`);
				await w.page.browser.click(`[data-mcp-sign-in="ask"]`);
				// The press opens the provider's page in a tab of its own: the test's own browser step follows it instead.
				await w.page.browser.evaluate("window.open = () => null");
				await w.shows("[data-providers-start]");
				await w.page.browser.settled("[data-providers-start]");
				await w.page.browser.click("[data-providers-start]");
				await w.shows("[data-providers-sign-in] [data-providers-open]");
				await w.shows("[data-providers-doesnt-work]");
				await w.page.browser.screenshot(join(SHOTS, `mcp-sign-in-${look}.png`));
				// The address step is a link to a new tab: the test's own browser step follows its address.
				const opened = await w.page.browser.evaluate<string>(
					`document.querySelector("[data-providers-open]").getAttribute("href")`,
				);
				const returned = await browse(opened);
				if (viewport.phone) {
					// A browser off Pi's machine can paste the address instead of opening it, under "Doesn't work?".
					await w.page.browser.click("[data-providers-doesnt-work]");
					await w.shows("[data-providers-prompt]");
					await w.page.browser.settled("[data-providers-prompt]");
					await w.page.browser.type("[data-providers-prompt]", returned);
					await w.page.browser.click("[data-providers-submit]");
				} else {
					await fetch(returned);
				}
				await w.shows(`[data-mcp-status="connected"]`);
				assert.ok(await w.gone("[data-providers-sign-in]"), "the sheet closed");
				await w.shows(`[data-mcp-sign-in="again"]`);
				await w.page.browser.screenshot(join(SHOTS, `mcp-signed-in-${look}.png`));
				await w.page.browser.click("[data-mcp-sign-out]");
				await w.shows(`[data-mcp-status="signIn"]`);
				assert.ok(await w.gone("[data-mcp-sign-out]"), "signed out");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await oauth.close();
			}
		});
	}

	for (const viewport of [DESKTOP, PHONE]) {
		it(`shows an Editor its address read only, nothing to press (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const http = await httpMcp();
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const server = await fake(w, { kind: "http", url: http.url });
				await w.probe("settings-part-read-only", { t: server });
				await w.shows('[data-mcp-transport="http"] [data-mcp-url]');
				assert.match(await w.page.browser.text("[data-mcp-url]"), new RegExp(http.url));
				await w.shows("[data-mcp-tools-open]");
				for (const absent of ["[data-mcp-save]", "[data-mcp-reconnect]", "input"])
					assert.equal(await w.gone(absent), true, absent);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await http.close();
			}
		});
	}

	it("shows a Viewer the status and the tools, no field", async () => {
		const http = await httpMcp();
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "viewer" });
		try {
			const server = await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "plugin", plugin: mcpPlugin.name } as const;
				const input = { transport: { kind: "http" as const, url: http.url } };
				return (await makeThing(things, McpServerKind, { workspace: w.team, name: "Fake", input, by }, ctx)).thing;
			}, context);
			await w.probe("settings-thing", { t: server });
			await w.shows(`[data-mcp-status="connected"]`);
			await w.shows("[data-mcp-tools-open]");
			assert.ok(await w.gone("[data-mcp-url]"), "no address field");
			assert.ok(await w.gone("[data-mcp-reconnect]"), "no Reconnect");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
			await http.close();
		}
	});
});
