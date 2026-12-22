// Real grants through Your settings: each case changes the guest policy on its own Pi.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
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
	thingsStore,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { meOver, press } from "../../../test/page-tools.ts";
import { checkCatalog } from "../../../test/things/catalog.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { ConnectedApps } from "../contract.ts";
import { messages } from "../messages.ts";

it("has a text for every Connected apps message", () => checkCatalog(messages));

const section = '[data-me-section="connected-apps"]';
const apps = 'document.querySelector("[data-mcp-app]")';
const activity = 'document.querySelector("[data-mcp-action]")';
const guests = 'document.querySelector("[data-mcp-guests]")';
const token = `document.querySelector('[data-mcp-value="token"]')`;
const url = `document.querySelector('[data-mcp-value="url"]')`;

async function settings(t: TestContext, role: "owner" | "participant", viewport: Viewport) {
	let workspace!: WorkspaceId;
	const page = await openPage(
		{
			plugins: [TEST_PLACES],
			viewport,
			as: async (server) => {
				const { plugins } = (await server.host.registry(ServerRuntime, ctx)).value;
				const request = { plugins: ["pi.roam-mcp"], on: true };
				assert.equal((await plugins.change({ kind: "switch", request }, ctx)).kind, "delivered");
				const store = await thingsStore(server.host, ctx);
				workspace = await store.makeWorkspace(
					{ workspace: store.pi, kind: Place.name, name: "Design studio", input: {}, by: BY },
					ctx,
				);
				return role === "owner" ? owner(server, ctx) : person(server, { name: "Anna", in: [workspace], role }, ctx);
			},
		},
		ctx,
	);
	const { browser, server } = page;
	t.after(async () => {
		try {
			await browser.leave();
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(ctx);
		}
	});
	const client = await server.client(await owner(server, ctx), ctx);
	const ownerApps = await client.get(ConnectedApps, {}, ctx);
	return { page, browser, workspace, ownerApps };
}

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
		`document.head.appendChild(document.createElement('style')).textContent = '[data-mcp-value="token"] { color: transparent !important }'`,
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
	it("lists it under security, defaults to one read-only workspace, copies only on request and keeps attribution on revoke", async (t) => {
		const { page, browser: b, workspace, ownerApps } = await settings(t, "owner", DESKTOP);
		await page.open(meOver("/"));
		await b.settled("[data-me]");
		await b.wait(`document.querySelector('${section}') !== null`);
		assert.equal(await b.text(`nav > div:has(${section}) > :first-child`), "Sign-ins and security");
		await press({ page }, section);
		await b.wait(`${guests}?.getAttribute('aria-checked') === 'false'`);
		await b.click("[data-mcp-guests]");
		await b.wait(`${guests}?.getAttribute('aria-checked') === 'true'`);
		await pick(page, workspace);
		assert.equal(await b.evaluate(`document.querySelector('[data-mcp-read-only]').ariaChecked`), "true");
		assert.equal(await b.evaluate(`document.querySelector('[data-mcp-below]').ariaChecked`), "false");

		// Record which field was copied, never its value or anything on the system clipboard.
		await b.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: {
			writes: [],
			async writeText(value) {
				this.writes.push(value === ${url}?.textContent ? 'url' : value === ${token}?.textContent ? 'token' : 'other');
			}
		}}); undefined`);
		await b.click("[data-mcp-grant]");
		await b.wait(`${token}?.textContent.length > 0`);
		assert.equal(
			await b.evaluate(
				`[location.href, ...Object.values(localStorage), ...Object.values(sessionStorage)].some(value => value.includes(${token}.textContent))`,
			),
			false,
		);
		const endpoint = `${page.origin}/x/pi.roam-mcp/mcp/${workspace}`;
		assert.equal(await b.evaluate(`${url}.textContent === ${JSON.stringify(endpoint)}`), true);
		assert.deepEqual(await b.evaluate("navigator.clipboard.writes"), []);
		for (const key of ["url", "token"]) {
			const copy = `[data-mcp-copy="${key}"]`;
			await b.click(copy);
			await b.wait(`document.querySelector('${copy}').dataset.copyState === 'copied'`);
		}
		assert.deepEqual(await b.evaluate("navigator.clipboard.writes"), ["url", "token"]);
		await b.wait(`${apps}?.textContent.includes('Design studio')`);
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
		await ownerApps.connect(
			{ label: "Studio notebook", workspace, role: "editor", readOnly: false, descendants: true },
			ctx,
		);
		ownerApps.release();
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
	});

	it("limits a guest's phone choices to their roles, clears the token on Back and permits revocation while paused", async (t) => {
		const { page, browser: b, workspace, ownerApps } = await settings(t, "participant", PHONE);
		await ownerApps.connect(
			{ label: "Owner app", workspace, role: "viewer", readOnly: true, descendants: false },
			ctx,
		);
		await page.open(meOver("/", "connected-apps"));
		await b.settled("[data-me]");
		const paused = `document.body.textContent.includes('Your apps are paused')`;
		await b.wait(paused);
		assert.equal(
			await b.evaluate(`document.querySelector('[data-mcp-guests], [data-mcp-app], [data-mcp-connect]') === null`),
			true,
		);
		await ownerApps.setAllowGuests({ allow: true }, ctx);
		await pick(page, workspace);
		const role = '[data-mcp-role] [role="combobox"]';
		await press({ page }, role);
		await b.settled('[data-open] [data-pick-option="participant"]');
		assert.deepEqual(
			await b.evaluate(`Array.from(document.querySelectorAll('[data-pick-option]'), row => row.dataset.pickOption)`),
			["viewer", "participant"],
		);
		await press({ page }, '[data-pick-option="participant"]');
		await b.wait(`document.querySelector('${role}').textContent === 'Participant'`);
		await b.click("[data-mcp-read-only]");
		await b.click("[data-mcp-below]");
		await b.wait(`document.querySelector('[data-mcp-below]').ariaChecked === 'true'`);
		await b.click("[data-mcp-grant]");
		await b.wait(`${token}?.checkVisibility({ visibilityProperty: true })`);
		assert.equal(
			await b.evaluate(`[${token}, ${url}].every(field => field.getBoundingClientRect().right <= innerWidth)`),
			true,
		);
		await callTool(b);
		await b.back();
		await b.wait(
			`${token} === null && ${apps}?.textContent.includes('Design studio and below') && ${activity}?.textContent.includes('Completed')`,
		);
		assert.match(await b.text("[data-mcp-app]"), /Up to ParticipantLast used/);
		await b.wait(`${activity}.textContent.includes('Design studio')`);
		await ownerApps.setAllowGuests({ allow: false }, ctx);
		ownerApps.release();
		await b.wait(paused);
		await press({ page }, "[data-mcp-revoke]");
		await press({ page }, "[data-things-confirm-go]");
		await b.wait(`${apps} === null`);
	});
});
