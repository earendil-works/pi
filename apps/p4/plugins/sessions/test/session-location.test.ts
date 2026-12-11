// Where a session runs (`session-location.tsx`) in a browser on the real server, at a phone's (400 px) and a desktop's
// (1300 px) widths: the line under the session's title in the coding app reads its folder in the folder picker's
// words (`~/…` below This device's home, This device's folder alone; a folder outside the home as its full path).
// With Configure (the owner) it is the folder picker: a press opens its choices, a pick moves the session's default and
// its main conversation (the agent thing's rows), records the person's recent folder, and the line shows the new place
// at once; a move made elsewhere (the agent thing's `moveLocation` on the server) reaches the line live. Without
// Configure (a Viewer, no Use of the machine: its full path) a press opens it whole, read only (the machine and the
// folder as rows, the full path under them): a sheet on a phone whose Back closes it with the address kept, a popover
// on a desktop. Screenshots go to
// `SHOTS`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	ROOT_CONVERSATION,
	SHOTS,
	type Viewport,
	within,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { SessionWorkspace } from "../contract.ts";
import { AgentStore } from "../store.ts";

/** The read-only line under the session's title (a reader without Configure). */
const LINE = "[data-sessions-where]";

/** The picker's line under the session's title (Configure). */
const PICKER = "[data-coding-session-header] [data-sessions-location]";

/** A phone's and a desktop's widths for the shots. */
const NARROW: Viewport = { ...PHONE, width: 400 };
const WIDE: Viewport = { ...DESKTOP, width: 1300 };

/** A session the owner made in Pi at `folder` of This device; answers Pi's id, the session's and This device's. */
function madeAt(server: OpenedPage["server"], folder: string) {
	return server.host.root(async (ctx) => {
		const device = await until(
			(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
			(id) => id !== "",
			within("This device", ctx),
		);
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const by = (await owner(server, ctx)).person;
		const machine = ids.thing(device, MachineV1);
		const location = { machine, folder: ids.folder(folder) };
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: pi, name: "Fix deploy", input: { location }, by: { kind: "person", person: by } },
			ctx,
		);
		return { pi, session: workspace, machine };
	}, context);
}

/** The session's page in the coding app. */
function sessionAddress(pi: WorkspaceId, session: WorkspaceId): string {
	return `/w/${pi}/${session}?app=pi.coding.app`;
}

/** The text of the first element `selector` finds, once it is there. */
async function textOf(page: OpenedPage, selector: string): Promise<string> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	return page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
}

/** Waits until the first element `selector` finds reads `text`. */
function reads(page: OpenedPage, selector: string, text: string) {
	return page.browser.wait(
		`document.querySelector(${JSON.stringify(selector)})?.textContent === ${JSON.stringify(text)}`,
	);
}

/** The session's agent thing's rows on the server: its own location and its main conversation's. */
async function stored(server: OpenedPage["server"], session: WorkspaceId) {
	const agents = await server.host.get(AgentStore, {}, context);
	const [row] = (await agents.agents.ofSession.page({ session: sessionOf(session) }, 1, context)).items;
	const own = (await agents.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 10, context)).items;
	return {
		agentThing: row!.agentThing,
		location: row!.location?.folder,
		main: own.find(({ conversation }) => conversation === ROOT_CONVERSATION)?.location?.folder,
	};
}

/** A page at `viewport` signed in as `as`, for `test`. */
async function opened(
	viewport: Viewport,
	as: Parameters<typeof openPage>[0]["as"],
	test: (page: OpenedPage) => Promise<void>,
) {
	const page = await openPage({ plugins: [], as, viewport }, context);
	try {
		await test(page);
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("where a session runs", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [NARROW, WIDE]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`opens the folder picker with Configure: a pick moves the session and its main conversation (${look})`, async () => {
			await opened(viewport, owner, async (page) => {
				const { browser } = page;
				const folder = join(page.server.home, "code", "webshop");
				await mkdir(folder, { recursive: true });
				const { pi, session, machine } = await madeAt(page.server, folder);
				await page.open(sessionAddress(pi, session));
				await reads(page, PICKER, "~/code/webshop");
				await browser.screenshot(join(SHOTS, `where-${look}-1-line.png`));
				await browser.click(PICKER);
				await browser.wait(`document.querySelector("[data-sessions-location-home]:not([disabled])") !== null`);
				// The popover drawn whole (its opening transition done) before the shot.
				if (!viewport.phone)
					await browser.wait(
						`getComputedStyle(document.querySelector("[data-sessions-location-popup]")).opacity === "1"`,
					);
				await browser.screenshot(join(SHOTS, `where-${look}-2-picker.png`));
				await browser.click("[data-sessions-location-home]");
				await reads(page, PICKER, "~");
				const home = page.server.home;
				await eventually(
					() => stored(page.server, session),
					(now) => now.location === home && now.main === home,
				);
				const by = (await owner(page.server, context)).person;
				const agents = await page.server.host.get(AgentStore, {}, context);
				assert.ok(
					(await agents.recent.ofMachine.page({ person: by, machine }, 10, context)).items.includes(
						ids.folder(home),
					),
					"the person's move is their recent folder",
				);
				await browser.screenshot(join(SHOTS, `where-${look}-3-moved.png`));
			});
		});
	}

	it("follows a move made elsewhere, live", async () => {
		await opened(WIDE, owner, async (page) => {
			const folder = join(page.server.home, "code", "webshop");
			await mkdir(folder, { recursive: true });
			const { pi, session, machine } = await madeAt(page.server, folder);
			await page.open(sessionAddress(pi, session));
			await reads(page, PICKER, "~/code/webshop");
			const { agentThing } = await stored(page.server, session);
			const agents = await page.server.host.get(AgentStore, {}, context);
			const elsewhere = { machine, folder: ids.folder(join(page.server.home, "elsewhere")) };
			await agents.moveLocation({ agentThing, conversation: ROOT_CONVERSATION, location: elsewhere }, context);
			await reads(page, PICKER, "~/elsewhere");
		});
	});

	for (const viewport of [NARROW, WIDE]) {
		const look = viewport.phone ? "phone" : "desktop";
		// A Viewer has no Use of the machine: its home stays unknown to them, so the folder reads as its full path.
		it(`opens it whole, read only, without Configure (${look})`, async () => {
			let made: Awaited<ReturnType<typeof madeAt>> | undefined;
			let folder = "";
			const viewer = async (server: OpenedPage["server"], ctx: typeof context) => {
				folder = join(server.home, "code", "webshop");
				await mkdir(folder, { recursive: true });
				made = await madeAt(server, folder);
				return person(server, { name: "Kim", in: [made.session], role: "viewer" }, ctx);
			};
			await opened(viewport, viewer, async (page) => {
				const { browser } = page;
				await page.open(sessionAddress(made!.pi, made!.session));
				await reads(page, LINE, folder);
				assert.ok(
					await browser.evaluate(`document.querySelector(${JSON.stringify(PICKER)}) === null`),
					"no picker",
				);
				const address = await browser.evaluate<string>("location.pathname + location.search");
				await browser.click(LINE);
				const whole = "[data-sessions-where-popup]";
				assert.equal(await textOf(page, `${whole} [data-sessions-where-folder]`), folder, "the full path");
				assert.match(await textOf(page, whole), /MachineThis device.*Folder/);
				await browser.screenshot(join(SHOTS, `where-${look}-4-read-only.png`));
				if (viewport.phone) await browser.back();
				else await browser.escape();
				await browser.wait(`document.querySelector(${JSON.stringify(whole)}) === null`);
				assert.equal(await browser.evaluate<string>("location.pathname + location.search"), address);
			});
		});
	}

	it("reads a folder outside the home as its full path", async () => {
		await opened(WIDE, owner, async (page) => {
			const outside = dirname(page.server.home);
			const { pi, session } = await madeAt(page.server, outside);
			await page.open(sessionAddress(pi, session));
			await reads(page, PICKER, outside);
		});
	});
});
