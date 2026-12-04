// The Tabs app in a browser, signed in as the machine's owner over Pi > Radius (a plain workspace with the session Fix
// CI) and the session Loose ends in Pi, a test model provider in Pi: the rail shows every session as a tab; a message
// written on Pi's new-session screen makes a session, shows it and sends the message as its first; a message pointing
// at a workspace (an `@` pill) starts its session there; a closed tab is found again by Reopen. Each case on a
// desktop and a phone, with no error on the page or the server. With `P4_SHOTS=<dir>`, it keeps a screenshot of each.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../plugins/things/contract.server.ts";

/** The plugin's directory: loaded beside the built-in plugins, as a Pi's own plugins are. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** Who writes the world's rows. */
const BY: Source = { kind: "plugin", plugin: "test" };

/** The world's page and ids. */
type TabsWorld = {
	readonly page: OpenedPage;
	readonly pi: string;
	readonly radius: string;
	readonly fixCi: string;
	readonly loose: string;
	close(): Promise<void>;
};

/** Opens the world (see the file's head) at `viewport`, its model provider in Pi or only in Radius. */
async function tabsWorld(viewport: Viewport, provider: "pi" | "radius" = "pi"): Promise<TabsWorld> {
	const ids = { pi: "", radius: "", fixCi: "", loose: "", owner: "" };
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, ROOT],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					ids.pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
					const make = (kind: string, workspace: string, name: string) =>
						store.makeWorkspace({ kind, workspace, name, input: {}, by: BY }, ctx);
					ids.radius = await make("things.plain", ids.pi, "Radius");
					ids.fixCi = await make("sessions.session", ids.radius, "Fix CI");
					ids.loose = await make("sessions.session", ids.pi, "Loose ends");
					ids.owner = (await store.machineOwner({}, ctx)).person;
					return { kind: "person", id: ids.owner, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await testModelProvider(
		page.server,
		{ workspace: ids.pi, by: { kind: "person", id: ids.owner, name: "Anna" } },
		context,
	);
	return { page, ...ids, close: () => page.close(context) };
}

/** Waits until `selector` matches an element that is visible on the page. */
async function shows(page: OpenedPage, selector: string): Promise<void> {
	await page.browser.wait(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/** Keeps a screenshot named `name` where `P4_SHOTS` says. */
async function shot(page: OpenedPage, name: string): Promise<void> {
	const dir = process.env.P4_SHOTS;
	if (dir !== undefined) await page.browser.screenshot(`${dir}/${name}.png`);
}

/** Opens the rail: on a phone its drawer (the start shows it under the screen). */
async function railOpen(page: OpenedPage, viewport: Viewport): Promise<void> {
	if (!viewport.phone) return;
	if (await page.browser.evaluate<boolean>(`document.querySelector("[data-roam-tabs-rail-open]") !== null`)) {
		await page.browser.click("[data-roam-tabs-rail-open]");
		await shows(page, "[data-roam-tabs-drawer]");
	}
}

describe("the Tabs app", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows every session as a tab and starts a session from Pi's screen (${form})`, async () => {
			const w = await tabsWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(`/w/${w.pi}?app=roam-tabs.app`);
				await shows(w.page, `[data-roam-tabs-tab="${w.fixCi}"]`);
				await shows(w.page, `[data-roam-tabs-tab="${w.loose}"]`);
				await shows(w.page, "[data-roam-tabs-new-chat] [data-message]");
				await shot(w.page, `start-${form}`);
				await browser.type("[data-roam-tabs-new-chat] [data-message]", "Plan the release");
				await browser.click("[data-roam-tabs-new-chat] [data-composer-send]");
				await shows(w.page, "[data-roam-tabs-session]");
				await browser.wait(
					`document.querySelector("[data-transcript-user]")?.textContent.includes("Plan the release") === true`,
				);
				// No defaults name a model: the first one offered answers.
				await browser.wait(`document.querySelector("[data-transcript-answer]") !== null`);
				const made = await browser.evaluate<string>(
					`document.querySelector("[data-roam-tabs-session]").dataset.roamTabsSession`,
				);
				assert.notEqual(made, w.fixCi);
				await railOpen(w.page, viewport);
				await shows(w.page, `[data-roam-tabs-tab="${made}"]`);
				await shot(w.page, `session-${form}`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`starts a session where an @ pill points (${form})`, async () => {
			const w = await tabsWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(`/w/${w.pi}?app=roam-tabs.app`);
				await shows(w.page, "[data-roam-tabs-new-chat] [data-message]");
				await browser.type("[data-roam-tabs-new-chat] [data-message]", "look at @Rad");
				await shows(w.page, '[data-suggestions] [data-suggestion="Radius"]');
				await shot(w.page, `mention-${form}`);
				await browser.click('[data-suggestion="Radius"]');
				await shows(w.page, '[data-message] [data-chip-kind="ref"]');
				await browser.click("[data-roam-tabs-new-chat] [data-composer-send]");
				await shows(w.page, "[data-roam-tabs-session]");
				// The sent message shows the pill again, never the tag.
				await shows(w.page, '[data-transcript-user] [data-chip-kind="ref"]');
				assert.ok(
					!(
						await browser.evaluate<string>(`document.querySelector("[data-transcript-user]").textContent`)
					).includes("<workspace"),
				);
				// Its address is below Radius.
				await browser.wait(`location.pathname.includes(${JSON.stringify(`/${w.radius}/`)})`);
				await shot(w.page, `pointed-${form}`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`groups the tabs by workspace, opens a workspace's tab, and sets a session up by hand (${form})`, async () => {
			const w = await tabsWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(`/w/${w.pi}?app=roam-tabs.app`);
				await shows(w.page, `[data-roam-tabs-tab="${w.fixCi}"]`);
				await browser.click('[data-roam-tabs-rail] [role="group"] button:last-child');
				await shows(w.page, `[data-roam-tabs-group="${w.radius}"] [data-roam-tabs-tab="${w.fixCi}"]`);
				await shot(w.page, `grouped-${form}`);
				await browser.click(`[data-roam-tabs-group="${w.radius}"] button`);
				await shows(w.page, `[data-roam-tabs-workspace="${w.radius}"]`);
				await shot(w.page, `workspace-${form}`);
				await railOpen(w.page, viewport);
				await browser.click(`[data-roam-tabs-tab="${w.fixCi}"] a`);
				await shows(w.page, `[data-roam-tabs-session="${w.fixCi}"] [data-roam-tabs-unconfigured]`);
				await browser.wait(`document.querySelector("[data-roam-tabs-drawer]") === null`);
				await browser.click("[data-roam-tabs-setup-toggle]");
				await shows(w.page, "[data-roam-tabs-setup]");
				await browser.click('[data-roam-tabs-setup] [role="group"] button:last-child');
				// Set by hand, the session is configured: the warning goes.
				await browser.wait(`document.querySelector("[data-roam-tabs-unconfigured]") === null`);
				await shows(w.page, "[data-roam-tabs-report-to]");
				await shot(w.page, `setup-${form}`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`refuses to start a session where no model reaches, keeping the message (${form})`, async () => {
			const w = await tabsWorld(viewport, "radius");
			try {
				const { browser } = w.page;
				await w.page.open(`/w/${w.pi}?app=roam-tabs.app`);
				await shows(w.page, "[data-roam-tabs-new-chat] [data-message]");
				await browser.type("[data-roam-tabs-new-chat] [data-message]", "Plan the release");
				await browser.click("[data-roam-tabs-new-chat] [data-composer-send]");
				await browser.wait(`document.body.textContent.includes("No model reaches this workspace")`);
				await browser.wait(
					`document.querySelector("[data-roam-tabs-new-chat] [data-message]").textContent.includes("Plan the release")`,
				);
				assert.equal(
					await browser.evaluate<boolean>(`document.querySelector("[data-roam-tabs-session]") === null`),
					true,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`closes a tab and finds it again with Reopen (${form})`, async () => {
			const w = await tabsWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(`/w/${w.pi}?app=roam-tabs.app`);
				const tab = `[data-roam-tabs-tab="${w.loose}"]`;
				await shows(w.page, tab);
				await browser.click(`${tab} [data-roam-tabs-close]`);
				await browser.wait(`document.querySelector(${JSON.stringify(tab)}) === null`);
				await browser.click("[data-roam-tabs-reopen]");
				await shows(w.page, `[data-roam-tabs-hit="${w.loose}"]`);
				await shot(w.page, `reopen-${form}`);
				await browser.click(`[data-roam-tabs-hit="${w.loose}"]`);
				await shows(w.page, `[data-roam-tabs-session="${w.loose}"]`);
				// The pick navigated from the sheet, which closes as the page lands: ☰ is under it until it is gone.
				await browser.wait(`document.querySelector("[data-roam-tabs-reopen-sheet]") === null`);
				await railOpen(w.page, viewport);
				await shows(w.page, tab);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
