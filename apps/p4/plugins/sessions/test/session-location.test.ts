// Where a session runs (`session-location.tsx`) in a browser on the real server, at the phone's and the desktop's
// widths: the line under the session's title in the coding app reads its folder in the folder picker's words (`~/…`
// below This device's home, This device's folder alone; a folder outside the home as its full path); a press opens it
// whole, read only (the machine and the folder as rows, the full path under them): a sheet on a phone whose Back closes
// it with the address kept, a popover on a desktop. Screenshots go to `SHOTS`. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	MachineV1,
	SessionWorkspace,
	ThisDevice,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";

/** The line under the session's title. */
const LINE = "[data-sessions-where]";

/** A session the owner made in Pi at `folder` of This device; answers Pi's id and the session's. */
async function madeAt(page: OpenedPage, folder: string) {
	return page.server.host.root(async (ctx) => {
		const device = await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(id) => id !== "",
			within("This device", ctx),
		);
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(page.server, ctx)).person;
		const location = { machine: ids.thing(device, MachineV1), folder: ids.folder(folder) };
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Fix deploy", input: { location }, by: { kind: "person", person: by } },
			ctx,
		);
		return { pi, session: workspace };
	}, context);
}

/** The session's page in the coding app. */
function sessionAddress(pi: WorkspaceId, session: WorkspaceId): string {
	return `/w/${pi}/${session}?app=p4.coding.app`;
}

/** The text of the first element `selector` finds, once it is there. */
async function textOf(page: OpenedPage, selector: string): Promise<string> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** A page signed in as the owner at `viewport`. */
async function opened(viewport: Viewport, test: (page: OpenedPage) => Promise<void>) {
	const page = await openPage({ plugins: [], as: owner, viewport }, context);
	try {
		await test(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("where a session runs", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`reads the folder below the home as ~/…, and opens it whole (${look})`, async () => {
			await opened(viewport, async (page) => {
				const { browser } = page;
				const folder = join(page.server.home, "code", "webshop");
				await mkdir(folder, { recursive: true });
				const { pi, session } = await madeAt(page, folder);
				await page.open(sessionAddress(pi, session));
				await browser.wait(`document.querySelector(${JSON.stringify(LINE)})?.textContent === "~/code/webshop"`);
				await browser.screenshot(join(SHOTS, `where-${look}-1-line.png`));
				const address = await browser.evaluate<string>("location.pathname + location.search");
				await browser.click(LINE);
				const whole = viewport.phone ? "[data-sessions-where-sheet]" : "[data-sessions-where-popup]";
				assert.equal(await textOf(page, `${whole} [data-sessions-where-folder]`), folder, "the full path");
				assert.match(await textOf(page, whole), /MachineThis device.*Folder~\/code\/webshop/);
				await browser.screenshot(join(SHOTS, `where-${look}-2-whole.png`));
				if (viewport.phone) await browser.back();
				else await browser.escape();
				await browser.wait(`document.querySelector(${JSON.stringify(whole)}) === null`);
				assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
			});
		});
	}

	it("reads a folder outside the home as its full path", async () => {
		await opened(DESKTOP, async (page) => {
			const outside = dirname(page.server.home);
			const { pi, session } = await madeAt(page, outside);
			await page.open(sessionAddress(pi, session));
			await page.browser.wait(
				`document.querySelector(${JSON.stringify(LINE)})?.textContent === ${JSON.stringify(outside)}`,
			);
		});
	});
});
