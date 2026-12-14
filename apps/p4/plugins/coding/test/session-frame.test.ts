// The session frame: the header (status mark, name, gear; no model chip: the composer's pickers are the one source)
// above the transcript and composer, the mark following the session's row facts live; a transcript a plugin swaps in
// through `Components` (`replaces`) is used with nothing reported, and header items of `SessionParts` from two plugins
// show in plugin order before the gear; marking read: the frame writes the reader's ReadAt with the answer time the
// transcript reports, the rail's row turning read, a lower one refused by the mark's rise rule taken as done (no
// error), the open session's answer read as it lands and a run's step after it (a message with a tool call) never
// making it unread, a closed one's answer unread; an answer's Quote goes into the frame's composer for a reader who may
// write, and a reader who may not gets no Quote and no composer of any kind (a swapped one included).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	MyMarks,
	type P4Principal,
	type SessionId,
	until,
	Workspace,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { ReadAt, type SessionSummary, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, within } from "@earendil-works/p4/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { attributeValues, recordAttribute } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { frames } from "../../../test/transcript-page.ts";
import { eventually } from "../../../test/until.ts";

const PARTS = ["test/plugins/coding-parts", "test/plugins/coding-parts-second"];

/** Waits until the signed-in person's stored read mark on Deploy fix is `value` (their row in p3's children). */
function readMarkIs(w: CodingWorld, value: number): Promise<void> {
	return w.page.server.host.root(
		async (ctx) => {
			const p3 = await ctx.get(Workspace, { workspace: w.p3 });
			await until(
				p3.children,
				(list) =>
					list?.rows.some(
						(row) =>
							row.workspace === w.deployFix &&
							row.presence.kind === "present" &&
							row.presence.marks[ReadAt.name] === value,
					) === true,
				within(`the read mark at ${value}`, ctx),
			);
		},
		context,
		{ principal: { kind: "person", person: w.page.as.person, name: w.page.as.name } },
	);
}
/** A test plugin that writes a finished answer into a session's main conversation. */
const ANSWER = "test/plugins/transcript-answer";
/** A test plugin whose contributed composer only marks that it is mounted. */
const COMPOSER = "test/plugins/coding-composer";

describe("the session frame", { skip: BROWSER_SKIP }, () => {
	// Mario's phone: with the keyboard open, the composer sat under it. The page's viewport asks the browser to resize
	// the layout for the keyboard (`interactive-widget=resizes-content`), so the frame's `100dvh` shrinks with it; at a
	// viewport as short as an open keyboard leaves, the composer is inside it.
	it("keeps the composer inside a short phone viewport, the page resizing for the keyboard", async () => {
		const w = await codingWorld({ ...PHONE, width: 400, height: 400 });
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			assert.match(
				await browser.evaluate<string>(`document.querySelector('meta[name="viewport"]').content`),
				/interactive-widget=resizes-content/,
			);
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer-field]") !== null`);
			const bottom = await browser.evaluate<number>(
				`document.querySelector("[data-coding-session] [data-composer-field]").getBoundingClientRect().bottom`,
			);
			assert.ok(bottom <= 400, `the composer ends at ${bottom}, inside the viewport's 400 px`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("draws the header with every plugin's header items, and a swapped transcript with no report (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", PARTS);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-test-transcript='${w.deployFix}']") !== null`);
			// Every plugin's items in plugin order, then the gear at the row's end.
			const items = `document.querySelectorAll("[data-coding-session-header] :is([data-coding-settings-gear], [data-test-header])")`;
			// The items once the main conversation is known (they get it), which may follow the transcript's first draw.
			await browser.wait(
				`JSON.stringify([...${items}].map((e) => e.dataset.testHeader ?? (e.dataset.codingSettingsGear === undefined ? "?" : "gear"))) === ${JSON.stringify(JSON.stringify(["first", "second", "gear"]))}`,
			);
			// The default composer: no plugin swaps it.
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			// The model is the composer's: with no model here, its state above the field; no chip in the header.
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer-state]") !== null`);
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-session-header] [data-providers-picker]") === null`,
				),
				true,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("draws the header's mark from the session's row facts, live: working, then the session's own icon (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			// In the window's title bar on a desktop; no status at all until the facts are in.
			const mark = `document.querySelector("[data-coding-title-mark]")?.dataset.codingTitleMark`;
			// The session's facts read: idle, its own icon.
			await browser.wait(`${mark} === "idle"`);
			const facts = (attention: "working" | "none") =>
				w.page.server.host.root(async (ctx) => {
					const summary: SessionSummary = {
						run: attention === "working" ? "busy" : "idle",
						busy: 0,
						answeredAt: ids.epochMs(0),
					};
					await setRowFacts(
						await ctx.get(Things, {}),
						SessionWorkspace,
						{ row: w.deployFix, attention, summary },
						ctx,
					);
				}, context);
			await facts("working");
			await browser.wait(`${mark} === "working"`);
			await facts("none");
			await browser.wait(`${mark} === "idle"`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("marks the session read with what the transcript showed; a lower time is taken as done (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", PARTS);
		try {
			const { browser } = w.page;
			const person = { kind: "person", person: w.page.as.person, name: w.page.as.name } as const;
			const readMark = (value: number) => readMarkIs(w, value);
			// Anna read up to 1; the session answered at 1000: unread.
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(MyMarks, {})).set(
						{ workspace: w.deployFix, row: w.deployFix, mark: ReadAt.name, value: 1 },
						ctx,
					),
				context,
				{ principal: person },
			);
			await w.page.server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				await setRowFacts(
					things,
					SessionWorkspace,
					{
						row: w.deployFix,
						touchedAt: ids.epochMs(1000),
						attention: "none",
						summary: { run: "idle", busy: 0, answeredAt: 1000 },
					},
					ctx,
				);
			}, context);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-row='${w.deployFix}'] [data-session-mark='unread']") !== null`,
			);
			const shown = async (at: number) => {
				await browser.evaluate(`document.querySelector("[data-test-shown]").dataset.at = "${at}"`);
				await browser.click("[data-test-shown]");
			};
			await shown(1000);
			await readMark(1000);
			// A lower time (a stale report) is refused by the rise rule and taken as done; the next one still lands.
			await shown(500);
			await shown(2000);
			await readMark(2000);
			// The page has had the answers (the refusal came first on the link) and drawn after them.
			await frames(browser);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("marks the session read from a transcript that reports as it mounts (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", ["test/plugins/coding-transcript-mount"]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-test-mount-transcript]") !== null`);
			await readMarkIs(w, 4000);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	// Astra on ERNDL-1267: a warm view switching sessions kept the transcript's shown state; the frame is keyed by session.
	it("marks a newer answer read on return after the rail switched sessions (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		const answer = (session: SessionId, text: string, at: number) =>
			w.page.server.host.root(
				async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text, at }, ctx),
				context,
			);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-session='${w.deployFix}'] [data-composer]") !== null`,
			);
			await answer(w.deployFix, "The first answer.", 1_000_000);
			await readMarkIs(w, 1_000_000);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await answer(w.deployFix, "A newer answer.", 2_000_000);
			await browser.click(`[data-coding-row='${w.deployFix}']`);
			await browser.wait(`document.body.textContent.includes("A newer answer.")`);
			await readMarkIs(w, 2_000_000);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("draws the main conversation A names, a moved one with never a frame of the root's (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const writer = (ctx: Ctx<P4Principal>) => ctx.get(TranscriptAnswer, { session: w.deployFix });
			const branch = await w.page.server.host.root(async (ctx) => {
				const answer = await writer(ctx);
				await answer.answer({ text: "On the root." }, ctx);
				const made = await answer.branch({}, ctx);
				await answer.answer({ text: "On the moved main.", conversation: made }, ctx);
				return made;
			}, context);
			// The branch made main on A, as a switch of the session's tree will.
			await asAgents(
				w.page.server.host,
				w.deployFix,
				(agent, ctx) => agent.setMain!({ conversation: branch }, ctx),
				context,
			);
			await recordAttribute(w.page, "data-transcript");
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.body.textContent.includes("On the moved main.")`);
			assert.deepEqual(
				await attributeValues(w.page, "data-transcript"),
				[branch],
				"the moved main drawn, never the root's transcript",
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	// Mario, 2026-12-09: sessions told to sleep showed unread, the one he had open too: a step's message (its tool call)
	// moved the answer's time past what the transcript could show and mark read.
	it("marks the open session's answer read as it lands, a step after it changing nothing; a closed one unread (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		const writer = (session: SessionId) => ({
			answer: (text: string, at: number) =>
				w.page.server.host.root(
					async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text, at }, ctx),
					context,
				),
			// A run's step: a message saying what it does, with a tool call (the tool still running).
			step: () =>
				w.page.server.host.root(
					async (ctx) =>
						(await ctx.get(TranscriptAnswer, { session })).step(
							{ text: "Sleeping for 60 seconds.", tool: "sleep" },
							ctx,
						),
					context,
				),
		});
		/** The World's facts of `session`: its last activity and its answer's time. */
		const factsOf = async (session: SessionId) => {
			const [row] = await w.page.server.host.root(
				async (ctx) => (await ctx.get(Things, {})).factsOf({ rows: [session] }, ctx),
				context,
			);
			return {
				touchedAt: row?.touchedAt ?? 0,
				answeredAt: (row?.summary as SessionSummary | null)?.answeredAt ?? 0,
			};
		};
		const markOn = (session: SessionId) =>
			`document.querySelector("[data-coding-row='${session}'] [data-session-mark]")?.dataset.sessionMark ?? "idle"`;
		try {
			const { browser } = w.page;
			// Anna has read Loose ends before (its mark stored), and has Deploy fix open.
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(MyMarks, {})).set({ workspace: w.loose, row: w.loose, mark: ReadAt.name, value: 1 }, ctx),
				context,
				{ principal: { kind: "person", person: w.page.as.person, name: w.page.as.name } },
			);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`document.querySelector("[data-coding-session='${w.deployFix}'] [data-composer]") !== null`,
			);
			// The open session's answer lands: read as it shows, never unread.
			await writer(w.deployFix).answer("The answer.", 1_000_000);
			await readMarkIs(w, 1_000_000);
			const answered = await eventually(
				() => factsOf(w.deployFix),
				(facts) => facts.answeredAt === 1_000_000,
			);
			await frames(browser);
			assert.equal(await browser.evaluate(markOn(w.deployFix)), "idle");
			// A step after it (a message with a tool call, as a run's next step writes it) moves its activity, not its answer.
			await writer(w.deployFix).step();
			const stepped = await eventually(
				() => factsOf(w.deployFix),
				(facts) => facts.touchedAt > answered.touchedAt,
			);
			assert.equal(stepped.answeredAt, 1_000_000);
			await frames(browser);
			assert.equal(await browser.evaluate(markOn(w.deployFix)), "idle");
			// The closed session's answer: unread.
			await writer(w.loose).answer("Loose ends, answered.", 2_000_000);
			await browser.wait(`${markOn(w.loose)} === "unread"`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("quotes an answer into its composer for a reader who may write (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-session] [data-composer]") !== null`);
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(TranscriptAnswer, { session: w.deployFix })).answer({ text: "A finished answer." }, ctx),
				context,
			);
			await browser.wait(`document.querySelector("[data-coding-session] [data-transcript-quote]") !== null`);
			await browser.click("[data-coding-session] [data-transcript-quote]");
			await browser.wait(
				`document.querySelector("[data-coding-session] [data-message]")?.textContent.includes("> A finished answer.")`,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("gives a reader who may not write no composer and no Quote (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "guest", [ANSWER]);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-session-header]") !== null`);
			await w.page.server.host.root(
				async (ctx) =>
					(await ctx.get(TranscriptAnswer, { session: w.deployFix })).answer({ text: "A finished answer." }, ctx),
				context,
			);
			await browser.wait(`document.querySelector("[data-coding-session] [data-transcript-answer]") !== null`);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-session] [data-composer]") === null`),
				true,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-session] [data-transcript-quote]") === null`),
				true,
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	// Astra, rebase delta: the frame mounted a contributed composer for a reader without Send.
	it("mounts no composer of any kind without Send, a contributed one included (desktop)", async () => {
		for (const role of ["guest", "owner"] as const) {
			const w = await codingWorld(DESKTOP, "light", role, [ANSWER, COMPOSER]);
			try {
				const { browser } = w.page;
				await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
				await w.page.server.host.root(
					async (ctx) =>
						(await ctx.get(TranscriptAnswer, { session: w.deployFix })).answer(
							{ text: "A finished answer." },
							ctx,
						),
					context,
				);
				await browser.wait(`document.querySelector("[data-coding-session] [data-transcript-answer]") !== null`);
				if (role === "owner") await browser.wait(`document.querySelector("[data-test-composer]") !== null`);
				else assert.equal(await browser.evaluate(`document.querySelector("[data-test-composer]") === null`), true);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		}
	});
});
