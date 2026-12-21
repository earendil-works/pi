// Coding's Inbox on actual page holds and history, with controllable replies from the Request and RequestInbox objects.

import assert from "node:assert/strict";
import { afterEach, it, type TestContext } from "node:test";
import {
	allow,
	bool,
	type ConnectionState,
	constant,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	deny,
	epochNow,
	epochPlus,
	forbidden,
	lit,
	type MessageData,
	NAME_MAX,
	NO_TIME,
	obj,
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
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type Attempt, type AttemptId, CredentialSignIn, type FlowName, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { builtInKindOf, COMPATIBLE_APIS, CompatibleKind } from "@earendil-works/pi-roam/v1/providers";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf, PageConnection, requestForm } from "@earendil-works/pi-roam/v1/web";
import { AskElevation, AskRole, ThingRequestForm } from "@earendil-works/pi-roam/v1/web/kit";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { agentsStandIn } from "../../../test/agent-stand-in.ts";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationTick, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { CardKind, ShapeV1, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { Review } from "../../../test/plugins/request-raise-probe/contract.ts";
import reviewWeb from "../../../test/plugins/request-raise-probe/web.tsx";
import { codingRoute } from "../app-route.ts";

const START = at([PI, P3, DEPLOY_FIX]);
const LIST = pathTo([PI, P3, DEPLOY_FIX], "/-/~inbox?app=pi.coding.app");
const ENTRY = "[data-coding-inbox-entry]";
const TOOLBAR_INBOX = `[data-coding-rail-foot] ${ENTRY}`;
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
		description: extra.description ?? (extra.input ? Question.describeInput(extra.input) : QUESTION),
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

type PageOptions = Pick<
	Parameters<typeof codingStandIns>[0],
	"agents" | "conversations" | "facets" | "kinds" | "p3Makes" | "piMakes" | "builtIns" | "serve"
>;

function fixture(initial: RequestView[] = []) {
	const revision = standInValue<string>("0:0");
	const grant = standInValue<Grant>("both");
	const views = new Map(initial.map((row) => [row.request, row]));
	let rows = initial;
	let revisionNumber = 0;
	// Revisions as the server writes them: a request change moves the first part, an access change the second.
	let access = 0;
	const accessChanged = () => {
		access += 1;
		revision.set(`${revisionNumber}:${access}`);
	};
	const changed = (next: RequestView[]) => {
		rows = next;
		for (const row of next) views.set(row.request, row);
		revision.set(`${++revisionNumber}:${access}`);
	};
	const behavior: {
		count: () => number | Promise<number>;
		page: (after: RequestId | undefined, limit: number) => InboxPage | Promise<InboxPage>;
		history: (after: RequestId | undefined, limit: number) => InboxPage | Promise<InboxPage>;
		read: (request: RequestId) => RequestView | Promise<RequestView>;
		answer: (request: RequestId, args: unknown) => RequestOutcome | null | Promise<RequestOutcome | null>;
	} = {
		count: () => rows.length,
		page: (_after, limit) => ({ rows: rows.slice(0, limit) }),
		history: () => ({ rows: [...views.values()].filter((row) => row.outcome !== null) }),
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
					page: async (args) => {
						calls.record({ contract: RequestInbox.name, params: {}, method: "page", args });
						assert.ok(args.closed);
						return behavior.history(args.after, args.limit);
					},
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
					decline: async (args) => {
						calls.record({ contract: Request.name, params, method: "decline", args });
						const request = params.request;
						const outcome = { request, kind: "declined", at: epochNow(), by: ids.person("anna") } as const;
						views.set(request, { ...views.get(request)!, canAnswer: false, youDeclined: true, outcome });
						changed(rows.filter((row) => row.request !== request));
						return outcome;
					},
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
		accessChanged,
		grant,
		views,
		open: (viewport: Viewport = DESKTOP, address = START, options?: PageOptions) =>
			codingStandIns(
				{
					address,
					viewport,
					requestInbox,
					...options,
					serve: [requests, sessionModels(), ...(options?.serve ?? [])],
				},
				context,
			),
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
const itemSelector = (request: RequestId) => `[data-coding-inbox-item="${request}"]`;
async function expectEmptyInbox(shown: PageStandIns) {
	const empty = await present("[data-coding-inbox] [data-coding-inbox-empty]");
	assert.ok(within(empty).getByText("All caught up"));
	assert.ok(document.querySelector("[data-request-pane], [data-sheet-frame], [data-coding-inbox-detail]") === null);
	assert.equal(document.querySelectorAll("[data-coding-inbox-empty]").length, 1);
	// The sheet disappears before the browser finishes returning to the list's history entry.
	await waitFor(() => assert.equal(shown.log.moves.at(-1)?.kind, "traverse"));
}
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
	assert.ok(page.screen.queryByText("All caught up") === null);
	await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
	await page.screen.findByText("All caught up");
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
	assert.ok(within(await present(itemSelector(FIRST))).getByText("Atlas"));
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
	assert.ok(detail.queryByText("Agent") === null);
	assert.ok(document.querySelector("[data-coding-inbox-detail] a") === null);
	const holds = page.frames.holds().filter(({ contract }) => contract === Request.name);
	assert.deepEqual(
		holds.map(({ params }) => JSON.parse(params)),
		[{ request: FIRST }],
	);
	assert.ok(detail.queryByText("Cached row") === null);
	assert.ok(page.screen.getByRole("button", { name: "Submit" }));
	world.grant.set("view");
	await page.screen.findByText("Unavailable to answer");
	assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
	world.grant.set("none");
	await page.screen.findByText("This request is unavailable.");
	assert.ok(page.screen.queryByText("Fresh question") === null);
	assert.ok(detail.queryByText("Atlas") === null);
	assert.ok(detail.queryByText("Agent") === null);
	assert.deepEqual(shown.errors, []);
});

it("uses the replacement transcript link for both the request menu and the detail", async () => {
	const facet = defineFacet((_host, self) => {
		self.contribute(Components, [
			componentOf(
				TranscriptEntryLink,
				({ session, conversation, entry, children }) => children(`/read/${session}/${conversation}/${entry}`),
				{ replaces: true },
			),
		]);
	});
	const world = fixture([question(FIRST, { conversation: { session: LOOSE, key: "37", entry: "80" } })]);
	page = await world.open(DESKTOP, LIST, { facets: [{ name: "example.viewer", facet }] });
	const href = `/read/${LOOSE}/37/80`;
	await page.user.click(await present("[data-coding-inbox-more]"));
	const action = await page.screen.findByRole("menuitem", { name: "Open in session" });
	assert.equal(action.getAttribute("href"), href);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox-menu]") === null));
	await page.user.click(await present(rowSelector(FIRST)));
	const link = await page.screen.findByRole("link", { name: "Open in session" });
	assert.equal(link.getAttribute("href"), href);
	assert.deepEqual(page.errors, []);
});

it("offers the committed session in the menu and detail and removes stale links", async () => {
	const origin = { session: DEPLOY_FIX, key: "2", entry: "80" };
	const first = question(FIRST, {
		asker: "Deploy fix's agent",
		place: "Root › Studio › Deploy fix",
		conversation: origin,
	});
	const world = fixture([first]);
	page = await world.open();
	await page.user.click(await present(ENTRY));
	const item = await present(itemSelector(FIRST));
	assert.ok(within(item).queryByRole("link") === null);
	assert.equal(within(item).getAllByText("Deploy fix").length, 1);
	await page.user.click(within(item).getByRole("button", { name: /Actions for/ }));
	const link = await page.screen.findByRole("menuitem", { name: "Open in session" });
	assert.match(link.getAttribute("href") ?? "", /\/~c\/2\/~entry\/80\?app=pi.coding.app$/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox-menu]") === null));
	await page.user.click(await present(rowSelector(FIRST)));
	const detail = await present("[data-coding-inbox-detail]");
	assert.equal((await within(detail).findByRole("link")).getAttribute("href"), link.getAttribute("href"));
	await page.user.click(await present("[data-sheet-close]"));
	for (const entry of ["080", "0", ""]) {
		const previous = await present(itemSelector(FIRST));
		world.changed([{ ...first, conversation: { ...origin, entry } }]);
		await waitFor(() => assert.ok(!previous.isConnected));
		await page.user.click(await present("[data-coding-inbox-more]"));
		const menu = await present("[data-coding-inbox-menu]");
		assert.ok(menu.querySelector("a") === null);
		assert.ok(within(menu).getByRole("menuitem", { name: "Decline" }));
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!menu.isConnected));
	}
	world.changed([question(FIRST)]);
	await waitFor(() => assert.equal(document.body.textContent?.includes("Studio"), false));
	assert.ok((await present(itemSelector(FIRST))).querySelector("a") === null);
});

it("undoes without a write, and checks for lost permission and other answers before declining", async () => {
	const first = question(FIRST);
	const second = question(SECOND, { rule: { kind: "everyone" }, eligible: 2 });
	const world = fixture([first, second]);
	const shown = await world.open();
	page = shown;
	await shown.user.click(await present(ENTRY));
	const decline = async (id: RequestId) => {
		await shown.user.click(within(await present(itemSelector(id))).getByRole("button", { name: /Actions for/ }));
		await shown.user.click(await shown.screen.findByRole("menuitem", { name: "Decline" }));
	};
	await decline(FIRST);
	const undo = await shown.screen.findByRole("button", { name: "Undo" });
	assert.ok(document.activeElement === undo);
	await shown.user.click(undo);
	assert.ok(document.activeElement === (await present(rowSelector(FIRST))));
	assert.equal(
		shown.log.calls.some(({ contract }) => contract === Request.name),
		false,
	);
	await decline(FIRST);
	await decline(SECOND);
	assert.ok(document.querySelector("[data-coding-inbox-count]") === null);
	assert.ok(document.querySelector("[data-coding-inbox-badge]") === null);
	world.views.set(FIRST, { ...first, canAnswer: false });
	world.views.set(SECOND, { ...second, youAnswered: true });
	await shown.screen.findByText("Couldn't decline the request.", {}, { timeout: 10_000 });
	await present(rowSelector(SECOND));
	assert.ok(shown.log.calls.every(({ method }) => method !== "decline" && method !== "answer"));
	assert.equal((await present("[data-coding-inbox-count]")).textContent, "2");
});

it("leads with the visible session, highlights a person and omits the default agent byline", async () => {
	const sessionName = "Investigate the deployment timeout regressions";
	const world = fixture([
		question(FIRST, { asker: `${sessionName}'s agent`, place: "Root › Studio" }),
		question(SECOND, { asker: "Alex Morgan", place: "Root › Studio › Trip planning" }),
		question(requestId("plugin"), { asker: "Plugin", place: "Root › Studio" }),
	]);
	page = await world.open();
	await page.user.click(await present(ENTRY));
	const agent = await present(itemSelector(FIRST));
	const person = await present(itemSelector(SECOND));
	assert.equal(agent.querySelector("[data-coding-inbox-title]")?.textContent, sessionName);
	assert.ok(within(agent).queryByText("Agent") === null);
	assert.ok(agent.querySelector("[data-coding-inbox-agent]") === null);
	assert.equal(person.querySelector("[data-coding-inbox-title]")?.textContent, "Trip planning");
	assert.equal(person.querySelector("[data-coding-inbox-workspace]")?.textContent, "Studio");
	const plugin = await present(itemSelector(requestId("plugin")));
	assert.equal(plugin.querySelector("[data-coding-inbox-title]")?.textContent, "Studio");
	assert.ok(within(plugin).getByText("Plugin"));
	assert.ok(plugin.querySelector("[data-coding-inbox-plugin]") !== null);
	assert.ok(within(person).getByText("Alex Morgan"));
	assert.ok(person.querySelector("[data-person-initial]") !== null);
	assert.equal(agent.querySelector("[data-coding-inbox-workspace]")?.textContent, "Studio");
	assert.ok(within(agent).getByText(sessionName));
	assert.ok(within(person).queryByText(sessionName) === null);
	await page.user.click(await present(rowSelector(FIRST)));
	const detail = await present("[data-coding-inbox-detail]");
	await within(detail).findByText(sessionName);
	assert.ok(within(detail).getByText("Studio"));
	assert.ok(within(detail).queryByText("Agent") === null);
	await page.user.click(await present(rowSelector(SECOND)));
	const second = await present(`[data-coding-inbox-detail="${SECOND}"]`);
	await within(second).findByText("Alex Morgan");
	assert.ok(second.querySelector("[data-person-initial]") !== null);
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
		const send = await page.screen.findByRole("button", { name: "Submit" });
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
		await page.screen.findByRole("button", { name: "Submitting…" });
		const outcome: RequestOutcome | null = choices
			? { kind: "resolved", request: FIRST, at: epochNow(), result: null, answers: [] }
			: null;
		world.views.set(FIRST, {
			...initial,
			canAnswer: outcome === null,
			youAnswered: true,
			yourAnswer: { text },
			outcome,
		});
		world.changed([]);
		write.resolve(outcome);
		await expectEmptyInbox(shown);
		await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
		if (choices) {
			await page.user.click(await page.screen.findByRole("tab", { name: "History" }));
			await page.screen.findByText("You answered");
			const row = await present(rowSelector(FIRST));
			assert.ok(!row.textContent?.includes(text.trim()));
			await page.user.click(row);
			const detail = within(await present("[data-coding-inbox-detail]"));
			assert.equal((await detail.findByText(text.trim())).textContent, text);
			assert.ok(document.querySelector("[data-coding-inbox-next]") === null);
			assert.ok(detail.queryByRole("button", { name: "Submit" }) === null);
		} else assert.ok(page.screen.queryByRole("tab", { name: "History" }) === null);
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
	await present(`${itemSelector(SECOND)} [data-coding-inbox-icon] svg`);
	await page.user.click(await present(rowSelector(SECOND)));
	await page.screen.findByText("You can't answer this type of request from the Inbox yet.");
	assert.ok(within(await present("[data-coding-inbox-detail]")).getByText("Generic summary"));
	assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
	assert.deepEqual(shown.errors, []);
});

it("keeps one desktop pane through new arrivals and closes it after the last decline", async () => {
	const third = question(requestId("third"), { input: { question: "Third question?" } });
	const first = question(FIRST);
	const second = question(SECOND, { input: { question: "Second question?" } });
	const world = fixture([first, second, third]);
	const shown = await world.open(DESKTOP, LIST);
	page = shown;
	await shown.user.click(await present(rowSelector(FIRST)));
	const frame = await present("[data-request-pane]");
	assert.ok(document.querySelector("[data-sheet-frame]") === null);
	const sheet = within(frame);
	const previous = sheet.getByRole("button", { name: "Previous request" });
	const next = sheet.getByRole("button", { name: "Next request" });
	const moves = shown.log.moves.length;
	assert.equal(previous.getAttribute("aria-disabled"), "true");
	const answer = () => sheet.getByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	await sheet.findByRole("heading", { name: QUESTION });
	await shown.user.type(answer(), "Unsent reply");
	await shown.user.click(await present(`${itemSelector(SECOND)} [data-coding-inbox-more]`));
	await present("[data-coding-inbox-menu]");
	await shown.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox-menu]") === null));
	assert.ok(frame.isConnected, "Escape closes the menu first");
	assert.equal(answer().value, "Unsent reply");
	await shown.user.click(await present(rowSelector(SECOND)));
	await sheet.findByRole("heading", { name: "Second question?" });
	assert.equal((await present(rowSelector(SECOND))).getAttribute("aria-current"), "true");
	await shown.user.click(await present(rowSelector(FIRST)));
	await sheet.findByRole("heading", { name: QUESTION });
	assert.equal(answer().value, "Unsent reply");
	await shown.user.click(next);
	await sheet.findByRole("heading", { name: "Second question?" });
	assert.equal(answer().value, "");
	await shown.user.click(previous);
	await sheet.findByRole("heading", { name: QUESTION });
	assert.equal(answer().value, "Unsent reply");
	assert.deepEqual(answerCalls(shown), []);
	await shown.user.click(next);
	await sheet.findByRole("heading", { name: "Second question?" });
	const arrival = question(requestId("new"), { input: { question: "New question?" } });
	world.changed([arrival, first, second, third]);
	await present(rowSelector(arrival.request));
	await sheet.findByRole("heading", { name: "Second question?" });
	await shown.user.click(sheet.getByRole("button", { name: "Decline" }));
	await sheet.findByRole("heading", { name: "Third question?" });
	assert.equal(next.getAttribute("aria-disabled"), "true");
	await shown.user.click(sheet.getByRole("button", { name: "Decline" }));
	await sheet.findByRole("heading", { name: QUESTION });
	assert.equal(answer().value, "Unsent reply");
	world.changed([arrival]);
	await sheet.findByRole("heading", { name: "New question?" });
	assert.equal(previous.getAttribute("aria-disabled"), "true");
	assert.equal(next.getAttribute("aria-disabled"), "true");
	assert.equal(shown.log.moves.length, moves);
	assert.ok(frame.isConnected);
	await shown.user.click(sheet.getByRole("button", { name: "Decline" }));
	await expectEmptyInbox(shown);
	assert.ok(!frame.isConnected);
	assert.equal(shown.history.url, LIST);
	assert.deepEqual(shown.errors, []);
});

it("advances in the same phone drawer and closes it after the last decline", async () => {
	const world = fixture([question(FIRST), question(SECOND, { input: { question: "Second question?" } })]);
	const shown = await world.open(PHONE, LIST);
	page = shown;
	await shown.user.click(await present(rowSelector(FIRST)));
	const drawer = await present('[data-sheet-frame="drawer"]');
	const sheet = within(drawer);
	await shown.user.click(await sheet.findByRole("button", { name: "Decline" }));
	await sheet.findByRole("heading", { name: "Second question?" });
	await shown.user.click(sheet.getByRole("button", { name: "Decline" }));
	await expectEmptyInbox(shown);
	assert.ok(!drawer.isConnected);
	assert.equal(shown.history.url, LIST);
	await shown.user.click(await shown.screen.findByRole("tab", { name: "History" }));
	await shown.user.click(await present(rowSelector(SECOND)));
	await within(await present('[data-sheet-frame="drawer"]')).findByText("Declined");
	assert.deepEqual(shown.errors, []);
});

it("retries the next page from the sheet and keeps a later request selected through a refresh", async () => {
	const first = question(FIRST);
	const second = question(SECOND, { input: { question: "Older request?" } });
	const world = fixture([first, second]);
	let fail = true;
	world.behavior.page = (after) => {
		if (!after) return { rows: [first], next: FIRST };
		assert.equal(after, FIRST);
		if (fail) throw new Error("Page not available yet");
		return { rows: [second] };
	};
	const shown = await world.open(PHONE, LIST);
	page = shown;
	await shown.user.click(await present(rowSelector(FIRST)));
	const sheet = within(await present("[data-sheet-frame]"));
	await sheet.findByText("Couldn't load the Inbox.");
	fail = false;
	await shown.user.click(sheet.getByRole("button", { name: "Retry" }));
	await present(rowSelector(SECOND));
	await shown.user.click(sheet.getByRole("button", { name: "Next request" }));
	const draft = await sheet.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	await shown.user.type(draft, "Still writing");
	const refresh = replyLater<InboxPage>({ rows: [second] });
	world.behavior.page = (after) => (after ? refresh.promise : { rows: [first], next: FIRST });
	world.changed([first, second]);
	await waitFor(() => assert.ok(document.querySelector(rowSelector(SECOND)) === null));
	await sheet.findByRole("heading", { name: "Older request?" });
	refresh.resolve({ rows: [second] });
	await present(rowSelector(SECOND));
	assert.ok(draft.isConnected);
	assert.equal(draft.value, "Still writing");
	shown.back();
	await waitFor(() => assert.ok(!draft.isConnected));
	await shown.user.click(await present(rowSelector(SECOND)));
	const reopened = await shown.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	assert.equal(reopened.value, "", "Closing the sheet discards unsent drafts");
	assert.deepEqual(shown.errors, []);
});

it("pages closed requests on demand, keeps the phone's place and discards stale attribution on a revision", async () => {
	const at = epochPlus(epochNow(), -120_000);
	const first = question(FIRST, {
		canAnswer: false,
		raisedAt: epochPlus(at, -60_000),
		outcome: {
			kind: "resolved",
			request: FIRST,
			at,
			answers: [{ person: ids.person("anna"), name: "Anna", answer: { text: "Private answer" } }],
			result: "Private result",
		},
	});
	const second = question(SECOND, {
		canAnswer: false,
		youAnswered: true,
		youDeclined: true,
		outcome: { kind: "declined", request: SECOND, at },
	});
	const world = fixture();
	world.views.set(SECOND, second);
	const third = question(requestId("expired"), {
		canAnswer: false,
		outcome: { kind: "expired", request: requestId("expired"), at },
	});
	world.behavior.history = (after) => {
		if (after === undefined) return { rows: [first], next: FIRST };
		if (after === FIRST) return { rows: [second], next: SECOND };
		return { rows: [third] };
	};
	const shown = await world.open(PHONE, LIST);
	page = shown;
	const reads = () =>
		shown.log.calls
			.filter(({ contract, method }) => contract === RequestInbox.name && method === "page")
			.map(({ args }) => args);
	await shown.screen.findByText("All caught up");
	const history = await shown.screen.findByRole("tab", { name: "History" });
	assert.ok(shown.screen.getByRole("tab", { name: "Waiting for me", selected: true }));
	assert.deepEqual(reads(), [{ closed: true, limit: 1 }]);
	await shown.user.click(history);
	const row = await present(rowSelector(FIRST));
	assert.ok(within(row).getByText("Answered by Anna"));
	assert.equal((await present(itemSelector(FIRST))).querySelector("time")?.dateTime, new Date(at).toISOString());
	assert.ok(document.querySelector("[data-coding-inbox-more]") === null);
	assert.ok(!row.textContent?.includes("Private"));
	await shown.screen.findByText("You declined");
	await shown.user.click(shown.screen.getByRole("button", { name: "Load more" }));
	await shown.screen.findByText("Expired");
	await shown.user.click(await shown.screen.findByText("You declined"));
	const sheet = within(await present('[data-sheet-frame="drawer"] [data-coding-inbox-detail]'));
	await sheet.findByText("Declined");
	assert.ok(shown.screen.queryByRole("button", { name: "Submit" }) === null);
	shown.back();
	await waitFor(() => assert.ok(document.activeElement === document.querySelector(rowSelector(SECOND))));
	assert.ok(shown.screen.getByRole("tab", { name: "History", selected: true }));
	assert.deepEqual(reads(), [
		{ closed: true, limit: 1 },
		{ closed: true, after: FIRST, limit: 24 },
		{ closed: true, after: SECOND, limit: 25 },
	]);
	world.behavior.history = () => ({ rows: [{ ...first, outcome: { kind: "resolved", request: FIRST, at } }] });
	world.changed([]);
	await shown.screen.findByText("Resolved");
	assert.ok(shown.screen.queryByText("Answered by Anna") === null);
	assert.ok(shown.screen.queryByText("You declined") === null);
	assert.ok(document.querySelector("[data-coding-inbox-count]") === null);
	world.behavior.history = () => ({ rows: [] });
	world.changed([]);
	await shown.screen.findByText("All caught up");
	assert.ok(shown.screen.queryByRole("tab", { name: "History" }) === null);
	assert.ok(shown.screen.queryByRole("heading", { name: "Waiting for me" }) === null);
	assert.ok(shown.screen.getByRole("region", { name: "Inbox" }) === document.activeElement);
	assert.deepEqual(shown.errors, []);
});

it("updates the visible list and badge on raise, paging, settlement, expiry and type loss", async () => {
	const session = { workspace: DEPLOY_FIX, place: "Root › p3 › Deploy fix", asker: "Deploy fix's agent" };
	const first = question(FIRST, session);
	const second = question(SECOND, session);
	const other = question(requestId("other-place"), {
		place: "Root › Loose ends",
		workspace: LOOSE,
		rule: { kind: "everyone" },
		eligible: 4,
		answered: 1,
		declined: 1,
	});
	const world = fixture();
	page = await world.open();
	const shown = page;
	const entry = await present(ENTRY);
	await page.user.click(entry);
	await page.screen.findByText("All caught up");
	world.behavior.page = (after) =>
		after === undefined ? { rows: [first, other], next: other.request } : { rows: [second] };
	world.changed([first, other, second]);
	await page.user.click(await page.screen.findByRole("button", { name: "Load more" }));
	await present(rowSelector(SECOND));
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-coding-inbox-row]")].map((row) => row.dataset.codingInboxRow),
		[FIRST, other.request, SECOND],
		"loading an older request from the first session preserves newest-first order",
	);
	assert.ok(document.querySelector("[data-coding-inbox-list] h3") === null);
	for (const request of [FIRST, SECOND]) {
		const row = within(await present(itemSelector(request)));
		assert.ok(row.getByText("p3"));
		assert.equal(row.getAllByText("Deploy fix").length, 1, "the path names the session once");
	}
	const separate = within(await present(itemSelector(other.request)));
	assert.ok(separate.getByText("Loose ends"));
	assert.ok(separate.getByText(/2 of 4 responded/));
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 3 requests waiting"));

	await page.user.click(await present(rowSelector(FIRST)));
	await page.screen.findByRole("button", { name: "Submit" });
	const detail = within(await present("[data-coding-inbox-detail]"));
	assert.ok(detail.getByText("Deploy fix"));
	assert.ok(detail.getByText("p3"));
	world.views.set(FIRST, { ...first, canAnswer: false, outcome: { request: FIRST, at: epochNow(), kind: "expired" } });
	world.behavior.page = () => ({ rows: [second] });
	world.changed([second]);
	await present(`[data-coding-inbox-detail="${SECOND}"]`);
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 1 request waiting"));
	await page.screen.findByRole("button", { name: "Submit" });
	world.views.set(SECOND, { ...second, available: false, canAnswer: false });
	world.behavior.page = () => ({ rows: [] });
	world.changed([]);
	await expectEmptyInbox(shown);
	assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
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
	await page.user.click(page.screen.getByRole("button", { name: "Submit" }));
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
	assert.equal(page.screen.getByRole<HTMLButtonElement>("button", { name: "Submit" }).disabled, true);
	await page.user.click(await present("[data-sheet-close]"));
	await page.user.click(await present(rowSelector(SECOND)));
	const detail = within(await present("[data-coding-inbox-detail]"));
	await detail.findByText("Second question");
	oldRead.resolve(question(FIRST, { input: { question: "Late confidential question" } }));
	await new Promise<void>((done) => requestAnimationFrame(() => done()));
	assert.equal(page.screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" }).value, "");
	assert.ok(page.screen.queryByText("Late confidential question") === null);
	assert.ok(detail.getByText("Second question"));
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
	const send = await page.screen.findByRole<HTMLButtonElement>("button", { name: "Submit" });
	await waitFor(() => assert.equal(send.disabled, false));
	await page.user.type(page.screen.getByRole("textbox", { name: "Your answer" }), "The server says it is open");
	assert.equal(reads, 2, "the same deadline is not checked repeatedly");
	await page.user.click(send);
	await expectEmptyInbox(shown);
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
	const send = page.screen.getByRole<HTMLButtonElement>("button", { name: "Submit" });
	await waitFor(() => assert.equal(send.disabled, true));
	assert.ok(
		page.screen.queryByText(QUESTION) !== null,
		"the last read's words stay while a reread is on its way: no flash of the placeholder",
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
	assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
	assert.deepEqual(shown.errors, []);
});

it("advances after a write races settlement and drops a successful write after dismissal", async () => {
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
	await page.user.click(page.screen.getByRole("button", { name: "Submit" }));
	await present(`[data-coding-inbox-detail="${SECOND}"]`);
	const next = await page.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	assert.equal(next.value, "");
	await page.user.type(next, "Second reply");
	assert.equal(next.value, "Second reply");
	await page.user.click(page.screen.getByRole("button", { name: "Submit" }));
	await page.screen.findByRole("button", { name: "Submitting…" });
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-inbox-detail]") === null));
	world.changed([]);
	late.resolve(null);
	await waitFor(() =>
		assert.equal(document.querySelector(ENTRY)?.getAttribute("aria-label"), "Inbox, 0 requests waiting"),
	);
	assert.ok(document.querySelector("[data-coding-inbox-detail]") === null);
	assert.equal(shown.history.url, LIST);
	assert.deepEqual(shown.errors, []);
});

it("opens Inbox with Space and keeps it, its count and dot in the collapsed rail", async () => {
	const world = fixture();
	page = await world.open();
	const shown = page;
	const reads = () =>
		shown.log.calls.filter(({ contract, method }) => contract === RequestInbox.name && method === "count").length;
	const entry = await present(TOOLBAR_INBOX);
	await waitFor(() => assert.equal(entry.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
	const dot = "[data-coding-inbox-badge]";
	assert.ok(entry.querySelector(dot) === null);
	entry.focus();
	await page.user.keyboard(" ");
	await page.screen.findByText("All caught up");
	assert.equal(shown.history.url, LIST);
	assert.equal(entry.getAttribute("aria-current"), "page");
	assert.ok(document.querySelector("[data-sheet-frame]") === null);
	const collapse = await present("[data-coding-rail-collapse]");
	const before = reads();
	await page.user.click(collapse);
	await waitFor(() => assert.equal(collapse.getAttribute("aria-label"), "Expand sidebar"));
	const compact = await present(TOOLBAR_INBOX);
	assert.equal(compact.getAttribute("aria-current"), "page");
	assert.ok(collapse.querySelector(dot) === null);
	world.behavior.count = () => 100;
	world.changed([]);
	await waitFor(() => assert.equal(document.querySelector("[data-coding-inbox-count]")?.textContent, "100"));
	assert.ok(shown.screen.queryByText("All caught up") === null);
	assert.equal(reads(), before + 1, "one count read for the revision, none for collapsing");
	await waitFor(() => assert.equal(compact.getAttribute("aria-label"), "Inbox, 100 requests waiting"));
	assert.equal(document.querySelectorAll(dot).length, 1, "the compact rail's Inbox shows the dot");
	assert.ok(compact.querySelector(dot) !== null);
	assert.equal(collapse.getAttribute("aria-description"), null);
	await page.user.click(collapse);
	const expanded = await present(TOOLBAR_INBOX);
	await waitFor(() => assert.equal(expanded.getAttribute("aria-label"), "Inbox, 100 requests waiting"));
	assert.equal(expanded.getAttribute("aria-current"), "page");
	assert.equal(reads(), before + 1, "expanding reuses the latest count");
	assert.equal(document.querySelectorAll(dot).length, 1);
	assert.equal(expanded.querySelector(dot)?.textContent, "");
	world.behavior.count = () => 0;
	world.changed([]);
	await waitFor(() => assert.equal(expanded.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
	assert.ok(document.querySelector(dot) === null);
	assert.deepEqual(shown.errors, []);
});

it("opens the Inbox page without New and returns from desktop detail to the same focused row", async () => {
	const world = fixture([question(FIRST)]);
	page = await world.open(DESKTOP, START, { piMakes: [] });
	const shown = page;
	const entry = await present(TOOLBAR_INBOX);
	await present(`[data-coding-row="${P3}"]`);
	assert.ok(document.querySelector("[data-coding-new]") === null);
	const before = page.log.moves.length;
	entry.focus();
	await page.user.keyboard("{Enter}");
	const row = await present(rowSelector(FIRST));
	assert.equal(entry.getAttribute("aria-current"), "page");
	assert.ok(document.querySelector("[data-coding-row][data-active]") === null);
	assert.ok(document.querySelector("[data-coding-session], [data-sheet-frame]") === null);
	const title = page.screen.getByRole("heading", { name: "Inbox", level: 2 });
	assert.ok(!title.hasAttribute("tabindex"));
	assert.ok(document.activeElement === entry, "Opening Inbox keeps keyboard focus in the sidebar");
	assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: LIST }]);
	assert.equal(entry.getAttribute("aria-pressed"), "true");
	await page.user.click(row);
	await present("[data-request-pane] [data-coding-inbox-detail]");
	assert.ok(document.querySelector("[data-sheet-frame]") === null);
	assert.equal(row.getAttribute("aria-current"), "true");
	assert.deepEqual(page.log.moves.slice(before + 1), [{ kind: "push", to: LIST }]);
	world.changed([question(FIRST), question(SECOND)]);
	await present(rowSelector(SECOND));
	const refreshed = await present(rowSelector(FIRST));
	page.back();
	await waitFor(() => {
		assert.ok(document.querySelector("[data-request-pane]") === null);
		assert.ok(document.activeElement === refreshed);
	});
	assert.equal(page.history.url, LIST);
	assert.equal(shown.log.calls.filter(({ method }) => method === "actionablePage").length, 2);
	await page.user.click(entry);
	await present("[data-coding-session]");
	assert.equal(page.history.url, START);
	assert.equal(entry.getAttribute("aria-pressed"), "false");
	assert.ok(entry.getAttribute("aria-current") === null);
	assert.deepEqual(shown.errors, []);
});

it("returns to the session's focused side tab when Inbox is pressed again", async () => {
	const notes = pathTo([PI, P3, DEPLOY_FIX], "/-/~side/roam-test-coding-side.notes?app=pi.coding.app");
	page = await fixture().open(DESKTOP, notes, { facets: [{ name: "coding-side", facet: codingSide }] });
	await present("[data-side-entry='notes']");
	await page.user.click(await present(`${TOOLBAR_INBOX}[aria-pressed="false"]`));
	await present("[data-coding-inbox]");
	await page.user.click(await present(`${TOOLBAR_INBOX}[aria-pressed="true"]`));
	await present("[data-side-entry='notes']");
	assert.equal(page.history.url, notes);
	assert.deepEqual(page.errors, []);
});

it("takes the sidebar drawer's entry and opens a sheet over the phone Inbox", async () => {
	const world = fixture([question(FIRST)]);
	page = await world.open(PHONE);
	const shown = page;
	const before = page.log.moves.length;
	await page.user.click(await present("[data-coding-rail-open]"));
	await page.user.click(await present(`[data-coding-drawer] ${TOOLBAR_INBOX}`));
	const row = await present(rowSelector(FIRST));
	await page.user.click(row);
	await present('[data-sheet-frame="drawer"] [data-coding-inbox-detail]');
	assert.ok(shown.screen.queryByRole("button", { name: "Back to Inbox" }) === null);
	assert.deepEqual(page.log.moves.slice(before), [
		{ kind: "push", to: START },
		{ kind: "replace", to: LIST },
		{ kind: "push", to: LIST },
	]);
	await page.screen.findByRole("button", { name: "Submit" });
	assert.ok(document.querySelector("[data-sheet-frame] [data-sheet-close]") === null);
	await page.user.keyboard("{Escape}");
	await waitFor(() => {
		assert.ok(document.querySelector("[data-sheet-frame]") === null);
		assert.ok(document.activeElement === row);
	});
	assert.equal(shown.history.url, LIST);
	page.back();
	await waitFor(() => assert.equal(shown.history.url, START));
	await present("[data-coding-session]");
	assert.ok(document.querySelector("[data-coding-drawer]") === null);
	assert.deepEqual(shown.errors, []);
});

it("offers the committed address only on a fresh projection, even while the draft survives an older reply", async () => {
	const origin = { session: LOOSE, key: "37", toolCall: "old-tool", ancestors: ["18"] };
	const waiting = question(FIRST, { conversation: origin });
	const placed = question(FIRST, { conversation: { ...origin, entry: "80" }, place: "Private review location" });
	const world = fixture([waiting]);
	const shown = await world.open(DESKTOP, LIST.replace("?", `/${FIRST}?`));
	page = shown;
	const link = () => shown.screen.queryByRole("link", { name: "Open in session" });
	const draft = await shown.screen.findByRole("textbox", { name: "Your answer" });
	await shown.user.type(draft, "Tuesday");
	assert.ok(link() === null);
	for (const bad of [
		{ ...origin, entry: "080" },
		{ ...origin, entry: "9007199254740992" },
		{ ...origin, entry: "80", key: "9007199254740992" },
		{ ...origin, entry: "80", key: "0" },
	]) {
		const invalid = `Invalid anchor ${bad.key}/${bad.entry}`;
		world.changed([question(FIRST, { conversation: bad, input: { question: invalid } })]);
		await shown.screen.findByRole("heading", { name: invalid });
		assert.ok(link() === null);
	}
	world.changed([placed]);
	assert.equal(
		(await shown.screen.findByRole("link", { name: "Open in session" })).getAttribute("href"),
		`/at/w/${LOOSE}/-/~c/37/~entry/80?app=pi.coding.app`,
	);
	const late = replyLater(placed);
	const started = Promise.withResolvers<void>();
	const read = world.behavior.read;
	world.behavior.read = () => {
		started.resolve();
		return late.promise;
	};
	world.changed([placed]);
	await started.promise;
	await waitFor(() => {
		assert.ok(link() === null, "the address waits for a fresh read");
		assert.equal(shown.screen.getByRole<HTMLButtonElement>("button", { name: "Submit" }).disabled, true);
	});
	assert.ok(shown.screen.queryByText("Private review location") !== null, "the last read's words stay meanwhile");

	world.behavior.read = read;
	world.changed([question(FIRST, { input: { question: "Can still answer" } })]);
	await shown.screen.findByText("Can still answer");
	late.resolve(placed);
	await late.promise;
	await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
	assert.ok(link() === null);
	assert.ok(shown.screen.queryByText("Private review location") === null);
	assert.ok(shown.screen.getByRole("textbox", { name: "Your answer" }) === draft);
	assert.equal((draft as HTMLTextAreaElement).value, "Tuesday");
	assert.equal(shown.screen.getByRole<HTMLButtonElement>("button", { name: "Submit" }).disabled, false);
	world.changed([placed]);
	await shown.screen.findByRole("link", { name: "Open in session" });
	assert.deepEqual(shown.errors, []);
});

async function openInline(
	test: TestContext,
	data: Partial<RequestView>,
	{ viewport = DESKTOP, ...options }: PageOptions & { viewport?: Viewport } = {},
	initialEntry?: string,
) {
	const conversations = await conversationStandIn(DEPLOY_FIX, context, ["read"]);
	test.after(async () => {
		await page?.close(context);
		page = undefined;
		await conversations.close(context);
	});
	const root = await conversations.harness.root(context);
	const entry = { kind: "pi.things.request", data: { request: FIRST, toolCall: "ask" } };
	const submission = await root.submit({ type: "write", entry }, context);
	const placed = await submission.wait(context);
	assert.ok(placed.entry !== undefined);
	const origin = { session: DEPLOY_FIX, key: conversationKey(root.id), entry: String(placed.entry) };
	const ready = question(FIRST, { conversation: origin, ...data });
	const world = fixture([
		initialEntry === undefined ? ready : { ...ready, conversation: { ...origin, entry: initialEntry } },
	]);
	const shown = await world.open(viewport, START, {
		agents: agentsStandIn([DEPLOY_FIX]),
		conversations: [conversations],
		...options,
	});
	page = shown;
	const card = within(await present('[data-transcript-entry="pi.things.request"]'));
	return { world, shown, card, ready, root };
}

/** The card keeps its waiting label while the full form repeats only its icon and title. */
async function checkRequestSheet(title: string, frame: "modal" | "drawer") {
	const sheet = within(await present(`[data-sheet-frame="${frame}"]`));
	const heading = await sheet.findByRole("heading", { name: title });
	const icon = heading.previousElementSibling;
	assert.ok(icon?.matches('[aria-hidden="true"]') && icon.querySelector("svg"));
	assert.ok(sheet.queryByText("Waiting for an answer") === null);
	return sheet;
}

it("shows the MCP sign-in icon and its waiting text in the transcript", async (test) => {
	const waiting = "Waiting for a person to sign in";
	const { shown, card } = await openInline(
		test,
		{
			type: "pi.mcp.sign-in",
			workspace: DEPLOY_FIX,
			input: { server: ids.thing("github"), workspace: DEPLOY_FIX },
			waiting,
			canAnswer: false,
		},
		{ builtIns: ["mcp"] },
	);
	await card.findByText(waiting);
	const title = card.getByText("Sign in");
	assert.ok(title.previousElementSibling?.querySelector("svg"));
	assert.deepEqual(shown.errors, []);
});

it("uses one plugin form for the stored entry and the Inbox, and rejects stale or malformed form data", async (test) => {
	const review = plugin("test.inbox-fixture").request("review", {
		version: 1,
		input: obj({ file: str() }),
		answer: obj({ allow: bool() }),
		answeredBy: { atLeast: "editor" },
		waiting: "Waiting for review",
	});
	const facet = defineFacet((_host, self) => {
		requestForm(self, review, ({ input, compact, canAnswer, progress, answer }) => (
			<button type="button" disabled={!canAnswer} onClick={() => void answer({ allow: true })}>
				{compact ? "Preview" : "Approve"} {input.file} ({progress.answered}/{progress.of})
			</button>
		));
	});
	const { world, shown, card, ready } = await openInline(
		test,
		{
			type: review.name,
			waiting: review.waiting,
			description: "Review edit",
			input: { file: "plan.md" },
			eligible: 3,
			answered: 1,
		},
		{ facets: [{ name: "test.inbox-fixture", facet }] },
	);
	await card.findByRole("button", { name: "Preview plan.md (1/3)" });
	assert.ok(card.getByText("Waiting for review"));
	await shown.user.click(await present(ENTRY));
	await shown.user.click(await present(rowSelector(FIRST)));
	const submit = await shown.screen.findByRole("button", { name: "Approve plan.md (1/3)" });
	assert.ok(within(await present("[data-coding-inbox-detail]")).getByText("Waiting for review"));
	await shown.user.click(submit);
	await waitFor(() =>
		assert.deepEqual(
			answerCalls(shown).map((call) => call.args),
			[{ answer: { allow: true } }],
		),
	);
	await shown.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-request-pane]") === null));
	shown.back();
	const reopened = within(await present('[data-transcript-entry="pi.things.request"]'));
	world.changed([{ ...ready, input: { file: 4 }, description: "Changed input" }]);
	await reopened.findByText("Changed input");
	assert.ok(reopened.queryByRole("button") === null);
	world.changed([{ ...ready, canAnswer: false, outcome: { request: FIRST, kind: "resolved", at: epochNow() } }]);
	await reopened.findByText("Answered");
	assert.ok(reopened.queryByText("Waiting for review") === null);
	assert.deepEqual(shown.errors, []);
});

for (const [schema, button, expected] of [
	[obj({}), "Allow", {}],
	[obj({ accepted: bool() }), "No", { accepted: false }],
	[obj({ accepted: lit(true) }), "Yes", { accepted: true }],
	[obj({ decision: oneOf("Later", "Now", "Now") }), "Now", { decision: "Now" }],
	[obj({ decision: oneOf("Decline", "Later") }), '"Decline"', { decision: "Decline" }],
	[obj({ decision: oneOf(1, "1") }), '"1"', { decision: "1" }],
] as const) {
	it(`uses the default ChoiceForm to send ${button} without a custom renderer`, async (test) => {
		const choice = plugin("test.inbox-fixture").request("decision", {
			version: 1,
			input: obj({}),
			answer: schema,
			answeredBy: { atLeast: "participant" },
		});
		const facet = defineFacet((_host, self) => requestForm(self, choice));
		const { shown, card } = await openInline(
			test,
			{ type: choice.name, description: "Schedule update", input: {} },
			{ facets: [{ name: "test.inbox-fixture", facet }] },
		);
		await card.findByText("Schedule update");
		assert.ok(card.getByRole("button", { name: "Decline" }));
		if (button === "Yes") assert.ok(card.queryByRole("button", { name: "No" }) === null);
		await shown.user.click(card.getByRole("button", { name: button }));
		await waitFor(() =>
			assert.deepEqual(
				answerCalls(shown).map((call) => call.args),
				[{ answer: expected }],
			),
		);
		assert.deepEqual(shown.errors, []);
	});
}

for (const surface of ["Inbox", "transcript"]) {
	it(`answers Review from the ${surface} with No, as a resolved answer rather than a decline`, async (test) => {
		const input = { subject: "The deployment plan" };
		const { world, shown, card, ready } = await openInline(
			test,
			{ type: Review.name, input, description: Review.describeInput(input) },
			{ facets: [{ name: "request-raise-probe", facet: reviewWeb }] },
		);
		await card.findByText(input.subject);
		let form = card;
		if (surface === "Inbox") {
			await shown.user.click(await present(ENTRY));
			const row = await present(rowSelector(FIRST));
			await within(row).findByText(input.subject, { exact: false });
			await shown.user.click(row);
			form = within(await present("[data-coding-inbox-detail]"));
			await form.findByRole("heading", { name: input.subject });
		}
		const no = await form.findByRole("button", { name: "No" });
		assert.deepEqual(
			form
				.getAllByRole("button", { name: /^(Decline|No|Yes)$/ })
				.map((button) => [button.textContent, button.dataset.hierarchy]),
			[
				["Decline", "tertiary"],
				["No", "secondary"],
				["Yes", "primary"],
			],
		);
		const result = { accepted: false };
		const at = epochNow();
		const answers = [{ person: ids.person("anna"), name: "Anna", at, answer: result }];
		const outcome: RequestOutcome = { request: FIRST, kind: "resolved", at, result, answers };
		world.behavior.answer = () => {
			world.views.set(FIRST, { ...ready, canAnswer: false, youAnswered: true, yourAnswer: result, outcome });
			world.changed([]);
			return outcome;
		};
		await shown.user.click(no);
		if (surface === "Inbox") {
			await expectEmptyInbox(shown);
			assert.ok(shown.screen.queryByRole("button", { name: "No" }) === null);
			shown.back();
		}
		const answered = within(await present('[data-transcript-entry="pi.things.request"]'));
		await answered.findByText("Answered");
		assert.ok(answered.queryByRole("button", { name: "No" }) === null);
		assert.deepEqual(
			shown.log.calls.filter(({ contract, method }) => contract === Request.name && method !== "read"),
			[
				{
					contract: Request.name,
					params: { request: FIRST },
					method: "answer",
					args: { answer: { accepted: false } },
				},
			],
		);
		assert.deepEqual(shown.errors, []);
	});
}

it("opens the role sheet, limits Where to the session path and grants only on explicit approval", async (test) => {
	const { world, shown, card, ready } = await openInline(test, {
		type: AskRole.name,
		input: { role: "editor" },
		description: "Role for an agent: editor",
		place: "Root › p3",
	});
	await card.findByText("Waiting for an answer");
	await shown.user.click(await card.findByRole("button", { name: "Give role…" }));
	await shown.screen.findByText(/makes this session Private/);
	await checkRequestSheet("Role", "modal");
	assert.ok(card.getByText("Waiting for an answer"));
	const where = await shown.screen.findByRole("button", { name: /Where.*p3/ });
	assert.deepEqual(answerCalls(shown), []);
	await shown.user.click(where);
	const root = await present(`[data-pick-option="${PI}"]`);
	assert.equal(document.querySelectorAll("[data-pick-option]").length, 2);
	await shown.user.click(root);
	await shown.user.click(shown.screen.getByRole("button", { name: /Role.*Editor/ }));
	await shown.user.click(await present('[data-pick-option="viewer"]'));
	assert.deepEqual(answerCalls(shown), []);
	await shown.user.click(shown.screen.getByRole("button", { name: "Give role" }));
	await waitFor(() =>
		assert.deepEqual(
			answerCalls(shown).map((call) => call.args),
			[{ answer: { workspace: PI, role: "viewer" } }],
		),
	);
	const at = epochNow();
	const result = { workspace: PI, role: "viewer" } as const;
	const answers = [{ person: ids.person("anna"), name: "Anna", at, answer: result }];
	assert.ok(document.querySelector("[data-sheet-frame]"), "the sheet waits for the reader's recorded reply");
	world.changed([
		{
			...ready,
			canAnswer: false,
			youAnswered: true,
			outcome: { request: FIRST, kind: "resolved", at, result, answers },
			answers,
		},
	]);
	await card.findByText(/Anna approved Viewer/);
	assert.ok(document.querySelector("[data-sheet-frame]") === null);
	assert.ok(card.getByText("Editor access for an agent"));
	// An Admin of the asked workspace may lack Share at the granted workspace.
	world.changed([{ ...ready, canAnswer: false, outcome: { request: FIRST, kind: "resolved", at } }]);
	await waitFor(() => {
		assert.ok(card.getByText("Answered"));
		assert.ok(card.queryByText(/approved Viewer/) === null);
	});
	assert.deepEqual(shown.errors, []);
});

it("opens the elevation sheet: Where the asked place or one below it, Ends in an hour unless picked, Approve alone grants", async (test) => {
	const { shown, card } = await openInline(test, {
		type: AskElevation.name,
		input: {},
		description: AskElevation.describeInput({}),
		place: "Root › p3",
	});
	await shown.user.click(await card.findByRole("button", { name: "Review…" }));
	await shown.screen.findByText(/makes this session Private/);
	await checkRequestSheet("Admin", "modal");
	await shown.user.click(await shown.screen.findByRole("button", { name: /Where.*p3/ }));
	await present(`[data-pick-option="${P3}"]`);
	assert.ok(document.querySelector(`[data-pick-option="${PI}"]`) === null, "never wider than the asked place");
	await shown.user.click(await present(`[data-pick-option="${P3}"]`));
	const ends = await shown.screen.findByRole("button", { name: /Ends.*In 1 hour/ });
	assert.deepEqual(answerCalls(shown), []);
	await shown.user.click(ends);
	await shown.user.click(await present('[data-pick-option="takeBack"]'));
	assert.deepEqual(answerCalls(shown), [], "picking an end grants nothing");
	await shown.user.click(shown.screen.getByRole("button", { name: "Approve" }));
	await waitFor(() =>
		assert.deepEqual(
			answerCalls(shown).map((call) => call.args),
			[{ answer: { workspace: P3, until: NO_TIME } }],
			"approved until taken back, at the asked place",
		),
	);
	assert.deepEqual(shown.errors, []);
});

it("approves an elevation for an hour by default, and starts a renewal from the last one's end and place where offered", async (test) => {
	const first = await openInline(test, {
		type: AskElevation.name,
		input: {},
		description: AskElevation.describeInput({}),
		place: "Root › p3",
	});
	await first.shown.user.click(await first.card.findByRole("button", { name: "Review…" }));
	const before = epochNow();
	await first.shown.user.click(await first.shown.screen.findByRole("button", { name: "Approve" }));
	await waitFor(() => assert.equal(answerCalls(first.shown).length, 1));
	const { until } = (answerCalls(first.shown)[0]!.args as { answer: { until: number } }).answer;
	assert.ok(until >= before + 3_600_000 && until <= epochNow() + 3_600_000, "in an hour");
	await page?.close(context);
	page = undefined;
	const renewal = await openInline(test, {
		type: AskElevation.name,
		// The last approval's place (Pi) is not offered here: Where starts at the asked one.
		input: { renewal: { lasted: 0, workspace: PI } },
		description: AskElevation.describeInput({}),
		place: "Root › p3",
	});
	await renewal.shown.user.click(await renewal.card.findByRole("button", { name: "Review…" }));
	await renewal.shown.screen.findByText("Asked again: last time Admin was given until taken back.");
	await renewal.shown.screen.findByRole("button", { name: /Ends.*When I take it back/ });
	await renewal.shown.screen.findByRole("button", { name: /Where.*p3/ });
	assert.deepEqual(renewal.shown.errors, []);
});

it("keeps the session sheet open when someone else settles the request", async (test) => {
	const input = { role: "viewer" } as const;
	const { shown, card, world, ready } = await openInline(test, {
		type: AskRole.name,
		input,
		description: AskRole.describeInput(input),
	});
	await shown.user.click(await card.findByRole("button", { name: "Give role…" }));
	const sheet = await checkRequestSheet("Role", "modal");
	world.changed([{ ...ready, canAnswer: false, outcome: { request: FIRST, kind: "resolved", at: epochNow() } }]);
	await card.findByText("Answered");
	assert.ok(document.querySelector("[data-sheet-frame]"), "another person's reply leaves the request sheet open");
	assert.ok(sheet.getByText("Settled"));
	assert.deepEqual(shown.errors, []);
});

it("discards a broader grant when the Role sheet is dismissed", async (test) => {
	const input = { role: "viewer" } as const;
	const { shown, card, world, ready } = await openInline(
		test,
		{ type: AskRole.name, input, description: AskRole.describeInput(input) },
		{ builtIns: ["translations"] },
	);
	const open = async () => {
		await shown.user.click(await card.findByRole("button", { name: "Give role…" }));
		return within(await present("[data-sheet-frame]"));
	};
	const sheet = await open();
	await shown.user.click(await sheet.findByRole("button", { name: /Where.*p3/ }));
	await shown.user.click(await present(`[data-pick-option="${PI}"]`));
	await shown.user.click(sheet.getByRole("button", { name: /Role.*Viewer/ }));
	await shown.user.click(await present('[data-pick-option="admin"]'));
	await shown.user.click(await sheet.findByRole("button", { name: /Role.*Admin/ }));
	await present('[data-pick-option="admin"]');
	const fresh = replyLater(ready);
	const read = world.behavior.read;
	world.behavior.read = () => fresh.promise;
	world.changed([ready, question(SECOND)]);
	await waitFor(() => assert.ok(document.querySelector("[data-pick-option]") === null));
	world.behavior.read = read;
	fresh.resolve(ready);
	await sheet.findByRole("button", { name: /Role.*Admin/ });
	await shown.user.click(await present("[data-sheet-close]"));
	await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null));
	const reopened = await open();
	await reopened.findByRole("button", { name: /Where.*p3/ });
	assert.ok(reopened.getByRole("button", { name: /Role.*Viewer/ }));
	await shown.user.click(reopened.getByRole("button", { name: "Decline" }));
	await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null));
	await card.findByText("Declined");
	assert.deepEqual(answerCalls(shown), []);
	shown.behavior.setLanguage("de");
	await card.findByRole("heading", { name: /Betrachter/ });
	assert.deepEqual(shown.errors, []);
});

it("uses the chosen kind's real Make form and submits through Request.answer only once ready", async (test) => {
	const prefill = { name: "Suggestion", input: { html: "<p>Draft</p>" } };
	const input = { kind: WidgetKind.name, category: "kind", prefill } as const;
	const { shown, card, world, ready } = await openInline(
		test,
		{ type: ThingRequestForm.name, input, description: ThingRequestForm.describeInput(input) },
		{ viewport: PHONE, builtIns: ["html-widgets"], p3Makes: [WidgetKind.name], kinds: [WidgetKind] },
	);
	await card.findByRole("heading", { name: "Make Widget" });
	await shown.user.click(await card.findByRole("button", { name: "Make…" }));
	const field = await shown.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
	const name = shown.screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
	assert.equal(name.value, prefill.name);
	assert.equal(field.value, prefill.input.html);
	const sheet = await checkRequestSheet("Make", "drawer");
	assert.ok(sheet.getByRole("heading", { name: "Make Widget" }));
	const make = shown.screen.getByRole<HTMLButtonElement>("button", { name: "Make" });
	assert.ok(!make.disabled);
	await shown.user.clear(field);
	assert.ok(make.disabled);
	await shown.user.type(field, "<p>Hi</p>");
	fireEvent.change(name, { target: { value: "x".repeat(NAME_MAX + 1) } });
	assert.ok(make.disabled);
	await shown.screen.findByText(/at most 200 characters/);
	fireEvent.change(name, { target: { value: "Greeting" } });
	const fresh = replyLater(ready);
	const read = world.behavior.read;
	world.behavior.read = () => fresh.promise;
	world.changed([ready, question(SECOND)]);
	await waitFor(() => assert.ok(field.closest("[hidden]") !== null));
	fireEvent.click(make);
	assert.deepEqual(answerCalls(shown), []);
	world.behavior.read = read;
	fresh.resolve(ready);
	await waitFor(() => assert.ok(field.closest("[hidden]") === null));
	world.behavior.answer = () => {
		throw new Error("Try again");
	};
	await shown.user.click(make);
	await waitFor(() => assert.ok(!field.isConnected || sheet.queryByRole("alert") !== null));
	assert.ok(field.isConnected, "a failed response leaves the request form open for retry");
	assert.equal(field.value, "<p>Hi</p>");
	assert.equal(name.value, "Greeting");
	const result = replyLater<RequestOutcome | null>(null);
	world.behavior.answer = () => result.promise;
	await shown.user.click(make);
	await waitFor(() => assert.ok(name.closest("[inert]") !== null));
	assert.ok(name.isConnected);
	world.views.set(FIRST, {
		...ready,
		youAnswered: true,
		canAnswer: false,
		outcome: { request: FIRST, kind: "resolved", at: epochNow() },
	});
	result.resolve(null);
	await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null));
	const response = { answer: { kind: WidgetKind.name, name: "Greeting", input: { html: "<p>Hi</p>" } } };
	assert.deepEqual(
		answerCalls(shown).map((call) => call.args),
		[response, response],
	);
	assert.ok(!shown.log.calls.some(({ method }) => method === "makeThing"));
	assert.deepEqual(shown.errors, []);
});

it("doesn't submit an empty input for a missing Make plugin", async (test) => {
	const input = { kind: WidgetKind.name, category: "kind" } as const;
	const { shown, card } = await openInline(
		test,
		{ type: ThingRequestForm.name, input, description: ThingRequestForm.describeInput(input) },
		{ kinds: [WidgetKind], p3Makes: [WidgetKind.name] },
	);
	await shown.user.click(await card.findByRole("button", { name: "Make…" }));
	const sheet = within(await present("[data-sheet-frame]"));
	await sheet.findByText("Not available");
	assert.ok(sheet.getByRole<HTMLButtonElement>("button", { name: "Make" }).disabled);
	assert.ok(sheet.queryByRole("textbox") === null);
	assert.deepEqual(answerCalls(shown), []);
});

it("names Make requests in the Inbox and requires a matching implementation for an interface", async () => {
	const input = { kind: ShapeV1.name, category: "interface" } as const;
	const provider = { kind: builtInKindOf("anthropic")!.name, category: "kind" } as const;
	const world = fixture([
		question(FIRST, { type: ThingRequestForm.name, input, description: ThingRequestForm.describeInput(input) }),
		question(SECOND, {
			type: ThingRequestForm.name,
			input: provider,
			description: ThingRequestForm.describeInput(provider),
		}),
	]);
	page = await world.open(DESKTOP, START, {
		builtIns: ["providers"],
		facets: [{ name: "chrome-kinds", facet: chromeKinds }],
		p3Makes: [CardKind.name, TagKind.name],
		kinds: [CardKind, TagKind],
	});
	const shown = page;
	await shown.user.click(await present(ENTRY));
	assert.match((await present(rowSelector(SECOND))).textContent, /Make Anthropic/);
	// Shape has no registered interface heading.
	const row = await present(rowSelector(FIRST));
	assert.match(row.textContent, /Make a thing/);
	await shown.user.click(row);
	await within(await present("[data-coding-inbox-detail]")).findByRole("heading", { name: "Make a thing" });
	await shown.user.click(await shown.screen.findByRole("button", { name: "Kind" }));
	assert.ok(shown.screen.getByRole<HTMLButtonElement>("button", { name: "Make" }).disabled);
	const match = await present(`[data-pick-option="${CardKind.name}"]`);
	assert.equal(document.querySelectorAll("[data-pick-option]").length, 1);
	await shown.user.click(match);
	await shown.user.click(shown.screen.getByRole("button", { name: "Make" }));
	await waitFor(() =>
		assert.deepEqual(answerCalls(shown)[0]?.args, { answer: { kind: CardKind.name, name: "Card", input: {} } }),
	);
	assert.deepEqual(shown.errors, []);
});

it("keeps the inline Make kind's own draft mounted through an unrelated Inbox revision", async (test) => {
	const input = { kind: WidgetKind.name, category: "kind" } as const;
	const { world, shown, card, ready } = await openInline(
		test,
		{ type: ThingRequestForm.name, input, description: ThingRequestForm.describeInput(input) },
		{ builtIns: ["html-widgets"], p3Makes: [WidgetKind.name], kinds: [WidgetKind] },
	);
	await shown.user.click(await card.findByRole("button", { name: "Make…" }));
	const html = await shown.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "HTML" });
	await shown.user.type(html, "<p>Keep this draft</p>");
	const make = shown.screen.getByRole<HTMLButtonElement>("button", { name: "Make" });
	const decline = shown.screen.getByRole<HTMLButtonElement>("button", { name: "Decline" });
	const fresh = replyLater(ready);
	const read = world.behavior.read;
	world.behavior.read = () => fresh.promise;
	world.changed([ready, question(SECOND)]);
	await waitFor(() => assert.ok(shown.screen.queryByRole("textbox", { name: "HTML" }) === null));
	assert.ok(html.isConnected, "the kind's own form stays mounted during the reread");
	assert.ok(make.closest("[inert]") && decline.closest("[inert]"), "both controls wait for fresh authority");
	fireEvent.click(make);
	fireEvent.click(decline);
	assert.ok(!shown.log.calls.some(({ contract, method }) => contract === Request.name && method !== "read"));
	world.behavior.read = read;
	fresh.resolve(ready);
	assert.ok((await shown.screen.findByRole("textbox", { name: "HTML" })) === html);
	assert.equal(html.value, "<p>Keep this draft</p>");
	assert.ok(!make.disabled);

	// The Inbox may still answer, but this inline form no longer has the committed address.
	const { conversation, ...withoutTranscript } = ready;
	assert.ok(conversation?.entry !== undefined);
	const { session, key, entry } = conversation;
	assert.deepEqual(
		shown.log.calls.find(({ contract, method }) => contract === Request.name && method === "read")?.args,
		{ at: { session, conversation: key, entry } },
	);
	world.changed([withoutTranscript, question(SECOND)]);
	await waitFor(() => assert.ok(!html.isConnected));
	assert.ok(shown.screen.queryByRole("button", { name: "Make" }) === null);
});

function providerSignIn(flow: FlowName) {
	const attempt = standInValue<Attempt | null>(null);
	let starts = 0;
	let current: Extract<Attempt, { status: "working" }> | undefined;
	// Auth's own words for a browser way, as its server names one: its catalog is on the page (`builtIns`).
	const label: MessageData = { namespace: "pi.auth", key: "withBrowser", params: [] };
	const signIn: StandIn = {
		serve: (host, calls) =>
			host.serve(
				CredentialSignIn,
				(_params, _principal, _admitted, self) => ({
					// A browser way, as an OAuth sign-in is: a make step starts it on its row's press.
					flows: constant([{ flow, methods: [{ method: "oauth", label, browser: true as const }] }]),
					attempt: attempt.watch(self),
					start: async ({ method }) => {
						current = {
							status: "working",
							// These stand in for the opaque attempt ids Auth's server makes.
							attempt: `attempt-in-make-${++starts}` as AttemptId,
							flow,
							method,
							thing: null,
							target: "",
							chose: null,
							prompt: null,
							notices: [{ type: "auth_url", url: "https://provider.example.test/sign-in" }],
						};
						attempt.set(current);
						return current.attempt;
					},
					answer: async () => assert.fail("the request test does not answer sign-in prompts"),
					cancel: async (args) => {
						calls.record({ contract: CredentialSignIn.name, params: {}, method: "cancel", args });
						if (current?.attempt === args.attempt) {
							current = undefined;
							attempt.set(null);
						}
						return null;
					},
				}),
				{ admit: () => constant(allow({})) },
			),
	};
	return {
		signIn,
		finish: () => {
			assert.ok(current !== undefined);
			const { prompt: _prompt, ...finished } = current;
			attempt.set({ ...finished, status: "done" });
			return finished.attempt;
		},
	};
}

for (const provider of [builtInKindOf("anthropic")!, CompatibleKind]) {
	it(`requires a fresh ${provider.name} sign-in in a reopened or different Make request`, async () => {
		const input = { kind: provider.name, category: "kind" } as const;
		const request = { type: ThingRequestForm.name, input, description: ThingRequestForm.describeInput(input) };
		const world = fixture([question(FIRST, request), question(SECOND, request)]);
		const { signIn, finish } = providerSignIn(flowOf(provider));
		const shown = await world.open(DESKTOP, START, {
			builtIns: ["providers", "auth"],
			p3Makes: [provider.name],
			kinds: [provider],
			serve: [signIn],
		});
		page = shown;
		// The provider's tab is `provider-tab.ts`'s to test: none here.
		window.open = () => null;
		await shown.user.click(await present(ENTRY));
		const baseUrl = "https://provider.example.test/v1";
		const open = async (id: RequestId) => {
			await shown.user.click(await present(rowSelector(id)));
			await present(`[data-providers-sign-in="${flowOf(provider)}"]`);
			const make = shown.screen.getByRole<HTMLButtonElement>("button", { name: "Make" });
			if (provider === CompatibleKind) {
				await shown.user.type(await shown.screen.findByRole("textbox", { name: "Address" }), baseUrl);
			}
			assert.ok(make.disabled, "Make cannot silently use a previous sign-in");
			return make;
		};
		// A make step's sign-in has no Sign in button: its way's row starts it.
		const way = () => shown.screen.findByRole("button", { name: /Sign in with your browser/ });
		const signInHere = async () => {
			await shown.user.click(await way());
			await shown.screen.findByRole("link", { name: /to sign in/ });
			return finish();
		};
		const back = async () => shown.user.click(await present("[data-sheet-close]"));

		const first = await open(FIRST);
		const unused = await signInHere();
		await waitFor(() => assert.ok(!first.disabled));
		await back();
		await open(FIRST);
		await way();
		await back();
		const second = await open(SECOND);
		const fresh = await signInHere();
		assert.notEqual(unused, fresh);
		await waitFor(() => assert.ok(!second.disabled));
		assert.deepEqual(answerCalls(shown), []);
		await shown.user.click(second);
		await waitFor(() => {
			const [reply] = answerCalls(shown);
			assert.deepEqual(reply?.params, { request: SECOND });
			assert.deepEqual(reply?.args, {
				answer: {
					kind: provider.name,
					name: provider === CompatibleKind ? "provider.example.test" : "Anthropic",
					input:
						provider === CompatibleKind
							? { attempt: fresh, connection: { baseUrl, api: COMPATIBLE_APIS[0] } }
							: { attempt: fresh },
				},
			});
		});
		assert.deepEqual(shown.errors, []);
	});
}

it("does not cancel a running provider sign-in on Inbox refresh or the loss of transcript Read alone", async () => {
	const provider = builtInKindOf("anthropic")!;
	const input = { kind: provider.name, category: "kind" } as const;
	const ready = question(FIRST, {
		type: ThingRequestForm.name,
		input,
		description: ThingRequestForm.describeInput(input),
		conversation: { session: DEPLOY_FIX, key: "1", entry: "12" },
	});
	const world = fixture([ready]);
	const { signIn } = providerSignIn(flowOf(provider));
	const shown = await world.open(DESKTOP, LIST.replace("?", `/${FIRST}?`), {
		builtIns: ["providers", "auth"],
		p3Makes: [provider.name],
		kinds: [provider],
		serve: [signIn],
	});
	page = shown;
	// The provider's tab is `provider-tab.ts`'s to test: none here.
	window.open = () => null;
	await shown.screen.findByRole("link", { name: "Open in session" });
	// A make step's sign-in has no Sign in button: its way's row starts it.
	await shown.user.click(await shown.screen.findByRole("button", { name: /Sign in with your browser/ }));
	const providerLink = await shown.screen.findByRole("link", { name: /Open Anthropic to sign in/ });
	const cancelled = () =>
		shown.log.calls
			.filter(({ contract, method }) => contract === CredentialSignIn.name && method === "cancel")
			.map(({ args }) => args);
	const { conversation, ...withoutTranscript } = ready;
	assert.ok(conversation !== undefined);
	const fresh = replyLater(withoutTranscript);
	const read = world.behavior.read;
	world.behavior.read = () => fresh.promise;
	world.changed([withoutTranscript, question(SECOND)]);
	await waitFor(() => {
		assert.ok(shown.screen.queryByRole("link", { name: "Open in session" }) === null);
		assert.ok(shown.screen.queryByRole("link", { name: /Open Anthropic to sign in/ }) === null);
	});
	assert.ok(providerLink.isConnected, "the sign-in remains mounted");
	assert.ok(providerLink.closest("[hidden][inert]") !== null, "the sign-in can't be used during the refresh");
	assert.deepEqual(cancelled(), []);
	world.behavior.read = read;
	fresh.resolve(withoutTranscript);
	assert.ok((await shown.screen.findByRole("link", { name: /Open Anthropic to sign in/ })) === providerLink);
	assert.ok(shown.screen.queryByRole("link", { name: "Open in session" }) === null);
	assert.deepEqual(cancelled(), []);

	world.grant.set("view");
	await waitFor(() => assert.deepEqual(cancelled(), [{ attempt: "attempt-in-make-1" }]));
	assert.ok(!providerLink.isConnected, "losing Respond tears down the provider form");
});

it("keeps an inline draft during refresh and only accepts it on the authorized Question card", async (test) => {
	const { world, shown, card, ready } = await openInline(test, {}, {}, "99");
	await card.findByText(QUESTION);
	assert.ok(card.queryByRole("textbox") === null);
	world.changed([ready]);
	await card.findByRole("textbox");
	world.grant.set("view");
	await waitFor(() => assert.ok(card.queryByRole("textbox") === null));
	await card.findByText(QUESTION);
	assert.ok(card.queryByRole("textbox") === null);
	world.grant.set("both");
	const field = await card.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
	const send = card.getByRole<HTMLButtonElement>("button", { name: "Submit" });
	assert.ok(send.disabled);
	await shown.user.click(field);
	await shown.user.paste("x".repeat(4001));
	assert.equal(field.value.length, 4001);
	assert.ok(send.disabled);
	await card.findByRole("alert");
	await shown.user.clear(field);
	await shown.user.type(field, "Tuesday");
	const fresh = replyLater(ready);
	const read = world.behavior.read;
	world.behavior.read = () => fresh.promise;
	world.changed([ready, question(SECOND)]);
	await waitFor(() => assert.ok(send.disabled));
	assert.ok(document.activeElement === field);
	assert.ok(card.queryByText(QUESTION) !== null, "the last read's words stay while a reread is on its way");
	assert.ok(send.form !== null);
	fireEvent.submit(send.form);
	assert.deepEqual(answerCalls(shown), []);
	world.behavior.read = read;
	fresh.resolve(ready);
	await waitFor(() => assert.ok(!send.disabled));
	assert.ok(document.activeElement === field);
	world.behavior.answer = () => {
		throw forbidden("try again");
	};
	await shown.user.click(send);
	await card.findByRole("alert");
	assert.equal(field.value, "Tuesday");
	const write = replyLater<RequestOutcome | null>(null);
	world.behavior.answer = () => write.promise;
	await shown.user.click(send);
	fireEvent.submit(send.form);
	await waitFor(() => assert.equal(answerCalls(shown).length, 2));
	assert.deepEqual(answerCalls(shown)[1]?.args, { answer: { text: "Tuesday" } });
	world.views.set(FIRST, {
		...ready,
		youAnswered: true,
		canAnswer: false,
		outcome: { request: FIRST, kind: "resolved", at: epochNow() },
	});
	write.resolve(null);
	await card.findByText("Answered");
	assert.ok(card.queryByRole("textbox") === null);
	assert.equal(answerCalls(shown).length, 2);
	assert.deepEqual(shown.errors, []);
});

it("distinguishes choices with the same visible text and submits the exact original", async (test) => {
	const choices = ["Yes", "Yes ", "Yes", " "];
	const { shown, card } = await openInline(test, { input: { question: QUESTION, choices } });
	const radios = await card.findAllByRole("radio");
	assert.equal(radios.length, 3);
	await shown.user.click(card.getByRole("radio", { name: '"Yes␠"' }));
	await shown.user.click(card.getByRole("button", { name: "Submit" }));
	await waitFor(() => assert.deepEqual(answerCalls(shown)[0]?.args, { answer: { text: "Yes " } }));
	assert.deepEqual(shown.errors, []);
});

it("declines the inline Question without choosing or sending an answer", async (test) => {
	const { shown, card } = await openInline(test, { input: { question: QUESTION, choices: ["Yes", "No"] } });
	await shown.user.click(await card.findByRole("button", { name: "Decline" }));
	await card.findByText("Declined");
	assert.ok(card.queryByRole("radiogroup") === null);
	assert.ok(card.queryByRole("button") === null);
	assert.deepEqual(answerCalls(shown), []);
	assert.deepEqual(
		shown.log.calls.filter(({ method }) => method === "decline"),
		[{ contract: Request.name, params: { request: FIRST }, method: "decline", args: {} }],
	);
	assert.deepEqual(shown.errors, []);
});

it("keeps a card's words while it rereads after a decline, then says who settled it", async (test) => {
	const { world, shown, card, ready } = await openInline(test, {
		input: { question: QUESTION, choices: ["Yes", "No"] },
	});
	const outcome = { request: FIRST, kind: "declined", at: epochNow(), by: ids.person("anna"), name: "Anna" } as const;
	const decline = await card.findByRole("button", { name: "Decline" });
	const reread = replyLater<RequestView>({ ...ready, canAnswer: false, youDeclined: true, outcome });
	world.behavior.read = () => reread.promise;
	await shown.user.click(decline);
	// The decline moved the revision: until the reread answers, the actions wait and the words stay.
	await waitFor(() => assert.ok(card.queryByRole("button", { name: "Decline" }) === null));
	assert.ok(card.queryByText(QUESTION) !== null, "the words stay while the reread is on its way");
	assert.ok(card.queryByText("Agent sent a request") === null, "no flash of the placeholder");
	reread.resolve({ ...ready, canAnswer: false, youDeclined: true, outcome });
	await card.findByText("Declined by Anna");
	assert.ok(card.queryByText(QUESTION) !== null);
	assert.deepEqual(shown.errors, []);
});

it("drops a card's last read at once on a change of access and after a reconnect", async (test) => {
	const connection = standInValue<ConnectionState>("connected");
	const facet = defineFacet((host) =>
		contribute(host, "roam-test-connection.state", (self) => {
			self.contribute(PageConnection, connection.watch(self));
		}),
	);
	const { world, card, ready } = await openInline(test, {}, { facets: [{ name: "roam-test-connection", facet }] });
	await card.findByText(QUESTION);
	const placeholder = "Agent sent a request";
	const afterAccess = replyLater<RequestView>(ready);
	world.behavior.read = () => afterAccess.promise;
	world.accessChanged();
	await card.findByText(placeholder);
	assert.ok(card.queryByText(QUESTION) === null, "what the reader may no longer see goes at once");
	afterAccess.resolve(ready);
	await card.findByText(QUESTION);
	const afterLink = replyLater<RequestView>(ready);
	world.behavior.read = () => afterLink.promise;
	connection.set("waiting");
	await card.findByText(placeholder);
	connection.set("connected");
	await waitFor(() => assert.ok(card.queryByText(placeholder) !== null));
	assert.ok(card.queryByText(QUESTION) === null, "a read over the earlier link is never shown again");
	afterLink.resolve(ready);
	await card.findByText(QUESTION);
});

it("says who settled a card by their own answer, and no one for several answers", async (test) => {
	const at = epochNow();
	const bo = ids.person("bo");
	// A custom rule's result may decide otherwise than the one person answered: the line says what they answered.
	const { card } = await openInline(test, {
		canAnswer: false,
		outcome: {
			request: FIRST,
			kind: "resolved",
			at,
			result: { text: "No" },
			answers: [{ person: bo, name: "Bo", answer: { text: "Yes" } }],
		},
	});
	await card.findByText("Bo answered: Yes");
	await page?.close(context);
	page = undefined;
	const several = await openInline(test, {
		canAnswer: false,
		outcome: {
			request: FIRST,
			kind: "resolved",
			at,
			result: { text: "Yes" },
			answers: [
				{ person: bo, name: "Bo", answer: { text: "Yes" } },
				{ person: ids.person("cy"), name: "Cy", answer: { text: "Yes" } },
			],
		},
	});
	await several.card.findByText("Answered");
	assert.ok(several.card.queryByText(/answered/) === null, "nobody's line for several answers");
});

it("draws an expired settlement as a reply line with what it was about", async (test) => {
	const { shown, root } = await openInline(test, {
		canAnswer: false,
		outcome: { request: FIRST, kind: "expired", at: epochNow(), answers: [] },
	});
	await root.submit(
		{
			type: "write",
			entry: { kind: "pi.things.reply", data: { request: FIRST, toolCall: "ask", status: "expired" } },
		},
		context,
	);
	const settlement = within(await present('[data-transcript-entry="pi.things.reply"]'));
	await settlement.findByText("Expired");
	await settlement.findByText(QUESTION);
	assert.ok(document.querySelector('[data-transcript-entry="pi.things.reply"] [data-transcript-user]') === null);
	assert.deepEqual(shown.errors, []);
});

it("draws a settlement as the message of the person who settled it, with what it settled", async (test) => {
	const outcome = { request: FIRST, kind: "declined", at: epochNow(), by: ids.person("bo"), name: "Bo" } as const;
	const { shown, root } = await openInline(test, { canAnswer: false, outcome });
	await root.submit(
		{
			type: "write",
			entry: { kind: "pi.things.reply", data: { request: FIRST, toolCall: "ask", status: "declined" } },
		},
		context,
	);
	const settlement = await present('[data-transcript-entry="pi.things.reply"]');
	const message = await waitFor(() => {
		const sent = settlement.querySelector<HTMLElement>("[data-transcript-user]");
		assert.ok(sent !== null, "drawn as a message");
		return within(sent);
	});
	await message.findByText("Declined");
	await message.findByText("Bo");
	await message.findByText(QUESTION);
	assert.deepEqual(shown.errors, []);
});

for (const viewport of [DESKTOP, PHONE]) {
	it(
		`opens the exact non-main Question and preserves sheet history on ${viewport === DESKTOP ? "desktop" : "phone"}`,
		{ timeout: 10_000 },
		async (test) => {
			const ticks: ConversationTick[] = ["read"];
			const conversations = await conversationStandIn(LOOSE, context, ticks);
			try {
				const durable = conversations.harness;
				const deliveryContext = withAbortSignal(test.signal, context);
				const root = await durable.root(context);
				const reviewer = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
				const key = conversationKey(reviewer.id);
				const agents = agentsStandIn([DEPLOY_FIX, LOOSE]);
				agents.lists(LOOSE).register(key, "Reviewer", ids.entry(1));
				await root.submit(
					{
						type: "write",
						entry: { kind: "pi.things.request", data: { request: "decoy", toolCall: "wrong" } },
					},
					context,
				);
				const reference = { request: FIRST, toolCall: "right" };
				const submission = await reviewer.submit(
					{ type: "write", entry: { kind: "pi.things.request", data: reference } },
					deliveryContext,
				);
				const placed = await submission.wait(deliveryContext);
				assert.ok(placed.entry !== undefined);
				const anchor = String(placed.entry);
				const prompt = "Which <em>release</em> should I check?";
				const ready = question(FIRST, {
					input: viewport === PHONE ? { question: prompt, choices: ["Tuesday", "Friday"] } : { question: prompt },
					conversation: { session: LOOSE, key, entry: anchor },
				});
				const world = fixture([ready]);
				const transcript = { agents, conversations: [conversations], builtIns: ["subagents"] };
				const shown = await world.open(viewport, START, transcript);
				page = shown;
				if (viewport === PHONE) await shown.user.click(await present("[data-coding-rail-open]"));
				await shown.user.click(await present(viewport === PHONE ? `[data-coding-drawer] ${ENTRY}` : ENTRY));
				await shown.user.click(await present(rowSelector(FIRST)));
				assert.equal(shown.history.url, LIST);
				const link = await shown.screen.findByRole("link", { name: "Open in session" });
				const piece = `/-/~c/${key}/~entry/${anchor}?app=pi.coding.app`;
				const destination = pathTo([PI, LOOSE], piece);
				const href = link.getAttribute("href");
				assert.ok(href === destination || href === `/at/w/${LOOSE}${piece}`);
				const before = shown.log.moves.length;
				await shown.user.click(link);
				// The exact message address opens the subagent's tab without losing the entry.
				const pane = `[data-subagents-pane="${key}"]`;
				const revealed = `${pane} [data-reveal-entry="${anchor}"] [data-transcript-entry="pi.things.request"]`;
				const card = await present(revealed);
				await within(card).findByText(prompt);
				assert.ok(card.querySelector("em") === null);
				assert.equal(shown.history.url, destination);
				assert.deepEqual(shown.log.moves.at(before), { kind: "replace", to: href });
				shown.back();
				await present(rowSelector(FIRST));
				assert.ok(document.querySelector("[data-coding-inbox-detail]") === null);
				assert.equal(shown.history.url, LIST);
				shown.forward();
				await present(revealed);
				assert.equal(shown.history.url, destination);
				assert.deepEqual(shown.errors, []);

				world.behavior.answer = async (_request, args) => {
					assert.deepEqual(args, { answer: { text: "Tuesday" } });
					const outcome = { request: FIRST, kind: "resolved", at: epochNow(), result: "Private outcome" } as const;
					world.changed([]);
					world.views.set(FIRST, { ...ready, youAnswered: true, canAnswer: false, outcome });
					const answer = { text: "Tuesday" };
					const reply = await reviewer.submit(
						{
							type: "input",
							whenBusy: "steer",
							content: 'Question status update (JSON): {"status":"resolved","answer":{"text":"Tuesday"}}',
							entry: { kind: "pi.things.reply", data: { ...reference, status: "resolved", answer } },
						},
						deliveryContext,
					);
					assert.ok((await reply.wait(deliveryContext)).entry !== undefined);
					return { ...outcome, answers: [] };
				};
				if (viewport === PHONE) {
					const inline = within(await present(revealed));
					const send = await inline.findByRole<HTMLButtonElement>("button", { name: "Submit" });
					assert.ok(send.disabled);
					await shown.user.click(inline.getByRole("radio", { name: "Friday" }));
					const read = world.behavior.read;
					const fresh = replyLater(ready);
					world.behavior.read = () => fresh.promise;
					world.changed([ready, question(SECOND)]);
					await waitFor(() => assert.ok(inline.queryByRole("radiogroup") === null));
					assert.ok(inline.queryByRole("button", { name: "Decline" }) === null);
					world.behavior.read = read;
					fresh.resolve(ready);
					await inline.findByRole("radio", { name: "Friday", checked: true });
					await shown.user.click(inline.getByRole("radio", { name: "Tuesday" }));
					assert.deepEqual(answerCalls(shown), []);
					await shown.user.click(inline.getByRole("button", { name: "Submit" }));
				} else {
					await shown.user.click(await present(ENTRY));
					await shown.user.click(await present(rowSelector(FIRST)));
					await shown.user.type(await shown.screen.findByRole("textbox", { name: "Your answer" }), "Tuesday");
					await shown.user.click(shown.screen.getByRole("button", { name: "Submit" }));
					await expectEmptyInbox(shown);
					await shown.screen.findByRole("button", { name: "Inbox, 0 requests waiting" });
					shown.back();
				}
				const replies = '[data-transcript-entry="pi.things.reply"]';
				await within(await present(`${pane} ${replies}`)).findByText("Tuesday");
				// The card's chip: the settlement's own row may say "Answered" too.
				await within(await present(revealed)).findByText("Answered");
				assert.equal(answerCalls(shown).length, 1);
				assert.ok(shown.screen.queryByRole("radio", { name: "Tuesday" }) === null);
				assert.ok(shown.screen.queryByText("Private outcome") === null);
				assert.equal(document.querySelectorAll(replies).length, 1);
				const mainEntries = await root.entries({ order: "descending" }, 20, undefined, context);
				assert.ok(mainEntries.items.every(({ kind }) => kind !== "pi.things.reply"));
				assert.deepEqual(shown.errors, []);
				if (viewport === PHONE) return;

				// The same stored anchor is used on a cold visit, even after the asking subagent is archived.
				await shown.close(context);
				page = undefined;
				const newMain = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
				agents.lists(LOOSE).setMain(conversationKey(newMain.id));
				agents.lists(LOOSE).archive(key);
				page = await world.open(DESKTOP, destination, transcript);
				await within(await present(revealed)).findByText(prompt);
				assert.ok(agents.lists(LOOSE).archived.rows.some(({ conversation }) => conversation === key));
				await page.close(context);
				page = undefined;

				// Reopen that exact address with the same stored entry and no transcript Read.
				ticks.length = 0;
				world.changed([question(FIRST)]);
				page = await world.open(DESKTOP, destination, transcript);
				await present(`${pane} [data-transcript-message-unavailable]`);
				assert.ok(document.querySelector(revealed) === null);
				assert.deepEqual(page.errors, []);
			} finally {
				await page?.close(context);
				page = undefined;
				await conversations.close(context);
			}
		},
	);
}

it("accepts cold opaque request ids and rejects malformed Inbox pieces", async () => {
	assert.equal(codingRoute.parse(["~inbox", ""]), undefined);
	assert.equal(codingRoute.parse(["~inbox", "some-id", "extra"]), undefined);
	assert.deepEqual(codingRoute.parse(["~inbox", "@opaque.id"])?.value, { kind: "inbox", request: "@opaque.id" });
	const world = fixture();
	page = await world.open(PHONE, pathTo([PI, P3, DEPLOY_FIX], "/-/~inbox/@opaque.id?app=pi.coding.app"));
	await page.screen.findByText("This request is unavailable.");
	await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
	await page.screen.findByText("All caught up");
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
