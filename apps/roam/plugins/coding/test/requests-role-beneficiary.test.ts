// Target API §13, elevation requests and transcript Read (ERNDL-1280, ERNDL-1551).
// A real worker raise, committed transcript card, and authorized Inbox projection after a move.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	RequestInbox,
	SessionRequestWrites,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	openPage,
	PHONE,
	Place,
	person,
	ROOT_CONVERSATION,
	refused,
	TEST_PLACES,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { AskElevation } from "@earendil-works/pi-roam/v1/worker";
import { gateFrames, pathTo, recordFrames, releaseFrames } from "../../../test/page-tools.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.role-beneficiary") } as const;
const CARD = '[data-transcript-entry="pi.things.request"]';
const SHEET = "[data-sheet-frame]";
const DETAIL = "[data-coding-inbox-detail]";
const LABEL = "[data-role-request-beneficiary]";
const JUNIPER = "Juniper's agent asks for Admin at Team";
const HIDDEN = "An agent (session name unavailable) asks for Admin at Team";
const APP = "?app=pi.coding.app";

const drawn = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true }) === true`;

it(
	"names the Role recipient on the card and approval sheets, then redacts it when transcript Read is lost",
	{ skip: BROWSER_SKIP },
	async (test) => {
		const page = await openPage(
			{
				plugins: [TEST_PLACES],
				viewport: DESKTOP,
				as: (server, ctx) => person(server, { name: "Reviewer" }, ctx),
			},
			context,
		);
		test.after(() => page.close(context));
		const { browser, server } = page;
		const store = await thingsStore(server.host, context);
		const workspace = await store.makeWorkspace(
			{ workspace: store.pi, kind: Place.name, name: "Team", input: {}, by: BY },
			context,
		);
		await store.setRole(
			{ workspace, party: { kind: "person", person: page.as.person }, role: "admin", source: BY, by: BY },
			context,
		);
		const session = sessionOf(
			await store.makeWorkspace(
				{ workspace, kind: SessionWorkspace.name, name: "Juniper", input: {}, by: BY },
				context,
			),
		);
		const outside = await store.makeWorkspace(
			{ workspace: store.pi, kind: Place.name, name: "Outside Team", input: {}, by: BY },
			context,
		);
		const { request } = await server.host.root(
			async (ctx) =>
				(await ctx.get(SessionRequestWrites, { session })).raise(
					{
						type: AskElevation.name,
						workspace,
						input: {},
						why: "Review the release notes.",
						origin: { conversation: ROOT_CONVERSATION, toolCall: "ask-elevation" },
						invocation: "1",
					},
					ctx,
				),
			context,
			{ principal: { kind: "worker", session } },
		);

		await page.open(pathTo([store.pi, workspace, session], APP));
		await browser.wait(drawn(`${CARD} button:last-child`));
		assert.equal(await browser.text(`${CARD} ${LABEL}`), JUNIPER, "the transcript card names the role recipient");
		await browser.click(`${CARD} button:last-child`);
		await browser.wait(drawn(`${SHEET} header h2`));
		assert.equal(await browser.text(`${SHEET} ${LABEL}`), JUNIPER, "the inline approval names the role recipient");

		await recordFrames(page);
		// The Inbox entry moves while the sidebar loads the session above it. Open the list at its own address.
		await page.open(pathTo([store.pi, workspace], `/-/~inbox${APP}`));
		const item = `[data-coding-inbox-item="${request}"]`;
		const sessionName = `${item} [data-coding-inbox-session]`;
		await browser.wait(drawn(sessionName));
		assert.equal(await browser.text(sessionName), "Juniper");
		assert.equal(await browser.evaluate(`document.querySelector('${item} a') === null`), true);
		await browser.click(`[data-coding-inbox-row="${request}"]`);
		await browser.wait(drawn(`${DETAIL} a`));
		assert.equal(await browser.text(`${DETAIL} ${LABEL}`), JUNIPER, "the Inbox names the role recipient");
		const origin = await server.host.root(
			async (ctx) => {
				const held = await ctx.get(Request, { request });
				const view = withTicks(held, "view");
				assert.ok(view);
				return (await view.read({}, ctx)).conversation;
			},
			context,
			{ principal: page.as },
		);
		assert.ok(origin?.entry);
		const { key: conversation, entry } = origin;
		await browser.size(PHONE);
		await browser.wait(drawn(`${DETAIL} ${LABEL}`));
		assert.equal(await browser.text(`${DETAIL} ${LABEL}`), JUNIPER);

		const assertRedacted = async () => {
			const detail = await browser.evaluate<string>(`document.querySelector(${JSON.stringify(DETAIL)}).outerHTML`);
			assert.ok(!detail.includes("Juniper") && !detail.includes(session), "no stale beneficiary name or identifier");
			const row = await browser.evaluate<string>(`document.querySelector('${item}')?.outerHTML ?? ""`);
			assert.ok(!row.includes("Juniper") && !row.includes(session), "no stale session in the list");
			assert.equal(
				await browser.evaluate(`document.querySelector(${JSON.stringify(`${DETAIL} a`)}) === null`),
				true,
				"Open in session is no longer offered",
			);
		};
		// Moving off the Admin's path revokes transcript Read, not Respond. Hold back the refresh to check both states.
		await gateFrames(page, "");
		await store.moveWorkspace({ parent: workspace, workspace: session, to: outside }, context);
		await browser.wait(`document.querySelector(${JSON.stringify(`${DETAIL} output`)})?.textContent === "Loading…"`);
		await assertRedacted();
		await releaseFrames(page);
		await browser.wait(drawn(`${DETAIL} header h2`));
		await browser.wait(`document.querySelector('${item}') !== null`);
		await assertRedacted();
		assert.equal(
			await browser.text(`${DETAIL} ${LABEL}`),
			HIDDEN,
			"the Inbox identifies the redacted role recipient",
		);
		await server.host.root(
			async (ctx) => {
				const held = await ctx.get(Request, { request });
				const view = withTicks(held, "view");
				assert.ok(view);
				const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 1 }, ctx);
				const redacted = await view.read({}, ctx);
				assert.deepEqual(rows, [redacted]);
				assert.partialDeepStrictEqual(redacted, { asker: "Agent", canAnswer: true });
				assert.equal(redacted.conversation, undefined);
				assert.ok(withTicks(held, "respond"));
				await refused(view.read({ at: { session, conversation, entry } }, ctx), "forbidden");
			},
			context,
			{ principal: page.as },
		);
		await browser.leave();
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	},
);
