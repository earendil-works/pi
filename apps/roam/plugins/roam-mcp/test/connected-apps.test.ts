// Real grants through Your settings: each case changes the guest policy on its own Pi.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	Place,
	person,
	TEST_PLACES,
	type TestServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { meOver, press } from "../../../test/page-tools.ts";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { ConnectedApps } from "../contract.ts";
import { messages } from "../messages.ts";

it("has a text for every Connected apps message", () => checkCatalog(messages));

async function start(server: TestServer) {
	const plugins = (await server.host.registry(ServerRuntime, ctx)).value.plugins;
	const result = await plugins.change({ kind: "switch", request: { plugins: ["pi.roam-mcp"], on: true } }, ctx);
	assert.equal(result.kind, "delivered");
	const store = await thingsStore(server.host, ctx);
	return store.makeWorkspace({ workspace: store.pi, kind: Place.name, name: "Design studio", input: {}, by: BY }, ctx);
}

const section = '[data-me-section="connected-apps"]';
const apps = 'document.querySelector("[data-mcp-app]")';
const activity = 'document.querySelector("[data-mcp-action]")';
const guests = 'document.querySelector("[data-mcp-guests]")';
const token = 'document.querySelector("[data-mcp-token]")';
const url = 'document.querySelector("[data-mcp-url]")';

async function pick(page: OpenedPage, workspace: WorkspaceId) {
	const { browser } = page;
	await press({ page }, "[data-mcp-connect]");
	await browser.settled("[data-sheet-frame]");
	await browser.type("[data-mcp-name]", "Studio notebook");
	await press({ page }, "[data-mcp-workspaces]");
	await press({ page }, `[data-mcp-workspace="${workspace}"]`);
	await browser.wait(`document.querySelector("[data-mcp-workspaces]")?.textContent.includes("Design studio")`);
	// Keep credentials out of browser diagnostics if the case times out on the setup step.
	await browser.evaluate(
		`document.head.appendChild(document.createElement('style')).textContent = '[data-mcp-token] { color: transparent !important }'`,
	);
}

// The credential never crosses into the test process, even in assertion failures.
async function callTool(browser: Browser) {
	const outcome = await browser.evaluate(`fetch(${url}.textContent, {
		method: "POST",
		headers: { Authorization: "Bearer " + ${token}.textContent, "Content-Type": "application/json" },
		body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "pi__things__workspace__things", arguments: {} } })
	}).then(async response => {
		if (!response.ok) return response.status;
		const reply = await response.json();
		return reply.error?.code ?? (reply.result?.isError ? "failed" : "completed");
	})`);
	assert.equal(outcome, "completed");
}

describe("Connected apps", { skip: BROWSER_SKIP }, () => {
	it("lists it under security, defaults to one read-only workspace, copies only on request and keeps attribution on revoke", async () => {
		let workspace: WorkspaceId;
		const page = await openPage(
			{
				plugins: [TEST_PLACES],
				viewport: DESKTOP,
				as: async (server) => {
					workspace = await start(server);
					return owner(server, ctx);
				},
			},
			ctx,
		);
		const b = page.browser;
		try {
			await page.open(meOver("/"));
			await b.settled("[data-me]");
			await b.wait(`document.querySelector('${section}') !== null`);
			assert.equal(
				await b.evaluate(`document.querySelector('${section}').closest('nav > div').firstElementChild.textContent`),
				"Sign-ins and security",
			);
			await press({ page }, section);
			await b.wait(`${guests}?.getAttribute('aria-checked') === 'false'`);
			await b.click("[data-mcp-guests]");
			await b.wait(`${guests}?.getAttribute('aria-checked') === 'true'`);
			await pick(page, workspace!);
			assert.equal(
				await b.evaluate(`document.querySelector('[data-mcp-read-only]').getAttribute('aria-checked')`),
				"true",
			);
			assert.equal(
				await b.evaluate(`document.querySelector('[data-mcp-below]').getAttribute('aria-checked')`),
				"false",
			);
			// Don't send credentials to the system clipboard, even on a test machine.
			await b.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: {
				last: 'no automatic copy', async readText() { return this.last }, async writeText(value) { this.last = value }
			}}); undefined`);
			await b.click("[data-mcp-grant]");
			await b.wait(`${token}?.textContent.length > 0`);
			assert.equal(
				await b.evaluate(
					`[location.href, ...Object.values(localStorage), ...Object.values(sessionStorage)].some(value => value.includes(${token}.textContent))`,
				),
				false,
			);
			assert.equal(
				await b.evaluate(
					`${url}.textContent === ${JSON.stringify(`${page.origin}/x/pi.roam-mcp/mcp/${workspace!}`)}`,
				),
				true,
			);
			assert.equal(
				await b.evaluate(`navigator.clipboard.readText().then(value => value === 'no automatic copy')`),
				true,
			);
			await b.click("[data-mcp-copy-url]");
			await b.wait(`document.querySelector('[data-mcp-copy-url]')?.dataset.copyState === 'copied'`);
			assert.equal(
				await b.evaluate(`navigator.clipboard.readText().then(value => value === ${url}.textContent)`),
				true,
			);
			await b.click("[data-mcp-copy-token]");
			await b.wait(`document.querySelector('[data-mcp-copy-token]')?.dataset.copyState === 'copied'`);
			assert.equal(
				await b.evaluate(`navigator.clipboard.readText().then(value => value === ${token}.textContent)`),
				true,
			);
			await b.evaluate(`navigator.clipboard.writeText("")`);
			await b.wait(`${apps}?.textContent.includes('Never used')`);
			const app = await b.evaluate<string>(`${apps}.dataset.mcpApp`);
			const name = `Studio notebook #${app.slice(-6)}`;
			assert.equal(await b.text("[data-mcp-app]"), `${name}Design studioUp to Viewer · Read onlyNever used`);
			await callTool(b);
			await b.click("[data-mcp-done]");
			await b.wait(
				`${token} === null && ${activity}?.textContent.includes('Completed') && ${apps}?.textContent.includes('Last used')`,
			);
			await b.wait(`${activity}.textContent.includes('Design studio')`);
			// Even two authorizations with the same name stay distinguishable, including after revocation.
			const client = await page.server.client(page.as, ctx);
			const settings = await client.get(ConnectedApps, {}, ctx);
			await settings.connect(
				{ label: "Studio notebook", workspace: workspace!, role: "editor", readOnly: false, descendants: true },
				ctx,
			);
			await settings.release();
			await b.wait(`document.querySelectorAll('[data-mcp-app]').length === 2`);
			const second = await b.evaluate<string>(
				`document.querySelector('[data-mcp-app]:not([data-mcp-app="${app}"])').dataset.mcpApp`,
			);
			const other = `Studio notebook #${second.slice(-6)}`;
			assert.notEqual(name, other);
			const revoke = `[data-mcp-revoke="${app}"]`;
			await b.click(revoke);
			await b.settled("[data-things-confirm-popover]");
			assert.ok((await b.text("[data-things-confirm-popover]")).includes(name));
			await b.click("[data-things-confirm-cancel]");
			await b.click(revoke);
			await b.click("[data-things-confirm-go]");
			await b.wait(`document.querySelectorAll('[data-mcp-app]').length === 1`);
			assert.ok((await b.text("[data-mcp-app]")).startsWith(other));
			assert.ok((await b.text("[data-mcp-action]")).startsWith(`${name}pi__things__workspace__things`));
			await b.leave();
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(ctx);
		}
	});

	it("limits a guest's phone choices to their roles, clears the token on Back and permits revocation while paused", async () => {
		let workspace: WorkspaceId;
		const page = await openPage(
			{
				plugins: [TEST_PLACES],
				viewport: PHONE,
				as: async (server) => {
					workspace = await start(server);
					return person(server, { name: "Anna", in: [workspace], role: "participant" }, ctx);
				},
			},
			ctx,
		);
		const b = page.browser;
		try {
			const client = await page.server.client(await owner(page.server, ctx), ctx);
			const policy = await client.get(ConnectedApps, {}, ctx);
			await policy.connect(
				{ label: "Owner app", workspace: workspace!, role: "viewer", readOnly: true, descendants: false },
				ctx,
			);
			await page.open(meOver("/", "connected-apps"));
			await b.settled("[data-me]");
			await b.wait(`document.body.textContent.includes('Your apps are paused')`);
			assert.equal(
				await b.evaluate(
					`${guests} === null && ${apps} === null && document.querySelector('[data-mcp-connect]') === null`,
				),
				true,
			);
			await policy.setAllowGuests({ allow: true }, ctx);
			await pick(page, workspace!);
			await press({ page }, '[data-mcp-role] [role="combobox"]');
			await b.settled('[data-open] [data-pick-option="participant"]');
			assert.deepEqual(
				await b.evaluate(
					`Array.from(document.querySelectorAll('[data-pick-option]'), row => row.dataset.pickOption)`,
				),
				["viewer", "participant"],
			);
			await press({ page }, '[data-pick-option="participant"]');
			await b.wait(`document.querySelector('[data-mcp-role] [role="combobox"]').textContent === 'Participant'`);
			await b.click("[data-mcp-read-only]");
			await b.click("[data-mcp-below]");
			await b.wait(`document.querySelector('[data-mcp-below]').getAttribute('aria-checked') === 'true'`);
			await b.click("[data-mcp-grant]");
			await b.wait(`${token}?.checkVisibility({ visibilityProperty: true })`);
			assert.equal(
				await b.evaluate(
					`${token}.getBoundingClientRect().right <= innerWidth && ${url}.getBoundingClientRect().right <= innerWidth`,
				),
				true,
			);
			await callTool(b);
			await b.back();
			await b.wait(
				`${token} === null && ${apps}?.textContent.includes('Design studio and below') && ${activity}?.textContent.includes('Completed')`,
			);
			assert.match(await b.evaluate<string>(`${apps}.textContent`), /Up to ParticipantLast used/);
			await b.wait(`${activity}.textContent.includes('Design studio')`);
			await policy.setAllowGuests({ allow: false }, ctx);
			await b.wait(`document.body.textContent.includes('Your apps are paused')`);
			await press({ page }, "[data-mcp-revoke]");
			await press({ page }, "[data-things-confirm-go]");
			await b.wait(`${apps} === null`);
			await policy.release();
			await b.leave();
			assert.deepEqual(b.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(ctx);
		}
	});
});
