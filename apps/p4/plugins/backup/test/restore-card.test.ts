// The owner's restore card (`restore-card.tsx`) in a browser, on the home app of a fresh Pi with every built-in
// plugin: the owner of a new Pi sees it first on Home; choosing their Radius account while the Pi is not signed in to
// Radius says so, and the card stays on where the backup is; a member present in Pi gets no card, nor does the owner
// once a session exists (the Pi is in use). Desktop and phone. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	person,
	type TestServer,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";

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
				const store = await server.host.get(ThingsStore, {}, ctx);
				const top = (await store.workspaces.children.page({ parent: PI_WORKSPACE }, 1, ctx)).items[0];
				assert.ok(top !== undefined, "Pi");
				pi = top.workspace;
				if (who === "owner")
					return { kind: "person", person: (await store.machineOwner({}, ctx)).person, name: "Anna" };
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

describe("the restore card", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`shows a new Pi's owner where a backup may be, and why Radius can't be read yet (${form})`, async () => {
			const { page } = await freshPi(viewport, "owner");
			try {
				const { browser } = page;
				await page.open("/");
				await browser.wait(present("[data-backup-restore-radius]"));
				await browser.click("[data-backup-restore-radius]");
				await browser.wait(
					`document.querySelector("[data-backup-restore]")?.innerText.includes("not signed in to Radius")`,
				);
				assert.equal(await browser.evaluate(present("[data-backup-restore-radius]")), true, "still on where");
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});

		it(`shows nothing to a member, nor to the owner once a session exists (${form})`, async () => {
			const member = await freshPi(viewport, "member");
			try {
				await member.page.open("/");
				await member.page.browser.wait(present("[data-home-app]"));
				assert.equal(await member.page.browser.evaluate(present("[data-backup-restore]")), false, "member");
			} finally {
				await member.page.close(context);
			}
			const owner = await freshPi(viewport, "owner");
			try {
				await aSession(owner.page.server, owner.pi);
				await owner.page.open("/");
				await owner.page.browser.wait(present("[data-home-app]"));
				// The card asks once it holds the backup thing: give it that long before reading.
				await new Promise((resolve) => setTimeout(resolve, 1500));
				assert.equal(await owner.page.browser.evaluate(present("[data-backup-restore]")), false, "in use");
			} finally {
				await owner.page.close(context);
			}
		});
	}
});
