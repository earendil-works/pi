// The owner's restore (`restore-card.tsx`) in a browser, in the home app of a fresh Pi with every built-in plugin: the
// owner of a new Pi opens it from Home's "Restore it from a backup" (past the intro), where the backup is a folder (its
// picker) or the Pi's Radius account, signed out here: choosing it offers Sign in to Radius; Add a machine opens the
// add sheet; a member present in Pi gets none, and once a session exists (the Pi is in use) Home offers no restore. The
// owner's on a phone, the ones not shown on a desktop (one run each: they assert the same at both widths). Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	type TestServer,
	thingsStore,
} from "@earendil-works/p4/v1/testing";

/** Who makes the test's session. */
const BY = { kind: "plugin", plugin: ids.plugin("p4-test-restore-card") } as const;

/** A fresh Pi's page signed in as its owner, or as Leo, a member present in Pi; with Pi's id. */
async function freshPi(
	viewport: typeof DESKTOP,
	who: "owner" | "member",
): Promise<{ readonly page: OpenedPage; readonly pi: WorkspaceId }> {
	let pi = PI_WORKSPACE;
	const page = await openPage(
		{
			plugins: [],
			viewport,
			as: async (server, ctx) => {
				const store = await thingsStore(server.host, ctx);
				const top = (await store.children(PI_WORKSPACE, ctx))[0];
				assert.ok(top !== undefined, "Pi");
				pi = top.workspace;
				if (who === "owner")
					return { kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" };
				return person(server, { name: "Leo", in: [pi] }, ctx);
			},
		},
		context,
	);
	return { page, pi };
}

/** Makes a session in Pi `pi`, as the test's own server code: the Pi is in use. */
async function aSession(server: TestServer, pi: WorkspaceId): Promise<void> {
	await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { model: null, location: null };
		await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "work", input, by: BY }, ctx);
	}, context);
}

/** Whether `selector` matches, as a page script. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}

/** Opens `/`, past the intro when it plays (a key skips it). */
async function openHome(page: OpenedPage): Promise<void> {
	const { browser } = page;
	await page.open("/");
	await browser.wait(`${present("[data-home-intro]")} || ${present("[data-home-view='skip']")}`);
	if (await browser.evaluate<boolean>(present("[data-home-intro]")))
		await browser.evaluate(`dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
	await browser.wait(`!${present("[data-home-intro]")}`);
}

describe("the restore card", { skip: BROWSER_SKIP }, () => {
	it("shows a new Pi's owner where a backup may be, Radius with its sign-in while the Pi is signed out (phone)", async () => {
		const { page } = await freshPi(PHONE, "owner");
		try {
			const { browser } = page;
			await openHome(page);
			await browser.wait(present("[data-restore-offer] button"));
			// Pressed in the page: the offer still rises into place, where a press at its place would miss.
			await browser.evaluate(`document.querySelector("[data-restore-offer] button").click()`);
			await browser.wait(present("[data-backup-restore] [data-sessions-location]"));
			assert.equal(await browser.evaluate(present("[data-backup-restore-sign-in]")), false, "a folder first");
			// Pressed in the page: the sheet may still be sliding up, where a press at its place would miss.
			await browser.evaluate(`document.querySelector("[data-backup-restore-radius]").click()`);
			await browser.wait(present("[data-backup-restore-sign-in='rest']"));
			assert.equal(await browser.evaluate(present("[data-sessions-location]")), false, "no folder for Radius");
			await browser.evaluate(`document.querySelector("[data-backup-restore-source='folder']").click()`);
			await browser.wait(present("[data-backup-restore-add-machine]"));
			// The restore act is a sheet of its own on a phone: the add sheet is one more dialog.
			const dialogs = await browser.evaluate<number>(`document.querySelectorAll("[role=dialog]").length`);
			await browser.evaluate(`document.querySelector("[data-backup-restore-add-machine]").click()`);
			await browser.wait(`document.querySelectorAll("[role=dialog]").length === ${dialogs + 1}`);
			await browser.evaluate(
				`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`,
			);
			await browser.wait(`document.querySelectorAll("[role=dialog]").length === ${dialogs}`);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("shows nothing to a member, nor to the owner once a session exists (desktop)", async () => {
		const member = await freshPi(DESKTOP, "member");
		try {
			await member.page.open("/");
			await member.page.browser.wait(present("[data-home-app]"));
			assert.equal(await member.page.browser.evaluate(present("[data-backup-restore]")), false, "member");
		} finally {
			await member.page.close(context);
		}
		const owner = await freshPi(DESKTOP, "owner");
		try {
			await aSession(owner.page.server, owner.pi);
			await openHome(owner.page);
			await owner.page.browser.wait(present("[data-app-tile='coding']"));
			// The offer draws nothing until `isNew` answers, so nothing on the page marks the answer: a second is many
			// round trips on the test server (the new Pi's offer shows well within it in the case above).
			await new Promise((resolve) => setTimeout(resolve, 1000));
			assert.equal(await owner.page.browser.evaluate(present("[data-restore-offer]")), false, "no offer in use");
			assert.equal(await owner.page.browser.evaluate(present("[data-backup-restore]")), false, "in use");
		} finally {
			await owner.page.close(context);
		}
	});
});
