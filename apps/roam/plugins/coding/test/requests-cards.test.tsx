// A request's card in its session's transcript (`plugins/things/request-card.tsx`, `request-actions.tsx`,
// `plugins/transcript/request-entries.tsx`, `src/things/use-request.ts`), in the coding app on its server: asked by the
// session's agents, so the server placed the card, and answered there or in the Inbox (`inbox-page.tsx`). The default
// form's choices, a form of a plugin's own, a question answered, declined, drafted and reread, an elevation's sheet, who
// settled it and what the settlement says, and the card of another conversation than the main one. The Inbox:
// `requests-inbox.component.test.tsx`; Make: `requests-make.test.tsx`.
// roam-test: plugins test/plugins/request-types test/plugins/request-raise-probe test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type ConnectionState,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type JsonValue,
	NO_TIME,
	Question,
	Request,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageConnection, requestForm } from "@earendil-works/pi-roam/v1/web";
import { AskElevation } from "@earendil-works/pi-roam/v1/web/kit";
import { fireEvent, waitFor, within } from "@testing-library/dom";
import { type CodingTree, written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { Review } from "../../../test/plugins/request-raise-probe/contract.ts";
import reviewWeb from "../../../test/plugins/request-raise-probe/web.tsx";
import {
	Accept,
	Agree,
	Allow,
	Brief,
	FileReview,
	Numbered,
	Soon,
	Vote,
	Worded,
} from "../../../test/plugins/request-types/contract.ts";
import requestTypes from "../../../test/plugins/request-types/web.tsx";
import { answers, askedIn, asOldRoleRequest, declines } from "../../../test/requests.node.ts";
import { absent, BY, back, forward, gone, here, present } from "../../../test/world-page.tsx";
import {
	caughtUp,
	DETAIL,
	ENTRY,
	inboxPage,
	listOf,
	openInbox,
	QUESTION,
	question,
	replies,
	rowOf,
	waiting,
} from "./inbox-page.tsx";
import { pieceAt } from "./rail-page.tsx";

const CARD = '[data-transcript-entry="pi.things.request"]';
/** What a card says before its request is read, or once the reader may not read it. */
const PLACEHOLDER = "Agent sent a request";
const FORMS = [{ name: "request-types", facet: requestTypes }];

/** Someone else who may answer: an Admin of Pi. */
async function admin({ pi, someone, role }: CodingTree, name: string) {
	const person = await someone(name);
	await role(pi, "admin", { person });
	return person;
}

type Ask = Parameters<typeof askedIn>[2];
type Options = Parameters<typeof inboxPage>[0];

/** The session Deploy fix, whose agents asked `ask`: its card in the transcript, once drawn. */
async function cardOf<T extends object = object>(
	ask: Ask,
	options: Options = {},
	more: (world: CodingTree) => Promise<T> | T = () => ({}) as T,
) {
	const made = await inboxPage({ conversations: true, facets: FORMS, ...options }, async (world) => {
		const extra = await more(world);
		return { ...extra, asked: await askedIn(world.deployFix, world.person, ask) };
	});
	return { ...made, request: made.asked.request, card: within(await present(CARD)) };
}

/** Deploy fix's agents asking a question. */
const ask = (choices?: string[]): Ask => ({
	type: Question.name,
	input: { question: QUESTION, ...(choices === undefined ? {} : { choices }) },
});

const shows = (card: ReturnType<typeof within>, words: string | RegExp) => card.queryByText(words) !== null;

describe("a request's card", () => {
	it("shows an MCP sign-in's icon and what it waits for", async () => {
		const { card } = await cardOf(
			{ type: "pi.mcp.sign-in", input: { server: "01a2a35c-8800-7120-9232-69264da288d3", workspace: "" } },
			{ builtIns: ["mcp"] },
		);
		await card.findByText("Waiting for a person to sign in");
		assert.ok(card.getByText("Sign in").previousElementSibling?.querySelector("svg"));
	});

	it("draws a plugin's form for it, compact, with how many answered; the Inbox the same form whole", async () => {
		const facet = defineFacet((_host, self) => {
			requestForm(self, FileReview, ({ input, compact, canAnswer, progress, answer }) => (
				<button disabled={!canAnswer} onClick={() => void answer({ allow: true })} type="button">
					{compact ? "Preview" : "Approve"} {input.file} ({progress.answered}/{progress.of})
				</button>
			));
		});
		const { page, card, request, cy, ben } = await cardOf(
			{ type: FileReview.name, input: { file: "plan.md" } },
			{ facets: [{ name: "file-review", facet }] },
			async (world) => ({ ben: await admin(world, "Ben"), cy: await admin(world, "Cy") }),
		);
		await answers(ben, request, { allow: true });
		await card.findByRole("button", { name: "Preview plan.md (1/3)" });
		assert.ok(card.getByText("Waiting for review"));
		await openInbox(page);
		await page.user.click(await present(rowOf(request)));
		const approve = await page.screen.findByRole("button", { name: "Approve plan.md (1/3)" });
		assert.ok(within(await present(DETAIL)).getByText("Waiting for review"));
		await page.user.click(approve);
		await waitFor(() => assert.deepEqual(replies(page), [{ request, answer: { answer: { allow: true } } }]));
		await caughtUp(page);
		await back();
		await answers(cy, request, { allow: true });
		const settled = within(await present(CARD));
		await settled.findByText("Answered");
		assert.ok(!shows(settled, "Waiting for review"));
	});

	it("has no form where the page's form takes another input than the server's: what is asked, in words", async () => {
		// A plugin's page and server a version apart: the page's form is for a file by its number.
		const facet = defineFacet((_host, self) => {
			requestForm(self, { ...FileReview, input: Vote.input } as typeof FileReview, () => (
				<button type="button">Approve</button>
			));
		});
		const { page, card } = await cardOf(
			{ type: FileReview.name, input: { file: "plan.md" } },
			{ facets: [{ name: "file-review", facet }] },
		);
		await card.findByText("Review edit");
		await page.loaded();
		assert.ok(card.queryByRole("button") === null);
	});

	for (const [type, button, sent] of [
		[Allow, "Allow", {}],
		[Accept, "No", { accepted: false }],
		[Agree, "Yes", { accepted: true }],
		[Soon, "Now", { decision: "Now" }],
		[Worded, '"Decline"', { decision: "Decline" }],
		[Numbered, '"1"', { decision: "1" }],
	] as const)
		it(`sends ${button} from the default form of a type without its own`, async () => {
			const { page, card, request } = await cardOf({ type: type.name, input: { about: "Schedule update" } });
			await card.findByText("Schedule update");
			assert.ok(await card.findByRole("button", { name: "Decline" }));
			if (button === "Yes") assert.ok(card.queryByRole("button", { name: "No" }) === null);
			await page.user.click(card.getByRole("button", { name: button }));
			await card.findByText("Answered");
			assert.deepEqual(replies(page), [{ request, answer: { answer: sent } }]);
		});

	for (const surface of ["Inbox", "transcript"])
		it(`answers Review from the ${surface} with No, as a resolved answer rather than a decline`, async () => {
			const subject = "The deployment plan";
			const { page, card, request } = await cardOf(
				{ type: Review.name, input: { subject } },
				{ facets: [{ name: "request-raise-probe", facet: reviewWeb }] },
			);
			await card.findByText(subject);
			let form = card;
			if (surface === "Inbox") {
				await openInbox(page);
				const row = await present(rowOf(request));
				await within(row).findByText(subject, { exact: false });
				await page.user.click(row);
				form = within(await present(DETAIL));
				await form.findByRole("heading", { name: subject });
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
			await page.user.click(no);
			if (surface === "Inbox") {
				await caughtUp(page);
				assert.ok(page.screen.queryByRole("button", { name: "No" }) === null);
				await back();
			}
			const answered = within(await present(CARD));
			await answered.findByText("Answered");
			assert.ok(answered.queryByRole("button", { name: "No" }) === null);
			assert.deepEqual(replies(page), [{ request, answer: { answer: { accepted: false } } }]);
		});
});

describe("a question's card", () => {
	it("keeps its draft through a refresh and a failed answer, its answer sent once; no field for who may not answer", async () => {
		const { page, card, request, p3, deployFix, role } = await cardOf(ask(), { role: "editor" });
		await card.findByRole("textbox");
		await role(deployFix, "viewer");
		await waitFor(() => assert.ok(card.queryByRole("textbox") === null));
		await card.findByText(QUESTION);
		await role(deployFix, "editor");
		const field = await card.findByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" });
		const send = card.getByRole<HTMLButtonElement>("button", { name: "Submit" });
		assert.ok(send.disabled);
		fireEvent.change(field, { target: { value: "x".repeat(4001) } });
		assert.equal(field.value.length, 4001);
		assert.ok(send.disabled);
		await card.findByRole("alert");
		await page.user.clear(field);
		await page.user.type(field, "Tuesday");
		await page.loaded();
		const fresh = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await fresh.answered;
		await waitFor(() => assert.ok(send.disabled));
		assert.ok(document.activeElement === field);
		assert.ok(shows(card, QUESTION), "the last read's words stay while a reread is on its way");
		fireEvent.submit(send.form!);
		assert.deepEqual(replies(page), []);
		fresh.release();
		await waitFor(() => assert.ok(!send.disabled));
		assert.ok(document.activeElement === field);
		page.calls.refuse(Request, "answer", new Error("try again"));
		await page.user.click(send);
		await card.findByRole("alert");
		assert.equal(field.value, "Tuesday");
		await waitFor(() => assert.ok(!send.disabled));
		const write = page.calls.hold(Request, "answer");
		await page.user.click(send);
		fireEvent.submit(send.form!);
		await write.made;
		write.release();
		await card.findByText("Answered");
		assert.ok(card.queryByRole("textbox") === null);
		const sent = { request, answer: { answer: { text: "Tuesday" } } };
		assert.deepEqual(replies(page), [sent, sent], "the failed one and the one after it");
	});

	it("tells choices apart that read alike, and sends the exact one", async () => {
		const { page, card, request } = await cardOf(ask(["Yes", "Yes ", "Yes", " "]));
		assert.equal((await card.findAllByRole("radio")).length, 3);
		await page.user.click(card.getByRole("radio", { name: '"Yes␠"' }));
		await page.user.click(card.getByRole("button", { name: "Submit" }));
		await waitFor(() => assert.deepEqual(replies(page), [{ request, answer: { answer: { text: "Yes " } } }]));
		await card.findByText("Answered");
	});

	it("declined, chooses and sends no answer; its words stay while it rereads, then say who settled it", async () => {
		const { page, card, request } = await cardOf(ask(["Yes", "No"]));
		const decline = await card.findByRole("button", { name: "Decline" });
		await page.loaded();
		const reread = page.calls.holdAnswer(Request, "read");
		await page.user.click(decline);
		await reread.answered;
		// The decline moved the revision: until the reread answers, the actions wait and the words stay.
		await waitFor(() => assert.ok(card.queryByRole("button", { name: "Decline" }) === null));
		assert.ok(shows(card, QUESTION), "the words stay while the reread is on its way");
		assert.ok(!shows(card, PLACEHOLDER), "no flash of the placeholder");
		reread.release();
		await card.findByText("Declined by Anna");
		assert.ok(shows(card, QUESTION));
		assert.ok(card.queryByRole("radiogroup") === null);
		assert.ok(card.queryByRole("button") === null);
		assert.deepEqual(replies(page), [{ request, decline: {} }]);
	});

	it("drops its last read at once on a change of access, and after a reconnect", async () => {
		const set: { connection?: (state: ConnectionState) => void } = {};
		const facet = defineFacet((host) =>
			contribute(host, "a-test-connection.state", (self) => {
				const connection = self.writable<ConnectionState>("connected");
				set.connection = (state) => connection.set(state);
				self.contribute(PageConnection, connection);
			}),
		);
		const { page, card, p3, someone } = await cardOf(
			ask(),
			{ facets: [{ name: "a-test-connection", facet }] },
			({ someone }) => ({ someone }),
		);
		await card.findByText(QUESTION);
		await page.loaded();
		const afterAccess = page.calls.holdAnswer(Request, "read");
		const kim = await someone("Kim");
		const party = { kind: "person", person: kim } as const;
		await page.things.setRole({ workspace: p3, party, role: "viewer", source: BY, by: BY });
		await card.findByText(PLACEHOLDER);
		assert.ok(!shows(card, QUESTION), "what the reader may no longer see goes at once");
		await afterAccess.answered;
		afterAccess.release();
		await card.findByText(QUESTION);
		await page.loaded();
		const afterLink = page.calls.holdAnswer(Request, "read");
		set.connection!("waiting");
		await card.findByText(PLACEHOLDER);
		set.connection!("connected");
		await afterLink.answered;
		assert.ok(shows(card, PLACEHOLDER));
		assert.ok(!shows(card, QUESTION), "a read over the earlier link is never shown again");
		afterLink.release();
		await card.findByText(QUESTION);
	});
});

describe("a settled request", () => {
	const REPLY = '[data-transcript-entry="pi.things.reply"]';

	it("says who answered it and what", async () => {
		const { card, request, ben } = await cardOf(ask(), {}, async (world) => ({ ben: await admin(world, "Bo") }));
		await answers(ben, request, { text: "Yes" });
		await card.findByText("Bo answered: Yes");
	});

	it("says no name where several answered", async () => {
		const { page, card, request, people } = await cardOf(
			{ type: Vote.name, input: { about: "Move the meeting" } },
			{},
			async (world) => ({ people: [await admin(world, "Bo"), await admin(world, "Cy"), world.person] }),
		);
		for (const person of people) await answers(person, request, { accepted: true });
		await card.findByText("Answered");
		await page.loaded();
		assert.ok(!shows(card, /answered/), "nobody's line for several answers");
	});

	it("declined, is told in the transcript as the message of who declined it, with what it settled", async () => {
		const { request, bo } = await cardOf(ask(), {}, async (world) => ({ bo: await admin(world, "Bo") }));
		await declines(bo, request);
		const message = within(await present(`${REPLY} [data-transcript-user]`));
		await message.findByText("Declined");
		await message.findByText("Bo");
		await message.findByText(QUESTION);
	});

	it("answered, is a message in the transcript from the first, never the card of who can't read it", async () => {
		const { page, request, person, p3 } = await cardOf(ask(), {}, ({ person }) => ({ person }));
		await page.loaded();
		const drawn: string[] = [];
		const draws = new MutationObserver(() => {
			const told = document.querySelector(REPLY);
			if (told !== null) drawn.push(told.querySelector("[data-transcript-user]") === null ? "card" : "message");
		});
		draws.observe(document.body, { childList: true, subtree: true, characterData: true });
		await answers(person, request, { text: "Tuesday" });
		await within(await present(`${REPLY} [data-transcript-user="own"]`)).findByText("Tuesday");
		await page.loaded();
		assert.ok(drawn.length > 0);
		assert.ok(!drawn.includes("card"), drawn.join(", "));
		draws.disconnect();
		// The request's card and its settlement each read it again, and both reads fail.
		page.calls.refuse(Request, "read", new Error("no"));
		page.calls.refuse(Request, "read", new Error("no"));
		await question(p3, "Unrelated?");
		await gone(`${REPLY} [data-transcript-user]`);
		await within(await present(REPLY)).findByText("Tuesday");
	});

	it("expired, is told in the transcript as a line with what it was about, nobody's message", async () => {
		const { page } = await cardOf({ type: Brief.name, input: { about: "Quick, now" } });
		const told = '[data-transcript-entry="pi.things.request-status"]';
		const settlement = within(await present(told));
		await settlement.findByText("Expired");
		await settlement.findByText("Quick, now");
		await page.loaded();
		assert.ok(absent(`${told} [data-transcript-user]`));
	});
});

describe("a Role request, which elevations replaced", () => {
	it("still says what was asked and given, in the transcript and in the Inbox's History", async () => {
		const { page, request } = await inboxPage({ conversations: true }, async (world) => {
			const ben = await admin(world, "Ben");
			const { request } = await askedIn(world.deployFix, world.person, {
				type: AskElevation.name,
				input: {},
				workspace: world.p3,
			});
			await answers(ben, request, { workspace: world.p3, until: NO_TIME });
			await asOldRoleRequest(request, { workspace: world.p3, role: "editor" });
			return { request };
		});
		const says = async (place: HTMLElement) => {
			await within(place).findByText("Editor access for an agent");
			await within(place).findByText("Role recipient: Deploy fix's agent");
			await within(place).findByText(/^Ben approved Editor at p3 · /);
			await page.loaded();
			assert.ok(within(place).queryByRole("button") === null, "nothing to answer");
			assert.ok(within(place).queryByText(/can't answer/) === null, "no word about that");
		};
		await says(await present(CARD));
		await openInbox(page);
		await page.user.click(await page.screen.findByRole("tab", { name: "History" }));
		await page.user.click(await present(rowOf(request)));
		await says(await present(DETAIL));
	});
});

describe("an elevation asked for", () => {
	/** Deploy fix's agents asking for Admin at p3, read by an Admin of Pi; Ben may approve it too. */
	const elevation = (options: Options = {}, more?: (world: CodingTree) => Promise<void>) =>
		inboxPage({ conversations: true, ...options }, async (world) => {
			const ben = await admin(world, "Ben");
			await more?.(world);
			const ask = { type: AskElevation.name, input: {}, workspace: world.p3 };
			const { request } = await askedIn(world.deployFix, world.person, ask);
			return { ben, request };
		});
	const review = async (page: ComponentPage) => {
		await page.user.click(await within(await lastCard()).findByRole("button", { name: "Review…" }));
		const sheet = within(await present("[data-sheet-frame]"));
		await sheet.findByRole("button", { name: /Where/ });
		await page.loaded();
		return sheet;
	};
	const lastCard = async () => {
		await present(CARD);
		return [...document.querySelectorAll<HTMLElement>(CARD)].at(-1)!;
	};

	it("offers the asked place or one below it, an hour unless picked; Approve alone grants", async () => {
		const { page, pi, p3, deployFix, request } = await elevation();
		const sheet = await review(page);
		await sheet.findByText(/makes this session Private/);
		const frame = within(await present('[data-sheet-frame="modal"]'));
		const heading = await frame.findByRole("heading", { name: "Admin" });
		assert.ok(heading.previousElementSibling?.querySelector("svg"), "its icon before its title");
		assert.ok(!shows(frame, "Waiting for an answer"));
		await page.user.click(sheet.getByRole("button", { name: /Where.*p3/ }));
		await present(`[data-pick-option="${deployFix}"]`);
		assert.ok(absent(`[data-pick-option="${pi}"]`), "never wider than the asked place");
		await page.user.click(await present(`[data-pick-option="${p3}"]`));
		await page.user.click(await sheet.findByRole("button", { name: /Ends.*In 1 hour/ }));
		await page.user.click(await present('[data-pick-option="takeBack"]'));
		await sheet.findByRole("button", { name: /Ends.*When I take it back/ });
		assert.deepEqual(replies(page), [], "picking an end grants nothing");
		assert.deepEqual(await page.things.elevationsAt(p3), []);
		await page.user.click(sheet.getByRole("button", { name: "Approve" }));
		await gone("[data-sheet-frame]");
		assert.deepEqual(
			replies(page),
			[{ request, answer: { answer: { workspace: p3, until: NO_TIME } } }],
			"approved until taken back, at the asked place",
		);
		assert.equal((await page.things.elevationsAt(p3)).length, 1, "the agents are Admin there");
	});

	it("is approved for an hour by default", async () => {
		const { page } = await elevation();
		const sheet = await review(page);
		const before = Date.now();
		await page.user.click(sheet.getByRole("button", { name: "Approve" }));
		await gone("[data-sheet-frame]");
		const [reply] = replies(page) as unknown as readonly { readonly answer: { answer: { until: number } } }[];
		const { until } = reply!.answer.answer;
		assert.ok(until >= before + 3_600_000 && until <= Date.now() + 3_600_000, "in an hour");
	});

	it("asked again, starts from the last one's end, and at the asked place where the last one's isn't offered", async () => {
		const { page } = await elevation({}, async ({ pi, person, deployFix }) => {
			const last = await askedIn(deployFix, person, { type: AskElevation.name, input: {}, workspace: pi });
			await answers(person, last.request, { workspace: pi, until: NO_TIME });
		});
		const sheet = await review(page);
		await sheet.findByText("Asked again: last time Admin was given until taken back.");
		await sheet.findByRole("button", { name: /Ends.*When I take it back/ });
		await sheet.findByRole("button", { name: /Where.*p3/ });
	});

	it("keeps its sheet open when someone else settles it", async () => {
		const { page, p3, ben, request } = await elevation();
		const sheet = await review(page);
		await answers(ben, request, { workspace: p3, until: NO_TIME });
		await sheet.findByText("Settled");
		assert.ok(!absent("[data-sheet-frame]"), "another person's reply leaves the request sheet open");
	});

	it("forgets what was picked when its sheet is dismissed, a pick under way closed by a reread; read in the reader's language", async () => {
		const { page, p3, deployFix, request } = await elevation({ builtIns: ["translations"] });
		const sheet = await review(page);
		await page.user.click(sheet.getByRole("button", { name: /Where.*p3/ }));
		await page.user.click(await present(`[data-pick-option="${deployFix}"]`));
		await page.user.click(await sheet.findByRole("button", { name: /Where.*Deploy fix/ }));
		await present(`[data-pick-option="${p3}"]`);
		const fresh = page.calls.holdAnswer(Request, "read");
		await question(p3, "Unrelated?");
		await fresh.answered;
		await gone("[data-pick-option]");
		fresh.release();
		await sheet.findByRole("button", { name: /Where.*Deploy fix/ });
		await page.user.click(await present("[data-sheet-close]"));
		await gone("[data-sheet-frame]");
		const reopened = await review(page);
		assert.ok(reopened.getByRole("button", { name: /Where.*p3/ }));
		assert.ok(reopened.getByRole("button", { name: /Ends.*In 1 hour/ }));
		await page.user.click(reopened.getByRole("button", { name: "Decline" }));
		await gone("[data-sheet-frame]");
		const card = within(await lastCard());
		await card.findByText("Declined");
		assert.deepEqual(replies(page), [{ request, decline: {} }]);
		const words = (await card.findByRole("heading")).textContent;
		page.setLanguage("de");
		await waitFor(() => assert.notEqual(card.getByRole("heading").textContent, words));
	});
});

describe("a card in another conversation than the main one", () => {
	const PROMPT = "Which <em>release</em> should I check?";
	const revealed = (conversation: string, entry: string) =>
		`[data-subagents-pane="${conversation}"] [data-reveal-entry="${entry}"] ${CARD}`;

	/** Loose ends with a subagent Reviewer that asked, beside a card of the main conversation. */
	async function reviewer(options: Options, choices?: string[]) {
		const made = await inboxPage({ conversations: true, builtIns: ["subagents"], ...options }, (world) => ({
			person: world.person,
		}));
		const { page, loose, person } = made;
		const session: SessionId = loose;
		const conversation = await (await written(page, session)).branch({}, context);
		await asAgent(session, "addAgent", { conversation, name: "Reviewer" });
		await askedIn(session, person, ask());
		const input = { question: PROMPT, ...(choices === undefined ? {} : { choices }) } satisfies JsonValue;
		const card = await askedIn(session, person, { type: Question.name, input, conversation });
		return { ...made, card, piece: `/-/~c/${conversation}/~entry/${card.entry}` };
	}

	for (const phone of [false, true])
		it(`is opened exactly from the Inbox, Back and Forward keep both; answered there (${phone ? "phone" : "desktop"})`, async () => {
			const made = await reviewer(phone ? { viewport: PHONE } : {}, phone ? ["Tuesday", "Friday"] : undefined);
			const { page, pi, p3, loose, card, piece } = made;
			const list = listOf(made);
			if (phone) await page.user.click(await present("[data-coding-rail-open]"));
			await openInbox(page);
			await page.user.click(await present(rowOf(card.request)));
			assert.equal(here(), list);
			const link = await page.screen.findByRole("link", { name: "Open in session" });
			const destination = pieceAt([pi, loose], piece);
			const href = link.getAttribute("href")!;
			assert.ok(href === destination || href === `/at/w/${loose}${piece}?app=pi.coding.app`, href);
			await page.loaded();
			const before = page.moves.length;
			await page.user.click(link);
			// The exact message address opens the subagent's tab without losing the entry.
			const shown = revealed(card.conversation, card.entry);
			const drawn = await present(shown);
			await within(drawn).findByText(PROMPT);
			assert.ok(drawn.querySelector("em") === null);
			await waitFor(() => assert.equal(here(), destination));
			assert.deepEqual(page.moves.at(before), { kind: "replace", to: href });
			await back();
			await present(rowOf(card.request));
			assert.ok(absent(DETAIL));
			assert.equal(here(), list);
			await forward();
			await present(shown);
			assert.equal(here(), destination);
			if (phone) {
				const inline = within(await present(shown));
				await page.user.click(await inline.findByRole("radio", { name: "Friday" }));
				await page.loaded();
				const fresh = page.calls.holdAnswer(Request, "read");
				// The page reads each card it shows: the first read held is one of them.
				const other = page.calls.holdAnswer(Request, "read");
				await question(p3, "Unrelated?");
				await Promise.all([fresh.answered, other.answered]);
				await waitFor(() => assert.ok(inline.queryByRole("radiogroup") === null));
				assert.ok(inline.queryByRole("button", { name: "Decline" }) === null);
				fresh.release();
				other.release();
				await inline.findByRole("radio", { name: "Friday", checked: true });
				await page.user.click(inline.getByRole("radio", { name: "Tuesday" }));
				assert.deepEqual(replies(page), []);
				await page.user.click(inline.getByRole("button", { name: "Submit" }));
			} else {
				await openInbox(page);
				await page.user.click(await present(rowOf(card.request)));
				await page.user.type(await page.screen.findByRole("textbox", { name: "Your answer" }), "Tuesday");
				await page.user.click(await page.screen.findByRole("button", { name: "Submit" }));
				await waiting(1);
				await page.user.keyboard("{Escape}");
				await gone(DETAIL);
				await page.user.click(await present(ENTRY));
			}
			const pane = `[data-subagents-pane="${card.conversation}"]`;
			const told = `${pane} [data-transcript-entry="pi.things.reply"]`;
			await within(await present(told)).findByText("Tuesday");
			// The card's chip: the settlement's own row may say "Answered" too.
			await within(await present(shown)).findByText("Answered");
			assert.ok(page.screen.queryByRole("radio", { name: "Tuesday" }) === null);
			assert.deepEqual(replies(page), [{ request: card.request, answer: { answer: { text: "Tuesday" } } }]);
			assert.equal(document.querySelectorAll(told).length, 1);
			assert.equal(
				document.querySelectorAll('[data-transcript-entry="pi.things.reply"]').length,
				1,
				"none in the main conversation",
			);
		});
});
