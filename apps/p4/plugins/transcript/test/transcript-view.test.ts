// The transcript on a page (ERNDL-1267 tests 6 to 13b): a real server with the sessions, harness and transcript
// plugins, a session in Team whose worker the page reaches through the route, the probe
// (`test/plugins/transcript-probe`) writing its main conversation as Durable would; the probe's page shows the
// transcript above the composer. Each case at the phone's viewport (light) and the desktop's (dark), each world ending
// with no error on the page or the server.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
} from "@earendil-works/p4/v1";
import type { InputAuthor } from "@earendil-works/p4/v1/harness";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { attributeValues, gateFrames, recordAttribute, releaseFrames } from "../../../test/page-tools.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import {
	backToTheEnd,
	beforeLoad,
	COUNT_MEASURES,
	COUNT_RENDERS,
	frames,
	leaveTheEnd,
	loadAll,
	NO_OVERFLOW_ANCHOR,
	rest,
	type Scrolled,
	scrolled,
	TO_END,
	TO_END_SHOWN,
	VISIBILITY,
	wheel,
} from "../../../test/transcript-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The looks every case runs at. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A long answer: a few kilobytes of Markdown in paragraphs. */
const LONG = Array.from(
	{ length: 24 },
	(_, i) =>
		`Paragraph ${i}: the build failed because the theme moved, and two scripts still imported it from its old place.`,
).join("\n\n");

/** A page world with sessions in Team, each written by the probe. */
type SessionWorld = PageWorld & {
	/** Makes a session in Team; its id. */
	session(name: string): Promise<SessionId>;
	/** Runs `fn` with the probe of `session`'s worker. */
	writer<T>(session: SessionId, fn: (probe: Reference<typeof TranscriptProbe>) => Promise<T>): Promise<T>;
	/** Opens the probe's page on `session` (`other`: the session the switch shows). */
	show(session: SessionId, other?: SessionId): Promise<void>;
	/** The page's reader as an input's author: their messages are the reader's own. */
	readonly reader: InputAuthor;
};

async function sessionWorld(look: (typeof LOOKS)[number]): Promise<SessionWorld> {
	const world = await pageWorld({ plugins: [PROBE], viewport: look.viewport, colorScheme: look.scheme });
	for (const source of [COUNT_RENDERS, COUNT_MEASURES, VISIBILITY]) await beforeLoad(world.page.browser, source);
	await world.recordFrames();
	await recordAttribute(world.page, "data-transcript-edge");
	return {
		...world,
		session: async (name) =>
			sessionOf(
				await world.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: SessionWorkspace.name, workspace: world.team, name, input: {}, by: BY },
						ctx,
					),
				),
			),
		reader: { kind: "person", person: world.page.as.person, name: world.page.as.name },
		writer: (session, fn) =>
			world.page.server.host.root(async (ctx) => fn(await ctx.get(TranscriptProbe, { session })), context),
		show: async (session, other) => {
			await world.page.open(`/probe?session=${session}&other=${other ?? ""}`);
			await world.shows("[data-transcript-scroller] [data-row-key]");
		},
	};
}

/** Evaluates `expression` in the page. */
const read = <T>(w: SessionWorld, expression: string) => w.page.browser.evaluate<T>(expression);

/** The scroller's state once it rests (a wheel turn scrolls smoothly over several frames). */
async function rested(w: SessionWorld): Promise<Scrolled> {
	await rest(w.page.browser);
	return scrolled(w.page.browser);
}

/**
 * Records, for each frame once the composer shows, how far the end of the transcript is below the viewport as the frame
 * is painted, in `window.paintedGaps`, and the scroller's height and position then, in `window.paintedHeights` and
 * `window.paintedTops`. Read in a ResizeObserver callback (they run after layout, right before paint) of a 1 px probe
 * whose width changes each frame; the observer is made after the list's, so it runs after the list's own callback in
 * the same delivery (the list pins the end there), and sees what is painted (a task posted from the frame would read
 * React's later commit instead).
 */
const PAINTED_GAPS = `(() => {
	window.paintedGaps = [];
	window.paintedHeights = [];
	window.paintedTops = [];
	let probe;
	const frame = () => {
		requestAnimationFrame(frame);
		const s = document.querySelector("[data-transcript-scroller]");
		if (s === null || document.querySelector("[data-composer]") === null || s.querySelector("[data-row-key]") === null) return;
		if (probe === undefined) {
			probe = document.createElement("div");
			probe.style.cssText = "position: fixed; left: 0; top: 0; height: 1px; width: 1px; pointer-events: none;";
			document.body.append(probe);
			new ResizeObserver(() => {
				const now = document.querySelector("[data-transcript-scroller]");
				if (now === null) return;
				window.paintedGaps.push(Math.round(now.scrollHeight - now.clientHeight - now.scrollTop));
				window.paintedHeights.push(now.scrollHeight);
				window.paintedTops.push(now.scrollTop);
			}).observe(probe);
		}
		probe.style.width = probe.style.width === "1px" ? "2px" : "1px";
	};
	requestAnimationFrame(frame);
})()`;

/**
 * Waits until the opened list settled: the answer shown, no earlier page loading, the position at rest and the rows
 * drawn the same over three frames (looked at 100 times at most).
 */
async function settled(w: SessionWorld): Promise<void> {
	await w.shows("[data-transcript-answer]");
	for (let tries = 0; tries < 100; tries++) {
		await w.page.browser.wait(
			`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
		);
		await rest(w.page.browser);
		const drawn = (await scrolled(w.page.browser)).rows.map((row) => `${row.key}:${row.height}`).join();
		await frames(w.page.browser, 3);
		if ((await scrolled(w.page.browser)).rows.map((row) => `${row.key}:${row.height}`).join() === drawn) return;
	}
	assert.fail("the list never settled");
}

/** The painted frames recorded since the last reset that were more than 4 px short of the end (their gaps). */
const shortFrames = (w: SessionWorld) => read<number[]>(w, "window.paintedGaps.filter((gap) => gap > 4)");

/** The rows drawn that lie wholly outside 1.5 viewports each way of the viewport. */
function outsideBand(state: Scrolled): readonly string[] {
	return state.rows
		.filter((row) => row.top + row.height < -1.5 * state.client - 1 || row.top > 2.5 * state.client + 1)
		.map((row) => row.key);
}

/**
 * A page script answering once an observer made now was told about the finished answer row with `text`: its first
 * report, or (`onScreen`) the one where the row intersects the scroller. Intersection observers are told in the order
 * they were made, so the transcript's own was told first. Without that row in the DOM it answers at once (nothing
 * observes it).
 */
const observed = (text: string, onScreen: boolean) => `new Promise((resolve) => {
	const row = [...document.querySelectorAll('[data-transcript-answer="final"]')]
		.find((answer) => answer.textContent.includes(${JSON.stringify(text)}));
	if (row === undefined) return resolve(true);
	const seen = new IntersectionObserver((entries) => {
		if (${onScreen ? "entries.some((entry) => entry.isIntersecting)" : "true"}) { seen.disconnect(); resolve(true); }
	}, { root: document.querySelector("[data-transcript-scroller]") });
	seen.observe(row);
})`;

describe("the transcript on a page", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: SessionWorld;
			let deploy: SessionId;
			before(async () => {
				w = await sessionWorld(look);
				deploy = await w.session("Deploy fix");
				await w.writer(deploy, (probe) => probe.seed({ from: w.reader, count: 120 }, context));
			});
			after(async () => {
				if (w === undefined) return;
				try {
					assert.deepEqual(w.page.browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

			it("shows the newest rows at the end, a person's message and answers", async () => {
				await w.show(deploy);
				await w.shows("[data-transcript-answer]");
				await w.shows("[data-transcript-user]");
				await w.page.browser.wait(
					`(() => { const s = document.querySelector("[data-transcript-scroller]");
						return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
				);
				await w.page.browser.screenshot(`${SHOTS}/transcript-${look.name}-${look.scheme}.png`);
			});

			// Opus, round 1 (must 1): drawn without a composer, the transcript let go of the view after every render and
			// lost the live change committed with a new entry. This case guards the scenario, not that cause: the skeleton
			// gate (`Held` in `transcript-view.tsx`) keeps a subscription of its own while the conversation shows, so the
			// view stays followed even with a `.bind` back at every render. The cause's guards are live-store's "closing"
			// case (a pending slice settled as the last subscriber leaves) and the skeleton gate's subscription (see
			// `mutations.ts`).
			it("without a composer, a running call committed with its entry shows running", async () => {
				await w.page.open(`/probe?session=${deploy}&composer=0`);
				await w.shows("[data-transcript-scroller] [data-row-key]");
				await w.writer(deploy, (probe) => probe.say({ from: w.reader, text: "before the call" }, context));
				const id = await w.writer(deploy, (probe) =>
					probe.slot({ tool: "lookup", what: "sleep 1", status: "running", output: "x" }, context),
				);
				// The run's line goes on while the call runs (its newest item the call's), quiet once it settled.
				const line = `[...document.querySelectorAll("[data-transcript-activity]")].at(-1)`;
				await w.page.browser.wait(
					`${line}?.dataset.active !== undefined && ${line}.querySelector("[data-current]").textContent.includes("sleep 1")`,
				);
				assert.ok(id.startsWith("call-"));
				await w.writer(deploy, (probe) => probe.settle({ toolCall: id, result: "done" }, context));
				await w.page.browser.wait(`${line}.dataset.active === undefined`);
			});

			// Opus, round 1 (should 3): "Start of conversation" showed before the view arrived, and for good for a key of
			// no conversation.
			it("shows a skeleton until the view arrives, never the start for a long conversation; a missing one says so", async () => {
				await w.show(deploy);
				assert.equal((await attributeValues(w.page, "data-transcript-edge")).includes("start"), false);
				await w.page.open(`/probe?session=${deploy}&conversation=99&composer=0`);
				await w.shows("[data-transcript-missing]");
			});

			// Ramiz's 0aadb2233 and c6fedb0e8 (p3), ERNDL-1485: who sent a message is the input entry's author.
			it("draws the reader's own message at the end side named You, anyone else's at the start under its sender line", async () => {
				const senders = await w.session("Senders");
				const leo = await w.person("Leo", w.team);
				await w.writer(senders, async (probe) => {
					await probe.say({ from: w.reader, text: "mine" }, context);
					// Stored as "Leo (then)": the page shows Leo's name now, looked up by id.
					await probe.say(
						{ from: { kind: "person", person: leo, name: "Leo (then)" }, text: "from Leo" },
						context,
					);
					// Nobody of that id is here: the name the entry stored.
					await probe.say(
						{ from: { kind: "person", person: ids.person("gone"), name: "Mara" }, text: "from Mara" },
						context,
					);
					const report = { kind: "subagent", conversation: ids.conversation("3"), name: "reviewer" } as const;
					await probe.say({ from: { ...report, outcome: "answered" }, text: "looks fine" }, context);
					await probe.say({ from: { ...report, outcome: "failed" }, text: "no model" }, context);
					await probe.say(
						{
							from: { kind: "agent", session: ids.session("s2"), name: "Deploy fix" },
							text: "from a coordinator",
						},
						context,
					);
					// Durable's own input (a hook's continuation): no author.
					await probe.say({ text: "continue" }, context);
				});
				await w.show(senders);
				// The subagent's two reports are messages too, its output drawn as Markdown (ERNDL-1631).
				await w.page.browser.wait(`document.querySelectorAll("[data-transcript-user]").length === 7`);
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-transcript-sender]")].some((e) => e.textContent === "Leo")`,
				);
				const rows = await read<
					{ align: string | null; label: string | null; sender: string | null; status: boolean; said: string }[]
				>(
					w,
					`[...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
						align: row.getAttribute("data-align"),
						label: row.getAttribute("aria-label"),
						sender: row.querySelector("[data-transcript-sender]")?.textContent ?? null,
						status: row.querySelector("time")?.previousElementSibling !== null,
						said: [...row.querySelectorAll("p")].map((p) => p.textContent).join(" "),
					}))`,
				);
				assert.deepEqual(
					rows.map(({ align, label, sender, said }) => ({ align, label, sender, said })),
					[
						{ align: "end", label: "You", sender: null, said: "mine" },
						{ align: "start", label: null, sender: "Leo", said: "from Leo" },
						{ align: "start", label: null, sender: "Mara", said: "from Mara" },
						{ align: "start", label: null, sender: "reviewer", said: "looks fine" },
						{ align: "start", label: null, sender: "reviewer · failed", said: "no model" },
						{ align: "start", label: null, sender: "Deploy fix", said: "from a coordinator" },
						{ align: "start", label: null, sender: "Agent", said: "continue" },
					],
					"each message by its sender, the sender block never shown",
				);
				assert.equal(rows[0]!.status, true, "the reader's own has the status room before its time");
				assert.ok(
					rows.slice(1).every(({ status }) => !status),
					"nobody else's has it",
				);
				const robots = await read<number>(
					w,
					`document.querySelectorAll(
						'[data-transcript-sender="subagent"] svg, [data-transcript-sender="agent"] svg',
					).length`,
				);
				assert.equal(robots, 4, "a robot before each agent's name");
				assert.equal(
					await read<number>(
						w,
						`document.querySelectorAll("[data-transcript-agent-output] [data-transcript-markdown]").length`,
					),
					2,
					"a report's words as Markdown",
				);
				await w.page.browser.screenshot(`${SHOTS}/transcript-senders-${look.name}-${look.scheme}.png`);
			});

			// Opus S2 and Astra's should, round 1: another plugin's message, which the transcript can't read, is someone's
			// it doesn't know, committed and queued alike (never the reader's, never the agent's).
			it("draws another plugin's message without a renderer as Someone's, committed and queued", async () => {
				const foreign = await w.session("Foreign");
				await w.writer(foreign, async (probe) => {
					await probe.foreign({ text: "lunch?", queued: false }, context);
					await probe.busy({ on: true }, context);
					await probe.foreign({ text: "lunch, queued?", queued: true }, context);
				});
				await w.show(foreign);
				await w.page.browser.wait(`document.querySelectorAll("[data-transcript-user]").length === 2`);
				const rows = await read<{ align: string | null; label: string | null; sender: string | null }[]>(
					w,
					`[...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
						align: row.getAttribute("data-align"),
						label: row.getAttribute("aria-label"),
						sender: row.querySelector("[data-transcript-sender]")?.textContent ?? null,
					}))`,
				);
				assert.deepEqual(
					rows,
					[
						{ align: "start", label: null, sender: "Someone" },
						{ align: "start", label: null, sender: "Someone" },
					],
					"each by a person the transcript does not know",
				);
			});

			// Ramiz's c6fedb0e8 (p3), ERNDL-1485: a run of queued messages is one sender's, queued the same way.
			it("puts one Queued note on each run of one sender queued the same way", async () => {
				const queue = await w.session("Queue");
				const leo = { kind: "person", person: ids.person("leo"), name: "Leo" } as const;
				await w.writer(queue, async (probe) => {
					await probe.busy({ on: true }, context);
					await probe.queue({ from: leo, text: "Leo one" }, context);
					await probe.queue({ from: leo, text: "Leo two" }, context);
					await probe.queue({ from: w.reader, text: "mine" }, context);
				});
				await w.show(queue);
				await w.page.browser.wait(`document.querySelectorAll("[data-transcript-user]").length === 3`);
				const rows = await read<{ said: string; note: string | null; align: string | null }[]>(
					w,
					`[...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
						said: [...row.querySelectorAll("p")].map((p) => p.textContent).join(" "),
						note: [...row.children]
							.find((e) => /Queued/.test(e.textContent) && !e.querySelector("p"))?.textContent ?? null,
						align: row.getAttribute("data-align"),
					}))`,
				);
				assert.deepEqual(
					rows,
					[
						{ said: "Leo one", note: null, align: "start" },
						{ said: "Leo two", note: "Queued (follow-up)", align: "start" },
						{ said: "mine", note: "Queued (follow-up)", align: "end" },
					],
					"a note at the end of each sender's run",
				);
			});

			// Ramiz's 4d05188c9 (p3): the agent's answer is Markdown in an article of its own, never a Message; its foot is
			// the transcript's own.
			it("draws a finished answer as an article of its own, its foot Copy and Quote, then its time", async () => {
				await w.show(deploy);
				await w.shows('[data-transcript-answer="final"]');
				const answer = await read<{ tag: string; message: boolean; foot: string[]; time: string }>(
					w,
					`(() => { const answer = [...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1);
						const time = answer.querySelector("time");
						return {
							tag: answer.tagName,
							message: answer.hasAttribute("data-align") || answer.hasAttribute("aria-roledescription"),
							foot: [...time.parentElement.querySelectorAll("button, time")].map((e) => e.getAttribute("aria-label") ?? "time"),
							time: time.textContent,
						}; })()`,
				);
				assert.equal(answer.tag, "ARTICLE");
				assert.equal(answer.message, false, "an answer is no Message");
				assert.deepEqual(answer.foot, ["Copy answer", "Quote", "time"], "the actions first, the time at the end");
				assert.match(answer.time, /^\d{2}:\d{2}$/);
			});

			// Blink reports an inherited `user-select` as the element's computed value, and reads `-webkit-user-select` as
			// an alias of `user-select`: the prefix Safari needs is not seen here.
			it("selects what was said and answered, code and the draft; never the page, a message's or an answer's chrome", async () => {
				await w.show(deploy);
				await w.shows('[data-transcript-answer="final"] [data-transcript-markdown] [data-code-snippet] button');
				await w.shows("[data-transcript-user] time");
				await w.shows("[data-composer] [data-message]");
				const selects = await read<Record<string, string | null>>(
					w,
					`(() => {
						const answer = [...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1);
						const user = document.querySelector("[data-transcript-user]");
						const of = (element) => (element === null ? null : getComputedStyle(element).userSelect);
						const code = document.body.appendChild(document.createElement("code"));
						const button = document.body.appendChild(document.createElement("button"));
						const label = button.appendChild(document.createElement("code"));
						const drawn = {
							page: of(document.body),
							answer: of(answer.querySelector("[data-transcript-markdown] p")),
							answerCode: of(answer.querySelector("[data-transcript-markdown] [data-code-snippet] code")),
							answerCodeCopy: of(answer.querySelector("[data-transcript-markdown] [data-code-snippet] button")),
							answerTime: of(answer.querySelector("time")),
							answerCopy: of(answer.querySelector('[aria-label="Copy answer"]')),
							said: of(user.querySelector("p")),
							saidTime: of(user.querySelector("time")),
							draft: of(document.querySelector("[data-composer] [data-message]")),
							code: of(code),
							buttonCode: of(label),
						};
						code.remove();
						button.remove();
						return drawn;
					})()`,
				);
				assert.deepEqual(selects, {
					page: "none",
					answer: "text",
					answerCode: "text",
					answerCodeCopy: "none",
					answerTime: "none",
					answerCopy: "none",
					said: "text",
					saidTime: "none",
					draft: "text",
					code: "text",
					buttonCode: "none",
				});
			});

			// Astra, the 4d05188c9 look: Copy on an answer took the focus from the draft; Ramiz's keeps the caret there.
			it("Copy on an answer leaves the focus in the draft", async () => {
				const copying = await w.session("Copying");
				// The text names the look: the clipboard is Chromium's, shared by every page of the test process, so the
				// other look's copy left there must not pass for this one's.
				const text = `Copy **this** verbatim (${look.name}, ${look.scheme})`;
				await w.writer(copying, (probe) => probe.stream({ text, deltas: 1 }, context));
				await w.show(copying);
				const b = w.page.browser;
				const copy = '[data-transcript-answer="final"] [aria-label="Copy answer"]';
				await w.shows(copy);
				await w.shows("[data-composer] [data-message]");
				// Browser-wide: it names the page's context, else the grant goes to Chromium's default one.
				await b.call("Browser.grantPermissions", {
					browserContextId: b.context,
					origin: new URL(await b.evaluate<string>("location.href")).origin,
					permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
				});
				await b.type("[data-message]", "my draft");
				if (look.viewport.phone) {
					const [x, y] = await b.evaluate<[number, number]>(
						`(() => { const r = document.querySelector(${JSON.stringify(copy)}).getBoundingClientRect();
							return [r.x + r.width / 2, r.y + r.height / 2]; })()`,
					);
					await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
					await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				} else await b.click(copy);
				await w.shows('[data-transcript-answer="final"] [data-copy-state="copied"]');
				assert.equal(await b.evaluate<string>("navigator.clipboard.readText()"), text);
				assert.equal(
					await b.evaluate<boolean>(`document.querySelector("[data-message]").contains(document.activeElement)`),
					true,
					"Copy kept the focus in the draft",
				);
				assert.equal(await b.evaluate<string>(`document.querySelector("[data-message]").innerText`), "my draft");
			});

			// The phone's answer foot: Copy and Quote drawn over each other (the touch rules assumed larger buttons).
			it(
				"on a touch screen the answer's Copy and Quote stand side by side, each a finger's target, on top",
				{ skip: look.viewport.phone ? false : "a touch screen's rule" },
				async () => {
					await w.show(deploy);
					await w.shows('[data-transcript-answer="final"] [data-transcript-quote]');
					const foot = await read<{ label: string | null; box: number[]; hit: string | null | undefined }[]>(
						w,
						// The foot's buttons, not a code block's Copy in the answer above it.
						`[...[...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1).querySelectorAll("button")]
							.filter((button) => button.closest("[data-code-snippet]") === null)
							.map((button) => {
								button.scrollIntoView({ block: "center" });
								const r = button.getBoundingClientRect();
								const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest("button");
								return { label: button.getAttribute("aria-label"), box: [r.x, r.y, r.width, r.height],
									hit: hit?.getAttribute("aria-label") };
							})`,
					);
					const [copy, quote] = foot;
					assert.deepEqual(
						foot.map((each) => each.label),
						["Copy answer", "Quote"],
					);
					assert.ok(
						copy!.box[0]! + copy!.box[2]! <= quote!.box[0]!,
						`Copy and Quote overlap: ${JSON.stringify(foot)}`,
					);
					for (const each of foot) {
						assert.ok(each.box[2]! >= 44 && each.box[3]! >= 44, `a finger's target: ${JSON.stringify(each)}`);
						assert.equal(each.hit, each.label, `a tap at its middle lands on it: ${JSON.stringify(each)}`);
					}
				},
			);

			// Ramiz's 4d05188c9 (p3): while a conversation loads, a question's bubble and an answer's lines, three times,
			// as a progress bar.
			it("while a conversation loads, a progress bar of question bubbles and answer lines", async () => {
				const loading = await w.session("Loading");
				await w.show(deploy, loading);
				// The other conversation's hold is held back: it stays loading until released.
				await gateFrames(w.page, loading);
				await w.page.browser.click("[data-probe-switch]");
				await w.shows("[data-transcript-loading]");
				const skeleton = await read<{
					role: string | null;
					label: string | null;
					bubbles: number;
					answers: number;
				}>(
					w,
					`(() => { const l = document.querySelector("[data-transcript-loading]"); return {
						role: l.getAttribute("role"),
						label: l.getAttribute("aria-label"),
						bubbles: l.querySelectorAll("[data-align='end']").length,
						answers: [...l.children].filter((e) => !e.hasAttribute("data-align")).length,
					}; })()`,
				);
				await releaseFrames(w.page);
				assert.deepEqual(
					skeleton,
					{ role: "progressbar", label: "Loading the conversation", bubbles: 3, answers: 3 },
					"the skeleton: a progress bar of three questions and answers",
				);
				await w.shows("[data-transcript-scroller]");
			});

			// Ramiz's 0aadb2233 (p3): a person's message on Elanor's Message, its pictures on ImageGrid.
			it("draws a person's message as Ramiz's: pictures above the text, Show more, its time; a lone picture at its shape", async () => {
				const pictures = await w.session("Pictures");
				const long = Array.from({ length: 40 }, (_, i) => `line ${i} of a long message`).join("\n");
				await w.writer(pictures, async (probe) => {
					await probe.say({ from: w.reader, text: "one picture", images: 1 }, context);
					await probe.say({ from: w.reader, text: "five pictures", images: 5 }, context);
					await probe.say({ from: w.reader, text: long }, context);
				});
				await w.show(pictures);
				await w.page.browser.wait(`document.querySelectorAll("[data-transcript-user]").length === 3`);
				const shown = await read<
					{
						text: string;
						order: string[];
						images: { alt: string; loading: string; width: string | null }[];
						more: string;
						time: string;
						showMore: boolean;
					}[]
				>(
					w,
					`[...document.querySelectorAll("[data-transcript-user]")].map((row) => ({
						text: row.textContent,
						order: [...row.querySelectorAll("[data-transcript-images], p")].map((e) => e.tagName),
						images: [...row.querySelectorAll("img")].map((img) => ({ alt: img.alt, loading: img.loading, width: img.getAttribute("width") })),
						more: row.querySelector("[data-transcript-images]")?.textContent ?? "",
						time: row.querySelector("time")?.textContent ?? "",
						showMore: [...row.querySelectorAll("button")].some((b) => b.textContent.includes("Show more")),
					}))`,
				);
				const [one, five, longOne] = shown;
				assert.deepEqual(one!.images, [{ alt: "Image 1 of 1", loading: "lazy", width: "1280" }]);
				assert.deepEqual(one!.order, ["DIV", "P"], "the pictures above the text");
				assert.equal(five!.images.length, 4, "at most four cells");
				assert.deepEqual(
					five!.images.map((image) => [image.alt, image.width]),
					[1, 2, 3, 4].map((n) => [`Image ${n} of 5`, null]),
					"several pictures are squares the grid sizes",
				);
				assert.match(five!.more, /\+1/);
				assert.match(one!.time, /^\d{2}:\d{2}$/, "sent today: its time of day");
				assert.equal(longOne!.showMore, true, "a long message folds under Show more");
			});

			it("a message's picture opens the viewer on it, stepping through all its pictures; Back closes it", async () => {
				const viewer = await w.session("Viewer");
				await w.writer(viewer, (probe) => probe.say({ from: w.reader, text: "five pictures", images: 5 }, context));
				await w.show(viewer);
				const cell = `[data-transcript-user] [data-transcript-images] button`;
				await w.page.browser.wait(`document.querySelectorAll(${JSON.stringify(cell)}).length === 4`);
				const index = (await w.page.browser.history()).index;
				await w.page.browser.click(cell);
				const shown = `document.querySelector("[data-transcript-viewer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
				await w.page.browser.wait(shown);
				const count = `document.querySelector("[data-transcript-viewer]").textContent`;
				await w.page.browser.wait(`${count}.includes("1 of 5")`);
				// The fifth, counted on the grid's last cell, is a step away like the rest.
				for (const at of [2, 3, 4, 5]) {
					for (const type of ["rawKeyDown", "keyUp"] as const)
						await w.page.browser.call("Input.dispatchKeyEvent", {
							type,
							key: "ArrowRight",
							code: "ArrowRight",
							windowsVirtualKeyCode: 39,
						});
					await w.page.browser.wait(`${count}.includes("${at} of 5")`);
				}
				await w.page.browser.back();
				await w.page.browser.wait(`!(${shown})`);
				assert.equal((await w.page.browser.history()).index, index, "Back closed the viewer");
			});

			// Ramiz's c6fedb0e8 (p3): a message's quotes as `Message.Quote` references, its own words as they were
			// written.
			it("shows a message's quote as a short reference in plain text, its own words below it", async () => {
				const quoting = await w.session("Quoting");
				await w.writer(quoting, (probe) =>
					probe.say(
						{ from: w.reader, text: "> The **build** failed on `main`.\n> See the log.\n\nWhy did it fail?" },
						context,
					),
				);
				await w.show(quoting);
				await w.page.browser.wait(`document.querySelector("[data-transcript-user]") !== null`);
				const row = await read<{ quotes: string[]; said: string[] }>(
					w,
					`(() => { const row = document.querySelector("[data-transcript-user]"); return {
						quotes: [...row.querySelectorAll("[data-transcript-quoted]")].map((e) => e.textContent),
						said: [...row.querySelectorAll("p")].map((e) => e.textContent),
					}; })()`,
				);
				assert.deepEqual(row.quotes, ["The build failed on main. See the log."], "the quote in plain text");
				assert.deepEqual(row.said, ["Why did it fail?"], "the message's own words");
			});

			// Astra, the c6fedb0e8 look: the code in a reply right after a quote showed as a second quote.
			it("the code in a reply right after a quote is the author's own, not a second quote", async () => {
				const fenced = await w.session("Reply with fenced code");
				const code = "```shell\n> logfile\n```";
				await w.writer(fenced, (probe) =>
					probe.say({ from: w.reader, text: `> earlier suggestion\n${code}` }, context),
				);
				await w.show(fenced);
				await w.page.browser.wait(`document.querySelector("[data-transcript-user]") !== null`);
				const row = await read<{ quotes: string[]; own: string[] }>(
					w,
					`({
						quotes: [...document.querySelectorAll("[data-transcript-quoted]")].map((e) => e.textContent),
						own: [...document.querySelectorAll("[data-transcript-user] p")].map((e) => e.textContent),
					})`,
				);
				assert.deepEqual(row, { quotes: ["earlier suggestion"], own: [code] }, "one quote, the code the author's");
			});

			// Ramiz's c6fedb0e8 (p3): the shared sender line, placed by any transcript (the rows place it with ERNDL-1485).
			it("the sender line names a person, a subagent after its robot, another agent", async () => {
				await w.page.open("/probe?senders=1");
				// Each bubble once its sender line drew (the token's component, then its words).
				await w.page.browser.wait(
					`(() => { const rows = [...document.querySelectorAll("[data-probe-sender]")];
						return rows.length === 6 && rows.every((row) => row.textContent.replace("said", "") !== ""); })()`,
				);
				const lines = await read<{ text: string; robot: string | null }[]>(
					w,
					`[...document.querySelectorAll("[data-probe-sender]")].map((row) => {
						const robot = row.querySelector("svg");
						return {
							text: row.textContent.replace("said", ""),
							robot: robot === null ? "none" : robot.getAttribute("aria-label"),
						};
					})`,
				);
				assert.deepEqual(lines, [
					{ text: "Leo", robot: "none" },
					{ text: "Someone", robot: "none" },
					{ text: "reviewer", robot: "Agent" },
					{ text: "scout · failed", robot: "Agent" },
					{ text: "Deploy fix", robot: "Agent" },
					{ text: "Agent", robot: null },
				]);
			});

			// Opus, round 2 recheck (R1): a failed answer's row was an alert, announced every time it scrolled into the
			// drawn band.
			it("shows a failed answer as a notice with its reason, never an alert", async () => {
				const failing = await w.session("Failing");
				await w.writer(failing, (probe) => probe.failed({ error: "the provider said no" }, context));
				await w.show(failing);
				await w.page.browser.wait(`document.body.textContent.includes("the provider said no")`);
				assert.equal(await w.gone('[data-transcript] [data-notice="negative"]'), false);
				assert.equal(await w.gone("[data-transcript] [role=alert]"), true, "no alert inside the transcript");
			});

			// Astra, round 1 (must 10): the bench's empty session shows its start and no answer.
			it("an empty conversation shows its start and no answer", async () => {
				const empty = await w.session("Empty");
				await w.page.open(`/probe?session=${empty}`);
				await w.shows("[data-transcript-edge='start']");
				assert.equal(await w.gone("[data-transcript-answer]"), true);
			});

			// Astra, round 1 (must 5) and Opus S1: a partial answer marked its answer read before it was written.
			it("a partial answer reports nothing shown; its committed answer does once on screen", async () => {
				const partial = await w.session("Partial");
				await w.page.open(`/probe?session=${partial}`);
				await w.shows("[data-transcript-edge='start']");
				await w.writer(partial, (probe) =>
					probe.stream({ text: "partial only", deltas: 1, commit: false, startedAt: ids.epochMs(777) }, context),
				);
				await w.page.browser.wait(`document.body.textContent.includes("partial only")`);
				await frames(w.page.browser, 4);
				assert.deepEqual(await read(w, "window.transcriptShown"), []);
				await w.writer(partial, (probe) =>
					probe.stream({ text: "partial only, now whole", deltas: 1, startedAt: ids.epochMs(777) }, context),
				);
				await w.page.browser.wait("window.transcriptShown.includes(777)");
			});

			it("resolves a reference in another block on commit and on reopening history", async () => {
				const session = await w.session("Reference");
				const url = "https://example.com/guide";
				const answer = { text: `See [guide][g].\n\n[g]: ${url}`, deltas: 1, startedAt: ids.epochMs(777) };
				await w.writer(session, (probe) => probe.stream({ ...answer, commit: false }, context));
				await w.show(session);
				await w.shows('[data-transcript-answer="note"]');
				await w.writer(session, (probe) => probe.stream(answer, context));
				const final = '[data-transcript-answer="final"]';
				const href = `document.querySelector('${final} a')?.getAttribute("href")`;
				await w.shows(final);
				assert.equal(await read(w, href), url, "resolved on commit");
				await w.show(session);
				await w.shows(final);
				assert.equal(await read(w, href), url, "resolved on reopening history");
			});

			// Astra, round 1 (must 3, and its recheck): a pane made shorter at the end left the end below the viewport.
			// The rows settle first (measured, at the end), so only the scroller's own resize can bring the end back.
			it("a height-only resize at the end keeps the newest row at the end", async () => {
				await w.show(deploy);
				await w.shows("[data-transcript-answer]");
				await frames(w.page.browser, 4);
				const settled = await scrolled(w.page.browser);
				assert.equal(
					settled.atEnd,
					true,
					`settled at the end: ${settled.height - settled.top - settled.client} px below the viewport`,
				);
				await read(w, `document.querySelector("[data-probe-page]").style.height = "240px"`);
				await w.page.browser.wait(`document.querySelector("[data-transcript-scroller]").clientHeight < 240`);
				await frames(w.page.browser, 5);
				const shrunk = await scrolled(w.page.browser);
				assert.equal(
					shrunk.atEnd,
					true,
					`shrunk: the end ${shrunk.height - shrunk.top - shrunk.client} px below the viewport`,
				);
				await read(w, `document.querySelector("[data-probe-page]").style.height = ""`);
			});

			// Mario (Android Chrome, 390 px, the keyboard up): a horizontal scroll bar under the transcript. A run's line
			// (Elanor's Ticker) hung its fill past the column's padding, 4 px past the list's edge.
			it("never scrolls sideways: at 390 and 412 px with a phone's density and its keyboard up, and a pane just wider than the column", async () => {
				await w.show(deploy);
				await w.shows('[data-row-key^="act:"]');
				const b = w.page.browser;
				const sideways = () =>
					read<{ scroll: number; client: number }>(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); return { scroll: s.scrollWidth, client: s.clientWidth }; })()`,
					);
				try {
					if (look.viewport.phone) {
						for (const [width, height] of [
							[390, 844],
							[412, 915],
							[390, 420],
							[412, 460],
						] as const) {
							await b.call("Emulation.setDeviceMetricsOverride", {
								width,
								height,
								deviceScaleFactor: 2.625,
								mobile: true,
							});
							await frames(b, 6);
							const { scroll, client } = await sideways();
							assert.ok(scroll <= client, `${width}x${height}: ${scroll} px wide in ${client} px`);
						}
					} else {
						// The column at its widest, 4 px less room around it than a run's line hung past it.
						const column = await read<number>(
							w,
							`Number.parseFloat(getComputedStyle(document.querySelector("[data-transcript-scroller]").firstElementChild).maxWidth)`,
						);
						await read(w, `document.querySelector("[data-probe-page]").style.width = "${column + 4}px"`);
						await frames(b, 6);
						const { scroll, client } = await sideways();
						assert.ok(scroll <= client, `a ${column + 4} px pane: ${scroll} px wide in ${client} px`);
					}
				} finally {
					await read(w, `document.querySelector("[data-probe-page]").style.width = ""`);
					await b.size(look.viewport);
				}
			});

			// Astra, round 1 (must 1): the edge rule kept a range that no longer covered the viewport.
			it("jumping back to a band drawn before draws it", async () => {
				await w.show(deploy);
				await loadAll(w.page.browser);
				const target = Math.floor((await scrolled(w.page.browser)).height * 0.6);
				for (const where of [target, 0, target, 0, target]) {
					await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = ${where}`);
					await frames(w.page.browser, 5);
					const at = await scrolled(w.page.browser);
					assert.ok(
						at.rows.some((row) => row.top < at.client && row.top + row.height > 0),
						`a row drawn in the viewport at ${at.top}`,
					);
				}
			});

			// Mario, on the p3 port: the list jumped and redrew when an entry came. Each painted frame is sampled (after
			// its paint: a task posted from its animation frame) once the composer shows: at the end on opening, as an
			// entry arrives, while an answer streams; and the new entry renders its own row and those newly drawn, no
			// other.
			it("stays at the end on every painted frame (opening, a new entry, streaming); a new entry renders only its row", async () => {
				const id = await beforeLoad(w.page.browser, PAINTED_GAPS);
				await w.show(deploy);
				await settled(w);
				assert.deepEqual(await shortFrames(w), [], "opening: frames short of the end (px)");
				const before = new Set((await scrolled(w.page.browser)).rows.map((row) => row.key));
				await read(w, "(window.rowRenders = {}, window.rowUpdates = {}, window.paintedGaps = [])");
				await w.writer(deploy, (probe) => probe.say({ from: w.reader, text: "one new entry" }, context));
				await w.page.browser.wait(`document.body.textContent.includes("one new entry")`);
				await frames(w.page.browser, 10);
				assert.deepEqual(await shortFrames(w), [], "a new entry: frames short of the end (px)");
				const rendered = Object.keys(await read<Record<string, number>>(w, "window.rowRenders"));
				assert.ok(rendered.length > 0, "the new row rendered");
				const updated = Object.keys(await read<Record<string, number>>(w, "window.rowUpdates"));
				assert.deepEqual(
					updated.filter((key) => before.has(key)),
					[],
					`rows drawn before rendered again: ${JSON.stringify(updated)}`,
				);
				// Opus, round 2 (must 1): the composer growing (lines typed, a notice, the phone's keyboard) left the list
				// a frame short of the end: the viewport's shrink is pinned before the frame paints.
				await read(w, "window.paintedGaps = []");
				await w.page.browser.click("[data-message]");
				await w.page.browser.call("Input.insertText", { text: "a\nb\nc\nd\ne" });
				await frames(w.page.browser, 10);
				assert.deepEqual(await shortFrames(w), [], "the composer grows: frames short of the end (px)");
				// The draft is kept on the device: the next opening starts without it.
				await read(
					w,
					`for (const key of Object.keys(localStorage)) if (key.startsWith("pi.transcript.composer:")) localStorage.removeItem(key)`,
				);
				await read(w, "(window.paintedGaps = [], window.paintedHeights = [])");
				// Its own text: the cases after it wait for LONG's last paragraph. The deltas come a few frames apart, so
				// the answer grows in frames of its own (unpaced, they land in one or two).
				const painted = LONG.replaceAll("Paragraph", "Painted paragraph");
				await w.writer(deploy, (probe) => probe.stream({ text: painted, deltas: 30, every: 50 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("Painted paragraph 23")`);
				await frames(w.page.browser, 10);
				const heights = await read<number[]>(w, "window.paintedHeights");
				const grew = heights.filter((height, i) => i > 0 && height > heights[i - 1]!).length;
				assert.ok(grew >= 8, `streaming: the answer grew in frames of its own (${grew})`);
				assert.deepEqual(await shortFrames(w), [], "streaming: frames short of the end (px)");
				await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
			});

			it("a streamed answer renders its own row once per frame at most, and no committed row", async () => {
				await w.show(deploy);
				// Settled first (measured, any earlier page in): what streaming renders is counted, not the opening's.
				await settled(w);
				const before = new Set((await scrolled(w.page.browser)).rows.map((row) => row.key));
				await read(
					w,
					"(window.rowRenders = {}, window.rowUpdates = {}, window.rowMounts = {}, window.frameCount = 0)",
				);
				await w.writer(deploy, (probe) => probe.stream({ text: LONG, deltas: 500 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("Paragraph 23")`);
				await frames(w.page.browser);
				const { renders, updates, mounts, drawn } = await read<{
					renders: Record<string, number>;
					updates: Record<string, number>;
					mounts: Record<string, number>;
					drawn: number;
				}>(
					w,
					"({ renders: window.rowRenders, updates: window.rowUpdates, mounts: window.rowMounts, drawn: window.frameCount })",
				);
				// The streamed answer is the last row, and none drawn before renders again. Rows may mount: the streaming
				// row is placed first at an answer's estimate and then measured at its first, short text, so the end
				// comes up and the band takes in rows above, among them one the estimate's band had dropped (the row at
				// the band's top edge, drawn again: a mount, as the rows' places decide). Mounting them is the list's
				// work; a row drawn before rendering where it stood would be a leak.
				const streamed = (await scrolled(w.page.browser)).rows.at(-1)!.key;
				assert.ok(streamed.startsWith("a:") && !before.has(streamed), `the streamed answer last: ${streamed}`);
				// A row mounted again meanwhile updates as its parts mount (a table measuring its width): not a render of a
				// row drawn all along.
				const others = Object.entries(updates).filter(
					([key]) => key !== streamed && before.has(key) && mounts[key] === undefined,
				);
				assert.deepEqual(others, [], `no committed row rendered: ${JSON.stringify(updates)}`);
				assert.ok(renders[streamed]! <= drawn + 2, `${renders[streamed]} renders in ${drawn} frames`);
			});

			// The rows' cost rule for a run's line (sessions.md "Latency and cost"): it renders when a step comes, never
			// for a token; a streamed thought renders only its Detail below the line.
			it("a run's line: a new step renders only the line, a streamed thought only its Detail", async () => {
				const run = await w.session("Run");
				await w.show(run);
				await w.writer(run, async (probe) => {
					await probe.say({ from: w.reader, text: "look around" }, context);
					await probe.call({ tool: "lookup", what: "pwd", result: "/home" }, context);
					await probe.busy({ on: true }, context);
				});
				const line = `document.querySelector("[data-transcript-activity]")`;
				await w.page.browser.wait(`${line}?.dataset.active !== undefined`);
				await frames(w.page.browser, 4);
				// The going run's comet starts the line, in the place of the step's icon.
				assert.deepEqual(
					await read<{ mark: boolean; icon: boolean }>(
						w,
						`({ mark: ${line}.querySelector("[data-transcript-working]") !== null, icon: ${line}.querySelector("[data-current] > svg").checkVisibility() })`,
					),
					{ mark: true, icon: false },
				);
				const key = await read<string>(w, `${line}.closest("[data-row-key]").dataset.rowKey`);
				const before = new Set((await scrolled(w.page.browser)).rows.map((row) => row.key));
				await read(w, "(window.rowUpdates = {}, window.lineUpdates = {}, window.thoughtUpdates = {})");
				await w.writer(run, (probe) => probe.call({ tool: "lookup", what: "ls", result: "a" }, context));
				await w.page.browser.wait(`${line}.querySelector("[data-current]").textContent.includes("lookup ls")`);
				await frames(w.page.browser, 4);
				const stepped = Object.keys(await read<Record<string, number>>(w, "window.rowUpdates"));
				assert.deepEqual(
					stepped.filter((each) => before.has(each)),
					[key],
					`a new step: rows drawn before rendered again: ${JSON.stringify(stepped)}`,
				);
				// A thought begins (a step: the line renders), then streams on.
				const at = ids.epochMs(Date.now() + 1_000_000);
				const words = `Where am I? ${"The folder, then its files. ".repeat(30)}Enough thinking.`;
				await w.writer(run, (probe) =>
					probe.stream({ text: "", thinking: "Where am I? ", deltas: 1, commit: false, startedAt: at }, context),
				);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-thought]")?.textContent.includes("Where am I?") === true`,
				);
				await frames(w.page.browser, 4);
				await read(w, "(window.rowUpdates = {}, window.lineUpdates = {}, window.thoughtUpdates = {})");
				await w.writer(run, (probe) =>
					probe.stream({ text: "", thinking: words, deltas: 40, commit: false, startedAt: at }, context),
				);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-thought]").textContent.includes("Enough thinking.")`,
				);
				await frames(w.page.browser, 4);
				await w.page.browser.screenshot(`${SHOTS}/transcript-thinking-${look.name}-${look.scheme}.png`);
				const { thought, lines, renders, updates } = await read<{
					thought: Record<string, number>;
					lines: Record<string, number>;
					renders: Record<string, number>;
					updates: Record<string, number>;
				}>(
					w,
					"({ thought: window.thoughtUpdates, lines: window.lineUpdates, renders: window.rowRenders, updates: window.rowUpdates })",
				);
				assert.ok((thought[key] ?? 0) > 1, `the Detail rendered per token: ${JSON.stringify(thought)}`);
				assert.equal(lines[key], undefined, `the line rendered for a token: ${JSON.stringify(lines)}`);
				// No row drawn before rendered again, and no new row mounted (an answer's before its first words).
				const others = [
					...Object.keys(updates).filter((each) => each !== key && before.has(each)),
					...Object.keys(renders).filter((each) => !before.has(each)),
				];
				assert.deepEqual(others, [], `other rows rendered or mounted: ${JSON.stringify(renders)}`);
				// The answer's words end the run before they are committed: the line turns quiet, to its summary.
				await w.writer(run, (probe) =>
					probe.stream({ text: "Done.", thinking: words, deltas: 2, commit: false, startedAt: at }, context),
				);
				await w.page.browser.wait(
					`${line}.dataset.active === undefined && document.querySelector("[data-transcript-thought]") === null`,
				);
				// Its two calls and the thought, streaming still.
				assert.equal(
					await w.page.browser.text("[data-transcript-activity] [data-current]"),
					"Used lookup 2 times, 3 steps",
				);
				await w.writer(run, (probe) => probe.busy({ on: false }, context));
			});

			// Elanor's Marker: one element from "Compacting context…" to "Context compacted" (or its end isn't announced).
			it("a compaction is one marker, breathing while it runs; a stop is a marker at the start", async () => {
				const marked = await w.session("Marked");
				await w.show(marked);
				await w.writer(marked, async (probe) => {
					await probe.say({ from: w.reader, text: "tidy up" }, context);
					await probe.compaction({ step: "start" }, context);
				});
				const marker = `document.querySelector("[data-transcript-marker=compacted]")`;
				await w.page.browser.wait(
					`${marker}?.dataset.active !== undefined && ${marker}.textContent.includes("Compacting context")`,
				);
				assert.equal(await read(w, `${marker}.dataset.placement`), "center");
				await read(w, `(window.compacting = ${marker}, true)`);
				await w.writer(marked, (probe) => probe.compaction({ step: "end" }, context));
				await w.page.browser.wait(`${marker}.textContent.includes("Context compacted")`);
				await w.page.browser.wait(`${marker}.dataset.active === undefined`);
				assert.equal(await read(w, `window.compacting === ${marker}`), true, "the same element");
				await w.writer(marked, (probe) => probe.stopped({ text: "Half an answer" }, context));
				const stopped = `document.querySelector("[data-transcript-marker=stopped]")`;
				await w.page.browser.wait(`${stopped}?.textContent.includes("Stopped") === true`);
				assert.equal(await read(w, `${stopped}.dataset.placement`), "start");
				await w.page.browser.screenshot(`${SHOTS}/transcript-markers-${look.name}-${look.scheme}.png`);
			});

			it("follows the end; scrolled away it stays; the to-end button glides it back; the end holds its room", async () => {
				const id = await beforeLoad(w.page.browser, PAINTED_GAPS);
				await w.show(deploy);
				await w.writer(deploy, (probe) => probe.stream({ text: LONG, deltas: 20 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("Paragraph 23")`);
				await frames(w.page.browser);
				assert.equal((await scrolled(w.page.browser)).atEnd, true, "followed the streamed answer");
				await wheel(w.page.browser, -600);
				await w.page.browser.wait(TO_END_SHOWN);
				assert.deepEqual(
					await read(
						w,
						`(() => { const b = document.querySelector(${JSON.stringify(TO_END)}); return [b.getAttribute("aria-label"), b.tabIndex]; })()`,
					),
					["Scroll to the end", 0],
					"named, and in the tab order while away",
				);
				const away = await rested(w);
				await w.page.browser.wait(
					`getComputedStyle(document.querySelector("[data-transcript-to-end]")).opacity === "1"`,
				);
				await w.page.browser.screenshot(`${SHOTS}/transcript-to-end-${look.name}-${look.scheme}.png`);
				const reading = away.rows.find((row) => row.top + row.height > 0)!;
				await w.writer(deploy, (probe) => probe.say({ from: w.reader, text: "one more" }, context));
				await w.page.browser.wait(`document.body.textContent.includes("one more")`);
				await frames(w.page.browser);
				const still = (await scrolled(w.page.browser)).rows.find((row) => row.key === reading.key);
				assert.ok(
					still !== undefined && Math.abs(still.top - reading.top) <= 1,
					"nothing moved while scrolled away",
				);
				// The press leaves the focus where it was (the composer keeps it, and with it a phone's keyboard).
				await read(
					w,
					`(window.field = document.querySelector("[data-composer] textarea, [data-composer] [contenteditable]"), window.field.focus(), true)`,
				);
				await backToTheEnd(w.page.browser);
				assert.equal((await scrolled(w.page.browser)).atEnd, true);
				assert.equal(await read(w, `document.activeElement === window.field`), true, "the focus stayed");
				assert.equal(
					await read(w, `document.querySelector("[data-transcript-to-end] button").tabIndex`),
					-1,
					"out of the tab order once hidden",
				);
				// While the agent writes, a row replaced by a shorter one leaves its room: the end doesn't move.
				await w.writer(deploy, (probe) =>
					probe.stream({ text: `${LONG}\n\nHeld long.`, deltas: 4, commit: false }, context),
				);
				await w.page.browser.wait(`document.body.textContent.includes("Held long.")`);
				await frames(w.page.browser);
				const long = await scrolled(w.page.browser);
				await w.writer(deploy, (probe) => probe.stream({ text: "Short now.", deltas: 1, commit: false }, context));
				await w.page.browser.wait(`!document.body.textContent.includes("Held long.")`);
				await frames(w.page.browser);
				const short = await scrolled(w.page.browser);
				assert.ok(short.height >= long.height, `the room held: ${short.height} >= ${long.height}`);
				// While the held room fills, no painted frame moves the rows down (the end stays where it was).
				await read(w, "(window.paintedGaps = [], window.paintedHeights = [], window.paintedTops = [])");
				const filling = `Short now.\n\n${LONG.replaceAll("Paragraph", "Filling paragraph").split("\n\n").slice(0, 10).join("\n\n")}`;
				await w.writer(deploy, (probe) =>
					probe.stream({ text: filling, deltas: 20, every: 50, commit: false }, context),
				);
				await w.page.browser.wait(`document.body.textContent.includes("Filling paragraph 9")`);
				await frames(w.page.browser, 4);
				const tops = await read<number[]>(w, "window.paintedTops");
				const down = tops.flatMap((top, i) => (i > 0 && top < tops[i - 1]! - 1 ? [tops[i - 1]! - top] : []));
				assert.deepEqual(down, [], "the held room fills: frames moving the rows down (px)");
				await w.writer(deploy, (probe) => probe.busy({ on: false }, context));
				await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
			});

			// Seen under load: the list pinned the end, the reader's wheel event came, then the pin's scroll and its end,
			// then the wheel's scroll; the pin's end ended the reader's move, so the wheel's scroll stayed unread and the
			// list went on following. Here in that order: the page made shorter (the list pins the end), a wheel event
			// right after the pin, the wheel's scroll once the pin's scroll ended, then the page shorter again (followed,
			// the list would pin the end once more).
			it("a reader's wheel turn whose scroll comes after a pin's scroll ended leaves the end", async () => {
				const late = await w.session("Late wheel");
				await w.writer(late, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(late);
				await w.shows("[data-composer]");
				const at = await rested(w);
				assert.equal(at.atEnd, true, "at the end");
				await read(
					w,
					`(() => {
						const page = document.querySelector("[data-probe-page]");
						const s = document.querySelector("[data-transcript-scroller]");
						const shorter = () => { page.style.height = (page.offsetHeight - 40) + "px"; };
						// Observers run in the order they were made: this one after the list's, which pinned the end.
						new ResizeObserver((_, observer) => {
							observer.disconnect();
							s.dispatchEvent(new WheelEvent("wheel", { deltaY: -300 }));
							s.addEventListener("scrollend", () => {
								s.addEventListener("scrollend", () => { shorter(); window.lateWheel = true; }, { once: true });
								s.scrollTop -= 300;
							}, { once: true });
						}).observe(s);
						shorter();
					})()`,
				);
				await w.page.browser.wait(
					`window.lateWheel === true && (${TO_END_SHOWN} || (() => { const s = document.querySelector("[data-transcript-scroller]"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })())`,
				);
				assert.equal(await read(w, TO_END_SHOWN), true, "the reader's late wheel turn left the end");
			});

			// Page audit round 2 (transcript-a P10): with no scroll of the list's own outstanding (-1), a jump to 0 read as
			// one of its own (|0 - -1| <= 1): the list went on following and the next layout pinned the end again.
			it("from the end, the reader's jump to the first pixel leaves the end", async () => {
				const jump = await w.session("Jump to the top");
				await w.writer(jump, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(jump);
				await w.shows("[data-composer]");
				assert.equal((await rested(w)).atEnd, true, "at the end");
				await read(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						s.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
						s.scrollTop = 0;
						return true;
					})()`,
				);
				await w.page.browser.wait(TO_END_SHOWN);
				const top = await rested(w);
				assert.equal(top.atEnd, false, "stayed where the reader jumped");
			});

			// Page audit round 2 (transcript-a P11): a press stopping the to-end glide left the button shown but inert,
			// and the list following an end the reader had left.
			it("a press that stops the to-end glide leaves the button working", async () => {
				const glide = await w.session("Stopped glide");
				await w.writer(glide, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(glide);
				await w.shows("[data-composer]");
				await rested(w);
				await wheel(w.page.browser, -3000);
				await w.page.browser.wait(TO_END_SHOWN);
				await rest(w.page.browser);
				await read(
					w,
					`new Promise((resolve) => {
						const s = document.querySelector("[data-transcript-scroller]");
						document.querySelector(${JSON.stringify(TO_END)}).click();
						requestAnimationFrame(() => {
							s.dispatchEvent(new PointerEvent("pointerdown"));
							resolve(true);
						});
					})`,
				);
				const stopped = await rested(w);
				assert.equal(stopped.atEnd, false, "the glide stopped short of the end");
				assert.equal(await read(w, TO_END_SHOWN), true, "the button shows");
				await backToTheEnd(w.page.browser);
				assert.equal((await scrolled(w.page.browser)).atEnd, true, "and takes the list to the end");
			});

			it("a step's thinking streaming after tool calls: the list is as tall as its rows, and no to-end button at the end", async () => {
				const steps = await w.session("Steps");
				await w.show(steps);
				await w.writer(steps, (probe) =>
					probe.say({ from: w.reader, text: "look around where are you?" }, context),
				);
				// A long answer streamed first, a delta a frame or so: the streaming row's heights the estimator learns.
				await w.writer(steps, (probe) => probe.stream({ text: LONG, deltas: 20, every: 50 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("Paragraph 23")`);
				for (const what of ["pwd", "ls"])
					await w.writer(steps, (probe) => probe.call({ tool: "bash", what, result: "/home" }, context));
				// The next step thinks (below the run's line) before it writes anything.
				await w.writer(steps, (probe) =>
					probe.stream(
						{
							text: "",
							thinking: "Where am I? The folder, then its files. ".repeat(40),
							deltas: 4,
							commit: false,
						},
						context,
					),
				);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-thought]")?.textContent.includes("Where am I?") === true`,
				);
				await frames(w.page.browser, 3);
				const state = await scrolled(w.page.browser);
				const spacers = await read<{ top: number; bottom: number }>(
					w,
					// The bottom spacer and the end's held room below it.
					`(() => { const at = (end) => document.querySelector('[data-transcript-spacer="' + end + '"]').offsetHeight; return { top: at("top"), bottom: at("bottom") + document.querySelector("[data-transcript-room]").offsetHeight }; })()`,
				);
				const rows = state.rows.reduce((sum, row) => sum + row.height, 0);
				assert.ok(
					spacers.bottom <= 1,
					`no room held below the rows: scrollHeight ${state.height}, rows ${rows}, spacers ${spacers.top} and ${spacers.bottom}`,
				);
				assert.equal(state.atEnd, true, "following the end");
				assert.equal(await read(w, `!(${TO_END_SHOWN})`), true, "no to-end button");
				await w.writer(steps, (probe) => probe.busy({ on: false }, context));
			});

			// Max's Text reveal spec: what arrives while the reader watches is written in, letter by letter (Elanor's
			// TextReveal paints the letters not shown yet transparent); what follows the answer waits for its last letter;
			// what was there before shows at once.
			it("writes in an answer and a thought arriving while the reader watches; shows them at once opened again", async () => {
				const written = await w.session("Written");
				await w.show(written);
				await w.writer(written, async (probe) => {
					await probe.say({ from: w.reader, text: "think first" }, context);
					await probe.call({ tool: "bash", what: "pwd", result: "/home" }, context);
				});
				const thought = `document.querySelector("[data-transcript-thought]")`;
				// Markdown's markers never show in a thought, and it is written in like any text.
				await w.writer(written, (probe) =>
					probe.stream(
						{
							text: "",
							thinking: `**Plan:** read \`build.mjs\`.\n\n${"Then the theme. ".repeat(20)}`,
							deltas: 1,
							commit: false,
						},
						context,
					),
				);
				await w.page.browser.wait(`${thought}?.querySelector("[data-revealing]") != null`);
				assert.ok(
					(await read<string>(w, `${thought}.textContent`)).startsWith("Plan: read build.mjs.\nThen the theme."),
				);
				// The answer arrives whole, in one update: written in all the same, its foot only after its last letter. Each
				// frame records whether the answer is being written, a letter of it is hidden, and its foot shows.
				await read(
					w,
					`(window.writtenFrames = [], (function frame() {
						const answer = document.querySelector('[data-transcript-answer="final"]');
						if (answer !== null) window.writtenFrames.push({
							writing: answer.querySelector("[data-revealing]") !== null,
							hidden: [...(CSS.highlights.get("elanor-reveal-hidden") ?? [])].some((range) => !range.collapsed),
							foot: answer.querySelector("button") !== null,
						});
						if (answer === null || answer.querySelector("button") === null) requestAnimationFrame(frame);
					})(), true)`,
				);
				const text = "The theme moved to src/ui/, so I pointed the import there. ".repeat(12);
				await w.writer(written, (probe) => probe.stream({ text, deltas: 1 }, context));
				await w.page.browser.wait(
					`document.querySelector('[data-transcript-answer="final"]')?.querySelector("button") != null`,
				);
				const seen = await read<{ writing: boolean; hidden: boolean; foot: boolean }[]>(w, "window.writtenFrames");
				assert.ok(
					seen.some((frame) => frame.writing && frame.hidden),
					`written in: ${JSON.stringify(seen.slice(0, 3))}`,
				);
				assert.deepEqual(
					seen.filter((frame) => frame.writing && frame.foot),
					[],
					"no foot while it is written",
				);
				assert.equal(await read(w, `document.querySelector("[data-revealing]")`), null, "all written");
				// Opened again, nothing is written in: the answer shows whole at once, with its foot.
				await recordAttribute(w.page, "data-revealing");
				await w.show(written);
				await w.shows('[data-transcript-answer="final"] button');
				await frames(w.page.browser, 4);
				assert.deepEqual(await attributeValues(w.page, "data-revealing"), [], "nothing written in on opening");
			});

			it("writes nothing in while the text streams under reduced motion, then shows it whole", async () => {
				const reduced = await w.session("Reduced");
				await w.show(reduced);
				await w.page.browser.call("Emulation.setEmulatedMedia", {
					features: [{ name: "prefers-reduced-motion", value: "reduce" }],
				});
				try {
					await w.writer(reduced, (probe) => probe.say({ from: w.reader, text: "answer slowly" }, context));
					await w.writer(reduced, (probe) =>
						probe.stream({ text: "Half of the answer, still streaming.", deltas: 1, commit: false }, context),
					);
					await w.page.browser.wait(
						`document.querySelector("[data-transcript-answer] [data-revealing]") !== null`,
					);
					await frames(w.page.browser, 10);
					// The whole text is hidden while it streams: one range from its start to its end.
					assert.equal(
						await read(
							w,
							`(() => { const [range] = CSS.highlights.get("elanor-reveal-hidden") ?? []; return range?.toString(); })()`,
						),
						"Half of the answer, still streaming.",
					);
					await w.writer(reduced, (probe) =>
						probe.stream({ text: "Half of the answer, still streaming. Now whole.", deltas: 1 }, context),
					);
					await w.page.browser.wait(`document.querySelector("[data-revealing]") === null`);
					await w.shows('[data-transcript-answer="final"] button');
				} finally {
					await w.page.browser.call("Emulation.setEmulatedMedia", { features: [] });
				}
			});

			// Max's Ticker spec, "A shorter thought after a longer one" and "The turn is over".
			it("keeps a longer thought's room below the turn until it is over, then closes it, the end coming down", async () => {
				const kept = await w.session("Kept");
				await w.show(kept);
				await w.writer(kept, async (probe) => {
					await probe.say({ from: w.reader, text: "think long" }, context);
					await probe.call({ tool: "bash", what: "pwd", result: "/home" }, context);
				});
				const thought = `document.querySelector("[data-transcript-thought]")`;
				const room = `document.querySelector("[data-transcript-room]")`;
				const line = `document.querySelector("[data-transcript-activity]")`;
				const at = ids.epochMs(Date.now() + 2_000_000);
				const long = Array.from({ length: 5 }, (_, i) => `Line ${i} of a long thought about the theme.`).join("\n");
				await w.writer(kept, (probe) =>
					probe.stream({ text: "", thinking: long, deltas: 1, commit: false, startedAt: at }, context),
				);
				await w.page.browser.wait(`${thought}?.textContent.includes("Line 4") === true`);
				// Written in to its last letter (still being written: its block goes on).
				await w.page.browser.wait(
					`![...(CSS.highlights.get("elanor-reveal-hidden") ?? [])].some((range) => !range.collapsed)`,
				);
				await frames(w.page.browser, 4);
				const tall = await scrolled(w.page.browser);
				const lineTop = await read<number>(w, `${line}.getBoundingClientRect().top`);
				// A shorter thought (the next answer's) takes its place: its room stays, nothing moves.
				await w.writer(kept, (probe) =>
					probe.stream(
						{ text: "", thinking: "Short now.", deltas: 1, commit: false, startedAt: ids.epochMs(at + 1) },
						context,
					),
				);
				await w.page.browser.wait(`${thought}?.textContent === "Short now."`);
				await frames(w.page.browser, 4);
				const short = await scrolled(w.page.browser);
				assert.ok(short.height >= tall.height, `the room held: ${short.height} >= ${tall.height}`);
				assert.ok((await read<number>(w, `${room}.offsetHeight`)) > 0, "room below the turn");
				assert.ok(
					Math.abs((await read<number>(w, `${line}.getBoundingClientRect().top`)) - lineTop) <= 1,
					"the line stays",
				);
				assert.equal(short.atEnd, true);
				// The turn is over: the room closes as a disclosure does, the end coming down with it.
				await w.writer(kept, (probe) => probe.busy({ on: false }, context));
				await w.page.browser.wait(`${room}.dataset.closing !== undefined && ${room}.offsetHeight === 0`);
				await frames(w.page.browser, 4);
				assert.equal((await scrolled(w.page.browser)).atEnd, true, "at the end once closed");
			});

			// Max's Ticker spec, "An answer in its place".
			it("puts a turn's lone answer where its waiting line stood, fading in over it", async () => {
				const placed = await w.session("Placed");
				await w.show(placed);
				await w.writer(placed, async (probe) => {
					await probe.say({ from: w.reader, text: "just answer" }, context);
					await probe.busy({ on: true }, context);
				});
				const line = `document.querySelector("[data-transcript-activity]")`;
				await w.page.browser.wait(`${line}?.textContent.includes("Working") === true`);
				await frames(w.page.browser, 4);
				const box = `(element) => { const r = element.getBoundingClientRect(); return { top: r.top, height: r.height }; }`;
				const waited = await read<{ top: number; height: number }>(w, `(${box})(${line})`);
				await w.writer(placed, (probe) =>
					probe.stream(
						{ text: "The theme moved, so I pointed the import there.", deltas: 1, commit: false },
						context,
					),
				);
				const alone = `document.querySelector("[data-transcript-alone]")`;
				await w.page.browser.wait(`${alone} !== null`);
				assert.equal(await read(w, `${alone}.dataset.handover`), "", "it came over the line on screen");
				assert.equal(
					await read(
						w,
						`document.querySelectorAll("[data-transcript-activity]:not([data-transcript-handover] *)").length`,
					),
					0,
					"no line of its own",
				);
				const placedAt = async () => {
					const answer = await read<{ top: number; height: number }>(w, `(${box})(${alone})`);
					const first = await read<{ top: number; height: number }>(
						w,
						`(() => { const p = document.querySelector("[data-transcript-alone] [data-transcript-markdown] > :first-child"); const r = p.getBoundingClientRect(); return { top: r.top + parseFloat(getComputedStyle(p).paddingTop), height: parseFloat(getComputedStyle(p).lineHeight) }; })()`,
					);
					assert.ok(Math.abs(answer.top - waited.top) <= 1, `where the line stood: ${answer.top}, ${waited.top}`);
					assert.ok(answer.height >= waited.height - 1, `at least the line's height: ${answer.height}`);
					const middle = first.top + first.height / 2;
					assert.ok(
						Math.abs(middle - (waited.top + waited.height / 2)) <= 1,
						`its first line in the middle of the line's: ${middle}`,
					);
				};
				await placedAt();
				// The copy of the line fades out and goes.
				await w.page.browser.wait(`document.querySelector("[data-transcript-handover]")?.childElementCount === 0`);
				await w.writer(placed, (probe) =>
					probe.stream({ text: "The theme moved, so I pointed the import there.", deltas: 1 }, context),
				);
				await w.shows('[data-transcript-answer="final"][data-transcript-alone]');
				await placedAt();
				await w.page.browser.screenshot(`${SHOTS}/transcript-in-place-${look.name}-${look.scheme}.png`);
			});

			it("draws only the rows within 1.5 viewports each way, at the start, the middle and the end", async () => {
				const big = await w.session("Two thousand");
				await w.writer(big, (probe) => probe.seed({ from: w.reader, count: 2000 }, context));
				await w.show(big);
				await loadAll(w.page.browser);
				const limit = look.viewport.phone ? 60 : 80;
				for (const at of ["0", "s.scrollHeight / 2", "s.scrollHeight"]) {
					await read(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); s.scrollTop = ${at}; })()`,
					);
					await frames(w.page.browser, 3);
					const state = await scrolled(w.page.browser);
					assert.ok(state.rows.length <= limit, `${state.rows.length} rows drawn at ${at}`);
					assert.deepEqual(outsideBand(state), [], `rows outside the band at ${at}`);
				}
			});

			// A row leaving the DOM is no longer observed: an observed element that left reports a size of 0, which
			// would be kept as its height, and the rows scrolled away would shrink the list.
			it("rows scrolled out of the DOM keep their heights: the list is as tall at the top as at the end", async () => {
				const away = await w.session("Scrolled away");
				await w.writer(away, (probe) => probe.seed({ from: w.reader, count: 300 }, context));
				await w.show(away);
				await loadAll(w.page.browser);
				await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = 1e9`);
				await rest(w.page.browser);
				await frames(w.page.browser, 3);
				const end = await scrolled(w.page.browser);
				await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = 0`);
				await rest(w.page.browser);
				await frames(w.page.browser, 3);
				const top = await scrolled(w.page.browser);
				assert.equal(top.top, 0, "at the top");
				assert.ok(
					Math.abs(top.height - end.height) <= 1,
					`the list kept its height: ${end.height} px at the end, ${top.height} px at the top`,
				);
			});

			for (const anchoring of ["the browser's", "by hand (Safari)"]) {
				it(`keeps the first visible row in place as an earlier page arrives (${anchoring})`, async () => {
					const id =
						anchoring === "the browser's" ? undefined : await beforeLoad(w.page.browser, NO_OVERFLOW_ANCHOR);
					const long = await w.session(`Anchored ${anchoring}`);
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await frames(w.page.browser, 3);
					// The earlier page's call is held until the rows' places are read (its arguments name the order).
					await gateFrames(w.page, '"descending"');
					// Up into the history the window holds, within 3 viewports of its start: an earlier page is asked for.
					for (let i = 0; i < 40; i++) {
						const edge = await read<string>(
							w,
							`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge ?? "none"`,
						);
						if (edge === "loading") break;
						await wheel(w.page.browser, -400);
						await frames(w.page.browser);
					}
					const before = (await rested(w)).rows.find((row) => row.top + row.height > 0)!;
					await releaseFrames(w.page);
					await w.page.browser.wait(
						`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
					);
					await frames(w.page.browser, 3);
					const after = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
					assert.ok(
						after !== undefined && Math.abs(after.top - before.top) <= 1,
						`the first visible row kept its place (${before.top} px, then ${after?.top ?? "not drawn"})`,
					);
					// At rest the rows drawn stay as they are (no oscillation at an edge).
					const settled = (await scrolled(w.page.browser)).rows.map((row) => row.key).join();
					await frames(w.page.browser, 2);
					assert.equal((await scrolled(w.page.browser)).rows.map((row) => row.key).join(), settled);
					if (id !== undefined)
						await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
				});
			}

			// Mario, on the live site: scrolling up to the top stopped the view with React's "Maximum update depth
			// exceeded". An answer far taller than its estimate (many short paragraphs) came into the range above the
			// viewport: the browser's anchor moved the scroll position by the difference, so the range placed against the
			// estimate dropped the row, whose leaving moved the position back, and so on within one commit. A row is
			// measured in the commit that draws it.
			for (const anchoring of ["the browser's", "by hand (Safari)"]) {
				it(`scrolling up past a row far taller than its estimate draws each step and reaches the top (${anchoring})`, async () => {
					const id =
						anchoring === "the browser's" ? undefined : await beforeLoad(w.page.browser, NO_OVERFLOW_ANCHOR);
					const tall = await w.session(`Tall answer, ${anchoring}`);
					await w.writer(tall, async (probe) => {
						await probe.seed({ from: w.reader, count: 10 }, context);
						const paragraphs = Array.from({ length: 300 }, (_, i) => `Line ${i}.`).join("\n\n");
						await probe.stream({ text: paragraphs, deltas: 1 }, context);
						await probe.seed({ from: w.reader, count: 60 }, context);
					});
					await w.show(tall);
					await settled(w);
					await leaveTheEnd(w.page.browser);
					// Up 300 px a step; 120 steps cover this content, the tall answer's height included.
					let tallDrawn = false;
					let at = await scrolled(w.page.browser);
					for (let step = 0; step < 120 && at.top > 0; step++) {
						await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop -= 300`);
						await frames(w.page.browser);
						at = await scrolled(w.page.browser);
						assert.ok(
							at.rows.some((row) => row.top < at.client && row.top + row.height > 0),
							`a row drawn in the viewport at ${at.top}`,
						);
						tallDrawn ||= await read<boolean>(w, `document.body.textContent.includes("Line 299.")`);
					}
					assert.equal(at.top, 0, "the top reached");
					assert.ok(tallDrawn, "the tall answer drawn on the way");
					assert.deepEqual(w.page.browser.errors, []);
					if (id !== undefined)
						await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
				});
			}

			// Astra, round 1 (must 2): with a finger down, the held correction was left out of the row's place.
			it("keeps the first visible row in place by hand while a finger is down, and after it lifts", async () => {
				const id = await beforeLoad(w.page.browser, NO_OVERFLOW_ANCHOR);
				const long = await w.session("Anchored by hand, touched");
				await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
				await w.show(long);
				await frames(w.page.browser, 3);
				await gateFrames(w.page, '"descending"');
				for (let i = 0; i < 40; i++) {
					const edge = await read<string>(
						w,
						`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge ?? "none"`,
					);
					if (edge === "loading") break;
					await wheel(w.page.browser, -400);
					await frames(w.page.browser);
				}
				const before = (await rested(w)).rows.find((row) => row.top + row.height > 0)!;
				await read(
					w,
					`document.querySelector("[data-transcript-scroller]").dispatchEvent(new Event("touchstart"))`,
				);
				await releaseFrames(w.page);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
				);
				await frames(w.page.browser, 3);
				const held = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
				assert.ok(
					held !== undefined && Math.abs(held.top - before.top) <= 1,
					`the first visible row kept its place with a finger down (${before.top} px, then ${held?.top ?? "not drawn"})`,
				);
				await read(
					w,
					`(() => { const s = document.querySelector("[data-transcript-scroller]");
						s.dispatchEvent(new Event("touchend")); s.dispatchEvent(new Event("scrollend")); })()`,
				);
				await frames(w.page.browser, 3);
				const lifted = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
				assert.ok(
					lifted !== undefined && Math.abs(lifted.top - before.top) <= 1,
					`the first visible row kept its place once the finger lifted (${before.top} px, then ${lifted?.top ?? "not drawn"})`,
				);
				await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
			});

			it(
				"lets go of the rows scrolled out of the DOM (collected)",
				{
					skip: "Elanor's Message.Text keeps its first unmounted row (elanor#156, after 0.1.4): on with that release",
				},
				async () => {
					const scrolledOut = await w.session("Scrolled out");
					await w.writer(scrolledOut, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(scrolledOut);
					await read(
						w,
						`(() => { window.rowRefs = []; new MutationObserver(() => {
							for (const e of document.querySelectorAll("[data-transcript-user]")) if (!e.dataset.held) {
							e.dataset.held = ""; window.rowRefs.push(new WeakRef(e)); } }).observe(document.body, {
							subtree: true, childList: true }); })()`,
					);
					await loadAll(w.page.browser);
					await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = 1e9`);
					await frames(w.page.browser, 3);
					await w.page.browser.call("HeapProfiler.collectGarbage");
					const alive = await read<number>(
						w,
						"window.rowRefs.filter((ref) => { const e = ref.deref(); return e !== undefined && !e.isConnected; }).length",
					);
					assert.equal(alive, 0, `${alive} unmounted rows still held`);
				},
			);

			it("loads earlier pages while following with less than a viewport above; the top edge keeps its height", async () => {
				const tools = await w.session("Many calls");
				await w.writer(tools, async (probe) => {
					for (let i = 0; i < 30; i++) await probe.say({ from: w.reader, text: `earlier message ${i}` }, context);
					await probe.seed({ from: w.reader, count: 301, callsPerTurn: 300 }, context);
				});
				await w.show(tools);
				// One activity row of 300 calls is under a viewport: earlier pages load until the people's messages show.
				await w.page.browser.wait(`document.body.textContent.includes("earlier message 29")`);
				await loadAll(w.page.browser);
				const heights = await read<number[]>(
					w,
					`[...document.querySelectorAll("[data-transcript-edge]")].map((e) => e.getBoundingClientRect().height)`,
				);
				const edge = await w.page.browser.box("[data-transcript-edge]");
				assert.equal(edge.height, 32, `the top edge: ${JSON.stringify(heights)}`);
			});

			it("a conversation shown again lays out with its kept heights; a hidden transcript measures nothing", async () => {
				const other = await w.session("Other");
				await w.writer(other, (probe) => probe.seed({ from: w.reader, count: 40 }, context));
				await w.show(deploy, other);
				await frames(w.page.browser, 3);
				const first = await scrolled(w.page.browser);
				await w.page.browser.click("[data-probe-switch]");
				await w.shows("[data-transcript-scroller] [data-row-key]");
				await frames(w.page.browser, 3);
				await w.page.browser.click("[data-probe-switch]");
				// Shown again: its first layout already has the measured heights, so measuring changes none.
				await w.page.browser.wait(`document.querySelector("[data-transcript-scroller] [data-row-key]") !== null`);
				const again = await scrolled(w.page.browser);
				await frames(w.page.browser, 3);
				assert.equal(
					(await scrolled(w.page.browser)).height,
					again.height,
					"laid out at once with the kept heights",
				);
				assert.deepEqual(
					again.rows.map((row) => row.height),
					first.rows.slice(-again.rows.length).map((row) => row.height),
				);
				await w.page.browser.click("[data-probe-hide]");
				await frames(w.page.browser, 2);
				await read(w, "(window.rowMeasures = 0)");
				await w.writer(deploy, (probe) => probe.stream({ text: LONG, deltas: 10 }, context));
				await frames(w.page.browser, 3);
				assert.equal(await read<number>(w, "window.rowMeasures"), 0, "no row measured while hidden");
				await w.page.browser.click("[data-probe-hide]");
				await w.page.browser.wait("window.rowMeasures > 0");
			});

			it("draws another plugin's entry kind with its renderer, and nothing for a kind none draws", async () => {
				await w.writer(deploy, (probe) => probe.note({ from: "Leo", text: "lunch?" }, context));
				await w.show(deploy);
				await w.shows("[data-probe-note]");
				assert.equal(await w.page.browser.text("[data-probe-note]"), "Leo: lunch?");
				assert.equal(await w.gone(`[data-transcript-entry="probe.unknown"]`), true);
			});

			it("tool cards: a contributed card's words and result, the generic words for the rest; a result's live fields, then settled ones", async () => {
				const cards = await w.session("Cards");
				await w.writer(cards, async (probe) => {
					await probe.call({ tool: "probe_tool", what: "the sky", result: "blue" }, context);
					await probe.call({ tool: "lookup", what: "ls -la", result: "a\nb" }, context);
					await probe.call(
						{ tool: "lookup", what: "make", result: "", isError: true, code: "interrupted" },
						context,
					);
					await probe.stream({ text: "Looked.", deltas: 1 }, context);
				});
				await w.show(cards);
				await w.shows("[data-probe-result]");
				assert.equal(await w.page.browser.text("[data-probe-result]"), "done: blue");
				// The probe's summary, the generic words for a tool without a card, the interrupted call counted as failed.
				assert.equal(
					await w.page.browser.text("[data-transcript-activity] [data-current]"),
					"Probed once, used lookup 2 times, 3 steps, 1 failed",
				);
				const current = `[...document.querySelectorAll("[data-transcript-activity]")].at(-1).querySelector("[data-current]").textContent`;
				const running = await w.writer(cards, (probe) =>
					probe.slot({ tool: "lookup", what: "sleep 9", status: "running", output: "first line" }, context),
				);
				await w.page.browser.wait(`${current}.includes("lookup sleep 9")`);
				await w.writer(cards, (probe) => probe.settle({ toolCall: running, result: "slept" }, context));
				// A probe call shown in place: its result right after it, live from its slot, then from its result.
				const result = (said: string) =>
					`[...document.querySelectorAll("[data-probe-result]")].some((e) => e.textContent === ${JSON.stringify(said)})`;
				const id = await w.writer(cards, (probe) =>
					probe.slot({ tool: "probe_tool", what: "in place", status: "running", output: "first line" }, context),
				);
				await w.page.browser.wait(result("running: first line"));
				await w.writer(cards, (probe) => probe.settle({ toolCall: id, result: "all done" }, context));
				await w.page.browser.wait(result("done: all done"));
				await w.writer(cards, (probe) =>
					probe.slot({ tool: "probe_tool", what: "in place", status: "waiting", output: "" }, context),
				);
				await w.page.browser.wait(result("parked: "));
				await w.writer(cards, (probe) => probe.busy({ on: false }, context));
			});

			it("a card's Result keeps its call and renders not at a later run's start and end", async () => {
				const same = await w.session("Same call");
				await w.writer(same, async (probe) => {
					await probe.call({ tool: "probe_tool", what: "the sky", result: "blue" }, context);
					await probe.stream({ text: "Looked.", deltas: 1 }, context);
				});
				await w.show(same);
				await w.shows("[data-probe-result]");
				const results = "Object.values(window.probeResults)[0]";
				const before = await read<number>(w, `${results}.renders`);
				// A later run starts (a message queued for it shows) and ends (its answer shows after): a settled call's
				// status is its result's, so its result draws nothing again.
				await w.writer(same, async (probe) => {
					await probe.busy({ on: true }, context);
					await probe.queue({ from: w.reader, text: "and the sea?" }, context);
				});
				await w.page.browser.wait(
					`[...document.querySelectorAll("[data-transcript-user]")].some((row) => row.textContent.includes("and the sea?"))`,
				);
				await w.writer(same, async (probe) => {
					await probe.busy({ on: false }, context);
					await probe.stream({ text: "Also blue.", deltas: 1 }, context);
				});
				await w.page.browser.wait(
					`document.querySelector("[data-transcript]")?.textContent.includes("Also blue.") === true`,
				);
				assert.equal(await read<number>(w, `${results}.renders`), before, "the result drew nothing again");
				assert.equal(
					await read<number>(w, `${results}.calls.size`),
					1,
					"a card's Result keeps its call while the call is unchanged",
				);
			});

			// Astra, round 1 (should): the activity line built a call for its icon and another for its words, so a card's
			// `describe` got two objects for one unchanged step.
			it("a card's describe gets one call object for an unchanged step of the activity line", async () => {
				const described = await w.session("Described");
				await w.writer(described, (probe) =>
					probe.slot({ tool: "probe_tool", what: "the sky", status: "running", output: "first" }, context),
				);
				await w.show(described);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-activity] [data-current]")?.textContent.includes("the sky")`,
				);
				const calls = await read<{ readonly total: number; readonly distinct: number }>(
					w,
					`(() => {
						const sky = (window.describeCalls ?? []).filter((call) => call.args.value.what === "the sky");
						return { total: sky.length, distinct: new Set(sky).size };
					})()`,
				);
				assert.ok(calls.total >= 2, "the icon and the words both read the call");
				assert.equal(calls.distinct, 1, "describe gets one call object for the step");
				await w.writer(described, (probe) => probe.busy({ on: false }, context));
			});

			it("a call's result shows outside its run's line: after the turn's answer, or in place right after the call", async () => {
				const results = await w.session("Results");
				await w.writer(results, async (probe) => {
					await probe.say({ from: w.reader, text: "probe twice" }, context);
					await probe.call({ tool: "probe_tool", what: "the sky", result: "one" }, context);
					await probe.call({ tool: "probe_tool", what: "in place", result: "two" }, context);
					await probe.call({ tool: "bash", what: "ls", result: "a" }, context);
					await probe.stream({ text: "Probed twice.", deltas: 1 }, context);
				});
				await w.show(results);
				await w.page.browser.wait(`document.querySelectorAll("[data-probe-result]").length === 2`);
				// The rows in order, each by what it shows: the result in place splits the run's line around it.
				const rows = await read<string[]>(
					w,
					`[...document.querySelectorAll("[data-transcript-scroller] [data-row-key]")].flatMap((row) =>
						row.querySelector("[data-transcript-results]") !== null ? ["results: " + row.textContent]
						: row.querySelector("[data-transcript-activity]") !== null ? ["line"]
						: row.querySelector("[data-transcript-answer]") !== null ? ["answer"]
						: row.querySelector("[data-transcript-user]") !== null ? ["message"]
						: [])`,
				);
				// The results after the answer under their heading, the card's summary; the one in place without.
				assert.deepEqual(rows, [
					"message",
					"line",
					"results: done: two",
					"line",
					"answer",
					"results: Probed oncedone: one",
				]);
				assert.equal(
					await read(w, `document.querySelector("[data-transcript-activity] [data-probe-result]") === null`),
					true,
					"no result inside a line",
				);
			});

			// Astra, round 1 (must 7, and its recheck): a result whose call isn't loaded drew nothing, then its tool's
			// card with made-up arguments. It gets the generic words and no result of its tool's card until the call loads.
			it("a result whose call isn't loaded gets the generic words, never its tool's card's result", async () => {
				const orphan = await w.session("Orphan");
				await w.writer(orphan, async (probe) => {
					await probe.orphan({ tool: "probe_tool", result: "lone" }, context);
					// The turn's answer: a result its tool's card placed after it would show below.
					await probe.stream({ text: "Alone.", deltas: 1 }, context);
				});
				await w.show(orphan);
				await w.page.browser.wait(`document.body.textContent.includes("Alone.")`);
				assert.match(await w.page.browser.text("[data-transcript-activity] [data-current]"), /^Used probe_tool/);
				assert.equal(await w.gone("[data-probe-result]"), true, "an orphan result drew its tool's card");
			});

			// Astra, recheck of dd8ebf53b: a host showing another session in the same place kept the newest answer reported
			// for the first, so the other's older answers were never reported.
			it("shown for another session, a transcript reports that session's answers, also older ones", async () => {
				const older = await w.session("Older");
				const newer = await w.session("Newer");
				await w.writer(older, (probe) =>
					probe.stream({ text: "An old answer.", deltas: 1, startedAt: ids.epochMs(1000) }, context),
				);
				await w.writer(newer, (probe) => probe.stream({ text: "A new answer.", deltas: 1 }, context));
				await w.show(older, newer);
				await w.page.browser.wait("window.transcriptShown.at(-1) === 1000");
				// To the newer session and back: both still held, the transcript shows each in place.
				await w.page.browser.click("[data-probe-switch]");
				await w.page.browser.wait(`document.body.textContent.includes("A new answer.")`);
				await w.page.browser.wait("window.transcriptShown.at(-1) > 1000");
				await w.page.browser.click("[data-probe-switch]");
				await w.page.browser.wait(`document.body.textContent.includes("An old answer.")`);
				await read(w, observed("An old answer.", true));
				assert.equal(
					await read<number>(w, "window.transcriptShown.at(-1)"),
					1000,
					"the other session's answer reported",
				);
			});

			it("reports an answer shown once, nothing while scrolled up or hidden, again for a newer one", async () => {
				const shown = await w.session("Shown");
				await w.writer(shown, (probe) => probe.seed({ from: w.reader, count: 80 }, context));
				await w.show(shown);
				// The page settled before the reader acts: the composer shown (the viewport shrinks as it comes) and no
				// earlier page loading (it moves the list under the wheel).
				await w.shows("[data-composer]");
				await settled(w);
				// The newest answer may be reported after an older one as the rows settle (seen under load): wait for its
				// report (its time is its row's `datetime`).
				await w.page.browser.wait(
					`window.transcriptShown.at(-1) === Date.parse([...document.querySelectorAll('[data-transcript-answer="final"] time')].at(-1)?.getAttribute("datetime"))`,
				);
				const reported = async () => read<number[]>(w, "window.transcriptShown");
				const first = await reported();
				assert.deepEqual(
					[...first].sort((a, b) => a - b),
					first,
					"only newer answers",
				);
				// Scrolled up: more than a viewport above the end, not following.
				await wheel(w.page.browser, -3000);
				await w.page.browser.wait(
					`(() => { const s = document.querySelector("[data-transcript-scroller]");
						return ${TO_END_SHOWN}
							&& s.scrollHeight - s.scrollTop - s.clientHeight > s.clientHeight; })()`,
				);
				const height = await read<number>(w, `document.querySelector("[data-transcript-scroller]").scrollHeight`);
				await w.writer(shown, (probe) => probe.stream({ text: "A newer answer.", deltas: 2 }, context));
				// The page has the newer answer (the list grew below), committed if its row is drawn; a drawn row off screen
				// was reported to the transcript's observer by the time an observer made now hears of it.
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-scroller]").scrollHeight > ${height}
						&& [...document.querySelectorAll("[data-transcript-answer]")]
							.every((answer) => !answer.textContent.includes("A newer answer.") || answer.dataset.transcriptAnswer === "final")`,
				);
				await read(w, observed("A newer answer.", false));
				assert.deepEqual(await reported(), first, "nothing new while scrolled up");
				await w.page.browser.click(TO_END);
				await w.page.browser.wait(`window.transcriptShown.length === ${first.length + 1}`);
				await read(w, `window.setVisibility("hidden")`);
				await w.writer(shown, (probe) => probe.stream({ text: "The newest answer.", deltas: 2 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("The newest answer.")`);
				// Its row on screen, as the transcript's observer saw it: an observer made now is told after that one.
				await read(w, observed("The newest answer.", true));
				assert.equal((await reported()).length, first.length + 1, "nothing while the page is hidden");
				await read(w, `window.setVisibility("visible")`);
				await w.page.browser.wait(`window.transcriptShown.length === ${first.length + 2}`);
			});
		});
	}
});
