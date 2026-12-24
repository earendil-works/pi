// The mcp plugin's page side (`web.tsx`, `server-make.tsx`, `server-settings.tsx`, the transport's fields) in a
// browser on the real store, against the fake MCP servers over HTTP. Making one: found in the add sheet, its Address
// typed, the name follows the address's host, Make makes it (on a phone); one with the person's own app, its secret
// staged as it is typed and kept by the make, is signed in to from its Settings, which show the app and never the
// secret (both). Slack picked by name brings its walkthrough, in the form and in Settings (its server stood in for: no
// request reaches Slack), kept from a file with what to put there (both). Settings: an Editor sees the status line
// (Connected · 1 tool), the tools in their sheet, the Address, Save and Reconnect, visible; a server that can't be
// reached says so with its details (on a desktop); a server asking for a sign-in offers Sign in, Auth's sign-in form
// in place, its press the row (one press starts it), which connects it once the address the browser returned to is
// pasted, then Sign in again and Sign out (on a phone). Read only, an Editor's and a Viewer's view are page stand-ins'
// (`server-settings.test.tsx`, ERNDL-1768). A server kept from this Pi's mcp.json shows its address read only with the
// file's line, no Delete or Move (both). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, ServerRuntime, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";
import { type McpServerId, McpServerKind, type McpTransport } from "../contract.ts";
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

/** The order of the marked Settings rows in the page. */
function settingsOrder(w: PageWorld, attributes: readonly string[]): Promise<string[]> {
	return w.page.browser.evaluate(`(() => {
		const attributes = ${JSON.stringify(attributes)};
		const rows = document.querySelectorAll(attributes.map((name) => "[" + name + "]").join(","));
		return Array.from(rows, (row) => attributes.find((name) => row.hasAttribute(name)));
	})()`);
}

const configurationRows = ["data-mcp-url", "data-mcp-alias", "data-mcp-save"];

describe("making an MCP server", { skip: BROWSER_SKIP }, () => {
	it("makes one from its address, named after its host (phone)", async () => {
		const http = await httpMcp();
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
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
			await w.page.browser.screenshot(join(SHOTS, "mcp-make-phone.png"));
			await w.page.browser.click("[data-things-make-go]");
			const maker = { kind: "person", person: personOf(w) } as const;
			const made = await eventually(
				() => w.store(async (store, ctx) => (await store.madeBy(maker, McpServerKind.name, ctx))[0]),
				(row) => row !== undefined,
			);
			assert.equal(made?.name, "127.0.0.1", "named after the host");
			const stored = await (await w.page.server.host.get(McpStore, {}, context)).servers.get(made!.thing, context);
			assert.deepEqual(stored?.transport, { kind: "http", url: http.url });
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
			await http.close();
		}
	});
});

describe("an MCP server with the person's own app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport === PHONE ? "phone" : "desktop";
		it(`is made with its client ID and secret, and signed in to from Settings (${form})`, async () => {
			const oauth = await oauthMcp({
				app: { clientId: "app-1", secret: "s3cret", redirect: "http://127.0.0.1/callback" },
			});
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			const { browser } = w.page;
			try {
				await w.probe("add");
				await w.shows("[data-things-make-choices]");
				await browser.settled("[data-things-add-query]");
				await browser.type("[data-things-add-query]", "MCP");
				await browser.click(`[data-things-make="${McpServerKind.name}"]`);
				await w.shows("[data-mcp-make] [data-mcp-url]");
				await browser.type("[data-mcp-url]", oauth.url);
				await browser.click('[data-mcp-app] [role="combobox"]');
				await browser.click('[data-open] [data-pick-option="own"]');
				await w.shows("[data-mcp-return-address]");
				await browser.type("input[data-mcp-client-id]", "app-1");
				await browser.type("input[data-mcp-client-secret]", "s3cret");
				for (const shown of ["input[data-mcp-client-secret]", "input[data-mcp-port]", "[data-mcp-return-address]"])
					assert.ok(await visible(w, shown), shown);
				await browser.screenshot(join(SHOTS, `mcp-make-own-app-${form}.png`));
				await browser.evaluate(TRACK_TRAVERSALS);
				const sheet = await browser.evaluate<number>("navigation.currentEntry.index");
				await browser.click("[data-things-make-go]");
				const maker = { kind: "person", person: personOf(w) } as const;
				const made = await eventually(
					() => w.store(async (store, ctx) => (await store.madeBy(maker, McpServerKind.name, ctx))[0]),
					(row) => row !== undefined,
				);
				// The sheet's own step back first: it would cancel a load begun before it landed.
				await browser.wait(`navigation.currentEntry.index < ${sheet}`);
				await browser.evaluate(TRAVERSALS_SETTLED);
				await w.probe("settings-thing", { t: made!.thing });
				await w.shows(`[data-mcp-status="signIn"]`);
				assert.equal(
					await browser.evaluate(`document.querySelector("input[data-mcp-client-secret]").placeholder`),
					"Set",
				);
				assert.equal(
					await browser.evaluate(`document.documentElement.outerHTML.includes("s3cret")`),
					false,
					"the secret never comes back to the page",
				);
				await browser.screenshot(join(SHOTS, `mcp-settings-own-app-${form}.png`));
				await browser.evaluate("window.open = () => null");
				const press = `[data-mcp-sign-in="ask"] [data-providers-start]`;
				await browser.settled(press);
				await browser.click(press);
				await w.shows("[data-providers-sign-in] [data-providers-open]");
				const opened = await browser.evaluate<string>(
					`document.querySelector("[data-providers-open]").getAttribute("href")`,
				);
				// The browser on Pi's machine: the service returns it to Pi's loopback address.
				await fetch(await browse(opened));
				await w.shows(`[data-mcp-status="connected"]`);
				assert.deepEqual(oauth.tokenRequests(), [
					{ grant: "authorization_code", client: "app-1", secret: "s3cret" },
				]);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
				await oauth.close();
			}
		});
	}
});

describe("Slack's walkthrough", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport === PHONE ? "phone" : "desktop";
		it(`leads from the choice of Slack to the make, its app's link and steps in view (${form})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			const { browser } = w.page;
			/** Whether the page is wider than the window: a step that doesn't fit. */
			const overflows = () =>
				browser.evaluate<boolean>(`document.documentElement.scrollWidth > document.documentElement.clientWidth`);
			try {
				await w.probe("add");
				await w.shows("[data-things-make-choices]");
				await browser.settled("[data-things-add-query]");
				await browser.type("[data-things-add-query]", "MCP");
				await browser.click(`[data-things-make="${McpServerKind.name}"]`);
				await w.shows("[data-mcp-make] [data-mcp-url]");
				await browser.click('[data-mcp-kind] [role="combobox"]');
				await browser.click('[data-open] [data-pick-option="slack"]');
				await w.shows('[data-mcp-setup="make"]');
				for (const part of ["[data-mcp-setup-create]", "[data-mcp-setup-copy]"])
					assert.ok(await visible(w, part), part);
				assert.equal(await overflows(), false);
				await browser.screenshot(join(SHOTS, `mcp-slack-make-${form}.png`));
				await browser.type("input[data-mcp-client-id]", "1.2");
				await w.shows("[data-things-make-go]:not([disabled])");
				await browser.screenshot(join(SHOTS, `mcp-slack-make-ready-${form}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Slack's walkthrough in Settings", { skip: BROWSER_SKIP }, () => {
	/** Slack's server stood in for: every request to it is answered 401 here, none leaves. Answers how many came. */
	function noSlack(t: TestContext): () => number {
		const real = globalThis.fetch;
		let asked = 0;
		t.mock.method(globalThis, "fetch", (...[input, init]: Parameters<typeof fetch>) => {
			const { hostname } = new URL(input instanceof Request ? input.url : input);
			if (!hostname.endsWith("slack.com")) return real(input, init);
			asked++;
			return Promise.resolve(new Response(null, { status: 401 }));
		});
		return () => asked;
	}

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport === PHONE ? "phone" : "desktop";
		it(`leads from the app to Save to Sign in, the next step first in view (${form})`, async (t) => {
			const asked = noSlack(t);
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			const { browser } = w.page;
			try {
				const server = await fake(w, { kind: "http", url: "https://mcp.slack.com/mcp" });
				await w.probe("settings-thing", { t: server });
				await w.shows('[data-mcp-status="signIn"]');
				await w.shows('[data-mcp-setup="save"]');
				const parts = ["[data-mcp-setup-create]", "[data-mcp-setup] input[data-mcp-client-id]"];
				for (const part of parts) {
					assert.ok(await visible(w, part), part);
					const inView = `document.querySelector(${JSON.stringify(part)}).getBoundingClientRect().bottom <= innerHeight`;
					assert.ok(await browser.evaluate(inView), `${part} without scrolling`);
				}
				await browser.screenshot(join(SHOTS, `mcp-slack-settings-${form}.png`));
				await browser.type("[data-mcp-setup] input[data-mcp-client-id]", "1.2");
				await w.shows("[data-mcp-setup-save]:not([disabled])");
				await browser.screenshot(join(SHOTS, `mcp-slack-settings-ready-${form}.png`));
				await browser.click("[data-mcp-setup-save]");
				await w.shows('[data-mcp-setup="signIn"]');
				await w.shows('[data-mcp-sign-in="ask"]');
				await browser.screenshot(join(SHOTS, `mcp-slack-settings-sign-in-${form}.png`));
				const stored = await (await w.page.server.host.get(McpStore, {}, context)).servers.get(server, context);
				assert.deepEqual(stored?.transport, {
					kind: "http",
					url: "https://mcp.slack.com/mcp",
					oauth: { clientId: "1.2" },
				});
				assert.ok(asked() > 0, "the stand-in answered");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("kept from this Pi's mcp.json without a client ID, shows what to put in the file (phone)", async (t) => {
		noSlack(t);
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport: PHONE });
		try {
			const { server, browser } = w.page;
			const file = join(server.dataDir, "mcp.json");
			const slack = { url: "https://mcp.slack.com/mcp" };
			await writeFile(file, JSON.stringify({ mcpServers: { slack } }));
			const { config } = (await server.host.registry(ServerRuntime, context)).value;
			await config.check(within("the keeper's report", context));
			await w.probe("settings-thing", { t: thingIdFor(w.pi, McpServerKind, "slack"), w: w.pi });
			await w.shows('[data-mcp-setup="file"] [data-mcp-setup-file]');
			assert.ok(
				await browser.evaluate(
					`document.querySelector("[data-mcp-setup-file]").getBoundingClientRect().right <= innerWidth`,
				),
				"the lines fit the phone",
			);
			await browser.screenshot(join(SHOTS, "mcp-slack-kept-phone.png"));
			await writeFile(file, JSON.stringify({ mcpServers: { slack: { ...slack, oauth: { clientId: "1.2" } } } }));
			await config.check(within("the client ID's report", context));
			await w.shows('[data-mcp-setup="signIn"]');
			await w.shows('[data-mcp-sign-in="ask"]');
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("an MCP server's Settings", { skip: BROWSER_SKIP }, () => {
	it("shows an Editor its status, tools and Reconnect, and saves a new alias and address together (desktop)", async () => {
		const http = await httpMcp();
		const gone = await httpMcp();
		await gone.close();
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]! });
		try {
			const server = await fake(w, { kind: "http", url: http.url });
			await w.probe("settings-thing", { t: server });
			await w.shows(`[data-mcp-status="connected"]`);
			await w.page.browser.wait(
				`document.querySelector("[data-mcp-status]")?.textContent?.includes("Connected · 1 tool") === true`,
			);
			for (const shown of ["[data-mcp-tools-open]", "[data-mcp-url]", "[data-mcp-reconnect]", "[data-mcp-save]"])
				assert.ok(await visible(w, shown), shown);
			await w.shows("[data-mcp-save]:disabled");
			const rows = ["data-mcp-status", "data-mcp-tools-open", "data-mcp-reconnect", ...configurationRows];
			assert.deepEqual(await settingsOrder(w, rows), rows);
			assert.ok(
				await w.page.browser.evaluate(
					`document.querySelector("[data-mcp-settings]").textContent.includes("mcp__alias__tool")`,
				),
				"the alias hint shows the format agents see",
			);
			await w.page.browser.screenshot(join(SHOTS, "mcp-settings-desktop-light.png"));
			await w.page.browser.click("[data-mcp-tools-open]");
			await w.shows(`[data-mcp-tool="echo"]`);
			assert.ok(await visible(w, `[data-mcp-tool="echo"]`), "the tool in its sheet");
			await w.page.browser.click("[data-sheet-close]");
			await w.page.browser.wait(`document.querySelector("[data-mcp-tool]") === null`);
			await w.page.browser.type("[data-mcp-alias]", "example");
			// The address replaced: clicked (focused), all of it selected, the new one typed over it.
			await w.page.browser.click("[data-mcp-url]");
			await w.page.browser.evaluate(`document.activeElement.select()`);
			await w.page.browser.call("Input.insertText", { text: gone.url });
			await w.shows("[data-mcp-save]:enabled");
			await w.page.browser.enter();
			await w.shows(`[data-mcp-problem="unreachable"][data-semantic="negative"]`);
			await w.shows("[data-mcp-save]:disabled");
			assert.ok(await w.gone("[data-mcp-details]"), "technical details start collapsed");
			await w.page.browser.click("[data-mcp-details-toggle]");
			await w.shows("[data-mcp-details]");
			assert.ok(await visible(w, "[data-mcp-details]"), "the details");
			await w.page.browser.screenshot(join(SHOTS, "mcp-problem-desktop-light.png"));
			const stored = await (await w.page.server.host.get(McpStore, {}, context)).servers.get(server, context);
			assert.equal(stored?.alias, "example");
			assert.deepEqual(stored?.transport, { kind: "http", url: gone.url });
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
			await http.close();
		}
	});

	it("signs in from Settings using Auth's sign-in form, and out (phone)", async () => {
		const oauth = await oauthMcp();
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const server = await fake(w, { kind: "http", url: oauth.url });
			await w.probe("settings-thing", { t: server });
			await w.shows(`[data-mcp-status="signIn"]`);
			// The press opens the provider's page in a tab of its own: the test's own browser step follows it instead.
			await w.page.browser.evaluate("window.open = () => null");
			const press = `[data-mcp-sign-in="ask"] [data-providers-start]`;
			await w.shows(press);
			assert.ok(await w.gone("[data-mcp-problem]"), "the normal sign-in requirement has no error notice");
			await w.shows("[data-mcp-save]:disabled");
			const rows = [
				"data-mcp-status",
				"data-mcp-tools-open",
				"data-mcp-sign-in",
				"data-mcp-reconnect",
				...configurationRows,
			];
			assert.deepEqual(await settingsOrder(w, rows), rows);
			await w.page.browser.settled(press);
			await w.page.browser.click(press);
			assert.ok(await w.gone("[role='dialog']"), "no sheet");
			await w.shows("[data-providers-sign-in] [data-providers-open]");
			await w.shows("[data-providers-doesnt-work]");
			await w.page.browser.screenshot(join(SHOTS, "mcp-sign-in-phone.png"));
			// The address step is a link to a new tab: the test's own browser step follows its address.
			const opened = await w.page.browser.evaluate<string>(
				`document.querySelector("[data-providers-open]").getAttribute("href")`,
			);
			const returned = await browse(opened);
			// A browser off Pi's machine pastes the address instead of opening it, under "Doesn't work?" (the browser's
			// return to this machine is `sign-in.test.ts`'s).
			await w.page.browser.click("[data-providers-doesnt-work]");
			await w.shows("[data-providers-prompt]");
			await w.page.browser.settled("[data-providers-prompt]");
			await w.page.browser.type("[data-providers-prompt]", returned);
			await w.page.browser.click("[data-providers-submit]");
			await w.shows(`[data-mcp-status="connected"]`);
			assert.ok(await w.gone(`[data-mcp-sign-in="ask"]`), "the sign-in went with the ask");
			await w.shows(`[data-mcp-sign-in="again"]`);
			await w.page.browser.screenshot(join(SHOTS, "mcp-signed-in-phone.png"));
			await w.page.browser.click("[data-mcp-sign-out]");
			await w.shows(`[data-mcp-status="signIn"]`);
			assert.ok(await w.gone("[data-mcp-sign-out]"), "signed out");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
			await oauth.close();
		}
	});
});

describe("a server kept from this Pi's mcp.json, in Settings", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport === PHONE ? "phone" : "desktop";
		it(`shows its address read only with the file's line, and no Delete or Move (${form})`, async () => {
			const http = await httpMcp();
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const server = w.page.server;
				await writeFile(
					join(server.dataDir, "mcp.json"),
					JSON.stringify({ mcpServers: { web: { url: http.url } } }),
				);
				const { config } = (await server.host.registry(ServerRuntime, context)).value;
				await config.check(within("the keeper's report", context));
				await w.probe("settings-thing", { t: thingIdFor(w.pi, McpServerKind, "web"), w: w.pi });
				await w.shows('[data-mcp-kept="pi"]');
				assert.ok(await visible(w, '[data-mcp-kept="pi"]'), "the address and the file's line");
				assert.match(
					await w.page.browser.evaluate(`document.querySelector('[data-mcp-kept="pi"]').textContent`),
					/a\.example|127\.0\.0\.1/,
				);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("input[data-mcp-url]") === null`),
					true,
					"no address field",
				);
				await w.shows("[data-things-kept-line]");
				for (const absent of ["[data-things-delete]", "[data-things-move-open]"])
					assert.equal(
						await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(absent)}) === null`),
						true,
						`no ${absent}`,
					);
				await w.page.browser.screenshot(join(SHOTS, `mcp-kept-${form}.png`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
				await http.close();
			}
		});
	}
});
