// Coding's Inbox on actual page holds and history, with controllable replies from the Request and RequestInbox objects.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	epochNow,
	epochPlus,
	forbidden,
	oneOf,
	plugin,
	Question,
	Request,
	type RequestId,
	RequestInbox,
	type RequestInboxPage,
	type RequestOutcome,
	type RequestView,
	type Static,
} from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, type StandIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { pathTo } from "../../../test/page-tools.ts";
import { codingRoute } from "../app-route.ts";

const START = at([PI, P3, DEPLOY_FIX]);
const LIST = pathTo([PI, P3, DEPLOY_FIX], "/-/~inbox?app=pi.coding.app");
const ENTRY = "[data-coding-inbox-entry]";
const QUESTION = "Proceed?";
const FIRST = requestId("first-request");
const SECOND = requestId("second-request");
type InboxPage = Static<typeof RequestInboxPage>;
type Grant = "both" | "view" | "none";
const GrantSource = plugin("test.inbox-fixture").local("grant", {
	version: 1,
	params: {},
	members: { grant: oneOf("both", "view", "none") },
});

function requestId(value: string): RequestId {
	// These opaque ids stand for the ids assigned by the Things store.
	return value as RequestId;
}

function question(request: RequestId, extra: Partial<RequestView> = {}): RequestView {
	const raisedAt = epochNow();
	return {
		request,
		type: Question.name,
		workspace: P3,
		place: "Workspace",
		asker: "Agent",
		why: "Review the changes.",
		input: { question: QUESTION },
		description: QUESTION,
		rule: { kind: "first" },
		atLeast: "participant",
		raisedAt,
		expiresAt: epochPlus(raisedAt, 180_000),
		eligible: 1,
		answered: 0,
		canAnswer: true,
		canWithdraw: false,
		outcome: null,
		available: true,
		youAnswered: false,
		...extra,
	};
}

function fixture(initial: RequestView[] = []) {
	const revision = standInValue<string>("initial");
	const grant = standInValue<Grant>("both");
	const views = new Map(initial.map((row) => [row.request, row]));
	let rows = initial;
	let revisionNumber = 0;
	const changed = (next: RequestView[]) => {
		rows = next;
		for (const row of next) views.set(row.request, row);
		revision.set(String(++revisionNumber));
	};
	const behavior: {
		count: () => number | Promise<number>;
		page: (after: RequestId | undefined, limit: number) => InboxPage | Promise<InboxPage>;
		read: (request: RequestId) => RequestView | Promise<RequestView>;
		answer: (request: RequestId, args: unknown) => RequestOutcome | null | Promise<RequestOutcome | null>;
	} = {
		count: () => rows.length,
		page: (_after, limit) => ({ rows: rows.slice(0, limit) }),
		read: (request) => {
			const view = views.get(request);
			if (view === undefined) throw forbidden("test: not given");
			return view;
		},
		answer: () => null,
	};
	const requestInbox: StandIn = {
		serve: (host, calls) =>
			host.serve(
				RequestInbox,
				(_params, _principal, _admitted, self) => ({
					revision: revision.watch(self),
					count: async (args) => {
						calls.record({ contract: RequestInbox.name, params: {}, method: "count", args });
						return behavior.count();
					},
					page: async () => assert.fail("Coding reads the actionable page"),
					actionablePage: async (args) => {
						calls.record({ contract: RequestInbox.name, params: {}, method: "actionablePage", args });
						return behavior.page(args.after, args.limit);
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	const requests: StandIn = {
		serve: (host, calls) => {
			host.serve(GrantSource, (_params, self) => ({ grant: grant.watch(self) }));
			host.serve(
				Request,
				(params) => ({
					read: async (args) => {
						calls.record({ contract: Request.name, params, method: "read", args });
						return behavior.read(params.request);
					},
					answer: async (args) => {
						calls.record({ contract: Request.name, params, method: "answer", args });
						return behavior.answer(params.request, args);
					},
					decline: async () => assert.fail("Inbox offers no decline control"),
					withdraw: async () => assert.fail("Inbox offers no withdraw control"),
				}),
				{
					admit: ({ request }, _principal, self) =>
						self.derive([self.get(GrantSource, {}).grant], ([current]) => {
							if (current === "none" || !views.has(request)) return deny("test: not given");
							const granted: ("view" | "respond")[] = current === "both" ? ["view", "respond"] : ["view"];
							return allow({ granted });
						}),
				},
			);
		},
	};
	return {
		behavior,
		changed,
		grant,
		views,
		open: (viewport: Viewport = DESKTOP, address = START) =>
			codingStandIns({ address, viewport, requestInbox, serve: [requests] }, context),
	};
}

async function present(selector: string) {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `${selector} is present`);
		return element;
	});
}

const rowSelector = (request: RequestId) => `[data-coding-inbox-row="${request}"]`;
const answerCalls = (page: PageStandIns) =>
	page.log.calls.filter(({ contract, method }) => contract === Request.name && method === "answer");

let page: PageStandIns | undefined;
const pendingReplies: (() => void)[] = [];

function replyLater<T>(fallback: T) {
	const reply = Promise.withResolvers<T>();
	pendingReplies.push(() => reply.resolve(fallback));
	return reply;
}

afterEach(async () => {
	for (const finish of pendingReplies.splice(0)) finish();
	await page?.close(context);
	page = undefined;
});

it("keeps loading, errors, empty and unavailable distinct and retries the failed reads", async () => {
	const world = fixture();
	const count = replyLater(0);
	world.behavior.count = () => count.promise;
	let pages = 0;
	world.behavior.page = () => {
		if (pages++ === 0) throw new Error("Unavailable now");
		return { rows: [] };
	};
	page = await world.open();
	const shown = page;
	const entry = await present(ENTRY);
	assert.equal(entry.getAttribute("aria-label"), "Inbox");
	await page.user.click(entry);
	await page.screen.findByText("Couldn't load the Inbox.");
	assert.ok(page.screen.queryByText("No requests are waiting for you.") === null);
	await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
	await page.screen.findByText("No requests are waiting for you.");
	world.behavior.count = () => 0;
	count.reject(new Error("Count temporarily unavailable"));
	await page.screen.findByText("Couldn't load the Inbox count.");
	assert.equal(entry.getAttribute("aria-label"), "Inbox");
	await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
	assert.equal(pages, 2, "retrying count does not reload pages");
	assert.deepEqual(shown.errors, []);
});

it("reads only the selected request, hides removed permissions and retries a transient read", async () => {
	const place = "Root › Atlas";
	const world = fixture([question(FIRST, { description: "Cached row", place })]);
	let attempt = 0;
	world.behavior.read = () => {
		if (attempt++ === 0) throw new Error("Transient read error");
		return question(FIRST, { input: { question: "Fresh question" }, place });
	};
	page = await world.open();
	const shown = page;
	await page.user.click(await present(ENTRY));
	await page.screen.findByRole("heading", { name: /^Atlas$/ });
	assert.deepEqual(
		page.frames.holds().filter(({ contract }) => contract === Request.name),
		[],
	);
	await page.user.click(await present(rowSelector(FIRST)));
	await page.screen.findByText("Couldn't load the request.");
	await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
	await page.screen.findByText("Fresh question");
	const detail = within(await present("[data-coding-inbox-detail]"));
	assert.ok(detail.getByText("Atlas"));
	assert.ok(detail.getByText("Agent"));
	assert.ok(document.querySelector("[data-coding-inbox-detail] a") === null);
	const holds = page.frames.holds().filter(({ contract }) => contract === Request.name);
	assert.deepEqual(
		holds.map(({ params }) => JSON.parse(params)),
		[{ request: FIRST }],
	);
	assert.ok(page.screen.queryByText("Cached row") === null);
	assert.ok(page.screen.getByRole("button", { name: "Send answer" }));
	world.grant.set("view");
	await page.screen.findByText("Unavailable to answer");
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	world.grant.set("none");
	await page.screen.findByText("This request is unavailable.");
	assert.ok(page.screen.queryByText("Fresh question") === null);
	assert.ok(detail.queryByText("Atlas") === null);
	assert.ok(detail.queryByText("Agent") === null);
	assert.deepEqual(shown.errors, []);
});

it("shows the agent icon and short name in the list and detail beside a person's name and initial", async () => {
	const sessionName = "Investigate the deployment timeout regressions";
	const world = fixture([
		question(FIRST, { asker: `${sessionName}'s agent` }),
		question(SECOND, { asker: "Alex Morgan" }),
	]);
	page = await world.open();
	await page.user.click(await present(ENTRY));
	const agent = await present(rowSelector(FIRST));
	const person = await present(rowSelector(SECOND));
	assert.ok(within(agent).getByText("Agent"));
	assert.ok(agent.querySelector("[data-coding-inbox-agent]") !== null);
	assert.ok(within(person).getByText("Alex Morgan"));
	assert.ok(person.querySelector("[data-person-initial]") !== null);
	assert.ok(page.screen.queryByText(sessionName, { exact: false }) === null);
	await page.user.click(agent);
	const detail = await present("[data-coding-inbox-detail]");
	await within(detail).findByText("Agent");
	assert.ok(detail.querySelector("[data-coding-inbox-agent]") !== null);
	assert.ok(within(detail).queryByText(sessionName, { exact: false }) === null);
});

for (const choices of [false, true]) {
	it(`submits one exact ${choices ? "choice" : "text reply"}, including success ${choices ? "with settlement" : "without settlement"}`, async () => {
		const initial = question(
			FIRST,
			choices ? { input: { question: QUESTION, choices: ["Yes", "  Exact choice  "] } } : {},
		);
		const world = fixture([initial]);
		const write = replyLater<RequestOutcome | null>(null);
		world.behavior.answer = () => write.promise;
		page = await world.open();
		const shown = page;
		const entry = await present(ENTRY);
		await page.user.click(entry);
		await page.user.click(await present(rowSelector(FIRST)));
		const send = await page.screen.findByRole("button", { name: "Send answer" });
		await page.user.click(send);
		await page.screen.findByRole("alert");
		assert.deepEqual(answerCalls(page), []);
		const text = choices ? "  Exact choice  " : "A free-text reply";
		if (choices) await page.user.click(page.screen.getByRole("radio", { name: "Exact choice" }));
		else await page.user.type(page.screen.getByRole("textbox", { name: "Your answer" }), text);
		await page.user.click(send);
		const form = document.querySelector("[data-coding-inbox-detail] form");
		assert.ok(form !== null);
		fireEvent.submit(form);
		await waitFor(() => assert.equal(answerCalls(shown).length, 1));
		assert.deepEqual(answerCalls(page)[0]?.args, { answer: { text } });
		await page.screen.findByRole("button", { name: "Sending answer…" });
		const outcome: RequestOutcome | null = choices
			? { kind: "resolved", request: FIRST, at: epochNow(), result: null, answers: [] }
			: null;
		world.views.set(FIRST, { ...initial, canAnswer: outcome === null, youAnswered: true, outcome });
		world.changed([]);
		write.resolve(outcome);
		await page.screen.findByText("You already answered");
		await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
		await page.screen.findByText("No requests are waiting for you.");
		await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
		assert.deepEqual(shown.errors, []);
	});
}

it("drops old count and cursor replies after a revision and keeps unsupported types readable", async () => {
	const first = question(FIRST);
	const second = question(SECOND, { type: "test.inbox.generic", description: "Generic summary" });
	const world = fixture([first, second]);
	const next = replyLater<InboxPage>({ rows: [] });
	const count = replyLater(0);
	world.behavior.page = (after) => (after === undefined ? { rows: [first], next: FIRST } : next.promise);
	world.behavior.count = () => count.promise;
	page = await world.open();
	const shown = page;
	const entry = await present(ENTRY);
	await page.user.click(entry);
	await page.user.click(await page.screen.findByRole("button", { name: "Load more" }));
	await waitFor(() =>
		assert.deepEqual(
			shown.log.calls.filter(({ method }) => method === "actionablePage").map(({ args }) => args),
			[{ limit: 25 }, { after: FIRST, limit: 25 }],
		),
	);
	world.behavior.page = () => ({ rows: [second] });
	world.behavior.count = () => 1;
	world.changed([second]);
	await present(rowSelector(SECOND));
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 1 request waiting"));
	next.resolve({ rows: [first], next: FIRST });
	count.resolve(40);
	await new Promise<void>((done) => requestAnimationFrame(() => done()));
	assert.equal(entry.getAttribute("aria-label"), "Inbox, 1 request waiting");
	assert.ok(document.querySelector(rowSelector(FIRST)) === null);
	assert.ok(page.screen.queryByRole("button", { name: "Load more" }) === null);
	await page.user.click(await present(rowSelector(SECOND)));
	await page.screen.findByText("You can't answer this type of request from the Inbox yet.");
	assert.ok(page.screen.getByText("Generic summary"));
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	assert.deepEqual(shown.errors, []);
});

it("updates the visible list and badge on raise, paging, settlement, expiry and type loss", async () => {
	const place = "Root › Studio › Personal";
	const first = question(FIRST, { place });
	const second = question(SECOND, { place });
	const world = fixture();
	page = await world.open();
	const shown = page;
	const entry = await present(ENTRY);
	await page.user.click(entry);
	await page.screen.findByText("No requests are waiting for you.");
	world.behavior.page = (after) => (after === undefined ? { rows: [first], next: FIRST } : { rows: [second] });
	world.changed([first, second]);
	await page.user.click(await page.screen.findByRole("button", { name: "Load more" }));
	await present(rowSelector(SECOND));
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-coding-inbox-row]")].map((row) => row.dataset.codingInboxRow),
		[FIRST, SECOND],
	);
	assert.equal(
		page.screen.getAllByRole("heading", { name: /^Studio › Personal$/ }).length,
		1,
		"loading more continues the same place group",
	);
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 2 requests waiting"));

	await page.user.click(await present(rowSelector(FIRST)));
	await page.screen.findByRole("button", { name: "Send answer" });
	assert.ok(page.screen.getByText("Studio › Personal"));
	world.views.set(FIRST, { ...first, canAnswer: false, outcome: { request: FIRST, at: epochNow(), kind: "expired" } });
	world.behavior.page = () => ({ rows: [second] });
	world.changed([second]);
	await page.screen.findByText("Expired");
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 1 request waiting"));
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.user.click(await present(rowSelector(SECOND)));
	await page.screen.findByRole("button", { name: "Send answer" });
	world.views.set(SECOND, { ...second, available: false, canAnswer: false });
	world.behavior.page = () => ({ rows: [] });
	world.changed([]);
	await page.screen.findByText("Unavailable to answer");
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.screen.findByText("No requests are waiting for you.");
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
	assert.deepEqual(shown.errors, []);
});

it("keeps a correctable draft through a reread and drops late detail replies after a new selection", async () => {
	const first = question(FIRST);
	const second = question(SECOND, { input: { question: "Second question" } });
	const world = fixture([first, second]);
	const oldRead = replyLater(first);
	let delayFirst = false;
	world.behavior.read = (request) => (request === FIRST ? (delayFirst ? oldRead.promise : first) : second);
	world.behavior.answer = () => {
		throw new Error("Correct the answer and send it again");
	};
	page = await world.open();
	const shown = page;
	await page.user.click(await present(ENTRY));
	await page.user.click(await present(rowSelector(FIRST)));
	await page.user.type(await page.screen.findByRole("textbox", { name: "Your answer" }), "Keep my draft");
	await page.user.click(page.screen.getByRole("button", { name: "Send answer" }));
	await page.screen.findByText("Couldn't send your answer. Check the request and try again.");
	assert.equal(page.screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" }).value, "Keep my draft");
	const before = page.log.calls.filter(
		({ contract, method }) => contract === Request.name && method === "read",
	).length;
	delayFirst = true;
	world.changed([first, second]);
	await waitFor(() =>
		assert.equal(
			shown.log.calls.filter(({ contract, method }) => contract === Request.name && method === "read").length,
			before + 1,
		),
	);
	assert.equal(page.screen.getByRole<HTMLButtonElement>("button", { name: "Send answer" }).disabled, true);
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.user.click(await present(rowSelector(SECOND)));
	await page.screen.findByText("Second question");
	oldRead.resolve(question(FIRST, { input: { question: "Late confidential question" } }));
	await new Promise<void>((done) => requestAnimationFrame(() => done()));
	assert.equal(page.screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" }).value, "");
	assert.ok(page.screen.queryByText("Late confidential question") === null);
	assert.ok(page.screen.getByText("Second question"));
	assert.deepEqual(shown.errors, []);
});

it("a fast device checks the deadline once and can still send when the server says the question is open", async () => {
	const now = epochNow();
	const first = question(FIRST, { raisedAt: epochPlus(now, -120_000), expiresAt: epochPlus(now, -60_000) });
	const world = fixture([first]);
	const confirmed = replyLater(first);
	let reads = 0;
	world.behavior.read = () => (++reads === 1 ? first : confirmed.promise);
	world.behavior.answer = () => {
		world.views.set(FIRST, { ...first, youAnswered: true });
		world.behavior.read = () => world.views.get(FIRST)!;
		world.changed([]);
		return null;
	};
	page = await world.open(PHONE);
	const shown = page;
	await page.user.click(await present("[data-coding-rail-open]"));
	const entry = await present(ENTRY);
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 1 request waiting"));
	await page.user.click(entry);
	await page.user.click(await present(rowSelector(FIRST)));
	await waitFor(() => assert.equal(reads, 2, "the device's elapsed deadline triggers one confirmation read"));
	assert.ok(page.screen.queryByText("Expired") === null);
	confirmed.resolve(first);
	const send = await page.screen.findByRole<HTMLButtonElement>("button", { name: "Send answer" });
	await waitFor(() => assert.equal(send.disabled, false));
	await page.user.type(page.screen.getByRole("textbox", { name: "Your answer" }), "The server says it is open");
	assert.equal(reads, 2, "the same deadline is not checked repeatedly");
	await page.user.click(send);
	await page.screen.findByText("You already answered");
	assert.deepEqual(
		answerCalls(shown).map(({ args }) => args),
		[{ answer: { text: "The server says it is open" } }],
	);
	assert.deepEqual(shown.errors, []);
});

it("keeps focus and the caret while another request arrives and waits for fresh permission to send", async () => {
	const first = question(FIRST);
	const second = question(SECOND, { input: { question: "An unrelated question" } });
	const world = fixture([first]);
	page = await world.open(PHONE, pathTo([PI, P3, DEPLOY_FIX], `/-/~inbox/${FIRST}?app=pi.coding.app`));
	const shown = page;
	const field = await page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	await page.user.type(field, "Draft");
	field.setSelectionRange(2, 2);
	const recheck = replyLater(first);
	world.behavior.read = () => recheck.promise;
	world.changed([first, second]);
	const send = page.screen.getByRole<HTMLButtonElement>("button", { name: "Send answer" });
	await waitFor(() => assert.equal(send.disabled, true));
	assert.ok(
		page.screen.queryByText(QUESTION) === null,
		"the draft is independent of the previous question projection",
	);
	assert.ok(document.activeElement === field, "refresh leaves the focused textarea mounted");
	assert.equal(field.selectionStart, 2);
	assert.ok(send.form !== null);
	fireEvent.submit(send.form);
	await page.user.keyboard("X");
	assert.equal(field.value, "DrXaft");
	assert.deepEqual(answerCalls(shown), []);
	const fresh = question(FIRST, { input: { question: "The fresh question" } });
	recheck.resolve(fresh);
	await page.screen.findByText("The fresh question");
	await waitFor(() => assert.equal(send.disabled, false));
	assert.ok(document.activeElement === field);
	assert.equal(field.selectionStart, 3);
	world.grant.set("none");
	await page.screen.findByText("This request is unavailable.");
	assert.ok(page.screen.queryByText("The fresh question") === null);
	assert.ok(page.screen.queryByRole("textbox", { name: "Your answer" }) === null);
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	assert.deepEqual(shown.errors, []);
});

it("rereads after a write races settlement and drops a successful write after dismissal", async () => {
	const first = question(FIRST);
	const second = question(SECOND);
	const world = fixture([first, second]);
	const late = replyLater<RequestOutcome | null>(null);
	world.behavior.answer = (request) => {
		if (request === SECOND) return late.promise;
		world.views.set(FIRST, {
			...first,
			canAnswer: false,
			outcome: { request: FIRST, at: epochNow(), kind: "resolved" },
		});
		world.changed([second]);
		throw forbidden("The request settled before this reply");
	};
	page = await world.open();
	const shown = page;
	await page.user.click(await present(ENTRY));
	await page.user.click(await present(rowSelector(FIRST)));
	await page.user.type(await page.screen.findByRole("textbox", { name: "Your answer" }), "First reply");
	await page.user.click(page.screen.getByRole("button", { name: "Send answer" }));
	await page.screen.findByText("Settled");
	assert.ok(page.screen.queryByRole("button", { name: "Send answer" }) === null);
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.user.click(await present(rowSelector(SECOND)));
	await page.user.type(await page.screen.findByRole("textbox", { name: "Your answer" }), "Second reply");
	await page.user.click(page.screen.getByRole("button", { name: "Send answer" }));
	await page.screen.findByRole("button", { name: "Sending answer…" });
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox]") === null));
	world.changed([]);
	late.resolve(null);
	await waitFor(() =>
		assert.equal(document.querySelector(ENTRY)?.getAttribute("aria-label"), "Inbox, 0 requests waiting"),
	);
	assert.ok(document.querySelector("[data-coding-inbox]") === null);
	assert.equal(shown.history.url, START);
	assert.deepEqual(shown.errors, []);
});

it("keeps desktop detail in the sheet's one history entry and restores focus to the Inbox button", async () => {
	const world = fixture([question(FIRST)]);
	page = await world.open();
	const shown = page;
	const entry = await present(ENTRY);
	const before = page.log.moves.length;
	await page.user.click(entry);
	await page.user.click(await present(rowSelector(FIRST)));
	assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: START }]);
	page.back();
	await waitFor(() => {
		assert.ok(document.querySelector("[data-coding-inbox]") === null);
		assert.ok(document.activeElement === entry);
	});
	assert.equal(page.history.url, START);
	assert.ok(document.querySelector("[data-coding-session]") !== null);
	assert.deepEqual(shown.errors, []);
});

it("takes the drawer's entry and returns to the previous Coding screen from the phone route", async () => {
	const world = fixture([question(FIRST)]);
	page = await world.open(PHONE);
	const shown = page;
	const before = page.log.moves.length;
	await page.user.click(await present("[data-coding-rail-open]"));
	await page.user.click(await present(`[data-coding-drawer] [data-coding-rail-foot] ${ENTRY}`));
	await page.user.click(await present(rowSelector(FIRST)));
	const detail = pathTo([PI, P3, DEPLOY_FIX], `/-/~inbox/${FIRST}?app=pi.coding.app`);
	assert.deepEqual(page.log.moves.slice(before), [
		{ kind: "push", to: START },
		{ kind: "replace", to: LIST },
		{ kind: "push", to: detail },
	]);
	await page.screen.findByRole("button", { name: "Send answer" });
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await waitFor(() => assert.equal(shown.history.url, LIST));
	page.back();
	await waitFor(() => assert.equal(shown.history.url, START));
	await present("[data-coding-session]");
	assert.ok(document.querySelector("[data-coding-drawer]") === null);
	assert.deepEqual(shown.errors, []);
});

it("accepts cold opaque request ids and rejects malformed Inbox pieces", async () => {
	assert.equal(codingRoute.parse(["~inbox", ""]), undefined);
	assert.equal(codingRoute.parse(["~inbox", "some-id", "extra"]), undefined);
	assert.deepEqual(codingRoute.parse(["~inbox", "@opaque.id"])?.value, { kind: "inbox", request: "@opaque.id" });
	const world = fixture();
	page = await world.open(PHONE, pathTo([PI, P3, DEPLOY_FIX], "/-/~inbox/@opaque.id?app=pi.coding.app"));
	await page.screen.findByText("This request is unavailable.");
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.screen.findByText("No requests are waiting for you.");
	assert.equal(page.history.url, LIST);
	assert.deepEqual(page.errors, []);
});

it("a cold Inbox piece with extra segments falls back to the underlying Coding screen", async () => {
	const world = fixture();
	page = await world.open(PHONE, pathTo([PI, P3, DEPLOY_FIX], "/-/~inbox/request/extra?app=pi.coding.app"));
	const shown = page;
	await waitFor(() => assert.equal(shown.history.url, START));
	await present("[data-coding-session]");
	assert.ok(document.querySelector("[data-coding-inbox]") === null);
	assert.deepEqual(
		page.frames.holds().filter(({ contract }) => contract === Request.name),
		[],
	);
	assert.deepEqual(page.errors, []);
});
