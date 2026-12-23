// A request to make a thing (`ThingRequest`; `MakeForm`, `plugins/things/request-actions.tsx`), in the coding app on its
// server: asked by the session Deploy fix's agents, answered in its card's sheet or in the Inbox with the kind's own make
// form, and the thing made there. The form filled from what was asked, kept through a reread and a failed answer; none
// without the kind's plugin; an interface's request by a kind that implements it; a provider's by a sign-in of this
// visit's own, going on through a refresh. Other cards: `requests-cards.test.tsx`; the Inbox:
// `requests-inbox.component.test.tsx`.
// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KindName, NAME_MAX, Request, type RequestId } from "@earendil-works/pi-roam/v1";
import { type AttemptId, CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { builtInKindOf, COMPATIBLE_APIS, CompatibleKind } from "@earendil-works/pi-roam/v1/providers";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingRequestForm } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import type { CodingTree } from "../../../test/coding-page.tsx";
import { CardKind, Shape } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import { askedIn } from "../../../test/requests.node.ts";
import { attemptOf } from "../../../test/scripted-sign-in.node.ts";
import { absent, BY, gone, present } from "../../../test/world-page.tsx";
import { DETAIL, inboxPage, listOf, openInbox, question, replies, rowOf } from "./inbox-page.tsx";

const CARD = '[data-transcript-entry="pi.things.request"]';
const ANTHROPIC = builtInKindOf("anthropic")!;

/** Deploy fix's agents asking for a thing in p3, where they have a role. */
async function make({ p3, deployFix, person, things }: CodingTree, input: { kind: KindName; prefill?: object }) {
	const party = { kind: "agent", session: deployFix } as const;
	await things.setRole({ workspace: p3, party, role: "participant", source: BY, by: BY });
	const ask = { type: ThingRequestForm.name, input: input as never, workspace: p3 };
	return askedIn(deployFix, person, ask);
}

/** The card's sheet of `input`'s request, opened from the transcript. */
async function sheetOf(input: { kind: KindName; prefill?: object }, options: Parameters<typeof inboxPage>[0] = {}) {
	const made = await inboxPage({ conversations: true, ...options }, async (world) => ({
		asked: await make(world, input),
	}));
	const card = within(await present(CARD));
	const open = await card.findByRole("button", { name: "Make…" });
	await made.page.loaded();
	await made.page.user.click(open);
	return { ...made, ...made.asked, card, sheet: within(await present("[data-sheet-frame]")) };
}

const makeButton = (page: ComponentPage) => page.screen.findByRole<HTMLButtonElement>("button", { name: "Make" });

describe("a request to make a thing", () => {
	it("opens the kind's own form as asked, and makes the thing once it is ready; a failed answer leaves it to retry", async () => {
		const prefill = { name: "Suggestion", input: { html: "<p>Draft</p>" } };
		const { page, card, sheet, p3, request } = await sheetOf(
			{ kind: WidgetKind.name, prefill },
			{ viewport: PHONE, builtIns: ["html-widgets"] },
		);
		await card.findByRole("heading", { name: "Make Widget", hidden: true });
		const field = await page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
		const name = page.screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
		assert.equal(name.value, prefill.name);
		assert.equal(field.value, prefill.input.html);
		const heading = await within(await present('[data-sheet-frame="drawer"]')).findByRole("heading", {
			name: "Make",
		});
		assert.ok(heading.previousElementSibling?.matches('[aria-hidden="true"]:has(svg)'), "its icon before its title");
		assert.ok(sheet.getByRole("heading", { name: "Make Widget" }));
		assert.ok(sheet.queryByText("Waiting for an answer") === null);
		const button = await makeButton(page);
		assert.ok(!button.disabled);
		await page.user.clear(field);
		await waitFor(() => assert.ok(button.disabled));
		await page.user.type(field, "<p>Hi</p>");
		fireEvent.change(name, { target: { value: "x".repeat(NAME_MAX + 1) } });
		await page.screen.findByText(/at most 200 characters/);
		assert.ok(button.disabled);
		fireEvent.change(name, { target: { value: "Greeting" } });
		await waitFor(() => assert.ok(!button.disabled));
		await page.loaded();
		const fresh = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await fresh.answered;
		await waitFor(() => assert.ok(field.closest("[hidden]") !== null));
		fireEvent.click(button);
		assert.deepEqual(replies(page), []);
		fresh.release();
		await waitFor(() => assert.ok(field.closest("[hidden]") === null));
		page.calls.refuse(Request, "answer", new Error("Try again"));
		await page.user.click(button);
		await sheet.findByRole("alert");
		assert.ok(field.isConnected, "a failed response leaves the request form open for retry");
		assert.equal(field.value, "<p>Hi</p>");
		assert.equal(name.value, "Greeting");
		await page.loaded();
		const write = page.calls.hold(Request, "answer");
		await page.user.click(button);
		await write.made;
		await waitFor(() => assert.ok(name.closest("[inert]") !== null));
		assert.ok(name.isConnected);
		write.release();
		await gone("[data-sheet-frame]");
		const sent = { kind: WidgetKind.name, name: "Greeting", input: { html: "<p>Hi</p>" } };
		assert.deepEqual(replies(page), [
			{ request, answer: { answer: sent } },
			{ request, answer: { answer: sent } },
		]);
		const made = (await page.things.placesIn(p3)).filter(({ kind }) => kind === WidgetKind.name);
		assert.equal(made.length, 1, "one widget made, by the answer");
		assert.ok(page.calls.log.every(({ method }) => method !== "makeThing"));
	});

	it("keeps the form's draft mounted through an unrelated change of the Inbox, its actions waiting for the reread", async () => {
		const { page, p3, deployFix, entry } = await sheetOf({ kind: WidgetKind.name }, { builtIns: ["html-widgets"] });
		const html = await page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
		await page.user.type(html, "<p>Keep this draft</p>");
		const button = await makeButton(page);
		const decline = within(await present("[data-sheet-frame]")).getByRole("button", { name: "Decline" });
		await page.loaded();
		const fresh = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await fresh.answered;
		await waitFor(() => assert.ok(page.screen.queryByRole("textbox", { name: "HTML" }) === null));
		assert.ok(html.isConnected, "the kind's own form stays mounted during the reread");
		assert.ok(button.closest("[inert]") && decline.closest("[inert]"), "both controls wait for fresh authority");
		fireEvent.click(button);
		fireEvent.click(decline);
		assert.deepEqual(replies(page), []);
		fresh.release();
		assert.ok((await page.screen.findByRole("textbox", { name: "HTML" })) === html);
		assert.equal(html.value, "<p>Keep this draft</p>");
		assert.ok(!button.disabled);
		const read = page.calls.log.find(({ contract, method }) => contract === Request.name && method === "read");
		const [{ at }] = read!.args as [{ at: { session: string; conversation: string; entry: string } }];
		assert.equal(at.session, deployFix);
		assert.equal(at.entry, entry, "read as the card at its place in the transcript");
	});

	it("of a kind whose plugin the page doesn't have can't be made, and sends nothing empty", async () => {
		const { page, sheet } = await sheetOf({ kind: WidgetKind.name });
		await sheet.findByText("Not available");
		assert.ok((await makeButton(page)).disabled);
		assert.ok(sheet.queryByRole("textbox") === null);
		assert.deepEqual(replies(page), []);
	});

	it("is named by its kind in the Inbox; for an interface, picks a kind that implements it", async () => {
		const { page, p3, shape, provider } = await inboxPage(
			{ builtIns: ["providers"], facets: [{ name: "chrome-kinds", facet: chromeKinds }] },
			async (world) => ({
				shape: (await make(world, { kind: Shape.name as string as KindName })).request,
				provider: (await make(world, { kind: ANTHROPIC.name })).request,
			}),
		);
		await openInbox(page);
		assert.match((await present(rowOf(provider))).textContent, /Make Anthropic/);
		// Shape has no registered interface heading.
		const row = await present(rowOf(shape));
		assert.match(row.textContent, /Make a thing/);
		await page.user.click(row);
		await within(await present(DETAIL)).findByRole("heading", { name: "Make a thing" });
		const kind = await page.screen.findByRole("button", { name: "Kind" });
		await page.loaded();
		await page.user.click(kind);
		assert.ok((await makeButton(page)).disabled);
		const match = await present(`[data-pick-option="${CardKind.name}"]`);
		assert.equal(document.querySelectorAll("[data-pick-option]").length, 1);
		await page.user.click(match);
		await gone("[data-pick-option]");
		await page.user.click(await makeButton(page));
		await waitFor(() =>
			assert.deepEqual(replies(page), [
				{ request: shape, answer: { answer: { kind: CardKind.name, name: "Card", input: {} } } },
			]),
		);
		await waitFor(async () =>
			assert.ok(
				(await page.things.placesIn(p3)).some((made) => made.kind === CardKind.name),
				"the card made",
			),
		);
	});
});

describe("a request to make a model provider", () => {
	const KEY = "sk-ant-test-0123456789";
	const cancelled = (page: ComponentPage) =>
		page.calls.log
			.filter(({ contract, method }) => contract === CredentialSignIn.name && method === "cancel")
			.map(({ args }) => args[0]);
	for (const provider of [ANTHROPIC, CompatibleKind])
		it(`asks for a sign-in of its own each time it is opened (${provider.name})`, async () => {
			const compatible = provider === CompatibleKind;
			const { page, p3, first, second } = await inboxPage({ builtIns: ["providers", "auth"] }, async (world) => ({
				first: (await make(world, { kind: provider.name })).request,
				second: (await make(world, { kind: provider.name })).request,
			}));
			const baseUrl = "https://provider.example.test/v1";
			await openInbox(page);
			const open = async (request: RequestId) => {
				await page.user.click(await present(rowOf(request)));
				await present(`[data-coding-inbox-detail="${request}"] [data-providers-sign-in="${flowOf(provider)}"]`);
				await page.loaded();
				const button = await makeButton(page);
				if (compatible) await page.user.type(await page.screen.findByRole("textbox", { name: "Address" }), baseUrl);
				assert.ok(button.disabled, "Make cannot silently use a previous sign-in");
				return button;
			};
			// The one method of the compatible kind starts by itself; the others' is picked. Then its key.
			const signIn = async () => {
				if (!compatible) await page.user.click(await present(`${DETAIL} [data-providers-method-item="api_key"]`));
				await page.user.type(await present(`${DETAIL} input[type="password"]`), KEY);
				await page.user.keyboard("{Enter}");
				await waitFor(async () => assert.equal((await attemptOf(page.person))?.status, "done"));
				return (await attemptOf(page.person))!.attempt;
			};
			// The compatible kind's sign-in, opened again, doesn't survive StrictMode's replay (`sign-in-form.tsx` starts it
			// as it mounts): here it is opened once.
			let unused: AttemptId | undefined;
			if (!compatible) {
				const other = await open(first);
				unused = await signIn();
				await waitFor(() => assert.ok(!other.disabled));
				await page.user.click(await present("[data-sheet-close]"));
				await gone(DETAIL);
				await open(first);
				await page.user.click(await present("[data-sheet-close]"));
				await gone(DETAIL);
			}
			const button = await open(second);
			const fresh = await signIn();
			assert.notEqual(fresh, unused);
			await waitFor(() => assert.ok(!button.disabled));
			assert.deepEqual(replies(page), []);
			await page.user.click(button);
			await waitFor(() => assert.equal(replies(page).length, 1));
			const [reply] = replies(page) as unknown as readonly {
				readonly request: RequestId;
				readonly answer: { answer: { kind: string; name: string; input: { attempt: AttemptId } } };
			}[];
			assert.equal(reply!.request, second);
			const { kind, name, input } = reply!.answer.answer;
			assert.deepEqual([kind, name], [provider.name, compatible ? "provider.example.test" : "Anthropic"]);
			const { attempt, ...others } = input;
			assert.equal(attempt, fresh, "with this visit's sign-in");
			assert.deepEqual(others, compatible ? { connection: { baseUrl, api: COMPATIBLE_APIS[0] } } : {});
			await waitFor(async () =>
				assert.ok(
					(await page.things.placesIn(p3)).some((made) => made.kind === provider.name),
					"made",
				),
			);
		});

	it("goes on with its sign-in through a refresh, and ends it once the reader may not answer", async () => {
		const { page, p3, role } = await inboxPage({ role: "editor", builtIns: ["providers", "auth"] }, async (world) => {
			await world.role(world.p3, "admin");
			return { address: listOf(world), asked: await make(world, { kind: ANTHROPIC.name }) };
		});
		await page.user.click(await present("[data-coding-inbox-row]"));
		await page.loaded();
		await page.user.click(await present(`${DETAIL} [data-providers-method-item="api_key"]`));
		const field = await present(`${DETAIL} input[type="password"]`);
		await page.loaded();
		const fresh = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await fresh.answered;
		await waitFor(() => assert.ok(field.closest("[hidden][inert]") !== null));
		assert.ok(field.isConnected, "the sign-in remains mounted, and can't be used during the refresh");
		assert.deepEqual(cancelled(page), []);
		fresh.release();
		await waitFor(() => assert.ok(field.closest("[hidden]") === null));
		assert.ok(field.isConnected);
		assert.deepEqual(cancelled(page), []);
		await role(p3, "viewer");
		await waitFor(() => assert.equal(cancelled(page).length, 1));
		assert.ok(!field.isConnected, "losing the right to answer tears down the provider form");
		assert.ok(absent(`${DETAIL} input[type="password"]`));
	});
});
