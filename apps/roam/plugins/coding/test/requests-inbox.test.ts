// The Coding Inbox in Chromium, using a fresh Things store and questions raised by the test server.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	Question,
	Request,
	type RequestId,
	RequestInbox,
	SessionRequestWrites,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	Place,
	ROOT_CONVERSATION,
	SHOTS,
	TEST_PLACES,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { AskElevation, ThingRequest } from "@earendil-works/pi-roam/v1/worker";
import { historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";
import { Review } from "../../../test/plugins/request-raise-probe/contract.ts";
import { eventually } from "../../../test/until.ts";

const ENTRY = "[data-coding-inbox-entry]";
const BADGE = "[data-coding-inbox-badge]";
const COLLAPSE = "[data-coding-rail-collapse]";
const COUNT = "[data-coding-inbox-count]";
const EMPTY = "[data-coding-inbox-empty]";
const RAIL = "[data-coding-rail-open]";
const DRAWER = "[data-coding-drawer]";
const DETAIL = "[data-coding-inbox-detail]";
const SUBTITLE = `${DETAIL} [data-coding-inbox-subtitle]`;
const BYLINE = `${DETAIL} [data-coding-inbox-byline]`;
const EXPAND = `${DETAIL} button[data-coding-inbox-expand]`;
const PREVIOUS = "[data-coding-inbox-previous]";
const NEXT = "[data-coding-inbox-next]";
const HANDLE = "[data-things-drawer-handle]";
const ANSWER = `${DETAIL} [type=submit]`;
const requestFrame = (phone: boolean) => (phone ? '[data-sheet-frame="drawer"]' : "[data-request-pane]");
const visible = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`;
const absent = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;
const label = (selector: string, value: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.getAttribute("aria-label") === ${JSON.stringify(value)}`;
const at = (path: string) => `(location.pathname + location.search) === ${JSON.stringify(path)}`;

// Each committed card refreshes the Inbox. Finish placing them before measuring the request detail.
async function waitForCard(page: OpenedPage, request: RequestId) {
	await page.server.host.root(
		async (ctx) => {
			const view = withTicks(await ctx.get(Request, { request }), "view");
			assert.ok(view);
			await eventually(async () => assert.ok((await view.read({}, ctx)).conversation?.entry));
		},
		context,
		{ principal: page.as },
	);
}

async function checkSessionLink(browser: Browser, phone: boolean) {
	await browser.wait(`${visible(`${SUBTITLE} time`)} && ${visible(`${SUBTITLE} a`)}`);
	assert.equal(await browser.text(`${SUBTITLE} a`), "Open in session");
	const title = await browser.box(BYLINE);
	const link = await browser.box(`${SUBTITLE} a`);
	const prompt = await browser.box(`${DETAIL} h2`);
	assert.ok(link.y >= title.y + title.height && link.y + link.height <= prompt.y, "The link fits below the title");
	if (phone) {
		assert.ok(link.height >= 24 && link.width >= 24, "Open in session has a phone-sized target");
		assert.ok(
			await browser.evaluate(
				`document.elementFromPoint(${link.x + link.width / 2}, ${link.y + link.height - 1})?.matches('${SUBTITLE} a')`,
			),
			"The space below the link text is tappable",
		);
	}
}

describe("Coding Inbox in Chromium", { skip: BROWSER_SKIP }, () => {
	it("keeps registered icons and the same detail order across request types and screen sizes", async (test) => {
		const probe = fileURLToPath(new URL("../../../test/plugins/request-raise-probe/", import.meta.url));
		const page = await openPage({ plugins: [probe], as: owner, viewport: DESKTOP, colorScheme: "dark" }, context);
		test.after(() => page.close(context));
		const { browser, server } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "plugin", plugin: ids.plugin("test.requests-inbox") } as const;
		const raise = async (name: string, type: string, input: JsonValue, why: string, workspace?: WorkspaceId) => {
			const session = sessionOf(
				await store.makeWorkspace(
					{ workspace: store.pi, kind: SessionWorkspace.name, name, input: {}, by },
					context,
				),
			);
			const { request } = await server.host.root(
				async (ctx) =>
					(await ctx.get(SessionRequestWrites, { session })).raise(
						{
							type,
							workspace,
							input,
							why,
							origin: { conversation: ROOT_CONVERSATION, toolCall: "request" },
							invocation: "1",
						},
						ctx,
					),
				context,
				{ principal: { kind: "worker", session } },
			);
			await waitForCard(page, request);
			return `[data-coding-inbox-item="${request}"]`;
		};
		const question = await raise(
			"Trip planning",
			Question.name,
			{ question: "Should we stay in the city or closer to the trails?" },
			"The last train back from the park leaves at 6 pm.",
		);
		const role = await raise(
			"Update the shared project timeline and check for scheduling conflicts",
			AskElevation.name,
			{},
			"I need to update the milestones in the shared plan.",
			store.pi,
		);
		const review = await raise(
			"Review the launch notes for the new onboarding flow and the latest changes to search before publication",
			Review.name,
			{ subject: "Are the release notes ready to publish?" },
			"The draft includes the new onboarding flow and the changes to search.",
		);
		const make = await raise(
			"Release dashboard",
			ThingRequest.name,
			{ kind: WidgetKind.name, prefill: { name: "Release summary", input: { html: "<h1>April release</h1>" } } },
			"Keep the latest release notes together for review.",
		);
		const signIn = await raise(
			"Issue triage",
			"pi.mcp.sign-in",
			{ server: ids.thing("removed-server"), workspace: store.pi },
			"I need to read the issues assigned to you.",
		);
		await page.open(pathTo([store.pi], "/-/~inbox?app=pi.coding.app"));
		const mark = '[data-coding-inbox-icon][aria-hidden="true"]';
		for (const viewport of [DESKTOP, PHONE]) {
			await browser.size(viewport);
			await browser.wait(visible(`${review} ${mark} [data-review-icon]`));
			await browser.wait(visible(`${role} ${mark} svg`));
			await browser.wait(visible(`${question} ${mark} svg`));
			assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
			await browser.screenshot(join(SHOTS, `coding-inbox-types-${viewport.phone ? "phone" : "desktop"}.png`));
		}
		for (const [item, part, name] of [
			[review, "[data-review-icon]", "review"],
			[role, "[data-role-request-beneficiary]", "role"],
			[make, "textarea", "make"],
			[signIn, "[data-mcp-sign-in-unavailable]", "sign-in"],
		] as const) {
			await browser.size(DESKTOP);
			await browser.wait(visible(`${item} [data-coding-inbox-row]`));
			await browser.click(`${item} [data-coding-inbox-row]`);
			for (const viewport of [DESKTOP, PHONE]) {
				await browser.size(viewport);
				const frame = requestFrame(viewport.phone);
				await browser.wait(visible(`${frame} ${DETAIL} ${part}`));
				if (item === review && viewport.phone) await browser.wait(visible(EXPAND));
				await browser.settled(frame);
				await checkSessionLink(browser, viewport.phone);
				assert.ok(
					await browser.evaluate(
						`document.querySelector('${DETAIL}').scrollWidth <= document.querySelector('${DETAIL}').clientWidth`,
					),
				);
				await browser.screenshot(join(SHOTS, `coding-inbox-${name}-${viewport.phone ? "phone" : "desktop"}.png`));
			}
			await browser.back();
			await browser.wait(absent(DETAIL));
		}
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	});

	it("offers Open in session and Decline on both layouts and advances the desktop pane after an answer", async (test) => {
		const page = await openPage({ plugins: [TEST_PLACES], as: owner, viewport: DESKTOP }, context);
		test.after(() => page.close(context));
		const { browser, server } = page;
		const store = await thingsStore(server.host, context);
		const by = { kind: "plugin", plugin: ids.plugin("test.requests-inbox") } as const;
		const workspace = await store.makeWorkspace(
			{ workspace: store.pi, kind: Place.name, name: "Work", input: {}, by },
			context,
		);
		const name =
			"Planning the next release and updating the shared project timeline with milestones for engineering, design and operations across all regions before the end of the quarter";
		const session = sessionOf(
			await store.makeWorkspace({ workspace: store.pi, kind: SessionWorkspace.name, name, input: {}, by }, context),
		);
		// The second line fits on a phone only if it can use the space below the sender.
		const launchName = "Launch planning for the mobile app release and final checks with the design team";
		const launch = await store.makeWorkspace(
			{ workspace, kind: SessionWorkspace.name, name: launchName, input: {}, by },
			context,
		);
		await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			await raiseAsServer(
				things,
				Question,
				{
					workspace,
					by,
					to: [page.as.person],
					why: "Release v2.4.1 requires your approval before it can go live.",
					input: {
						question: "Allow the agent to deploy to production?",
						choices: Array.from(
							{ length: 10 },
							(_, index) =>
								`Deploy during maintenance window ${index + 1} after the release checks pass and the operations team has confirmed the maintenance schedule.`,
						),
					},
				},
				ctx,
			);
			await raiseAsServer(
				things,
				Question,
				{
					workspace: launch,
					by: { kind: "person", person: page.as.person },
					to: [page.as.person],
					why: "I’ll use this date to update our project plan.",
					input: { question: "What is our target launch date?" },
				},
				ctx,
			);
		}, context);
		const { request } = await server.host.root(
			async (ctx) =>
				(await ctx.get(SessionRequestWrites, { session })).raise(
					{
						type: Question.name,
						to: [page.as.person],
						why: "The customer success team needs time to review the rollout plan.",
						input: { question: "Should we move the release to Friday or keep the original date?" },
						origin: { conversation: ROOT_CONVERSATION, toolCall: "ask" },
						invocation: "1",
					},
					ctx,
				),
			context,
			{ principal: { kind: "worker", session } },
		);
		await waitForCard(page, request);
		const list = pathTo([store.pi], "/-/~inbox?app=pi.coding.app");
		await page.open(list);
		const item = `[data-coding-inbox-item="${request}"]`;
		const sessionName = `${item} [data-coding-inbox-session]`;
		const more = `${item} [data-coding-inbox-more]`;
		const menu = `[data-coding-inbox-menu="${request}"]`;
		const drawer = `[data-coding-inbox-drawer="${request}"]`;
		const decline = `[data-coding-inbox-decline="${request}"]`;
		const undo = `${item} button`;
		const opacity = (selector: string) =>
			browser.evaluate(`getComputedStyle(document.querySelector('${selector}')).opacity`);
		const fill = (selector: string, pseudo = "") =>
			browser.evaluate<string>(
				`getComputedStyle(document.querySelector('${selector}'), '${pseudo}').backgroundColor`,
			);
		await browser.wait(visible(sessionName));
		await browser.wait(label(ENTRY, "Inbox, 3 requests waiting"));
		assert.equal(await browser.text(sessionName), name);
		assert.equal(await browser.text(`${item} [data-coding-inbox-title]`), name);
		assert.equal(await browser.evaluate(`document.querySelector('${item}').textContent.includes("Agent")`), false);
		const person = "[data-coding-inbox-item]:has([data-person-initial])";
		assert.equal(await browser.text(`${person} [data-coding-inbox-title]`), launchName);
		// The person who asked: the machine's owner, named as the machine's account is (no fixed name across machines).
		assert.equal(await browser.text(`${person} strong`), page.as.name);
		assert.equal(await browser.evaluate(absent(`${person} [data-coding-inbox-icon]`)), true);
		for (const origin of [item, person]) {
			assert.equal(
				await browser.evaluate(`document.querySelector('${origin}').textContent.includes("Global")`),
				false,
			);
		}
		const checkSource = async () => {
			const subtitle = "[data-coding-inbox-workspace]";
			assert.equal(await browser.evaluate(absent(`${item} ${subtitle}`)), true, "Global has no subtitle");
			assert.equal(await browser.text(`${person} ${subtitle}`), "Work");
			const sender = await browser.box(`${person} strong`);
			const session = await browser.box(`${person} [data-coding-inbox-title]`);
			const project = await browser.box(`${person} ${subtitle}`);
			assert.equal(sender.y, session.y, "The sender and session share one line");
			for (const part of ["[data-person-initial]", "time", "[data-coding-inbox-more]"]) {
				const box = await browser.box(`${person} ${part}`);
				assert.ok(
					Math.abs(box.y + box.height / 2 - (sender.y + sender.height / 2)) < 1,
					`${part} aligns with the sender`,
				);
			}
			assert.equal(project.x, sender.x, "The workspace aligns with the sender");
			const gap = project.y - (sender.y + sender.height);
			assert.ok(Math.abs(gap) < 0.1, `Expected no gap below the sender, got ${gap}px`);
			const title = await browser.box(sessionName);
			const tile = await browser.box(`${item} [data-coding-inbox-icon]`);
			assert.deepEqual([tile.width, tile.height], [28, 28]);
			const color = (selector: string) =>
				browser.evaluate<string>(`getComputedStyle(document.querySelector('${selector}')).color`);
			assert.equal(await color(`${person} ${subtitle}`), await color(`${person} [data-coding-inbox-reason]`));
			assert.notEqual(await color(sessionName), await color(`${item} [data-coding-inbox-reason]`));
			const line = await browser.evaluate<number>(
				`parseFloat(getComputedStyle(document.querySelector('${sessionName}')).lineHeight)`,
			);
			assert.ok(Math.abs(title.height - line) < 1, "A long session name takes one line");
			assert.ok(
				await browser.evaluate(
					`document.querySelector('${sessionName}').scrollWidth > document.querySelector('${sessionName}').clientWidth`,
				),
			);
			assert.ok(
				title.x + title.width <= (await browser.box(`${item} time`)).x,
				"The source leaves space for the time and menu",
			);
		};
		await checkSource();
		assert.equal(await browser.evaluate(absent(`${item} a`)), true);
		assert.equal(await opacity(more), "0");
		await browser.screenshot(join(SHOTS, "coding-inbox-requests-desktop.png"));
		const { x, y } = await browser.box(item);
		assert.ok(
			await browser.evaluate(
				`Boolean(document.elementFromPoint(${x + 20}, ${y + 20})?.closest("[data-coding-inbox-row]"))`,
			),
		);
		const resting = await fill(item);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 20, y: y + 20 });
		await browser.wait(`getComputedStyle(document.querySelector('${more}')).opacity === "1"`);
		assert.equal(await opacity(`${item} time`), "0");
		const highlighted = await fill(item);
		assert.notEqual(highlighted, resting);
		// Elanor draws the icon button's own hover fill on its ::before layer.
		const buttonFill = await fill(more, "::before");
		const button = await browser.box(more);
		await browser.call("Input.dispatchMouseEvent", {
			type: "mouseMoved",
			x: button.x + button.width / 2,
			y: button.y + button.height / 2,
		});
		await browser.settled(more);
		assert.equal(await fill(item), highlighted, "The row stays highlighted over the menu button");
		assert.notEqual(await fill(more, "::before"), buttonFill, "The menu button has its own hover highlight");
		await browser.screenshot(join(SHOTS, "coding-inbox-hover-desktop.png"));
		await browser.click(more);
		await browser.settled(menu);
		await browser.screenshot(join(SHOTS, "coding-inbox-menu-desktop.png"));
		assert.equal(await browser.text(`${menu} a`), "Open in session");
		assert.equal(await browser.text(decline), "Decline");
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
		assert.equal(await opacity(more), "1", "The trigger stays visible while the menu is open");
		await browser.click(decline);
		await browser.wait(`${absent(DETAIL)} && ${absent(decline)} && ${label(ENTRY, "Inbox, 2 requests waiting")}`);
		assert.equal(await browser.text(undo), "Undo");
		await browser.click(undo);
		await browser.wait(label(ENTRY, "Inbox, 3 requests waiting"));
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
		assert.equal(await opacity(more), "1", "Returning focus to the row keeps the menu available");
		await browser.click(more);
		await browser.click(`${menu} a`);
		await browser.wait(visible('[data-transcript-entry="pi.things.request"]'));
		assert.equal(await browser.evaluate(absent(DETAIL)), true);
		await browser.back();
		await browser.wait(visible(sessionName));
		const row = `${item} [data-coding-inbox-row]`;
		const browse = async (phone: boolean) => {
			const size = phone ? "phone" : "desktop";
			const frame = requestFrame(phone);
			const position = (await browser.box(row)).y;
			await browser.click(row);
			await browser.wait(visible(`${DETAIL} a`));
			await browser.settled(frame);
			const arrows = async () => [await browser.box(PREVIOUS), await browser.box(NEXT)];
			const start = await arrows();
			if (!phone) {
				assert.equal(await browser.evaluate(absent("[data-sheet-frame]")), true);
				const overview = await browser.box("[data-coding-inbox]");
				assert.ok(
					overview.x + overview.width <= (await browser.box(frame)).x,
					"The list stays to the left of the request",
				);
				assert.equal(await browser.evaluate(visible(`${row}[aria-current="true"]`)), true);
				await browser.size({ ...DESKTOP, width: 800 });
				await browser.wait(`!(${visible(row)}) && ${visible(frame)}`);
				await browser.size(DESKTOP);
				await browser.wait(visible(row));
				await browser.settled(frame);
			}
			if (phone) {
				for (const target of start)
					assert.deepEqual([target.width, target.height], [32, 32], "Phone request arrows");
			}
			assert.equal(
				await browser.text(`${DETAIL} [data-coding-inbox-session]`),
				name,
				"The full session name is available in detail",
			);
			if (!phone) await checkSource();
			await browser.wait(visible(EXPAND));
			const toggle = `document.querySelector('${EXPAND}')`;
			const title = `document.querySelector('${BYLINE}')`;
			const lines = `${title}.clientHeight / parseFloat(getComputedStyle(${title}).lineHeight)`;
			assert.equal(await browser.evaluate(lines), 2);
			await checkSessionLink(browser, phone);
			assert.equal(await browser.evaluate(absent(`${SUBTITLE} [data-coding-inbox-workspace]`)), true);
			assert.ok(!(await browser.text(SUBTITLE)).trim().startsWith("·"));
			await browser.screenshot(join(SHOTS, `coding-inbox-session-request-${size}.png`));
			await browser.click(EXPAND);
			await browser.wait(`${toggle}.ariaExpanded === "true" && ${lines} > 2`);
			await browser.settled(frame);
			await browser.screenshot(join(SHOTS, `coding-inbox-expanded-${size}.png`));
			await browser.evaluate(`${toggle}.focus()`);
			await browser.enter();
			await browser.wait(`${toggle}.ariaExpanded === "false" && ${lines} === 2`);
			await browser.settled(frame);
			await browser.click(NEXT);
			const short = `document.querySelector('${DETAIL} h2')?.textContent === "What is our target launch date?"`;
			await browser.wait(short);
			await browser.settled(frame);
			const shortHeight = (await browser.box(frame)).height;
			if (phone) {
				assert.ok(shortHeight < PHONE.height * 0.6, "A short request fits in a compact drawer");
			} else {
				assert.deepEqual(await arrows(), start, "The desktop arrows stay in place when the request changes");
			}
			assert.equal(await browser.text(`${DETAIL} [data-coding-inbox-workspace]`), "Work");
			const avatar = await browser.box(`${DETAIL} [data-person-initial]`);
			const sender = await browser.box(BYLINE);
			assert.equal(await browser.evaluate(visible(`${SUBTITLE} time`)), true);
			const project = await browser.box(SUBTITLE);
			const gap = project.y - (sender.y + sender.height);
			assert.ok(Math.abs(gap) < 0.1, `Expected no gap in the request detail, got ${gap}px`);
			assert.ok(
				Math.abs(avatar.y + avatar.height / 2 - (sender.y + sender.height / 2)) < 1,
				"The detail aligns the avatar",
			);
			await browser.screenshot(join(SHOTS, `coding-inbox-middle-${size}.png`));
			assert.equal(await browser.text(`${DETAIL} [data-coding-inbox-title]`), launchName);
			assert.equal(
				await browser.evaluate(absent(EXPAND)),
				true,
				"The session fits below the sender without truncation",
			);
			const compact = { ...DESKTOP, height: 400 };
			if (!phone) await browser.size(compact);
			await browser.click(NEXT);
			await browser.wait(visible(`${DETAIL} [role=radio]`));
			if (!phone) {
				const active = await browser.box('[data-coding-inbox-item]:has([aria-current="true"])');
				assert.ok(active.y + active.height <= compact.height, "The list follows the selection down");
				await browser.size(DESKTOP);
			}
			await browser.settled(frame);
			const longArrows = await arrows();
			if (phone) {
				const longHeight = (await browser.box(frame)).height;
				assert.ok(longHeight > shortHeight, "The drawer grows for a long request");
				assert.ok(
					Math.round(longHeight) <= Math.round(PHONE.height * 0.85),
					"The drawer respects the viewport cap",
				);
				await browser.screenshot(join(SHOTS, "coding-inbox-long-phone.png"));
			} else {
				assert.deepEqual(longArrows, start, "A long request keeps the desktop arrows in place");
			}
			const before = await browser.box(ANSWER);
			await browser.evaluate(`document.querySelector('${ANSWER}').scrollIntoView({ block: "end" })`);
			assert.ok((await browser.box(ANSWER)).y < before.y, "The end of the form scrolls into view");
			assert.deepEqual(await arrows(), longArrows, "Only the request scrolls");
			await browser.click(PREVIOUS);
			await browser.wait(short);
			await browser.click(PREVIOUS);
			await browser.wait(visible(`${DETAIL} a`));
			await browser.back();
			await browser.wait(`${absent(DETAIL)} && document.activeElement === document.querySelector('${row}')`);
			assert.equal((await browser.box(row)).y, position, "Back keeps the row in place");
		};
		await browse(false);
		await browser.size(PHONE);
		await browser.wait(visible(RAIL));
		await browser.screenshot(join(SHOTS, "coding-inbox-requests-phone.png"));
		await checkSource();
		assert.equal(await opacity(more), "1");
		assert.equal(await opacity(`${item} time`), "1");
		const target = await browser.box(more);
		assert.deepEqual([target.width, target.height], [32, 32], "Phone request actions");
		assert.equal(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
		await browse(true);
		await browser.click(more);
		await browser.settled(drawer);
		assert.equal(await browser.evaluate(absent(menu)), true);
		assert.equal(await browser.evaluate(visible(`${drawer} ${HANDLE}`)), true);
		assert.ok((await browser.box(drawer)).height < PHONE.height / 2, "The action menu stays compact");
		assert.equal(await browser.text(`${drawer} a`), "Open in session");
		assert.equal(await browser.text(decline), "Decline");
		assert.ok((await browser.box(`${drawer} a`)).height >= 48);
		assert.ok((await browser.box(decline)).height >= 48);
		await browser.screenshot(join(SHOTS, "coding-inbox-menu-phone.png"));
		await browser.click(`${drawer} a`);
		await browser.wait(visible('[data-transcript-entry="pi.things.request"]'));
		await browser.back();
		await browser.wait(visible(more));
		assert.equal(await browser.evaluate(absent(drawer)), true, "Back from the session returns to the list");
		await browser.click(more);
		await browser.settled(drawer);
		await browser.back();
		await browser.wait(`${absent(drawer)} && ${visible(more)}`);
		await browser.click(more);
		await browser.settled(drawer);
		await browser.click(decline);
		await browser.wait(`${absent(decline)} && document.querySelector('${COUNT}')?.textContent === "2"`);
		assert.equal(await browser.text(`${item} [role="status"]`), "Declining request…");
		assert.ok((await browser.box(undo)).height >= 48);
		await browser.screenshot(join(SHOTS, "coding-inbox-declining-phone.png"));
		await browser.wait(`${absent(item)} && ${visible('[role="tablist"]')}`);
		await server.host.root(
			async (ctx) => {
				const view = withTicks(await ctx.get(Request, { request }), "view");
				assert.ok(view);
				const current = await view.read({}, ctx);
				assert.equal(current.youDeclined, true);
				assert.equal(current.outcome?.kind, "declined");
				assert.equal(await (await ctx.get(RequestInbox, {})).count({}, ctx), 2);
			},
			context,
			{ principal: page.as },
		);

		// Answer the first of the two remaining questions without manually selecting the next one.
		await browser.size(DESKTOP);
		await browser.wait(visible(`${person} [data-coding-inbox-row]`));
		await browser.click(`${person} [data-coding-inbox-row]`);
		const pane = requestFrame(false);
		const field = `${pane} ${DETAIL} textarea`;
		await browser.wait(visible(field));
		await browser.type(field, "April 12");
		await browser.click(ANSWER);
		await browser.wait(visible(`${pane} ${DETAIL} [role=radio]`));
		await browser.wait(label(ENTRY, "Inbox, 1 request waiting"));
		assert.equal(await browser.text(`${pane} ${DETAIL} h2`), "Allow the agent to deploy to production?");
		assert.ok((await browser.text('[data-coding-inbox-row][aria-current="true"]')).includes("deploy to production"));
		assert.equal(await browser.evaluate(absent(EMPTY)), true);
		await browser.screenshot(join(SHOTS, "coding-inbox-advanced-desktop.png"));
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	});

	it("shows no outline round the Inbox after a press on its text and a key", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
		const { browser, server } = page;
		try {
			const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			await page.open(pathTo([pi], "/-/~inbox?app=pi.coding.app"));
			await browser.wait(visible(EMPTY));
			await browser.click("[data-coding-inbox] [data-things-head] p");
			await browser.enter();
			assert.deepEqual(
				await browser.evaluate(`(() => { const inbox = document.querySelector("[data-coding-inbox]");
					return { here: document.activeElement === inbox, keyed: inbox.matches(":focus-visible"),
						outline: getComputedStyle(inbox).outlineStyle }; })()`),
				{ here: true, keyed: true, outline: "none" },
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const phone = viewport.phone;
		it(`answers and persists a ${phone ? "free-text question on a phone" : "choice question on desktop"}`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			const { browser, server } = page;
			try {
				const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
				const app = "?app=pi.coding.app";
				const start = pathTo([pi], app);
				const list = pathTo([pi], `/-/~inbox${app}`);
				await recordHistory(page);
				await page.open(start);
				await browser.wait(visible("[data-coding-start]"));
				let moves = (await historyMoves(page)).length;
				const moved = async (...expected: string[]) => {
					const history = await historyMoves(page);
					assert.deepEqual(history.slice(moves), expected);
					moves = history.length;
				};
				const openDrawer = async () => {
					await browser.click(RAIL);
					await browser.settled(DRAWER);
					const entry = await browser.box(ENTRY);
					const things = await browser.box("[data-coding-things-switch]");
					assert.deepEqual([entry.width, entry.height], [things.width, things.height], "Inbox as large as Things");
					await moved("pushState");
				};
				if (phone) await openDrawer();
				const rail = phone ? DRAWER : "[data-coding-sidebar]";
				const search = `${rail} [data-command-menu-button]`;
				const foot = `${rail} [data-coding-rail-foot]`;
				await browser.wait(visible(`${foot} ${ENTRY} + [data-coding-things-switch]`));
				await browser.wait(visible(`${rail} [data-coding-archive-name]`));
				assert.equal(
					await browser.evaluate(
						`getComputedStyle(document.querySelector('[data-coding-archive-name]')).fontSize`,
					),
					// A phone's drawer reads its rows at the transcript's size, the desktop sidebar compact.
					phone ? "16px" : "14px",
				);
				await browser.wait(visible("[data-coding-new]"));
				assert.equal(await browser.evaluate(absent(`[data-coding-rail-actions] ${ENTRY}`)), true);
				const find = await browser.box(search);
				const inbox = await browser.box(ENTRY);
				const create = await browser.box("[data-coding-new]");
				const more = await browser.box("[data-coding-new-more]");
				assert.equal(find.y, create.y + create.height, "Search immediately follows New");
				assert.ok(create.x + create.width <= more.x && create.y + create.height / 2 === more.y + more.height / 2);
				assert.equal(await browser.evaluate(absent(`[data-title-bar] ${ENTRY}`)), true);
				await browser.wait(label(ENTRY, "Inbox, 0 requests waiting"));
				// The foot's icon buttons fill their square (`::before`) on hover and while pressed.
				const entryFill = () =>
					browser.evaluate(`getComputedStyle(document.querySelector("${ENTRY}"), "::before").backgroundColor`);
				const idle = await entryFill();
				await browser.click(ENTRY);
				await browser.wait(visible(EMPTY));
				assert.equal(await browser.evaluate(absent(COUNT)), true, "An empty Inbox has no count badge");
				const empty = await browser.box(EMPTY);
				const icon = await browser.box(`${EMPTY} svg`);
				const message = await browser.box(`${EMPTY} h3`);
				assert.equal(await browser.text(EMPTY), "All caught up");
				assert.ok(icon.x + icon.width <= message.x, "The checkmark sits beside the heading");
				const center = (icon.x + message.x + message.width) / 2;
				assert.ok(
					Math.abs(center - empty.x - empty.width / 2) < 1,
					"The checkmark and heading are centered together",
				);
				assert.ok(Math.abs(icon.y + icon.height / 2 - message.y - message.height / 2) < 1);
				const header = "[data-coding-inbox] [data-things-head]";
				const title = `${header} h2[data-things-name]`;
				if (phone) await browser.wait('document.querySelector("[data-coding-drawer-kept]")?.hidden === true');
				const tile = await browser.box(`${header} > span`);
				const heading = await browser.box(title);
				assert.equal(await browser.evaluate(absent(`${title}[tabindex]`)), true, "The page title is static");
				assert.equal(await browser.evaluate(absent(`${header} button`)), true, "Inbox cannot be renamed");
				const subtitle = await browser.box(`${header} p`);
				assert.equal(await browser.evaluate(visible(`${header} svg`)), true);
				assert.equal(await browser.evaluate(visible(`${header} p`)), true);
				assert.ok(tile.x > (await browser.box(header)).x, "The Inbox icon is inset");
				assert.ok(tile.x + tile.width < heading.x, "The icon precedes the title");
				assert.equal(subtitle.x, heading.x);
				assert.ok(subtitle.y >= heading.y + heading.height, "The subtitle sits below the title");
				const waiting = "[data-coding-inbox] h3";
				assert.equal(await browser.text(waiting), "All caught up", "No standalone heading for an empty list");
				assert.equal(await browser.evaluate(absent(`${waiting} [role="tab"]`)), true, "No tabs without History");
				await browser.screenshot(join(SHOTS, `coding-inbox-${phone ? "phone" : "desktop"}.png`));
				assert.equal(await browser.evaluate(absent("[data-sheet-frame]")), true);
				assert.equal(
					await browser.evaluate(
						`(() => { const size = (selector) => parseFloat(getComputedStyle(document.querySelector(selector)).fontSize);` +
							` return size(${JSON.stringify(`${EMPTY} h3`)}) <= size(${JSON.stringify(title)}); })()`,
					),
					true,
					"The empty heading is no larger than the page title",
				);
				await moved(phone ? "replaceState" : "pushState");
				await browser.wait(at(list));
				if (phone) await openDrawer();
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
				await browser.wait(visible(`${ENTRY}[aria-current="page"]`));
				assert.notEqual(await entryFill(), idle, "Inbox stays highlighted when the pointer leaves");
				assert.deepEqual(await browser.box(ENTRY), inbox, "Selecting Inbox leaves the button in place");
				if (!phone) {
					await browser.click(COLLAPSE);
					await browser.wait(visible(`[data-coding-sidebar][data-collapsed] ${ENTRY}[aria-current="page"]`));
					assert.equal(await browser.evaluate(absent(BADGE)), true, "no dot with an empty Inbox");
					await browser.click(COLLAPSE);
				}
				await browser.click(`${ENTRY}[aria-pressed="true"]`);
				await browser.wait(`${at(start)} && ${absent(EMPTY)} && ${absent(DRAWER)}`);
				// Closing from a drawer leaves its entry first. The return link resolves to the previous screen.
				await moved(...(phone ? ["traverseTo"] : []), "replaceState", "traverseTo");
				if (phone) await openDrawer();
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
				await browser.wait(visible(`${ENTRY}[aria-pressed="false"]`));
				assert.equal(await entryFill(), idle, "closing Inbox clears its highlight");

				const { request } = await server.host.root(async (ctx) => {
					const things = await ctx.get(Things, {});
					return raiseAsServer(
						things,
						Question,
						{
							workspace: pi,
							by: { kind: "plugin", plugin: ids.plugin("test.requests-inbox") },
							to: [page.as.person],
							why: "Review the QA fixture",
							lasts: 60 * 60_000,
							input: phone
								? { question: "Proceed with QA?" }
								: { question: "Proceed with QA?", choices: ["Yes", "No"] },
						},
						ctx,
					);
				}, context);
				const checkInboxDot = async () => {
					await browser.wait(visible(`${ENTRY} ${BADGE}`));
					const glyph = await browser.box(`${ENTRY} svg`);
					const dot = await browser.box(BADGE);
					const x = dot.x + dot.width / 2;
					const y = dot.y + dot.height / 2;
					assert.deepEqual([dot.width, dot.height], [6, 6]);
					assert.equal(x, glyph.x + glyph.width - 4);
					assert.equal(y, glyph.y + 4);
					assert.equal(await browser.evaluate(`document.querySelector("${BADGE}").textContent`), "");
					assert.equal(
						await browser.evaluate(
							`document.elementFromPoint(${x}, ${y})?.closest("button")?.matches("${ENTRY}")`,
						),
						true,
						"The dot leaves the underlying button clickable",
					);
				};
				await checkInboxDot();
				assert.deepEqual(await browser.box(ENTRY), inbox, "A new request leaves the Inbox button in place");
				if (!phone) {
					await browser.click(COLLAPSE);
					await browser.wait(visible(`[data-coding-sidebar][data-collapsed] ${ENTRY}`));
					// The compact rail keeps Inbox and its dot.
					await checkInboxDot();
					await browser.click(COLLAPSE);
					await browser.wait(visible("[data-coding-sidebar]:not([data-collapsed]) [data-coding-things-switch]"));
					await checkInboxDot();
					await browser.wait(at(start));
				}
				await browser.click(ENTRY);
				const row = `[data-coding-inbox-row="${request}"]`;
				await browser.wait(visible(row));
				const item = `[data-coding-inbox-item="${request}"]`;
				await browser.wait(`document.querySelector('${item}')?.textContent.includes("Global")`);
				await browser.wait(visible(`${item} [data-coding-inbox-plugin]`));
				assert.equal(await browser.text(`${item} [data-coding-inbox-title]`), "Global");
				if (phone) await browser.wait('document.querySelector("[data-coding-drawer-kept]")?.hidden === true');
				if (phone) assert.ok((await browser.box(row)).height >= 48, "Requests are phone-sized targets");
				await browser.wait(`document.querySelector('${waiting} ${COUNT}')?.textContent === "1"`);
				assert.equal((await browser.box(`${waiting} > span`)).x, tile.x, "Waiting aligns with the Inbox icon");
				const headingBox = await browser.box(waiting);
				const count = await browser.box(COUNT);
				assert.ok(
					count.x >= headingBox.x && count.x + count.width <= headingBox.x + headingBox.width,
					"Count stays in the heading",
				);
				await browser.screenshot(join(SHOTS, `coding-inbox-waiting-${phone ? "phone" : "desktop"}.png`));
				await moved(phone ? "replaceState" : "pushState");
				// The question lasts one server hour. The phone's clock is two hours ahead.
				if (phone) await browser.evaluate("void (Date.now = ((now) => () => now() + 7_200_000)(Date.now))");
				await browser.click(row);
				// The textarea can stay visible while the deadline prompts a fresh read.
				await browser.wait(
					`document.querySelector(${JSON.stringify(ANSWER)})?.disabled === false && ` +
						`document.querySelector(${JSON.stringify(DETAIL)})?.textContent.includes("Review the QA fixture")`,
				);
				await browser.wait(at(list));
				await moved("pushState");
				const frame = requestFrame(phone);
				await browser.wait(visible(`${frame} ${DETAIL}`));
				await browser.settled(frame);
				assert.equal(
					await browser.evaluate(visible(row)),
					true,
					"The list stays mounted while the request is open",
				);
				await browser.screenshot(join(SHOTS, `coding-inbox-detail-${phone ? "phone" : "desktop"}.png`));
				const opened = await browser.box(frame);
				assert.ok(opened.y > 0, "The request leaves the title bar clear");
				if (phone) {
					assert.equal(
						await browser.evaluate(visible(`${frame} ${HANDLE}`)),
						true,
						"The row menu's bottom drawer",
					);
					assert.equal(opened.y + opened.height, viewport.height);
				}
				const text = phone ? "Proceed from the phone." : "Yes";
				const field = phone ? `${DETAIL} textarea` : `${DETAIL} [role=radio][data-coding-answer=Yes]`;
				if (phone) {
					await browser.click(field);
					await browser.type(field, text);
				} else await browser.click(field);
				// Crossing the responsive breakpoint keeps the same address, request, and draft.
				const draft = phone ? `.value === ${JSON.stringify(text)}` : '.getAttribute("aria-checked") === "true"';
				for (const size of [phone ? DESKTOP : PHONE, viewport]) {
					await browser.size(size);
					// The old frame can still show the draft until the new layout mounts.
					await browser.settled(requestFrame(size.phone));
					await browser.wait(`${visible(field)} && document.querySelector(${JSON.stringify(field)})${draft}`);
					await browser.wait(at(list));
					await moved();
				}
				if (phone) {
					const textbox = `document.querySelector(${JSON.stringify(field)})`;
					await browser.evaluate(`void (${textbox}.focus(), ${textbox}.setSelectionRange(3, 3))`);
					const unrelated = await server.host.root(async (ctx) => {
						const things = await ctx.get(Things, {});
						return raiseAsServer(
							things,
							Question,
							{
								workspace: pi,
								by: { kind: "person", person: page.as.person },
								to: [page.as.person],
								why: "Exercise live Inbox refresh",
								input: { question: "An unrelated question" },
							},
							ctx,
						);
					}, context);
					await browser.wait(label(ENTRY, "Inbox, 2 requests waiting"));
					assert.equal(
						await browser.evaluate(`document.activeElement === ${textbox} && ${textbox}.selectionStart === 3`),
						true,
					);
					await server.host.root(
						async (ctx) => {
							const ask = withTicks(await ctx.get(Request, { request: unrelated.request }), "ask");
							assert.ok(ask);
							await ask.withdraw({}, ctx);
						},
						context,
						{ principal: page.as },
					);
					await browser.wait(label(ENTRY, "Inbox, 1 request waiting"));
					// The on-screen keyboard can shrink just the visual viewport.
					await browser.evaluate(`Object.defineProperty(visualViewport, "height", { value: innerHeight - 300, configurable: true });
						visualViewport.dispatchEvent(new Event("resize"))`);
					await browser.wait(
						`document.querySelector('${frame}').getBoundingClientRect().bottom <= visualViewport.height`,
					);
					await browser.settled(frame);
					assert.ok((await browser.box(PREVIOUS)).y >= 0, "The header stays visible above the keyboard");
					assert.ok(await browser.evaluate(`${textbox}.getBoundingClientRect().bottom <= visualViewport.height`));
					await browser.evaluate(`delete visualViewport.height;
						visualViewport.dispatchEvent(new Event("resize"))`);
					await browser.wait(`document.querySelector('${frame}').getBoundingClientRect().bottom === innerHeight`);
				}
				await browser.click(ANSWER);
				await browser.wait(`${absent(frame)} && ${visible(`[data-coding-inbox] ${EMPTY}`)}`);
				await browser.wait('document.activeElement?.matches("[data-coding-inbox]")');
				assert.equal(await browser.evaluate(absent("[data-coding-split]")), true);
				await browser.screenshot(join(SHOTS, `coding-inbox-cleared-${phone ? "phone" : "desktop"}.png`));
				assert.equal(await browser.evaluate(absent(ANSWER)), true);
				assert.equal(await browser.evaluate(absent(row)), true);
				await moved("traverseTo");
				await browser.wait(at(list));
				const history = `${waiting} [role="tab"]:nth-child(2)`;
				if (phone) assert.ok((await browser.box(history)).height >= 48, "History is a phone-sized target");
				await browser.click(history);
				await browser.wait(visible(row));
				await browser.settled(`${waiting} [role="tablist"]`);
				await browser.screenshot(join(SHOTS, `coding-inbox-history-${phone ? "phone" : "desktop"}.png`));
				if (!phone) {
					await browser.click(row);
					await browser.wait(visible(`${frame} ${DETAIL} h2`));
					await moved("pushState");
					await browser.click(`${waiting} [role="tab"]:first-child`);
					await browser.wait(absent(frame));
					await moved("traverseTo");
				} else {
					await browser.click(row);
					await browser.wait(visible(`${frame} ${DETAIL} h2`));
					await browser.settled(frame);
					assert.equal(await browser.evaluate(visible(`${frame} ${HANDLE}`)), true);
					assert.ok((await browser.box(frame)).y > 0, "History also opens in a bottom drawer");
					await browser.screenshot(join(SHOTS, "coding-inbox-history-request-phone.png"));
					await moved("pushState");
					await browser.back();
					await browser.wait(absent(frame));
				}
				await browser.click(`${waiting} [role="tab"]:first-child`);
				await browser.wait(visible(EMPTY));
				await moved();
				if (!phone) await browser.wait(`${absent(BADGE)} && ${label(ENTRY, "Inbox, 0 requests waiting")}`);
				assert.equal(await browser.evaluate(absent(COUNT)), true, "The badge disappears after the last answer");
				await server.host.root(
					async (ctx) => {
						const view = withTicks(await ctx.get(Request, { request }), "view");
						assert.ok(view);
						const read = await view.read({}, ctx);
						assert.equal(read.youAnswered, true);
						assert.deepEqual(read.yourAnswer, { text });
						assert.equal(read.outcome?.kind, "resolved");
						assert.equal(await (await ctx.get(RequestInbox, {})).count({}, ctx), 0);
					},
					context,
					{ principal: page.as },
				);
				await browser.back();
				await browser.wait(
					`${at(start)} && ${visible("[data-coding-start]")} && ${absent(DRAWER)} && ${absent(EMPTY)}`,
				);
				await moved();
				if (phone) await openDrawer();
				await browser.wait(`${absent(BADGE)} && ${label(ENTRY, "Inbox, 0 requests waiting")}`);
				await browser.leave();
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
