// The transcript on a page (ERNDL-1267 tests 6 to 13b): a real server with the sessions, harness and transcript
// plugins, a session in Team whose worker the page reaches through the route, the probe
// (`test/plugins/transcript-probe`) writing its main conversation as Durable would; the probe's page shows the
// transcript above the composer. Each case at the phone's viewport (light) and the desktop's (dark), each world ending
// with no error on the page or the server. What only a browser shows: scrolling and following the end, geometry, paint,
// the reader's motion setting, the production build's renders and the real link's timing; the rows the components draw
// from a conversation are in component tests (`transcript-view.component.test.tsx`, ERNDL-1768).
// roam-test: parts 3 (48 cases in two looks)

import assert from "node:assert/strict";
import { after, afterEach, before, describe, it as each } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	SHOTS,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { attributeValues, gateFrames, recordAttribute, releaseFrames } from "../../../test/page-tools.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { inParts } from "../../../test/test-part.ts";
import {
	backToTheEnd,
	beforeLoad,
	COUNT_RENDERS,
	EDGE_SHOWN,
	frames,
	leaveTheEnd,
	loadAll,
	NO_ANCHORING,
	rest,
	type Scrolled,
	scrolled,
	TO_END,
	TO_END_SHOWN,
	VISIBILITY,
	wheel,
} from "../../../test/transcript-page.ts";

const it = inParts(each);

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the sessions: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The looks every case runs at. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/** A subagent reporting to the main agent (its report drawn as one, Show more and all). */
const REPORTER: InputAuthor = {
	kind: "subagent",
	conversation: ids.conversation("19974"),
	name: "review-step4-opus",
	outcome: "answered",
};

/** A subagent's long report: Markdown with headings, lists and code, as a reviewer's. */
const REPORT = Array.from(
	{ length: 6 },
	(_, i) =>
		`## Finding ${i}\n\nThe list moved the reader's row when a row above it changed height.\n\n- First, the trace.\n- Then the fix.\n\n\`\`\`ts\nif (reader && s.owner.kind === "end" && !atEnd) own(PLACE);\n\`\`\`\n`,
).join("\n");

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
	/** Releases the case's remaining writers, also if it failed before opening the page. */
	releaseWriters(): void;
	/** Opens the probe's page on `session` (`other`: the session the switch shows). */
	show(session: SessionId, other?: SessionId): Promise<void>;
	/** The page's reader as an input's author: their messages are the reader's own. */
	readonly reader: InputAuthor;
};

async function sessionWorld(look: (typeof LOOKS)[number]): Promise<SessionWorld> {
	const world = await pageWorld({ plugins: [PROBE], viewport: look.viewport, colorScheme: look.scheme });
	// Keep each writer's worker until the page holds it: it can idle out while the document loads.
	const writers = new Map<SessionId, Reference<typeof TranscriptProbe>>();
	await beforeLoad(world.page.browser, VISIBILITY);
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
		writer: async (session, fn) => {
			let probe = writers.get(session);
			if (probe === undefined) {
				probe = await world.page.server.host.get(TranscriptProbe, { session }, context);
				writers.set(session, probe);
			}
			return fn(probe);
		},
		releaseWriters: () => {
			for (const probe of writers.values()) probe.release();
			writers.clear();
		},
		show: async (session, other) => {
			await world.page.open(`/probe?session=${session}&other=${other ?? ""}`);
			await world.shows("[data-transcript-scroller] [data-row-key]");
			writers.get(session)?.release();
			writers.delete(session);
		},
	};
}

/** Counts renders only on pages that check them: walking every fiber at each commit costs most on long lists. */
async function showCounting(w: SessionWorld, session: SessionId): Promise<void> {
	const identifier = await beforeLoad(w.page.browser, COUNT_RENDERS);
	try {
		await w.show(session);
	} finally {
		await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
	}
}

/**
 * Tells the page it is WebKit, by the font only it has (the list doesn't count on scroll anchoring there), with no row
 * skipped off screen, as there.
 */
const AS_WEBKIT = `(() => { const supports = CSS.supports.bind(CSS); CSS.supports = (property, value) => value === "-apple-system-body" ? true : value === undefined ? supports(property) : supports(property, value); const sheet = new CSSStyleSheet(); sheet.replaceSync("[data-row-key] { content-visibility: visible !important; }"); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; })()`;

/** Evaluates `expression` in the page. */
const read = <T>(w: SessionWorld, expression: string) => w.page.browser.evaluate<T>(expression);

/** The scroller's state once it rests (a wheel turn scrolls smoothly over several frames). */
async function rested(w: SessionWorld): Promise<Scrolled> {
	await rest(w.page.browser);
	return scrolled(w.page.browser);
}

/**
 * Wheels the list up to the loaded start (more rows are drawn above as the reader nears the top of the drawn ones)
 * until the top edge shows and asks for an earlier page (`loading`; the test holds the page back), and lets it rest.
 */
async function toTheLoadedStart(w: SessionWorld): Promise<Scrolled> {
	const loading = `document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge === "loading"`;
	for (let tries = 0; tries < 40; tries++) {
		await wheel(w.page.browser, -100_000);
		await rested(w);
		// The list asks once the wheel's scroll settled (at the first pixel it steps a pixel down first).
		for (let frame = 0; frame < 30; frame++) {
			if (await read<boolean>(w, `${loading} && ${EDGE_SHOWN}`)) return rested(w);
			await frames(w.page.browser, 2);
		}
	}
	return assert.fail("the list never reached the loaded start");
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
 * From the first wheel turn, records in `window.paintedMoves` how far the rows in the viewport moved since the last
 * frame (the first row in both, relative to the scroller's top), and in `window.paintedBlank` the frames with no row
 * in the viewport. Read right before the paint, as `PAINTED_GAPS` reads.
 */
const PAINTED_MOVES = `(() => {
	window.paintedMoves = [];
	window.paintedBlank = 0;
	const s = document.querySelector("[data-transcript-scroller]");
	// Until the first turn the list rightly follows the streaming answer. Keep the last frame to compare against.
	window.wheelTop = undefined;
	s.addEventListener("wheel", () => { window.wheelTop = s.scrollTop; }, { once: true, passive: true });
	const probe = document.createElement("div");
	probe.style.cssText = "position: fixed; left: 0; top: 0; height: 1px; width: 1px; pointer-events: none;";
	document.body.append(probe);
	let last;
	new ResizeObserver(() => {
		const box = s.getBoundingClientRect();
		const now = new Map();
		for (const row of s.querySelectorAll("[data-row-key]")) {
			const r = row.getBoundingClientRect();
			if (r.bottom > box.top && r.top < box.bottom) now.set(row.dataset.rowKey, r.top - box.top);
		}
		if (window.wheelTop !== undefined && now.size === 0) window.paintedBlank += 1;
		if (window.wheelTop !== undefined && last !== undefined) {
			const key = [...now.keys()].find((key) => last.has(key));
			if (key !== undefined) window.paintedMoves.push(Math.round(now.get(key) - last.get(key)));
		}
		last = now;
	}).observe(probe);
	const frame = () => {
		requestAnimationFrame(frame);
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
			// Only readers share Deploy fix. A write would change the last answer another case selects.
			let deploy: SessionId;
			async function seeded(name: string): Promise<SessionId> {
				const session = await w.session(name);
				await w.writer(session, (probe) => probe.seed({ from: w.reader, count: 120 }, context));
				return session;
			}
			before(async () => {
				w = await sessionWorld(look);
				deploy = await seeded("Deploy fix");
			});
			afterEach(() => w.releaseWriters());
			after(async () => {
				if (w === undefined) return;
				try {
					w.releaseWriters();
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

			// The answer's time stands right after its Copy and Quote (3fad9c1310), no longer at the column's end: the two
			// times match in colour and digits.
			it("draws the reader's and the answer's timestamps in matching colour and tabular digits", async () => {
				const session = await w.session("Timestamps");
				await w.writer(session, async (probe) => {
					await probe.say({ from: w.reader, text: "Did the build pass?" }, context);
					await probe.stream({ text: "Both builds pass now, locally and in CI.", deltas: 1 }, context);
				});
				await w.show(session);
				const time = async (selector: string) => {
					await w.shows(selector);
					return read<{ right: number; color: string; digits: string }>(
						w,
						`(() => {
							const stamp = document.querySelector(${JSON.stringify(selector)});
							const style = getComputedStyle(stamp);
							return { right: stamp.getBoundingClientRect().right, color: style.color, digits: style.fontVariantNumeric };
						})()`,
					);
				};
				const user = await time('[data-transcript-user="own"] time');
				const answer = await time('[data-transcript-answer="final"] time');
				await w.page.browser.screenshot(`${SHOTS}/timestamp-${look.name}-${look.scheme}.png`);
				assert.equal(user.digits, "tabular-nums");
				assert.deepEqual(
					{ color: answer.color, digits: answer.digits },
					{ color: user.color, digits: user.digits },
				);
			});

			// Ramiz's 0aadb2233 and c6fedb0e8 (p3), ERNDL-1485: who sent a message is the input entry's author.
			// One run: the phone's is in component tests (`transcript-view.component.test.tsx`); here the names by the real
			// people list.
			it(
				"draws the reader's own message at the end side named You, anyone else's at the start under its sender line",
				{
					skip: look.viewport.phone === true,
				},
				async () => {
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
				},
			);

			// Blink reports an inherited `user-select` as the element's computed value, and reads `-webkit-user-select` as
			// an alias of `user-select`: the prefix Safari needs is not seen here.
			it("selects what was said and answered, their times, code and the draft; never the page, a message's or an answer's chrome; the cursor follows", async () => {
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
							// No inherited cursor: \`auto\` shows the text cursor exactly over what selects.
							cursor: getComputedStyle(answer.querySelector("[data-transcript-markdown] p")).cursor,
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
					cursor: "auto",
					page: "none",
					answer: "text",
					answerCode: "text",
					answerCodeCopy: "none",
					answerTime: "text",
					answerCopy: "none",
					said: "text",
					saidTime: "text",
					draft: "text",
					code: "text",
					buttonCode: "none",
				});
			});

			// Mario: a selection dragged past the transcript's edge lost the rows it scrolled out of view (the list dropped them
			// from the DOM). The mouse pressed on a message, then held below the scroller's lower edge: the browser scrolls the
			// list and the selection grows, over more than three viewports; it keeps every message from the first on, which
			// left the viewport long before, and a copy gives all of them.
			it("a selection dragged past the lower edge keeps every row it spans, and copies them all", async () => {
				const far = await w.session("Selected far");
				await w.writer(far, async (probe) => {
					for (let i = 0; i < 60; i++)
						await probe.say(
							{ from: w.reader, text: `Selected message ${i}: the build fails on CI but not here.` },
							context,
						);
				});
				await w.show(far);
				await w.shows("[data-composer]");
				await loadAll(w.page.browser);
				await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = 300`);
				const list = await rested(w);
				// The first message wholly in view: the drag starts at its text's start.
				const start = await read<{ x: number; y: number; text: string; bottom: number }>(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						const box = s.getBoundingClientRect();
						const said = [...s.querySelectorAll("[data-transcript-user] p")].find((p) => { const r = p.getBoundingClientRect(); return r.top > box.top + 40 && r.bottom < box.bottom - 80; });
						const range = document.createRange();
						range.setStart(said.firstChild, 0);
						range.setEnd(said.firstChild, 1);
						const r = range.getBoundingClientRect();
						return { x: r.left + 1, y: r.top + r.height / 2, text: said.textContent, bottom: box.bottom };
					})()`,
				);
				const browser = w.page.browser;
				const mouse = (type: string, x: number, y: number) =>
					browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
				await mouse("mousePressed", start.x, start.y);
				await mouse("mouseMoved", start.x + 20, start.y + 10);
				// Held below the lower edge (moved a pixel a frame, as a hand does): the browser scrolls the list meanwhile.
				const below = start.bottom + 24;
				let top = list.top;
				for (let i = 0; i < 600 && top - list.top < 3 * list.client; i++) {
					await mouse("mouseMoved", start.x + 40 + (i % 2), below);
					await frames(browser, 1);
					top = await read<number>(w, `document.querySelector("[data-transcript-scroller]").scrollTop`);
				}
				await browser.call("Input.dispatchMouseEvent", {
					type: "mouseReleased",
					x: start.x + 40,
					y: below,
					button: "left",
					buttons: 0,
					clickCount: 1,
				});
				assert.ok(top - list.top >= 3 * list.client, `the drag scrolled the list: ${list.top} to ${top}`);
				// Every message from the first to the last in view now, in the selection.
				const spanned = await read<{ first: number; last: number; missing: string[]; selected: string }>(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						const box = s.getBoundingClientRect();
						const said = [...s.querySelectorAll("[data-transcript-user] p")];
						const first = said.findIndex((p) => p.textContent === ${JSON.stringify(start.text)});
						const last = said.findLastIndex((p) => p.getBoundingClientRect().bottom < box.bottom - 40);
						const selected = getSelection().toString();
						const missing = said.slice(first, last + 1).map((p) => p.textContent).filter((text) => !selected.includes(text));
						return { first, last, missing, selected };
					})()`,
				);
				assert.ok(spanned.first >= 0, "the first message is still drawn");
				assert.ok(spanned.last - spanned.first >= 6, `messages spanned: ${spanned.first} to ${spanned.last}`);
				assert.deepEqual(spanned.missing, [], "every message spanned is selected");
				// The copy (the browser's own: no chip in these rows) reads the same selection.
				await read(
					w,
					`(document.addEventListener("copy", () => { window.copied = getSelection().toString(); }, { once: true }), true)`,
				);
				await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "c", commands: ["copy"] });
				await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "c" });
				await browser.wait("window.copied !== undefined");
				assert.equal(
					await read<string>(w, "window.copied"),
					spanned.selected,
					"the copy holds the whole selection",
				);
				await read(w, "(getSelection().removeAllRanges(), true)");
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

			// The phone's answer foot: Copy and Quote drawn over each other once (the touch rules assumed larger buttons);
			// then 48px squares with 20px icons, too big (Mario): Elanor's size, the finger's target unseen around each.
			it(
				"on a touch screen the answer's Copy and Quote stand side by side, each a finger's target, on top",
				{ skip: look.viewport.phone ? false : "a touch screen's rule" },
				async () => {
					await w.show(deploy);
					await w.shows('[data-transcript-answer="final"] [data-transcript-quote]');
					const foot = await read<
						{
							label: string | null;
							box: number[];
							hit: string | null | undefined;
							reach: (string | null | undefined)[];
						}[]
					>(
						w,
						// The foot's buttons, not a code block's Copy in the answer above it.
						`[...[...document.querySelectorAll('[data-transcript-answer="final"]')].at(-1).querySelectorAll("button")]
							.filter((button) => button.closest("[data-code-snippet]") === null)
							.map((button) => {
								button.scrollIntoView({ block: "center" });
								const r = button.getBoundingClientRect();
								const at = (dy) => document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2 + dy)?.closest("button")?.getAttribute("aria-label");
								return { label: button.getAttribute("aria-label"), box: [r.x, r.y, r.width, r.height],
									hit: at(0), reach: [at(-22), at(22)] };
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
						assert.ok(each.box[2]! < 44, `Elanor's size, not a finger's square: ${JSON.stringify(each)}`);
						assert.equal(each.hit, each.label, `a tap at its middle lands on it: ${JSON.stringify(each)}`);
						assert.deepEqual(
							each.reach,
							[each.label, each.label],
							`a finger's target, 44px tall at least: ${JSON.stringify(each)}`,
						);
					}
				},
			);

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

			// Rail search's Back to an entry at the end (coding's `rail-search.test.ts`): the Share line came into the dock
			// after the list settled at its end, and its room at the end (`--transcript-dock-overlap`, the rows box's
			// padding) grew the content with no size change of the rows box's content, which left the end 40 px below.
			it("follows its end as the room at its end grows (the dock's line coming in)", async () => {
				await w.show(deploy);
				await w.shows("[data-transcript-answer]");
				await frames(w.page.browser, 4);
				assert.equal((await scrolled(w.page.browser)).atEnd, true, "settled at the end");
				const list = `document.querySelector("[data-transcript-scroller]").parentElement`;
				try {
					await read(w, `${list}.style.setProperty("--transcript-dock-overlap", "40px")`);
					await frames(w.page.browser, 5);
					const grown = await scrolled(w.page.browser);
					assert.equal(
						grown.atEnd,
						true,
						`room at the end grown: the end ${grown.height - grown.top - grown.client} px below the viewport`,
					);
				} finally {
					await read(w, `${list}.style.removeProperty("--transcript-dock-overlap")`);
				}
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
				const session = await seeded("Painted");
				const id = await beforeLoad(w.page.browser, PAINTED_GAPS);
				await showCounting(w, session);
				await settled(w);
				assert.deepEqual(await shortFrames(w), [], "opening: frames short of the end (px)");
				const before = new Set((await scrolled(w.page.browser)).rows.map((row) => row.key));
				// The pointer on the composer, off the rows: a desktop case before left it where the last answer's code
				// opens, and a row the list moves from under a still pointer renders its hover state (the code's scroll
				// area hides its bar), which is no new entry's cost.
				const field = await read<{ x: number; y: number }>(
					w,
					`(() => { const r = document.querySelector("[data-composer] [data-message]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
				);
				await w.page.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...field });
				await frames(w.page.browser, 2);
				await read(w, "(window.rowRenders = {}, window.rowUpdates = {}, window.paintedGaps = [])");
				await w.writer(session, (probe) => probe.say({ from: w.reader, text: "one new entry" }, context));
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
					`for (const key of Object.keys(localStorage)) if (key.includes(":pi.transcript.draft:")) localStorage.removeItem(key)`,
				);
				await read(w, "(window.paintedGaps = [], window.paintedHeights = [])");
				// Deltas a few frames apart, so the answer grows in frames of its own (unpaced, one or two).
				const painted = LONG.replaceAll("Paragraph", "Painted paragraph");
				await w.writer(session, (probe) => probe.stream({ text: painted, deltas: 30, every: 50 }, context));
				await w.page.browser.wait(`document.body.textContent.includes("Painted paragraph 23")`);
				await frames(w.page.browser, 10);
				const heights = await read<number[]>(w, "window.paintedHeights");
				const grew = heights.filter((height, i) => i > 0 && height > heights[i - 1]!).length;
				assert.ok(grew >= 8, `streaming: the answer grew in frames of its own (${grew})`);
				assert.deepEqual(await shortFrames(w), [], "streaming: frames short of the end (px)");
				await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
			});

			it("a streamed answer renders its own row once per frame at most, and no committed row", async () => {
				// End with a committed answer. The seed ends in tool calls: without another case's answer,
				// their activity line becomes the new run's and is supposed to render when the run starts.
				const session = await w.session("Stream renders");
				await w.writer(session, async (probe) => {
					await probe.seed({ from: w.reader, count: 120 }, context);
					await probe.stream({ text: "Build checked.", deltas: 1 }, context);
				});
				await showCounting(w, session);
				// Settled first (measured, any earlier page in): what streaming renders is counted, not the opening's.
				await settled(w);
				const before = new Set((await scrolled(w.page.browser)).rows.map((row) => row.key));
				await read(
					w,
					"(window.rowRenders = {}, window.rowUpdates = {}, window.rowMounts = {}, window.frameCount = 0)",
				);
				await w.writer(session, (probe) => probe.stream({ text: LONG, deltas: 500 }, context));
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
				await showCounting(w, run);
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

			it("follows the end; scrolled away it stays; the to-end button glides it back; a shorter row brings the end down", async () => {
				const session = await seeded("Follow");
				const id = await beforeLoad(w.page.browser, PAINTED_GAPS);
				await w.show(session);
				await w.writer(session, (probe) => probe.stream({ text: LONG, deltas: 20 }, context));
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
				await w.writer(session, (probe) => probe.say({ from: w.reader, text: "one more" }, context));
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
				// While the agent writes, a row replaced by a shorter one brings the end down: no blank below the rows.
				await w.writer(session, (probe) =>
					probe.stream({ text: `${LONG}\n\nHeld long.`, deltas: 4, commit: false }, context),
				);
				await w.page.browser.wait(`document.body.textContent.includes("Held long.")`);
				await frames(w.page.browser);
				await w.writer(session, (probe) => probe.stream({ text: "Short now.", deltas: 1, commit: false }, context));
				await w.page.browser.wait(`!document.body.textContent.includes("Held long.")`);
				await frames(w.page.browser);
				const short = await scrolled(w.page.browser);
				assert.equal(short.atEnd, true, "at the end, no blank below the rows");
				// While the answer grows again, no painted frame moves the rows down (the end follows it).
				await read(w, "(window.paintedGaps = [], window.paintedHeights = [], window.paintedTops = [])");
				const filling = `Short now.\n\n${LONG.replaceAll("Paragraph", "Filling paragraph").split("\n\n").slice(0, 10).join("\n\n")}`;
				await w.writer(session, (probe) =>
					probe.stream({ text: filling, deltas: 20, every: 50, commit: false }, context),
				);
				await w.page.browser.wait(`document.body.textContent.includes("Filling paragraph 9")`);
				await frames(w.page.browser, 4);
				const tops = await read<number[]>(w, "window.paintedTops");
				const down = tops.flatMap((top, i) => (i > 0 && top < tops[i - 1]! - 1 ? [tops[i - 1]! - top] : []));
				assert.deepEqual(down, [], "the answer grows: frames moving the rows down (px)");
				await w.writer(session, (probe) => probe.busy({ on: false }, context));
				await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: id });
			});

			it("stays at the end when a streamed answer commits at the same measured height", async () => {
				const session = await w.session("Streamed note");
				await w.show(session);
				const browser = w.page.browser;
				const startedAt = ids.epochMs(700);
				await w.writer(session, (probe) =>
					probe.stream({ text: LONG, deltas: 1, commit: false, startedAt }, context),
				);
				const row = `document.querySelector('[data-row-key="a:700"]')`;
				await browser.wait(`${row}?.textContent.includes("Paragraph 23")`);
				await browser.wait(
					`![...(CSS.highlights.get("elanor-reveal-hidden") ?? [])].some(range => !range.collapsed)`,
				);
				// Keep the wrapper at the same measured height so a ResizeObserver callback for it cannot hide a jump.
				const measured = await browser.evaluate<number>(`(() => {
					const row = ${row};
					const height = row.getBoundingClientRect().height;
					row.style.blockSize = height + "px";
					return height;
				})()`);
				assert.ok(measured > 100, "the streamed text has a measured height");
				await frames(browser);
				await w.writer(session, (probe) =>
					probe.slot(
						{ tool: "lookup", what: "pwd", status: "running", output: "", text: LONG, startedAt },
						context,
					),
				);
				await browser.wait(`${row}?.dataset.scrollAnchor.startsWith("entry:")`);
				await frames(browser, 4);
				assert.equal(await browser.evaluate<number>(`${row}.getBoundingClientRect().height`), measured);
				assert.equal((await scrolled(browser)).atEnd, true, "still at the end");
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

			// Seen in the macOS app: the foot of the last answer cut off, the list following the end, no to-end button. A
			// flick down at the end bounces (Safari's rubber band); the answer's foot arrived meanwhile and the list pinned
			// the new end, then the bounce settled at the end it started from: a scroll neither the reader's (their move had
			// ended) nor the list's, which the list let stand, as nothing grew after it. Here the bounce's scroll is a
			// script's, after a growth the list pinned.
			it("a scroll neither the reader's nor its own, off the end it follows, is pinned back", async () => {
				const bounce = await w.session("Bounce");
				await w.writer(bounce, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(bounce);
				await w.shows("[data-composer]");
				assert.equal((await rested(w)).atEnd, true, "at the end");
				await read(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						const rows = s.querySelectorAll("[data-row-key]");
						const last = rows[rows.length - 1];
						window.oldEnd = s.scrollHeight - s.clientHeight;
						const foot = document.createElement("div");
						foot.style.blockSize = "48px";
						last.append(foot);
					})()`,
				);
				await frames(w.page.browser);
				assert.equal((await scrolled(w.page.browser)).atEnd, true, "the growth followed");
				await read(w, `document.querySelector("[data-transcript-scroller]").scrollTop = window.oldEnd`);
				const after = await rested(w);
				assert.equal(await read(w, TO_END_SHOWN), false, "still following the end");
				assert.equal(after.atEnd, true, `back at the end (${after.height - after.client - after.top} px short)`);
			});

			// Seen in the macOS app: a slow scroll up from just short of the end jittered. The wheel event left the end, the
			// scroll it made still read as at the end (within 4 px), so the list followed the end again and pinned it, under
			// the reader's move; every step of the move did both.
			it("a reader's small move up near the end leaves the end", async () => {
				const small = await w.session("Small move up");
				await w.writer(small, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(small);
				await w.shows("[data-composer]");
				assert.equal((await rested(w)).atEnd, true, "at the end");
				const top = await read<number>(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						s.dispatchEvent(new WheelEvent("wheel", { deltaY: -2 }));
						s.scrollTop -= 2;
						return s.scrollTop;
					})()`,
				);
				await frames(w.page.browser, 3);
				assert.equal((await scrolled(w.page.browser)).top, top, "the list stayed where the reader moved it");
				assert.equal(await read(w, TO_END_SHOWN), true, "away from the end");
			});

			// Opus, step 4 review (must 1): any scroll of the reader's short of the end left it, a scroll down too, and the
			// end held back under the gesture grew away from small momentum steps: the list stopped following.
			it("a wheel turned down short of an end that grows meanwhile keeps following it", async () => {
				const down = await w.session("Wheel down");
				await w.writer(down, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(down);
				await w.shows("[data-composer]");
				assert.equal((await rested(w)).atEnd, true, "at the end");
				const grow = `(() => { const page = document.querySelector("[data-probe-page]"); const last = [...document.querySelectorAll("[data-transcript-scroller] [data-row-key]")].at(-1); last.style.paddingBottom = (Number.parseFloat(last.style.paddingBottom || "0") + 30) + "px"; return true; })()`;
				for (let i = 0; i < 8; i++) {
					await read(w, grow);
					await wheel(w.page.browser, 3);
					await frames(w.page.browser, 1);
				}
				// The pin waits for the wheel's scroll to settle, then the end is followed again.
				await w.page.browser.wait(
					`(() => { const s = document.querySelector("[data-transcript-scroller]"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
				);
				assert.equal(await read(w, TO_END_SHOWN), false, "no to-end button");
			});

			// Opus, step 4 review (should 5): a scroll up of no input of the reader's (find in page, a focused row brought
			// into view) was undone by the next pin.
			it("a scroll up without the reader's input (a row brought into view) leaves the end", async () => {
				const into = await w.session("Into view");
				await w.writer(into, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
				await w.show(into);
				await w.shows("[data-composer]");
				assert.equal((await rested(w)).atEnd, true, "at the end");
				await read(
					w,
					`(document.querySelectorAll("[data-transcript-scroller] [data-row-key]")[1].scrollIntoView(), true)`,
				);
				await w.page.browser.wait(TO_END_SHOWN);
				await read(
					w,
					`([...document.querySelectorAll("[data-transcript-scroller] [data-row-key]")].at(-1).style.paddingBottom = "200px", true)`,
				);
				const after = await rested(w);
				assert.equal(after.atEnd, false, "stayed where the row was brought into view");
			});

			// Opus, step 4 review (should 6): a jump drew its rows a frame late (the range's render ran after the paint),
			// painting a viewport of blank.
			it("a jump far from the drawn rows draws them in the frame of its scroll", async () => {
				const jump = await w.session("Jump drawn");
				await w.writer(jump, (probe) => probe.seed({ from: w.reader, count: 120 }, context));
				await w.show(jump);
				await w.shows("[data-composer]");
				await rested(w);
				const drawn = await read<number>(
					w,
					`new Promise((resolve) => {
						const s = document.querySelector("[data-transcript-scroller]");
						s.addEventListener("scroll", () => requestAnimationFrame(() => {
							const box = s.getBoundingClientRect();
							resolve([...s.querySelectorAll("[data-row-key]")].filter((row) => { const r = row.getBoundingClientRect(); return r.bottom > box.top && r.top < box.bottom; }).length);
						}), { once: true });
						s.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
						s.scrollTop = Math.round(s.scrollHeight / 3);
					})`,
				);
				assert.ok(drawn > 0, "rows in the viewport in the frame of the jump");
			});

			// Mario, on Android Chrome (2026-12-17): scrolling up slowly from the end past a subagent's report, the transcript
			// flickered for a frame (a run going on or not); and again as the keyboard went down there. Long messages and
			// reports fold under Show more: drawn above the reader, a row is measured whole, then folded. Every painted frame
			// the rows move by the scroll's step at most, and none is blank; the keyboard going down moves no row (the
			// viewport grows below them). Not yet seen here: Chromium's touch scrolling on a phone isn't this one's.
			for (const streaming of [false, true])
				it(
					`a slow scroll up past folded messages and reports${streaming ? " while an answer streams" : ""}, and the keyboard going down, move the rows only by the scroll`,
					{ skip: !look.viewport.phone },
					async () => {
						const folded = await w.session(`Folded${streaming ? ", streaming" : ""}`);
						const long = Array.from({ length: 40 }, (_, i) => `Line ${i} of a long message about the list.`).join(
							"\n",
						);
						await w.writer(folded, async (probe) => {
							for (let i = 0; i < 6; i++) {
								await probe.seed({ from: w.reader, count: 8 }, context);
								await probe.say({ from: w.reader, text: `${long}\n(${i})` }, context);
								await probe.seed({ from: w.reader, count: 4 }, context);
								await probe.say({ from: REPORTER, text: `${REPORT}\n(${i})` }, context);
							}
							await probe.seed({ from: w.reader, count: 8 }, context);
						});
						await w.show(folded);
						await w.shows("[data-composer]");
						await rested(w);
						// An answer streams in at the end meanwhile (the reader scrolls while a turn runs).
						const streamed = streaming
							? w.writer(folded, (probe) =>
									probe.stream(
										{ text: LONG, deltas: 300, every: 40, commit: false, startedAt: ids.epochMs(Date.now()) },
										context,
									),
								)
							: Promise.resolve();
						if (streaming) await w.shows("[data-transcript-answer]");
						try {
							await frames(w.page.browser, 3);
							await read(w, PAINTED_MOVES);
							const top = (): Promise<number> =>
								read<number>(w, `document.querySelector("[data-transcript-scroller]").scrollTop`);
							// Slowly up past them, a small step a frame (a wheel: Chromium here scrolls no synthesized touch).
							for (let i = 0; i < 40; i++) {
								await wheel(w.page.browser, -15);
								await frames(w.page.browser, 1);
							}
							const before = await read<number>(w, "window.wheelTop");
							assert.ok(before - (await top()) >= 400, `the list scrolled up: ${before} to ${await top()}`);
							await rested(w);
							const scrolling = await read<number[]>(w, "window.paintedMoves");
							assert.equal(await read<number>(w, "window.paintedBlank"), 0, "no blank frame while scrolling");
							assert.ok(
								scrolling.every((move) => move >= -1 && move <= 24),
								`the rows moved by the scroll only: ${JSON.stringify(scrolling.filter((move) => move < -1 || move > 24))}`,
							);
							// The keyboard up there, brought up by a tap on the composer (a touch with no scroll), then going down as a
							// phone's does, over a few frames: the viewport grows below the rows.
							const field = await w.page.browser.box("[data-composer] [contenteditable]");
							const tapped = { x: field.x + field.width / 2, y: field.y + field.height / 2 };
							await w.page.browser.call("Input.dispatchTouchEvent", {
								type: "touchStart",
								touchPoints: [tapped],
							});
							await w.page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
							await w.page.browser.size({ ...look.viewport, height: 480 });
							await w.page.browser.wait("visualViewport.height === 480");
							await rested(w);
							await read(w, "(window.paintedMoves = [], window.paintedBlank = 0)");
							for (const height of [540, 600, 660, 720, 780, look.viewport.height]) {
								await w.page.browser.size({ ...look.viewport, height });
								await frames(w.page.browser, 1);
							}
							await w.page.browser.wait(`visualViewport.height === ${look.viewport.height}`);
							await rested(w);
							const closing = await read<number[]>(w, "window.paintedMoves");
							assert.equal(
								await read<number>(w, "window.paintedBlank"),
								0,
								"no blank frame as the keyboard went down",
							);
							assert.ok(
								closing.every((move) => Math.abs(move) <= 1),
								`no row moved as the keyboard went down: ${JSON.stringify(closing)}`,
							);
						} finally {
							await streamed;
						}
					},
				);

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

			it("shows no outline after a press on its text and a key", async () => {
				const pressed = await w.session("Pressed list");
				await w.writer(pressed, (probe) => probe.stream({ text: "Press here.", deltas: 1 }, context));
				await w.show(pressed);
				const b = w.page.browser;
				await b.click("[data-transcript-scroller] [data-transcript-answer] p");
				await b.enter();
				// `keyed`: the browser would draw its own ring there (a press alone draws none, a key after it does).
				assert.deepEqual(
					await read(
						w,
						`(() => { const list = document.querySelector("[data-transcript-scroller]");
							return { keyed: list.matches(":focus-visible"), outline: getComputedStyle(list).outlineStyle }; })()`,
					),
					{ keyed: true, outline: "none" },
				);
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
				// The room between the last row's bottom and the content's end.
				const blank = await read<number>(
					w,
					`(() => { const s = document.querySelector("[data-transcript-scroller]"); const last = [...s.querySelectorAll("[data-row-key]")].at(-1); return s.getBoundingClientRect().top + s.scrollHeight - s.scrollTop - last.getBoundingClientRect().bottom; })()`,
				);
				assert.ok(
					blank <= 1,
					`no blank below the rows: scrollHeight ${state.height}, ${blank} px below the last row`,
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

			it(
				"shows text as it streams under reduced motion and the footer without a fade on completion",
				{ skip: look.viewport.phone === true },
				async () => {
					const reduced = await w.session("Reduced");
					await w.show(reduced);
					await w.page.browser.call("Emulation.setEmulatedMedia", {
						features: [{ name: "prefers-reduced-motion", value: "reduce" }],
					});
					try {
						await w.writer(reduced, async (probe) => {
							await probe.say({ from: w.reader, text: "answer slowly" }, context);
							await probe.busy({ on: true }, context);
						});
						await w.shows("[data-transcript-working]");
						const startedAt = ids.epochMs(Date.now());
						const answer = `document.querySelector("[data-transcript-answer] [data-transcript-markdown]")`;
						for (const text of ["Half of the answer,", "Half of the answer, still streaming."]) {
							await w.writer(reduced, (probe) =>
								probe.stream({ text, startedAt, deltas: 1, commit: false }, context),
							);
							await w.page.browser.wait(`${answer}?.textContent === ${JSON.stringify(text)}`);
							assert.ok(
								await read(
									w,
									`![...(CSS.highlights.get("elanor-reveal-hidden") ?? [])].some((range) => !range.collapsed)`,
								),
								"no hidden letters while streaming",
							);
							await w.page.browser.wait(
								`${answer}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
							);
							assert.ok(await w.gone("[data-transcript-answer-foot]"), "no footer before completion");
						}
						await w.writer(reduced, (probe) =>
							probe.stream(
								{ text: "Half of the answer, still streaming. Now whole.", startedAt, deltas: 1 },
								context,
							),
						);
						await w.page.browser.wait(`document.querySelector("[data-revealing]") === null`);
						await w.shows('[data-transcript-answer="final"] button');
						const foot = `document.querySelector("[data-transcript-answer-foot][data-arrived]")`;
						assert.ok(
							await read(w, `${foot}.closest("[data-handover]") !== null`),
							"the answer replaced the waiting line",
						);
						assert.equal(await read(w, `getComputedStyle(${foot}).animationName`), "none", "no footer fade");
						assert.ok(
							await read(w, `${foot}.checkVisibility({ visibilityProperty: true, opacityProperty: true })`),
						);
					} finally {
						await w.page.browser.call("Emulation.setEmulatedMedia", { features: [] });
					}
				},
			);

			// Max's Ticker spec, "A shorter thought after a longer one" and "The turn is over".
			it("keeps a longer thought's room in its line until the run is over, then the end comes down", async () => {
				const kept = await w.session("Kept");
				await w.show(kept);
				await w.writer(kept, async (probe) => {
					await probe.say({ from: w.reader, text: "think long" }, context);
					await probe.call({ tool: "bash", what: "pwd", result: "/home" }, context);
				});
				const thought = `document.querySelector("[data-transcript-thought]")`;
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
				// A shorter thought (the next answer's) takes its place: the thought keeps its room, nothing moves.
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
				assert.ok(
					Math.abs((await read<number>(w, `${line}.getBoundingClientRect().top`)) - lineTop) <= 1,
					"the line stays",
				);
				assert.equal(short.atEnd, true);
				// The run is over: the thought goes with its room, the end coming down with it.
				await w.writer(kept, (probe) => probe.busy({ on: false }, context));
				await w.page.browser.wait(`${thought} === null`);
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

			// The DOM's one bound (`TRIM_PAST` in `list/plain-list.tsx`, 100): back at the end and at rest, the list goes back
			// to its newest `KEEP_ROWS` (30), never letting go of the rows a selection holds, and scrolling up draws them again.
			it("back at the end lets go of the oldest rows but those selected, and draws them again scrolling up", async () => {
				const big = await w.session("Two thousand");
				await w.writer(big, (probe) => probe.seed({ from: w.reader, count: 2000 }, context));
				await w.show(big);
				await loadAll(w.page.browser);
				const all = (await scrolled(w.page.browser)).rows.length;
				assert.ok(all > 500, `every loaded row drawn: ${all}`);
				// A selection in a row near the start: it stays drawn, and the rows after it.
				const held = await read<string>(
					w,
					`(() => { const rows = document.querySelectorAll("[data-transcript-scroller] [data-row-key]"); const row = rows[20]; getSelection().selectAllChildren(row); return row.dataset.rowKey; })()`,
				);
				await backToTheEnd(w.page.browser);
				// The scroll can settle before the trim. Check the selection only once the rows above it went.
				await w.page.browser.wait(
					`document.querySelectorAll('[data-transcript-scroller] [data-row-key]').length < ${all}`,
				);
				assert.equal(
					await read(w, `document.querySelector('[data-row-key="${held}"]') !== null`),
					true,
					"the selected row kept",
				);
				await read(w, "(getSelection().removeAllRanges(), true)");
				// The next rest at the end lets go.
				await wheel(w.page.browser, 50);
				await w.page.browser.wait(
					`document.querySelectorAll('[data-transcript-scroller] [data-row-key]:not([data-row-key="edge"])').length <= 30`,
				);
				const end = await scrolled(w.page.browser);
				assert.ok(end.atEnd, "still at the end");
				assert.equal(
					await read(w, `document.querySelector('[data-row-key="${held}"]') === null`),
					true,
					"the old rows left",
				);
				// Up to the start again: drawn a step at a time, then the start.
				await loadAll(w.page.browser);
				assert.equal((await scrolled(w.page.browser)).rows.length, all, "every row drawn again");
			});

			it(`keeps the first visible row in place as an earlier page arrives`, async () => {
				const long = await w.session(`Anchored`);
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
			});

			// Seen live: a flick to the top of the loaded rows ran on to the conversation's start, page after page. The edge row
			// was the row kept in place (it stays first as an earlier page arrives below it), and Chromium keeps no anchor at
			// the first pixel: the reader stayed at the top of each new page, which asked for the next one.
			it(`a reader at the top of the loaded rows keeps their place as an earlier page arrives`, async () => {
				const long = await w.session(`At the top`);
				await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
				await w.show(long);
				await frames(w.page.browser, 3);
				await gateFrames(w.page, '"descending"');
				const before = await toTheLoadedStart(w);
				const first = before.rows.find((row) => row.key !== "edge" && row.top >= 0)!;
				await releaseFrames(w.page);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
				);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-scroller] [data-selectable]").style.transform === ""`,
				);
				const after = await rested(w);
				const kept = after.rows.find((row) => row.key === first.key);
				assert.ok(
					kept !== undefined && Math.abs(kept.top - first.top) <= 1,
					`the first visible row kept its place (${first.top} px, then ${kept?.top ?? "not drawn"})`,
				);
				assert.ok(
					after.top - before.top > after.client,
					`scrolled down by the page that arrived: ${before.top} px, then ${after.top} px`,
				);
			});

			// Mario, on Android Chrome: scrolling up, the list jumped, and at times loaded page after page to the conversation's
			// start. A window starting inside a run draws the run's row first, keyed after the edge (`act:edge`); an earlier
			// page brings the run's earlier steps and the row before it, so the run's row takes another key and leaves the DOM.
			// Kept as the reader's place, it was lost: nothing kept the reader's place, so they stayed at the top of the new page,
			// which asked for the next. The rows after it keep the place.
			it("a reader at the top of the loaded rows, a run's row first, keeps their place as an earlier page arrives", async () => {
				const long = await w.session("Long runs");
				// Runs of 44 entries in each 50 (a page): most pages start inside a run, and bring its start.
				await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 1225, callsPerTurn: 10 }, context));
				await w.show(long);
				await frames(w.page.browser, 3);
				const edge = `document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge`;
				const runFirst = `document.querySelector('[data-row-key="edge"] + [data-row-key="act:edge"]') !== null`;
				// Up to the top, an earlier page held, until the window starts inside a run (else the page is let in).
				let before: Scrolled | undefined;
				for (let i = 0; i < 20 && before === undefined; i++) {
					await gateFrames(w.page, '"descending"');
					const atTop = await toTheLoadedStart(w);
					if (await read<boolean>(w, runFirst)) before = atTop;
					else {
						await releaseFrames(w.page);
						await w.page.browser.wait(`${edge} !== "loading"`);
						await rested(w);
					}
				}
				assert.ok(before !== undefined, "the window starts inside a run");
				const kept = before.rows.find((row) => row.key !== "edge" && row.key !== "act:edge" && row.top >= 0)!;
				const run = await read<string>(
					w,
					`document.querySelector('[data-row-key="act:edge"]').dataset.scrollAnchor`,
				);
				await releaseFrames(w.page);
				await w.page.browser.wait(`${edge} !== "loading"`);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-scroller] [data-selectable]").style.transform === ""`,
				);
				const after = await rested(w);
				const now = after.rows.find((row) => row.key === kept.key);
				assert.ok(
					now !== undefined && Math.abs(now.top - kept.top) <= 1,
					`the row after the run's kept its place (${kept.top} px, then ${now?.top ?? "not drawn"})`,
				);
				assert.ok(
					after.top - before.top > after.client,
					`scrolled down by the page that arrived: ${before.top} px, then ${after.top} px`,
				);
				assert.notEqual(
					await read<string>(w, `document.querySelector('[data-scroll-anchor="${run}"]').dataset.rowKey`),
					"act:edge",
					"the run's row took another key (the run before it took its key)",
				);
			});

			// The list review (Astra's probe): a jump from the end lands in rows not drawn yet, and an earlier page arriving
			// moved the reader to another row. The rows above are drawn as the reader nears them, each kept by the browser.
			it("a jump near the loaded start keeps its first row as more rows are drawn and an earlier page arrives", async () => {
				const long = await w.session("Jumped");
				await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
				await w.show(long);
				await w.shows("[data-composer]");
				await rested(w);
				await gateFrames(w.page, '"descending"');
				// A reader's jump (a key, as Home or a scroll bar's), a viewport and a half below the top.
				await read(
					w,
					`(() => {
						const s = document.querySelector("[data-transcript-scroller]");
						s.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp" }));
						s.scrollTop = Math.round(s.clientHeight * 1.5);
						return true;
					})()`,
				);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge === "loading"`,
				);
				const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
				await releaseFrames(w.page);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
				);
				const after = await rested(w);
				const kept = after.rows.find((row) => row.key === before.key);
				assert.ok(
					kept !== undefined && Math.abs(kept.top - before.top) <= 1,
					`the first visible row kept its place (${before.top} px, then ${kept?.top ?? "not drawn"})`,
				);
			});

			// Mario, on the live site: scrolling up to the top stopped the view with React's "Maximum update depth
			// exceeded". An answer far taller than its estimate (many short paragraphs) came into the range above the
			// viewport: the browser's anchor moved the scroll position by the difference, so the range placed against the
			// estimate dropped the row, whose leaving moved the position back, and so on within one commit. A row is
			// measured in the commit that draws it.
			it(`scrolling up past a row far taller than its estimate draws each step and reaches the top`, async () => {
				const tall = await w.session(`Tall answer,`);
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
			});

			// Astra, round 1 (must 2): with a finger down, the held correction was left out of the row's place.
			it("keeps the first visible row in place while a finger is down, and after it lifts", async () => {
				const long = await w.session("Anchored, touched");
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
				// Lifted without a scroll (no `scrollend` comes): the held correction is written once the gesture settles.
				await read(w, `document.querySelector("[data-transcript-scroller]").dispatchEvent(new Event("touchend"))`);
				await w.page.browser.wait(
					`document.querySelector("[data-transcript-scroller] [data-selectable]").style.transform === ""`,
				);
				const lifted = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
				assert.ok(
					lifted !== undefined && Math.abs(lifted.top - before.top) <= 1,
					`the first visible row kept its place once the finger lifted (${before.top} px, then ${lifted?.top ?? "not drawn"})`,
				);
			});

			// WebKit has scroll anchoring from 27 on, but a finger caught on a glide sends no touch event and, once it moves,
			// undoes the anchoring of the rows drawn above meanwhile: the reader was thrown up by their height, again and again,
			// to the conversation's start (seen on iOS 27.2). Chromium's anchoring does no such thing, so what is checked is the
			// rule: told it is WebKit, the list stands on its end with the anchoring off, and rows come above with no write (no row
			// skipped off screen, as in WebKit).
			it("in WebKit, stands on its end instead of the browser's anchoring: rows drawn above an unheard finger write no position", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("WebKit");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					const drawn = (await rested(w)).rows.length;
					assert.deepEqual(
						await read(
							w,
							`(() => { const s = document.querySelector("[data-transcript-scroller]"); return [s.dataset.reversed, getComputedStyle(s).overflowAnchor]; })()`,
						),
						["", "none"],
						"standing on its end, the browser's anchoring off",
					);
					// The reader's move with no touch event before it, near the top of the drawn rows; then every write counted.
					const before = await read<{ key: string; top: number }>(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); const box = s.getBoundingClientRect();
							s.scrollTop = s.clientHeight - s.scrollHeight + 600;
							const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"); window.scrollWrites = 0;
							Object.defineProperty(s, "scrollTop", { get: () => own.get.call(s), set: (to) => { window.scrollWrites++; own.set.call(s, to); }, configurable: true });
							const row = [...s.querySelectorAll("[data-row-key]")].find((e) => e.dataset.rowKey !== "edge" && e.getBoundingClientRect().bottom > box.top);
							return { key: row.dataset.rowKey, top: row.getBoundingClientRect().top - box.top }; })()`,
					);
					await w.page.browser.wait(
						`document.querySelectorAll("[data-transcript-scroller] [data-row-key]").length > ${drawn}`,
					);
					const after = (await rested(w)).rows.find((row) => row.key === before.key);
					assert.ok(
						after !== undefined && Math.abs(after.top - before.top) <= 1,
						`the reader's row kept its place as rows came above it (${before.top} px, then ${after?.top ?? "not drawn"})`,
					);
					assert.equal(await read<number>(w, "window.scrollWrites"), 0, "with no write");
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// iOS, traced: as a block of a growing answer is swapped for another, WebKit clamps the position up by two lines in
			// the same commit, the heights before and after the same. Read as the reader leaving, the list stopped following
			// with nobody touching it (#13888). Made here: Chromium doesn't.
			it("in WebKit, keeps following a growing answer the browser moved up by a little, and lets a find in page leave it", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Clamped");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					await w.writer(long, (probe) => probe.busy({ on: true }, context));
					// Past the time in which a move counts as the last layout's (`SETTLE_MS`: a lower bound).
					const moved = (by: string) =>
						read(
							w,
							`new Promise((resolve) => setTimeout(() => { const s = document.querySelector("[data-transcript-scroller]"); s.scrollTop -= ${by}; resolve(true); }, 300))`,
						);
					await rested(w);
					await moved("48");
					const followed = await rested(w);
					assert.equal(followed.atEnd, true, "at the end again");
					assert.equal(await read<boolean>(w, TO_END_SHOWN), false, "no to-end button");
					await moved("s.clientHeight");
					await w.page.browser.wait(TO_END_SHOWN);
					assert.equal((await rested(w)).atEnd, false, "a move by a view leaves the end");
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// Each write that kept the reader's row while an answer grew could meet their next touch: WebKit then showed the
			// old position for a frame or two, screens away. So nothing is written: what comes below hangs past the end the
			// scroller stands on, and scrolling down goes on into it.
			it("in WebKit, an answer growing below the reader moves nothing and writes nothing, also as rows come above; scrolling down reaches its end", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Hangs past the end");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const rows = `document.querySelectorAll("[data-transcript-scroller] [data-row-key]").length`;
					const hangs = `Number(document.querySelector("[data-transcript-scroller]").dataset.held ?? 0)`;
					await wheel(w.page.browser, -900);
					await w.page.browser.wait(TO_END_SHOWN);
					await rested(w);
					// The position's writes, counted from here on.
					await read(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop"); window.scrollWrites = 0;
							Object.defineProperty(s, "scrollTop", { get: () => own.get.call(s), set: (to) => { window.scrollWrites++; own.set.call(s, to); }, configurable: true }); return true; })()`,
					);
					const before = (await scrolled(w.page.browser)).rows.find(
						(row) => row.key !== "edge" && row.top + row.height > 0,
					)!;
					const drawn = await read<number>(w, rows);
					await w.writer(long, (probe) => probe.stream({ text: LONG, deltas: 20, commit: false }, context));
					await w.page.browser.wait(`${hangs} > 300`);
					const grown = (await rested(w)).rows.find((row) => row.key === before.key);
					assert.ok(
						grown !== undefined && Math.abs(grown.top - before.top) <= 1,
						`the reader's row kept its place as an answer grew below (${before.top} px, then ${grown?.top ?? "not drawn"})`,
					);
					await wheel(w.page.browser, -3000);
					await w.page.browser.wait(`${rows} > ${drawn}`);
					await rested(w);
					assert.equal(await read<number>(w, "window.scrollWrites"), 0, "no position written");
					// Chromium stops at what hangs past the end: it comes into reach as the scroll rests, for the next turn.
					for (let turns = 0; turns < 40 && (await read<boolean>(w, TO_END_SHOWN)); turns++) {
						await wheel(w.page.browser, 100_000);
						await frames(w.page.browser, 20);
					}
					await w.page.browser.wait(`!(${TO_END_SHOWN})`);
					assert.equal((await rested(w)).atEnd, true, "at the answer's end");
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// A partial answer several screens high gives way to a short one. By the next scroll event the list
			// must already have kept the row: the event itself takes the rows as they now stand.
			it("in WebKit, a long answer below is replaced by a short one under a finger", async () => {
				const browser = w.page.browser;
				const webkit = await beforeLoad(browser, AS_WEBKIT);
				try {
					const long = await seeded("A shorter answer");
					const at = ids.epochMs(Date.now() + 2_000_000);
					await w.writer(long, (probe) =>
						probe.stream({ text: LONG, deltas: 1, startedAt: at, commit: false }, context),
					);
					await w.show(long);
					await w.shows("[data-composer]");
					await browser.wait('document.body.textContent.includes("Paragraph 23:")');
					await rested(w);
					await wheel(browser, -2800);
					await browser.wait(TO_END_SHOWN);
					const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
					const s = `document.querySelector("[data-transcript-scroller]")`;
					await read(w, `${s}.dispatchEvent(new Event("touchstart"))`);
					await w.writer(long, (probe) =>
						probe.stream({ text: "Short now.", deltas: 1, startedAt: ids.epochMs(at + 1) }, context),
					);
					await browser.wait(
						`${s}.textContent.includes("Short now.") && !${s}.textContent.includes("Paragraph 23:")`,
					);
					await frames(browser);
					await read(w, `${s}.dispatchEvent(new Event("scroll"))`);
					const after = (await scrolled(browser)).rows.find((row) => row.key === before.key);
					assert.ok(
						after !== undefined && Math.abs(after.top - before.top) <= 1,
						`the reader's row stayed as the answer got shorter (${before.top} px, then ${after?.top ?? "not drawn"})`,
					);
					await read(w, `${s}.dispatchEvent(new Event("touchend"))`);
				} finally {
					await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// In WebKit one can scroll past 0 into the part that hangs there. Back at its end, the scroll event
			// of the list's last write cancelled its idle wait: it never counted from 0 again or trimmed old rows.
			for (const how of ["the final pin", "the to-end glide"]) {
				it(
					`in WebKit, counts from zero again after the last scroll of ${how}`,
					{ skip: look.viewport.phone },
					async () => {
						const browser = w.page.browser;
						const webkit = await beforeLoad(browser, AS_WEBKIT);
						try {
							await w.show(deploy);
							await w.shows("[data-composer]");
							await rested(w);
							await wheel(browser, -600);
							await browser.wait(TO_END_SHOWN);
							await rested(w);
							const s = `document.querySelector("[data-transcript-scroller]")`;
							await read(w, `void (${s}.firstElementChild.style.paddingBlockEnd = "1500px")`);
							await browser.wait(`Number(${s}.dataset.held) > 1400`);
							const end = await read<number>(w, `Number(${s}.dataset.held)`);
							assert.ok(Math.abs(end - 1500) <= 1, `1500 px past the end, got ${end}`);
							// Chromium stops at 0. Report WebKit's range and deliver each write's scroll after the write.
							const writes = await read<number[]>(
								w,
								`new Promise((resolve) => {
								const s = ${s};
								// End the earlier wheel before the glide: its own last scroll must be the one tested.
								s.dispatchEvent(new Event("touchstart"));
								s.dispatchEvent(new Event("touchend"));
								let top = s.scrollTop;
								const positions = [];
								// The idle wait, brought forward to the next task: after the write's scroll, unless cancelled.
								const start = window.setTimeout;
								window.setTimeout = (run, ms, ...args) => {
									if (ms !== 3000) return start(run, ms, ...args);
									window.setTimeout = start;
									const idle = start(run, 0, ...args);
									start(() => resolve(positions.slice(-2)), 0);
									return idle;
								};
								Object.defineProperties(s, {
									scrollHeight: { get: () => s.firstElementChild.offsetHeight },
									scrollTop: {
										get: () => top,
										set: (to) => {
											if (top === to) return;
											top = to;
											positions.push(to);
											queueMicrotask(() => s.dispatchEvent(new Event("scroll")));
										},
									},
								});
								if (${how === "the final pin"}) {
									s.dispatchEvent(new WheelEvent("wheel", { deltaY: 2100 }));
									// The last two pixels are the list's own write.
									top = ${end} - 2;
									s.dispatchEvent(new Event("scroll"));
								} else document.querySelector("${TO_END}").click();
							})`,
							);
							assert.deepEqual(writes, [end, 0], "one write back to zero after the last scroll");
							assert.equal(await read(w, `${s}.dataset.held`), undefined, "nothing left hanging");
						} finally {
							await browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
						}
					},
				);
			}

			// Under the reader's own move nothing is written, so what changes below them has to be held out at once: the next
			// scroll takes the rows as they then stand for theirs.
			it("in WebKit, a row leaving below and a lower viewport move no row under the reader's finger, nor once it lifts", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Shorter below");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					// Its own message last, so that the run's working line is a row of its own.
					await w.writer(long, (probe) => probe.say({ text: "Once more, please.", from: w.reader }, context));
					await w.writer(long, (probe) => probe.busy({ on: true }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const newest = `[...document.querySelectorAll("[data-transcript-scroller] [data-row-key]")].at(-1).dataset.rowKey`;
					await wheel(w.page.browser, -900);
					await w.page.browser.wait(TO_END_SHOWN);
					const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
					const still = async (what: string) => {
						const now = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
						assert.ok(
							now !== undefined && Math.abs(now.top - before.top) <= 1,
							`the reader's row kept its place ${what} (${before.top} px, then ${now?.top ?? "not drawn"})`,
						);
					};
					const finger = (type: string) =>
						read(w, `document.querySelector("[data-transcript-scroller]").dispatchEvent(new Event("${type}"))`);
					await finger("touchstart");
					const line = await read<string>(w, newest);
					await w.writer(long, (probe) => probe.busy({ on: false }, context));
					await w.page.browser.wait(`${newest} !== ${JSON.stringify(line)}`);
					await frames(w.page.browser, 3);
					await still("as the run's line left below");
					await w.page.browser.size({ ...look.viewport, height: look.viewport.height - 250 });
					await frames(w.page.browser, 4);
					// A scroll event meanwhile reads the rows anew.
					await finger("scroll");
					await still("as the viewport got lower");
					await finger("touchend");
					await rested(w);
					await still("once the finger lifted");
					await w.page.browser.size(look.viewport);
					await frames(w.page.browser, 4);
					await still("as the viewport came back");
				} finally {
					await w.page.browser.size(look.viewport);
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// What got shorter below the reader left room there, so that their row stays: coming down they must not end up in it.
			it("in WebKit, an answer that got much shorter below the reader moves nothing, and scrolling down stops at the last row", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Room below");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 60 }, context));
					await w.writer(long, (probe) =>
						probe.stream({ text: `${LONG}\n\n${LONG}`, deltas: 1, commit: false }, context),
					);
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					// Up over the whole answer, to the rows before it.
					await wheel(w.page.browser, -6000);
					await w.page.browser.wait(TO_END_SHOWN);
					const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
					// Once the wheel's scroll has settled for the list too (a lower bound).
					await read(w, "new Promise((resolve) => setTimeout(() => resolve(true), 400))");
					const height = `document.querySelector("[data-transcript-scroller]").firstElementChild.offsetHeight`;
					const was = await read<number>(w, height);
					await w.writer(long, (probe) => probe.stream({ text: "Done.", deltas: 1, commit: true }, context));
					await w.page.browser.wait(`${height} < ${was - 1000}`);
					const now = (await rested(w)).rows.find((row) => row.key === before.key);
					assert.ok(
						now !== undefined && Math.abs(now.top - before.top) <= 1,
						`the reader's row kept its place (${before.top} px, then ${now?.top ?? "not drawn"})`,
					);
					// The most room seen below the last row in any frame from here on.
					await read(
						w,
						`(() => { window.mostRoom = 0; const look = () => { const s = document.querySelector("[data-transcript-scroller]"); window.mostRoom = Math.max(window.mostRoom, s.getBoundingClientRect().bottom - s.firstElementChild.getBoundingClientRect().bottom); requestAnimationFrame(look); }; requestAnimationFrame(look); return true; })()`,
					);
					for (let turns = 0; turns < 12; turns++) {
						await wheel(w.page.browser, 900);
						await frames(w.page.browser, 4);
					}
					await w.page.browser.wait(`!(${TO_END_SHOWN})`);
					assert.equal((await rested(w)).atEnd, true, "at the end");
					const most = await read<number>(w, "window.mostRoom");
					assert.ok(most <= 2, `no room shown below the last row on the way (${most} px)`);
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// Every row drawn makes each frame dearer, and WebKit paints late then: a hard flick showed blank (#13531's list kept
			// every row passed). Rows are drawn around the reader only, wherever they are.
			it("in WebKit, draws only the rows around the reader: far up, coming down again, and back at the end while an answer grows", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Around the reader");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const rows = `document.querySelectorAll("[data-transcript-scroller] [data-row-key]").length`;
					const at = `document.querySelector("[data-transcript-scroller]").scrollTop`;
					await w.writer(long, (probe) => probe.stream({ text: LONG, deltas: 4, commit: false }, context));
					let most = 0;
					const turn = async (by: number) => {
						await wheel(w.page.browser, by);
						await frames(w.page.browser, 6);
						most = Math.max(most, await read<number>(w, rows));
					};
					// A flick past the rows that stand ready stops at their edge; the next ones come as it rests.
					for (let turns = 0; turns < 900 && (await read<number>(w, at)) > -40_000; turns++) await turn(-900);
					const up = await read<number>(w, at);
					assert.ok(up <= -40_000, `far up (${up} px)`);
					await rested(w);
					// Once still, the rows around the reader are drawn and the others gone; their row stays.
					await w.page.browser.wait(`${rows} < 260`);
					const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
					await frames(w.page.browser, 20);
					const still = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
					assert.ok(
						still !== undefined && Math.abs(still.top - before.top) <= 1,
						`the reader's row kept its place (${before.top} px, then ${still?.top ?? "not drawn"})`,
					);
					for (let turns = 0; turns < 10; turns++) await turn(900);
					assert.ok(most < 300, `never more than the rows around the reader (${most})`);
					await read(w, `document.querySelector("[data-transcript-to-end] button").click()`);
					await w.page.browser.wait(`!(${TO_END_SHOWN})`);
					await w.writer(long, (probe) =>
						probe.stream({ text: `${LONG}\n\n${LONG}`, deltas: 4, commit: true }, context),
					);
					assert.equal((await rested(w)).atEnd, true, "at the end, the answer followed");
					assert.ok((await read<number>(w, rows)) <= 102, "the rows from further up let go of");
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// WebKit counts the position a key glides to from the content's top: rows drawn above meanwhile moved the reader
			// by their height. They come once the glide is over.
			it("in WebKit, no rows are drawn above while a key's glide runs", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Paged by keys");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 300 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const rows = `document.querySelectorAll("[data-transcript-scroller] [data-row-key]").length`;
					await wheel(w.page.browser, -300);
					await rested(w);
					const drawn = await read<number>(w, rows);
					// A glide's first steps: a key, and a scroll a frame, far from the edge.
					const during = await read<number>(
						w,
						`new Promise((done) => { const s = document.querySelector("[data-transcript-scroller]"); let n = 0;
							s.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
							const step = () => { if (n++ === 12) return done(${rows}); s.scrollTop -= 4; requestAnimationFrame(step); }; step(); })`,
					);
					assert.equal(during, drawn, "none while it runs");
					await w.page.browser.wait(`${rows} > ${drawn}`);
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// The button draws the newest rows where those between were let go of: a selection made further up stays whole, its
			// rows drawn down to the end with it.
			it("in WebKit, the to-end button keeps a selection made far up, and the rows go once it is taken away", async () => {
				const webkit = await beforeLoad(w.page.browser, AS_WEBKIT);
				try {
					const long = await w.session("Selected far up");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const rows = `document.querySelectorAll("[data-transcript-scroller] [data-row-key]").length`;
					// Until rows below were let go of (the newest stay mounted out of sight).
					const gap = `document.querySelector("[data-transcript-scroller] [inert]") !== null`;
					for (let turns = 0; turns < 400 && !(await read<boolean>(w, gap)); turns++) {
						await wheel(w.page.browser, -900);
						await frames(w.page.browser, 6);
					}
					await rested(w);
					const chosen = await read<string>(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); const top = s.getBoundingClientRect().top;
							const rows = [...s.querySelectorAll("[data-row-key]")].filter((row) => !row.closest("[inert]"));
							const first = rows.findIndex((row) => row.getBoundingClientRect().bottom > top);
							const last = rows[first + 6]; getSelection().setBaseAndExtent(rows[first], 0, last, last.childNodes.length); return String(getSelection()); })()`,
					);
					assert.ok(chosen.length > 100, `rows selected (${chosen.length} characters)`);
					await read(w, `document.querySelector("[data-transcript-to-end] button").click()`);
					await w.page.browser.wait(`!(${TO_END_SHOWN})`);
					assert.equal((await rested(w)).atEnd, true, "at the end");
					assert.equal(await read<string>(w, "String(getSelection())"), chosen, "the selection whole");
					await read(w, "getSelection().removeAllRanges()");
					await wheel(w.page.browser, -40);
					await wheel(w.page.browser, 400);
					await w.page.browser.wait(`${rows} <= 100`);
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: webkit });
				}
			});

			// Safari before 27 has no scroll anchoring (and drops a position written while its scroll moves): there the
			// scroller stands on its end while nothing grows there (`list/edges.ts`), so an earlier page arriving above the
			// reader moves nothing, with no write, also with a finger down; while a run goes on it stands on its top, and it
			// turns at rest keeping the reader's row. Here Chromium's anchoring is off and every row laid out at its height,
			// as there (`NO_ANCHORING`).
			it("without the browser's anchoring, keeps the first visible row in place as an earlier page arrives under a finger, and as a run goes on", async () => {
				const style = await beforeLoad(w.page.browser, NO_ANCHORING);
				try {
					const long = await w.session("No anchoring");
					await w.writer(long, (probe) => probe.seed({ from: w.reader, count: 600 }, context));
					await w.show(long);
					await w.shows("[data-composer]");
					await rested(w);
					const reversed = `document.querySelector("[data-transcript-scroller]").dataset.reversed !== undefined`;
					assert.equal(await read<boolean>(w, reversed), true, "standing on its end");
					await gateFrames(w.page, '"descending"');
					await toTheLoadedStart(w);
					await read(
						w,
						`(() => { const s = document.querySelector("[data-transcript-scroller]"); s.scrollTop = s.clientHeight - s.scrollHeight + 600; return true; })()`,
					);
					const before = (await rested(w)).rows.find((row) => row.key !== "edge" && row.top + row.height > 0)!;
					await read(
						w,
						`document.querySelector("[data-transcript-scroller]").dispatchEvent(new Event("touchstart"))`,
					);
					await releaseFrames(w.page);
					await w.page.browser.wait(
						`document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge !== "loading"`,
					);
					await frames(w.page.browser, 3);
					const still = (await scrolled(w.page.browser)).rows.find((row) => row.key === before.key);
					assert.ok(
						still !== undefined && Math.abs(still.top - before.top) <= 1,
						`the page arrived above with no move while the finger is down (${before.top} px, then ${still?.top ?? "not drawn"})`,
					);
					await read(
						w,
						`document.querySelector("[data-transcript-scroller]").dispatchEvent(new Event("touchend"))`,
					);
					const lifted = (await rested(w)).rows.find((row) => row.key === before.key);
					assert.ok(
						lifted !== undefined && Math.abs(lifted.top - before.top) <= 1,
						`the first visible row kept its place once the finger lifted (${before.top} px, then ${lifted?.top ?? "not drawn"})`,
					);
					// A run goes on and ends, its working line coming and going below: the row stays, the scroller on its end.
					for (const on of [true, false]) {
						await w.writer(long, (probe) => probe.busy({ on }, context));
						const now = (await rested(w)).rows.find((row) => row.key === before.key);
						assert.ok(
							now !== undefined && Math.abs(now.top - before.top) <= 1,
							`the first visible row kept its place as a run ${on ? "began" : "ended"} (${before.top} px, then ${now?.top ?? "not drawn"})`,
						);
						assert.equal(await read<boolean>(w, reversed), true, "still standing on its end");
					}
				} finally {
					await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: style });
				}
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
				// The newest page is one activity row of 300 calls, under a viewport: earlier pages load while following until
				// a viewport of rows is above the end (the seed's answers before it), or the conversation's start.
				await w.page.browser.wait(
					`(() => { const list = document.querySelector("[data-transcript-scroller]"); return list.scrollTop >= list.clientHeight || document.querySelector("[data-transcript-edge]")?.dataset.transcriptEdge === "start"; })()`,
				);
				await loadAll(w.page.browser);
				const heights = await read<number[]>(
					w,
					`[...document.querySelectorAll("[data-transcript-edge]")].map((e) => e.getBoundingClientRect().height)`,
				);
				const edge = await w.page.browser.box("[data-transcript-edge]");
				assert.equal(edge.height, 32, `the top edge: ${JSON.stringify(heights)}`);
			});

			// A row is laid out whole as it is drawn and marked seen after (`data-seen`, then skipped off screen at that
			// height): shown again, a conversation's rows lay out at their own heights at once; drawn while hidden, a row is
			// marked seen only once the transcript shows (laid out then), never at a height of nothing.
			it("a conversation shown again lays out at its rows' own heights; a row drawn while hidden is seen once shown", async () => {
				const session = await seeded("Hidden");
				const other = await w.session("Other");
				await w.writer(other, (probe) => probe.seed({ from: w.reader, count: 40 }, context));
				await w.show(session, other);
				await frames(w.page.browser, 3);
				const first = await scrolled(w.page.browser);
				await w.page.browser.click("[data-probe-switch]");
				await w.shows("[data-transcript-scroller] [data-row-key]");
				await frames(w.page.browser, 3);
				await w.page.browser.click("[data-probe-switch]");
				await w.page.browser.wait(`document.querySelector("[data-transcript-scroller] [data-row-key]") !== null`);
				const again = await scrolled(w.page.browser);
				await frames(w.page.browser, 3);
				assert.equal(
					(await scrolled(w.page.browser)).height,
					again.height,
					"laid out at once, no height changing after",
				);
				assert.deepEqual(
					again.rows.map((row) => row.height),
					first.rows.slice(-again.rows.length).map((row) => row.height),
				);
				await w.page.browser.click("[data-probe-hide]");
				await frames(w.page.browser, 2);
				await w.writer(session, (probe) => probe.stream({ text: LONG, deltas: 10 }, context));
				await frames(w.page.browser, 3);
				const unseen = `document.querySelectorAll("[data-transcript-scroller] [data-row-key]:not([data-seen])").length`;
				assert.ok((await read<number>(w, unseen)) > 0, "a row drawn while hidden is not marked seen");
				await w.page.browser.click("[data-probe-hide]");
				await w.page.browser.wait(`${unseen} === 0`);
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

			// Astra, round 1 (must 7, and its recheck): a result whose call isn't loaded drew nothing, then its tool's
			// card with made-up arguments. It gets the generic words and no result of its tool's card until the call loads.
			// One run: its card's result would draw among the run line's items, drawn whole.
			it(
				"a result whose call isn't loaded gets the generic words, never its tool's card's result",
				{
					skip: look.viewport.phone === true,
				},
				async () => {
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
				},
			);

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
