// Coding's Inbox (`inbox-view.tsx`, `inbox-list.tsx`, `inbox-detail.tsx`, `inbox-waiting-sheet.tsx`, `inbox-declines.tsx`,
// `inbox-data.ts`, `src/things/use-request.ts`) in the coding app on its server, the requests asked and answered there
// (`inbox-page.tsx`): its reads failed, late and retried; its rows with who asked and where; Decline with Undo; an answer
// sent once; the desktop's pane and the phone's drawer from request to request; pages and History; drafts, focus and caret
// through a reread; the count and dot in the rail; the session's link; its addresses. The cards in a transcript:
// `requests-cards.test.tsx`; Make: `requests-make.test.tsx`; the whole page: `requests-inbox.test.ts`.
// roam-test: plugins test/plugins/request-types

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, Question, Request, type RequestId, RequestInbox } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { at, type CodingTree } from "../../../test/coding-page.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import { Formless, Vote } from "../../../test/plugins/request-types/contract.ts";
import requestTypes from "../../../test/plugins/request-types/web.tsx";
import { answers, asked, askedIn, declines } from "../../../test/requests.node.ts";
import { absent, BY, back, gone, here, present } from "../../../test/world-page.tsx";
import { codingRoute } from "../app-route.ts";
import { requestEntry } from "../inbox-parts.tsx";
import {
	answerField,
	caughtUp,
	DETAIL,
	directOf,
	FOOT_ENTRY,
	inboxLabel,
	inboxPage,
	itemOf,
	listOf,
	openInbox,
	openMenu,
	QUESTION,
	question,
	replies,
	rowOf,
	startOf,
	submit,
	unsaid,
	waiting,
} from "./inbox-page.tsx";
import { pieceAt } from "./rail-page.tsx";

/** `inboxPage` at p3, for a case the session isn't in: one shown would start its worker. */
const atPlace: typeof inboxPage = (options, tree) =>
	inboxPage(options, async (world) => ({ address: at([world.pi, world.p3]), ...(await tree(world)) }));

/** How often the page called the Inbox's `method`, with what. */
const reads = (page: ComponentPage, method: "count" | "page" | "actionablePage") =>
	page.calls.log
		.filter((call) => call.contract === RequestInbox.name && call.method === method)
		.map(({ args }) => args[0]);

/** The Inbox's rows shown, in order. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-coding-inbox-row]")].map((row) => row.dataset.codingInboxRow);

/** Someone else who may answer what is asked anywhere: an Admin of Pi. */
async function admin({ pi, someone, role }: CodingTree, name: string) {
	const person = await someone(name);
	await role(pi, "admin", { person });
	return person;
}

const retry = (page: ComponentPage) => page.screen.getByRole("button", { name: "Retry" });
/** The page's forms for the test's own request types. */
const FORMS = [{ name: "request-types", facet: requestTypes }];
const dot = "[data-coding-inbox-badge]";
const MORE = "[data-coding-inbox-more]";
const MENU = "[data-coding-inbox-menu]";
const PANE = "[data-request-pane]";

describe("the Inbox's reads", () => {
	it("keep loading, failed and empty apart, and are retried each on its own", async () => {
		let count: ReturnType<ComponentPage["calls"]["hold"]> | undefined;
		const { page } = await inboxPage({}, (world) => ({
			address: listOf(world),
			prepare: (page: ComponentPage) => {
				count = page.calls.hold(RequestInbox, "count");
				page.calls.refuse(RequestInbox, "actionablePage", new Error("Unavailable now"));
			},
		}));
		await page.screen.findByText("Couldn't load the Inbox.");
		assert.equal(inboxLabel(), "Inbox");
		assert.ok(unsaid(page, "All caught up"));
		await page.user.click(retry(page));
		await page.screen.findByText("All caught up");
		await count!.made;
		count!.refuse(new Error("Count temporarily unavailable"));
		await page.screen.findByText("Couldn't load the Inbox count.");
		assert.equal(inboxLabel(), "Inbox");
		await page.user.click(retry(page));
		await waiting(0);
		await page.loaded();
		assert.equal(reads(page, "actionablePage").length, 2, "retrying count does not reload pages");
	});

	it("are dropped when they answer after a newer revision: an old count, an old next page", async () => {
		let count: ReturnType<ComponentPage["calls"]["holdAnswer"]> | undefined;
		const { page, p3, oldest } = await inboxPage({}, async (world) => {
			const { p3 } = world;
			const oldest = await question(p3);
			for (let n = 0; n < 25; n++) await question(p3, `Question ${n}?`);
			return {
				address: listOf(world),
				oldest,
				prepare: (page: ComponentPage) => {
					count = page.calls.holdAnswer(RequestInbox, "count");
				},
			};
		});
		const more = await page.screen.findByRole("button", { name: "Load more" });
		const older = page.calls.holdAnswer(RequestInbox, "actionablePage");
		await page.user.click(more);
		assert.equal(((await older.answered) as { readonly rows: readonly unknown[] }).rows.length, 1);
		const [first, second] = reads(page, "actionablePage") as readonly { readonly after?: string }[];
		assert.deepEqual(first, { limit: 25 });
		assert.deepEqual(second, { limit: 25, after: second?.after });
		assert.ok(second?.after !== undefined, "from the last row on");
		assert.equal(await count!.answered, 26);
		const arrival = await question(p3, "The newest?");
		await present(rowOf(arrival));
		await waiting(27);
		older.release();
		count!.release();
		await page.loaded();
		assert.equal(inboxLabel(), "Inbox, 27 requests waiting");
		assert.ok(absent(rowOf(oldest)), "the old next page isn't added");
		assert.equal(rows().length, 25);
	});

	it("page closed requests on demand, one first to know whether there are any, and keep the phone's place", async () => {
		const before = Date.now();
		const { page, declined, answered } = await inboxPage({ viewport: PHONE }, async (world) => {
			const { p3, person } = world;
			const ben = await admin(world, "Ben");
			for (let n = 0; n < 24; n++) await declines(ben, await question(p3, `Question ${n}?`));
			const declined = await question(p3, "Declined?");
			await declines(person, declined);
			const answered = await question(p3);
			await answers(ben, answered, { text: "Private answer" });
			return { address: listOf(world), declined, answered };
		});
		await page.screen.findByText("All caught up");
		const history = await page.screen.findByRole("tab", { name: "History" });
		assert.ok(page.screen.getByRole("tab", { name: "Waiting for me", selected: true }));
		await page.loaded();
		assert.deepEqual(reads(page, "page"), [{ closed: true, limit: 1 }]);
		await page.user.click(history);
		const row = await present(rowOf(answered));
		assert.ok(within(row).getByText("Answered by Ben"));
		const closed = Date.parse((await present(`${itemOf(answered)} time`)).getAttribute("datetime")!);
		assert.ok(closed >= before && closed <= Date.now(), "when it was closed");
		assert.ok(absent(MORE), "no actions on a closed one");
		assert.ok(!row.textContent?.includes("Private"));
		await page.screen.findByText("You declined");
		await page.user.click(await page.screen.findByRole("button", { name: "Load more" }));
		await waitFor(() => assert.equal(rows().length, 26));
		await page.user.click(await present(rowOf(declined)));
		const sheet = within(await present(`[data-sheet-frame="drawer"] ${DETAIL}`));
		await sheet.findByText("Declined");
		assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
		await back();
		await waitFor(() => assert.ok(document.activeElement === document.querySelector(rowOf(declined))));
		assert.ok(page.screen.getByRole("tab", { name: "History", selected: true }));
		const [, second, third] = reads(page, "page") as readonly { readonly after?: string; readonly limit: number }[];
		assert.deepEqual([second?.limit, third?.limit], [24, 25]);
		assert.ok(second?.after !== undefined && third?.after !== undefined && second.after !== third.after);
		assert.equal(reads(page, "page").length, 3);
	});

	it("leave History for the empty list once its requests are gone with their place", async () => {
		const { page, atlas } = await inboxPage({}, async (world) => {
			const atlas = await world.place("Atlas", world.pi);
			await declines(world.person, await question(atlas));
			return { address: listOf(world), atlas };
		});
		await page.user.click(await page.screen.findByRole("tab", { name: "History" }));
		await page.screen.findByText("You declined");
		await page.things.removeWorkspace({ workspace: atlas });
		await page.screen.findByText("All caught up");
		await waitFor(() => assert.ok(page.screen.queryByRole("tab", { name: "History" }) === null));
		assert.ok(unsaid(page, "You declined"));
		assert.ok(absent("[data-coding-inbox-count]"));
		assert.ok(page.screen.getByRole("region", { name: "Inbox" }) === document.activeElement);
	});
});

describe("an Inbox row", () => {
	it("leads with the session or the most specific place, names a person or a plugin that asks, not the default agent", async () => {
		const sessionName = "Investigate the deployment timeout regressions";
		const { page, agents, person, plugin } = await atPlace({}, async ({ pi, place, session, someone }) => {
			const studio = await place("Studio", pi);
			const trip = await place("Trip planning", studio);
			const investigate = await session(sessionName, studio);
			const alex = await someone("Alex Morgan");
			const ask = { type: Question.name, input: { question: QUESTION } };
			return {
				agents: await asked({ ...ask, workspace: studio, by: { kind: "agent", session: investigate } }),
				person: await asked({ ...ask, workspace: trip, by: { kind: "person", person: alex } }),
				plugin: await asked({ ...ask, workspace: studio }),
			};
		});
		await openInbox(page);
		const [byAgents, byPerson, byPlugin] = [
			await present(itemOf(agents)),
			await present(itemOf(person)),
			await present(itemOf(plugin)),
		];
		const said = (item: HTMLElement, part: string) => item.querySelector(`[data-coding-inbox-${part}]`)?.textContent;
		assert.deepEqual([said(byAgents, "title"), said(byAgents, "workspace")], [sessionName, "Studio"]);
		assert.ok(within(byAgents).queryByText("Agent") === null);
		assert.equal(within(byAgents).getAllByText(sessionName).length, 1);
		assert.deepEqual([said(byPerson, "title"), said(byPerson, "workspace")], ["Trip planning", "Studio"]);
		assert.ok(within(byPerson).getByText("Alex Morgan"));
		assert.ok(byPerson.querySelector("[data-person-initial]") !== null);
		assert.equal(said(byPlugin, "title"), "Studio");
		assert.equal(said(byPlugin, "plugin"), "Plugin");
		await page.user.click(await present(rowOf(agents)));
		const detail = within(await present(`[data-coding-inbox-detail="${agents}"]`));
		await detail.findByText(sessionName);
		assert.ok(detail.getByText("Studio"));
		assert.ok(detail.queryByText("Agent") === null);
		await page.user.click(await present(rowOf(person)));
		const second = await present(`[data-coding-inbox-detail="${person}"]`);
		await within(second).findByText("Alex Morgan");
		assert.ok(second.querySelector("[data-person-initial]") !== null);
	});

	it("says how many of those asked responded, where everyone is, the newest row first", async () => {
		const { page, first, vote, last } = await inboxPage({}, async (world) => {
			const { loose, person, p3 } = world;
			const [ben, cy, di] = [await admin(world, "Ben"), await admin(world, "Cy"), await admin(world, "Di")];
			const first = await question(p3);
			const input = { about: "Move the meeting" };
			const vote = await asked({ workspace: loose, type: Vote.name, input, to: [person, ben, cy, di] });
			await answers(ben, vote, { accepted: true });
			await declines(cy, vote);
			return { first, vote, last: await question(p3, "Last?") };
		});
		await openInbox(page);
		const row = within(await present(itemOf(vote)));
		assert.ok(row.getByText("Loose ends"));
		assert.ok(row.getByText(/2 of 4 responded/));
		assert.deepEqual(rows(), [last, vote, first]);
		assert.ok(absent("[data-coding-inbox-list] h3"), "no headings");
	});

	it("of a type the page has no form for is readable, and can't be answered here", async () => {
		const { page, request } = await atPlace({}, async ({ p3 }) => ({
			request: await asked({ workspace: p3, type: Formless.name, input: { about: "Generic summary" } }),
		}));
		await openInbox(page);
		await present(`${itemOf(request)} [data-coding-inbox-icon] svg`);
		await page.user.click(await present(rowOf(request)));
		await page.screen.findByText("You can't answer this type of request from the Inbox yet.");
		assert.ok(within(await present(DETAIL)).getByText("Generic summary"));
		assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
	});
});

describe("Decline in an Inbox row's menu", () => {
	/** Declines `request` from its row's menu. */
	async function decline(page: ComponentPage, request: RequestId): Promise<void> {
		await openMenu(page, request);
		await page.user.click(await page.screen.findByRole("menuitem", { name: "Decline" }));
	}

	it("writes nothing while Undo shows, and Undo gives the row and its focus back", async () => {
		const { page, request } = await atPlace({}, async ({ p3 }) => ({ request: await question(p3) }));
		await openInbox(page);
		await decline(page, request);
		const undo = await page.screen.findByRole("button", { name: "Undo" });
		await waitFor(() => assert.ok(document.activeElement === undo));
		assert.ok(absent("[data-coding-inbox-count]"));
		assert.ok(absent(dot));
		await page.user.click(undo);
		await waitFor(() => assert.ok(document.activeElement === document.querySelector(rowOf(request))));
		await present("[data-coding-inbox-count]");
		assert.ok(page.calls.log.every(({ contract }) => contract !== Request.name));
	});

	it("reads again before it writes: no decline of what was answered elsewhere, or may no longer be; a failed read says so", async () => {
		const { page, atlas, failing, elsewhere, lost, role } = await inboxPage({ role: "editor" }, async (world) => {
			const { pi, p3, place, person } = world;
			const atlas = await place("Atlas", pi);
			const ben = await admin(world, "Ben");
			const input = { about: "Move the meeting" };
			return {
				atlas,
				failing: await question(p3),
				elsewhere: await asked({ workspace: p3, type: Vote.name, input, to: [person, ben] }),
				lost: await question(atlas),
			};
		});
		await openInbox(page);
		for (const request of [failing, elsewhere, lost]) await decline(page, request);
		assert.ok(absent("[data-coding-inbox-count]"));
		page.calls.refuse(Request, "read", new Error("test: unread"));
		await answers(page.person, elsewhere, { accepted: true });
		await role(atlas, "viewer");
		await page.screen.findByText("Couldn't decline the request.", {}, { timeout: 10_000 });
		await gone(itemOf(elsewhere));
		await gone(itemOf(lost));
		await page.loaded();
		assert.ok(within(await present(itemOf(failing))).getByText("Couldn't decline the request."));
		assert.deepEqual(replies(page), []);
		assert.equal((await present("[data-coding-inbox-count]")).textContent, "1");
	});
});

describe("a session's link in the Inbox", () => {
	/** The Inbox over Loose ends: a reader who loses Deploy fix stays there. */
	const overLoose = ({ pi, loose }: CodingTree, request = "") => pieceAt([pi, loose], `/-/~inbox${request}`);

	/** A question Deploy fix's agents ask at p3, whose reader reads the session by a role of their own there. */
	async function askedAbove({ p3, deployFix, person, role, things }: CodingTree) {
		const agents = { kind: "agent", session: deployFix } as const;
		await things.setRole({ workspace: p3, party: agents, role: "participant", source: BY, by: BY });
		await role(deployFix, "editor");
		return askedIn(deployFix, person, { type: Question.name, input: { question: QUESTION }, workspace: p3 });
	}

	it("is in the row's menu and the detail, and goes once the reader may not read the session", async () => {
		const { page, deployFix, card, role } = await inboxPage({ role: "editor" }, async (world) => {
			return { address: overLoose(world), card: await askedAbove(world) };
		});
		const item = await present(itemOf(card.request));
		assert.ok(within(item).queryByRole("link") === null);
		assert.equal(within(item).getAllByText("Deploy fix").length, 1);
		await openMenu(page, card.request);
		const link = await page.screen.findByRole("menuitem", { name: "Open in session" });
		const href = link.getAttribute("href")!;
		assert.ok(href.endsWith(`/~c/${card.conversation}/~entry/${card.entry}?app=pi.coding.app`), href);
		await page.user.keyboard("{Escape}");
		await gone(MENU);
		await page.user.click(await present(rowOf(card.request)));
		const detail = within(await present(DETAIL));
		assert.equal((await detail.findByRole("link")).getAttribute("href"), href);
		await page.user.click(await present("[data-sheet-close]"));
		await role(deployFix, "none");
		await waitFor(() =>
			assert.ok(within(document.querySelector(itemOf(card.request))!).queryByText("Deploy fix") === null),
		);
		const menu = await openMenu(page, card.request);
		assert.ok(within(menu).getByRole("menuitem", { name: "Decline" }));
		await page.loaded();
		assert.ok(menu.querySelector("a") === null, "no link to a session the reader can't read");
	});

	it("is a replacement's where a plugin replaces the transcript's link, in both", async () => {
		const facet = defineFacet((_host, self) => {
			self.contribute(Components, [
				componentOf(
					TranscriptEntryLink,
					({ session, conversation, entry, children }) => children(`/read/${session}/${conversation}/${entry}`),
					{ replaces: true },
				),
			]);
		});
		const { page, loose, card } = await inboxPage({ facets: [{ name: "example.viewer", facet }] }, async (world) => {
			const ask = { type: Question.name, input: { question: QUESTION } };
			return { address: listOf(world), card: await askedIn(world.loose, world.person, ask) };
		});
		const href = `/read/${loose}/${card.conversation}/${card.entry}`;
		await openMenu(page, card.request);
		const action = await page.screen.findByRole("menuitem", { name: "Open in session" });
		assert.equal(action.getAttribute("href"), href);
		await page.user.keyboard("{Escape}");
		await gone(MENU);
		await page.user.click(await present(rowOf(card.request)));
		const link = await page.screen.findByRole("link", { name: "Open in session" });
		assert.equal(link.getAttribute("href"), href);
	});

	it("waits for a fresh read, the draft kept; a read from before the session was lost brings it back no more", async () => {
		const { page, p3, deployFix, role } = await inboxPage({ role: "editor" }, async (world) => {
			return { address: overLoose(world, `/${(await askedAbove(world)).request}`) };
		});
		const link = () => page.screen.queryByRole("link", { name: "Open in session" });
		const draft = await answerField(page);
		await page.user.type(draft, "Tuesday");
		await waitFor(() => assert.ok(link() !== null));
		await page.loaded();
		const late = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await late.answered;
		await waitFor(() => assert.ok(link() === null, "the address waits for a fresh read"));
		assert.ok((await submit(page)).disabled);
		assert.ok(!unsaid(page, QUESTION), "the last read's words stay meanwhile");
		assert.ok(within(await present(DETAIL)).getByText("Deploy fix"));
		await role(deployFix, "none");
		await waitFor(() => assert.ok(!within(document.querySelector<HTMLElement>(DETAIL)!).queryByText("Deploy fix")));
		await waitFor(async () => assert.equal((await submit(page)).disabled, false));
		late.release();
		await page.loaded();
		assert.ok(link() === null, "the late read, which had it, is dropped");
		assert.equal((await submit(page)).disabled, false, "the newer read stands");
		assert.ok((await answerField(page)) === draft);
		assert.equal(draft.value, "Tuesday");
	});

	it("needs a conversation and an entry as whole numbers, written as such", () => {
		const session = "01a2a35c-8800-7120-9232-69264da288d3";
		const at = (key: string, entry?: string) =>
			requestEntry({ available: true, conversation: { session, key, entry } } as never);
		assert.deepEqual(at("37", "80"), { session, conversation: "37", entry: 80 });
		for (const [key, entry] of [
			["37", undefined],
			["37", ""],
			["37", "0"],
			["37", "080"],
			["37", "9007199254740992"],
			["9007199254740992", "80"],
			["0", "80"],
		] as const)
			assert.equal(at(key, entry), undefined, `${key}/${entry}`);
	});
});

describe("an answer from the Inbox", () => {
	for (const choices of [false, true])
		it(`is sent once and exactly, as ${choices ? "the choice" : "the text"} given; its row leaves for History`, async () => {
			const { page, request } = await atPlace({}, async ({ p3 }) => ({
				request: await question(p3, QUESTION, choices ? ["Yes", "  Exact choice  "] : undefined),
			}));
			await openInbox(page);
			await page.user.click(await present(rowOf(request)));
			const send = await submit(page);
			await page.user.click(send);
			await page.screen.findByRole("alert");
			assert.deepEqual(replies(page), []);
			const text = choices ? "  Exact choice  " : "A free-text reply";
			if (choices) await page.user.click(page.screen.getByRole("radio", { name: "Exact choice" }));
			else await page.user.type(await answerField(page), text);
			const write = page.calls.hold(Request, "answer");
			await page.user.click(send);
			await write.made;
			fireEvent.submit(document.querySelector(`${DETAIL} form`)!);
			await page.screen.findByRole("button", { name: "Submitting…" });
			write.release();
			await caughtUp(page);
			await waiting(0);
			assert.deepEqual(replies(page), [{ request, answer: { answer: { text } } }]);
			await page.user.click(await page.screen.findByRole("tab", { name: "History" }));
			await page.screen.findByText("You answered");
			const row = await present(rowOf(request));
			assert.ok(!row.textContent?.includes(text.trim()));
			await page.user.click(row);
			const detail = within(await present(DETAIL));
			assert.equal((await detail.findByText(text.trim())).textContent, text);
			assert.ok(absent("[data-coding-inbox-next]"));
			assert.ok(detail.queryByRole("button", { name: "Submit" }) === null);
		});

	it("to a vote others still answer leaves the Inbox too, with nothing settled", async () => {
		const { page, request } = await atPlace({ facets: FORMS }, async (world) => {
			const ben = await admin(world, "Ben");
			const ask = { type: Vote.name, input: { about: "Move the meeting" }, to: [world.person, ben] };
			return { request: await asked({ workspace: world.p3, ...ask }) };
		});
		await openInbox(page);
		await page.user.click(await present(rowOf(request)));
		await page.user.click(await page.screen.findByRole("button", { name: "Yes" }));
		await caughtUp(page);
		await page.loaded();
		assert.ok(page.screen.queryByRole("tab", { name: "History" }) === null, "nothing closed");
		assert.deepEqual(replies(page), [{ request, answer: { answer: { accepted: true } } }]);
	});

	it("that fails keeps the draft to correct; a reread on its way waits, and says nothing over another request", async () => {
		const { page, p3, first, second } = await atPlace({}, async ({ p3 }) => ({
			second: await question(p3, "Second question"),
			first: await question(p3),
		}));
		await openInbox(page);
		await page.user.click(await present(rowOf(first)));
		await page.user.type(await answerField(page), "Keep my draft");
		page.calls.refuse(Request, "answer", new Error("Correct the answer and send it again"));
		await page.user.click(await submit(page));
		await page.screen.findByText("Couldn't send your answer. Check the request and try again.");
		assert.equal((await answerField(page)).value, "Keep my draft");
		await page.loaded();
		const old = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await old.answered;
		await waitFor(async () => assert.equal((await submit(page)).disabled, true));
		await page.user.click(await present("[data-sheet-close]"));
		await page.user.click(await present(rowOf(second)));
		const detail = within(await present(`[data-coding-inbox-detail="${second}"]`));
		await detail.findByText("Second question");
		old.release();
		await page.loaded();
		assert.equal((await answerField(page)).value, "");
		assert.ok(detail.queryByText(QUESTION) === null);
		assert.ok(detail.getByText("Second question"));
	});

	it("that comes after someone else's goes on to the next; one that succeeds after its pane closed opens nothing", async () => {
		const { page, ben, first, second, ...places } = await inboxPage({}, async (world) => ({
			ben: await admin(world, "Ben"),
			second: await question(world.p3, "Second question"),
			first: await question(world.p3),
		}));
		await openInbox(page);
		await page.user.click(await present(rowOf(first)));
		await page.user.type(await answerField(page), "First reply");
		const raced = page.calls.hold(Request, "answer");
		await page.user.click(await submit(page));
		await raced.made;
		await answers(ben, first, { text: "Ben's" });
		raced.release();
		await present(`[data-coding-inbox-detail="${second}"]`);
		const next = await answerField(page);
		await waitFor(() => assert.equal(next.value, ""));
		await page.user.type(next, "Second reply");
		assert.equal(next.value, "Second reply");
		const late = page.calls.holdAnswer(Request, "answer");
		await page.user.click(await submit(page));
		await late.answered;
		await page.user.keyboard("{Escape}");
		await gone(DETAIL);
		late.release();
		await waiting(0);
		await page.loaded();
		assert.ok(absent(DETAIL));
		assert.equal(here(), listOf(places));
	});
});

describe("an open request", () => {
	it("is the only one read, says when it can't be, is retried, and offers no answer once the reader may give none", async () => {
		const { page, atlas, request, role } = await atPlace({ role: "editor" }, async (world) => {
			const { pi, place, role } = world;
			const atlas = await place("Atlas", pi);
			await question(atlas, "Another?");
			return { atlas, role, request: await question(atlas) };
		});
		const requests = () => page.frames.holds().filter(({ contract }) => contract === Request.name);
		await openInbox(page);
		assert.ok(within(await present(itemOf(request))).getByText("Atlas"));
		await page.loaded();
		assert.deepEqual(requests(), []);
		page.calls.refuse(Request, "read", new Error("Transient read error"));
		await page.user.click(await present(rowOf(request)));
		await page.screen.findByText("Couldn't load the request.");
		const detail = within(await present(DETAIL));
		assert.ok(detail.queryByText(QUESTION) === null, "the row's words are not the request's");
		await page.user.click(retry(page));
		await detail.findByText(QUESTION);
		assert.ok(detail.getByText("Atlas"));
		assert.ok(absent(`${DETAIL} a`), "no session to open");
		assert.deepEqual(
			requests().map(({ params }) => JSON.parse(params)),
			[{ request }],
		);
		await submit(page);
		await role(atlas, "viewer");
		await caughtUp(page);
	});

	it("at its own address stays, without its form, once the reader may not answer it", async () => {
		const { page, atlas, role } = await inboxPage({ role: "editor" }, async (world) => {
			const atlas = await world.place("Atlas", world.pi);
			return { atlas, address: directOf(world, await question(atlas)) };
		});
		await submit(page);
		await role(atlas, "viewer");
		await page.screen.findByText("Unavailable to answer");
		assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
		assert.ok(!unsaid(page, QUESTION));
	});

	it("keeps its draft while the reader looks at the next, in one pane on a desktop, and goes on to the next as each closes", async () => {
		const { page, ben, first, second, p3, ...places } = await inboxPage({}, async (world) => {
			const ben = await admin(world, "Ben");
			await question(world.p3, "Third question?");
			const second = await question(world.p3, "Second question?");
			const first = await question(world.p3);
			return { address: listOf(world), ben, first, second };
		});
		await page.user.click(await present(rowOf(first)));
		const frame = await present(PANE);
		assert.ok(absent("[data-sheet-frame]"));
		const sheet = within(frame);
		const previous = sheet.getByRole("button", { name: "Previous request" });
		const next = sheet.getByRole("button", { name: "Next request" });
		const moves = page.moves.length;
		assert.equal(previous.getAttribute("aria-disabled"), "true");
		const answer = () => sheet.getByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
		const shows = (words: string) => sheet.findByRole("heading", { name: words });
		await shows(QUESTION);
		await page.user.type(answer(), "Unsent reply");
		await openMenu(page, second);
		await page.user.keyboard("{Escape}");
		await gone(MENU);
		assert.ok(frame.isConnected, "Escape closes the menu first");
		assert.equal(answer().value, "Unsent reply");
		await page.user.click(await present(rowOf(second)));
		await shows("Second question?");
		assert.equal((await present(rowOf(second))).getAttribute("aria-current"), "true");
		await page.user.click(await present(rowOf(first)));
		await shows(QUESTION);
		assert.equal(answer().value, "Unsent reply");
		await page.user.click(next);
		await shows("Second question?");
		assert.equal(answer().value, "");
		await page.user.click(previous);
		await shows(QUESTION);
		assert.equal(answer().value, "Unsent reply");
		assert.deepEqual(replies(page), []);
		await page.user.click(next);
		await shows("Second question?");
		const arrival = await question(p3, "New question?");
		await present(rowOf(arrival));
		await shows("Second question?");
		await page.user.click(await sheet.findByRole("button", { name: "Decline" }));
		await shows("Third question?");
		await waitFor(() => assert.equal(next.getAttribute("aria-disabled"), "true"));
		await page.user.click(await sheet.findByRole("button", { name: "Decline" }));
		await shows(QUESTION);
		assert.equal(answer().value, "Unsent reply");
		await declines(ben, first);
		await shows("New question?");
		await waitFor(() => assert.equal(previous.getAttribute("aria-disabled"), "true"));
		assert.equal(next.getAttribute("aria-disabled"), "true");
		assert.equal(page.moves.length, moves, "one pane, no history step");
		assert.ok(frame.isConnected);
		await page.user.click(await sheet.findByRole("button", { name: "Decline" }));
		await caughtUp(page);
		assert.ok(!frame.isConnected);
		assert.equal(here(), listOf({ p3, ...places }));
	});

	it("goes on in the same drawer on a phone, which closes after the last; the session's rows name it once", async () => {
		const { page, first, second, ...places } = await inboxPage({ viewport: PHONE }, async (world) => {
			const { p3, deployFix } = world;
			const by = { kind: "agent", session: deployFix } as const;
			const ask = (text: string) => asked({ workspace: p3, type: Question.name, input: { question: text }, by });
			return { address: listOf(world), second: await ask("Second question?"), first: await ask(QUESTION) };
		});
		for (const request of [first, second]) {
			const row = within(await present(itemOf(request)));
			assert.ok(row.getByText("p3"));
			assert.equal(row.getAllByText("Deploy fix").length, 1, "the path names the session once");
		}
		await page.user.click(await present(rowOf(first)));
		const drawer = await present('[data-sheet-frame="drawer"]');
		const sheet = within(drawer);
		await page.user.click(await sheet.findByRole("button", { name: "Decline" }));
		await sheet.findByRole("heading", { name: "Second question?" });
		await page.user.click(await sheet.findByRole("button", { name: "Decline" }));
		await caughtUp(page);
		assert.ok(!drawer.isConnected);
		assert.equal(here(), listOf(places));
		await page.user.click(await page.screen.findByRole("tab", { name: "History" }));
		await page.user.click(await present(rowOf(second)));
		await within(await present('[data-sheet-frame="drawer"]')).findByText("Declined");
	});

	it("past the loaded page is loaded from the sheet, retried there, and stays open through a refresh", async () => {
		const { page, p3, last, oldest } = await inboxPage({ viewport: PHONE }, async (world) => {
			const oldest = await question(world.p3, "Older request?");
			const last = await question(world.p3);
			for (let n = 0; n < 24; n++) await question(world.p3, `Question ${n}?`);
			return { address: listOf(world), last, oldest };
		});
		const row = await present(rowOf(last));
		await page.loaded();
		// Twice: the page renders under StrictMode, whose replay of the sheet's mount asks again.
		for (let read = 0; read < 2; read++)
			page.calls.refuse(RequestInbox, "actionablePage", new Error("Page not available yet"));
		await page.user.click(row);
		const sheet = within(await present("[data-sheet-frame]"));
		await sheet.findByText("Couldn't load the Inbox.");
		// The request itself comes under it, and moves Retry.
		await sheet.findByRole("textbox", { name: "Your answer" });
		await page.user.click(sheet.getByRole("button", { name: "Retry" }));
		await present(rowOf(oldest));
		await page.user.click(sheet.getByRole("button", { name: "Next request" }));
		await sheet.findByRole("heading", { name: "Older request?" });
		const draft = await sheet.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
		await page.user.type(draft, "Still writing");
		await page.loaded();
		// The revision reads the first page again, then the one the open request is on: that one late.
		page.calls.hold(RequestInbox, "actionablePage").release();
		const refresh = page.calls.hold(RequestInbox, "actionablePage");
		await question(p3, "The newest?");
		await refresh.made;
		await gone(rowOf(oldest));
		await sheet.findByRole("heading", { name: "Older request?" });
		refresh.release();
		await present(rowOf(oldest));
		assert.ok(draft.isConnected);
		assert.equal(draft.value, "Still writing");
		await back();
		await waitFor(() => assert.ok(!draft.isConnected));
		await page.user.click(await present(rowOf(oldest)));
		const reopened = await answerField(page);
		assert.equal(reopened.value, "", "Closing the sheet discards unsent drafts");
	});

	it("past its deadline by the device's clock is checked once with the server, which decides", async () => {
		const { page, request } = await atPlace({ viewport: PHONE }, async ({ p3 }) => {
			const ask = { type: Question.name, input: { question: QUESTION }, lasts: 60_000 };
			const request = await asked({ workspace: p3, ...ask });
			return {
				request,
				prepare: () => {
					// A device two minutes fast.
					const { now } = Date;
					Date.now = () => now() + 120_000;
				},
			};
		});
		const read = () => page.calls.log.filter((call) => call.contract === Request.name && call.method === "read");
		await page.user.click(await present("[data-coding-rail-open]"));
		await waiting(1);
		await openInbox(page);
		await page.user.click(await present(rowOf(request)));
		const field = await answerField(page);
		await waitFor(() =>
			assert.equal(read().length, 2, "the device's elapsed deadline triggers one confirmation read"),
		);
		await page.loaded();
		assert.ok(unsaid(page, "Expired"));
		const send = await submit(page);
		assert.equal(send.disabled, false);
		await page.user.type(field, "The server says it is open");
		assert.equal(read().length, 2, "the same deadline is not checked repeatedly");
		await page.user.click(send);
		await caughtUp(page);
		assert.deepEqual(replies(page), [{ request, answer: { answer: { text: "The server says it is open" } } }]);
	});

	it("keeps focus and caret while another arrives, waits for a fresh read to send, and goes with its place", async () => {
		const { page, atlas } = await inboxPage({ viewport: PHONE }, async (world) => {
			const atlas = await world.place("Atlas", world.pi);
			return { atlas, address: directOf(world, await question(atlas)) };
		});
		const field = await answerField(page);
		await page.user.type(field, "Draft");
		field.setSelectionRange(2, 2);
		await page.loaded();
		const recheck = page.calls.holdAnswer(Request, "read");
		await question(atlas, "An unrelated question");
		await recheck.answered;
		const send = await submit(page);
		await waitFor(() => assert.equal(send.disabled, true));
		assert.ok(!unsaid(page, QUESTION), "the last read's words stay meanwhile: no flash of the placeholder");
		assert.ok(document.activeElement === field, "refresh leaves the focused textarea mounted");
		assert.equal(field.selectionStart, 2);
		fireEvent.submit(send.form!);
		await page.user.keyboard("X");
		assert.equal(field.value, "DrXaft");
		assert.deepEqual(replies(page), []);
		recheck.release();
		await waitFor(() => assert.equal(send.disabled, false));
		assert.ok(document.activeElement === field);
		assert.equal(field.selectionStart, 3);
		await page.things.removeWorkspace({ workspace: atlas });
		await page.screen.findByText("This request is unavailable.");
		assert.ok(unsaid(page, QUESTION));
		assert.ok(page.screen.queryByRole("textbox", { name: "Your answer" }) === null);
		assert.ok(page.screen.queryByRole("button", { name: "Submit" }) === null);
	});
});

describe("the Inbox in the rail", () => {
	it("opens with Space and keeps its place, count and dot in the collapsed rail, one read a change", async () => {
		const { page, p3, ben, ...places } = await inboxPage({}, async (world) => ({ ben: await admin(world, "Ben") }));
		const entry = await present(FOOT_ENTRY);
		await waiting(0);
		assert.ok(entry.querySelector(dot) === null);
		await page.loaded();
		entry.focus();
		await page.user.keyboard(" ");
		await page.screen.findByText("All caught up");
		assert.equal(here(), listOf({ p3, ...places }));
		assert.equal(entry.getAttribute("aria-current"), "page");
		assert.ok(absent("[data-sheet-frame]"));
		const collapse = await present("[data-coding-rail-collapse]");
		await page.loaded();
		const before = reads(page, "count").length;
		await page.user.click(collapse);
		await waitFor(() => assert.equal(collapse.getAttribute("aria-label"), "Expand sidebar"));
		const compact = await present(FOOT_ENTRY);
		assert.equal(compact.getAttribute("aria-current"), "page");
		assert.ok(collapse.querySelector(dot) === null);
		const request = await question(p3);
		await waitFor(() => assert.equal(document.querySelector("[data-coding-inbox-count]")?.textContent, "1"));
		await waitFor(() => assert.ok(unsaid(page, "All caught up")));
		await waitFor(() => assert.equal(compact.getAttribute("aria-label"), "Inbox, 1 request waiting"));
		await page.loaded();
		assert.equal(reads(page, "count").length, before + 1, "one count read for the revision, none for collapsing");
		assert.equal(document.querySelectorAll(dot).length, 1, "the compact rail's Inbox shows the dot");
		assert.ok(compact.querySelector(dot) !== null);
		assert.equal(collapse.getAttribute("aria-description"), null);
		await page.user.click(collapse);
		await waitFor(() => assert.equal(collapse.getAttribute("aria-label"), "Collapse sidebar"));
		const expanded = await present(FOOT_ENTRY);
		await waitFor(() => assert.equal(expanded.getAttribute("aria-label"), "Inbox, 1 request waiting"));
		assert.equal(expanded.getAttribute("aria-current"), "page");
		await page.loaded();
		assert.equal(reads(page, "count").length, before + 1, "expanding reuses the latest count");
		assert.equal(document.querySelectorAll(dot).length, 1);
		assert.equal(expanded.querySelector(dot)?.textContent, "");
		await declines(ben, request);
		await waitFor(() => assert.equal(expanded.getAttribute("aria-label"), "Inbox, 0 requests waiting"));
		assert.ok(absent(dot));
	});

	it("opens a page without New for who may make nothing; Back from a request's pane focuses its row again", async () => {
		const { page, atlas, request, ...places } = await inboxPage({ role: "participant" }, async (world) => {
			const atlas = await world.place("Atlas", world.pi);
			return { atlas, request: await question(atlas) };
		});
		const entry = await present(FOOT_ENTRY);
		await present(`[data-coding-row="${places.p3}"]`);
		await page.loaded();
		assert.ok(absent("[data-coding-new]"));
		const list = listOf(places);
		const before = page.moves.length;
		entry.focus();
		await page.user.keyboard("{Enter}");
		const row = await present(rowOf(request));
		assert.equal(entry.getAttribute("aria-current"), "page");
		assert.ok(absent("[data-coding-row][data-active]"));
		assert.ok(absent("[data-coding-session], [data-sheet-frame]"));
		assert.ok(!page.screen.getByRole("heading", { name: "Inbox", level: 2 }).hasAttribute("tabindex"));
		assert.ok(document.activeElement === entry, "Opening Inbox keeps keyboard focus in the sidebar");
		assert.deepEqual(page.moves.slice(before), [{ kind: "push", to: list }]);
		assert.equal(entry.getAttribute("aria-pressed"), "true");
		await page.user.click(row);
		await present(`${PANE} ${DETAIL}`);
		assert.ok(absent("[data-sheet-frame]"));
		assert.equal(row.getAttribute("aria-current"), "true");
		assert.deepEqual(page.moves.slice(before + 1), [{ kind: "push", to: list }]);
		await present(rowOf(await question(atlas, "Second question?")));
		const refreshed = await present(rowOf(request));
		await back();
		await gone(PANE);
		await waitFor(() => assert.ok(document.activeElement === refreshed));
		assert.equal(here(), list);
		await page.user.click(entry);
		await present("[data-coding-session]");
		assert.equal(here(), startOf(places));
		assert.equal(entry.getAttribute("aria-pressed"), "false");
		assert.ok(entry.getAttribute("aria-current") === null);
	});

	it("returns to the session's focused side tab when it is pressed again", async () => {
		const { page } = await inboxPage({ facets: [{ name: "coding-side", facet: codingSide }] }, (world) => ({
			address: pieceAt([world.pi, world.p3, world.deployFix], "/-/~side/roam-test-coding-side.notes"),
		}));
		const notes = here();
		await present("[data-side-entry='notes']");
		await page.user.click(await present(`${FOOT_ENTRY}[aria-pressed="false"]`));
		await present("[data-coding-inbox]");
		await page.user.click(await present(`${FOOT_ENTRY}[aria-pressed="true"]`));
		await present("[data-side-entry='notes']");
		assert.equal(here(), notes);
	});

	it("takes the drawer's entry on a phone, a request's sheet over it", async () => {
		const { page, request, ...places } = await inboxPage({ viewport: PHONE }, async ({ p3 }) => ({
			request: await question(p3),
		}));
		const [start, list] = [startOf(places), listOf(places)];
		await present("[data-coding-session]");
		const before = page.moves.length;
		await page.user.click(await present("[data-coding-rail-open]"));
		await page.user.click(await present(`[data-coding-drawer] ${FOOT_ENTRY}`));
		const row = await present(rowOf(request));
		await page.user.click(row);
		await present(`[data-sheet-frame="drawer"] ${DETAIL}`);
		assert.ok(page.screen.queryByRole("button", { name: "Back to Inbox" }) === null);
		assert.deepEqual(page.moves.slice(before), [
			{ kind: "push", to: start },
			{ kind: "replace", to: list },
			{ kind: "push", to: list },
		]);
		await submit(page);
		assert.ok(absent("[data-sheet-frame] [data-sheet-close]"));
		await page.user.keyboard("{Escape}");
		await gone("[data-sheet-frame]");
		await waitFor(() => assert.ok(document.activeElement === document.querySelector(rowOf(request))));
		assert.equal(here(), list);
		await back();
		assert.equal(here(), start);
		await present("[data-coding-session]");
		assert.ok(absent("[data-coding-drawer]"));
	});
});

describe("the Inbox's addresses", () => {
	it("take any one id, an unknown one saying so with the way back to the list", async () => {
		assert.equal(codingRoute.parse(["~inbox", ""]), undefined);
		assert.equal(codingRoute.parse(["~inbox", "some-id", "extra"]), undefined);
		assert.deepEqual(codingRoute.parse(["~inbox", "@opaque.id"])?.value, { kind: "inbox", request: "@opaque.id" });
		const { page, ...places } = await inboxPage({ viewport: PHONE }, (world) => ({
			address: directOf(world, "@opaque.id"),
		}));
		await page.screen.findByText("This request is unavailable.");
		await page.user.click(page.screen.getByRole("button", { name: "Back to Inbox" }));
		await page.screen.findByText("All caught up");
		assert.equal(here(), listOf(places));
	});

	it("with more after the id fall back to the session under it", async () => {
		const { page, ...places } = await inboxPage({ viewport: PHONE }, (world) => ({
			address: directOf(world, "request/extra"),
		}));
		await waitFor(() => assert.equal(here(), startOf(places)));
		await present("[data-coding-session]");
		await page.loaded();
		assert.ok(absent("[data-coding-inbox]"));
		assert.deepEqual(
			page.frames.holds().filter(({ contract }) => contract === Request.name),
			[],
		);
	});
});
