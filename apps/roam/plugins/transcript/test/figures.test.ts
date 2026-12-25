// The figures below the composer on a page (`figures.tsx`), on a phone and a desktop: always there, each a control
// named for assistive technology, empty before the first answer ("0/128K" against the chosen model's window, "CH –",
// "$0.00"; a phone's composer shows the context's meter without its figure and hides the cache hit rate, the context's
// popover showing the cache's detail then); each opens its popover with the figure in detail (a title, a headline
// figure, a row per part) and Escape closes it; an answer from the test model provider fills them from the
// conversation's committed state; the cost is the session's, a subagent's spend in it, its popover listing the agents
// and a press on one showing its own; a streamed answer renders them once, at its commit, never per token.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { beforeLoad, frames } from "../../../test/transcript-page.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly scheme: "light" | "dark" }[] = [
	{ name: "phone", viewport: PHONE, scheme: "light" },
	{ name: "desktop", viewport: DESKTOP, scheme: "dark" },
];

/**
 * Counts in `window.figureRenders` the renders of the figures' component (a function component whose element is
 * `[data-composer-figures]`) that updated it, per commit, through React's DevTools hook (the page's production build
 * has no Profiler), as `COUNT_RENDERS` counts rows.
 */
const COUNT_FIGURE_RENDERS = `(() => {
	window.figureRenders = 0;
	const PERFORMED = 1;
	const FUNCTIONS = new Set([0, 11, 14, 15]);
	let last = new WeakSet();
	const renderers = new Map();
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		renderers, supportsFiber: true, isDisabled: false,
		inject(renderer) { const id = renderers.size + 1; renderers.set(id, renderer); return id; },
		checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
		onCommitFiberRoot(_id, root) {
			const seen = new WeakSet();
			const walk = (fiber) => {
				for (let node = fiber; node !== null; node = node.sibling) {
					seen.add(node);
					const figures = node.child?.memoizedProps?.["data-composer-figures"] !== undefined;
					if (figures && FUNCTIONS.has(node.tag) && !last.has(node) && node.alternate !== null && (node.flags & PERFORMED) !== 0)
						window.figureRenders++;
					if (node.child !== null) walk(node.child);
				}
			};
			walk(root.current);
			last = seen;
		},
	};
})();`;

/** A world as a participant, a session in Team with the test model provider's `faux-1` chosen, the probe's page. */
async function figuresWorld(look: (typeof LOOKS)[number]) {
	const world = await pageWorld({
		plugins: [PROBE, TEST_MODEL_PROVIDER],
		viewport: look.viewport,
		colorScheme: look.scheme,
		as: "participant",
		name: "Anna",
	});
	const session = sessionOf(
		await world.store((store, ctx) =>
			store.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: world.team, name: "Figures", input: {}, by: BY },
				ctx,
			),
		),
	);
	const provider = await testModelProvider(
		world.page.server,
		{ workspace: world.team, by: world.page.as as Extract<PiRoamPrincipal, { kind: "person" }> },
		context,
	);
	await asAgents(
		world.page.server.host,
		session,
		(thing, ctx) =>
			thing.setModel!(
				{ conversation: ROOT_CONVERSATION, model: { provider, model: ids.model("faux-1"), thinking: "medium" } },
				ctx,
			),
		context,
	);
	return { world, session };
}

/** The figures' texts as drawn, in order. */
function figureTexts(world: PageWorld): Promise<readonly string[]> {
	return world.page.browser.evaluate(
		`[...document.querySelectorAll("[data-composer-figures] [data-figure]")].map((figure) => figure.querySelector("[data-figure-value]")?.innerText)`,
	);
}

/** Whether `selector` is drawn: visible, not hidden by opacity or visibility. */
function visible(world: PageWorld, selector: string): Promise<boolean> {
	return world.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/** Closes `world` once its page and server reported no error. */
async function closing(world: PageWorld | undefined): Promise<void> {
	if (world === undefined) return;
	try {
		assert.deepEqual(world.page.browser.errors, []);
		assert.deepEqual(world.page.server.errors, []);
	} finally {
		await world.close();
	}
}

describe("the figures below the composer", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: Awaited<ReturnType<typeof figuresWorld>> | undefined;
			let session: SessionId;
			beforeEach(async () => {
				w = await figuresWorld(look);
				session = w.session;
			});
			afterEach(() => closing(w?.world));

			it("are there, named, empty before the first answer; each opens its popover; an answer fills them", async () => {
				const { world } = w!;
				const b = world.page.browser;
				await world.page.open(`/probe?session=${session}`);
				await b.wait(
					`document.querySelector("[data-composer-figures]")?.textContent.includes("128K") && document.querySelector("[data-figure-loading]") === null`,
				);
				assert.deepEqual(await figureTexts(world), ["0/128K", "CH –", "$0.00"]);
				// A narrow composer (a phone's) shows the context's meter without its figure: its name says it.
				assert.equal(await visible(world, '[data-figure="context"] [role="meter"]'), true);
				assert.equal(await visible(world, '[data-figure="context"] [data-figure-value]'), !look.viewport.phone);
				assert.equal(await visible(world, '[data-figure="cost"]'), true);
				// A narrow composer hides the cache hit rate: the context's popover shows it then (below).
				assert.equal(await visible(world, '[data-figure="cache"]'), !look.viewport.phone);
				const names = await b.evaluate<string[]>(
					`[...document.querySelectorAll("[data-composer-figures] [data-figure]")].map((figure) => figure.getAttribute("aria-label"))`,
				);
				assert.deepEqual(names, [
					"Context: 0 of 128,000 tokens used",
					"Cache hit rate: no request yet",
					"Cost of this session: $0.00",
				]);
				for (const [kind, title] of [
					["context", "Context"],
					["cache", "Cache hit rate, last request"],
					["cost", "Cost, this session"],
				] as const) {
					if (kind === "cache" && look.viewport.phone) continue;
					await b.click(`[data-figure="${kind}"]`);
					const detail = `[data-figure-detail="${kind}"]`;
					// Shown once it has faded in: visible, its opacity at rest.
					await b.wait(
						`document.querySelector(${JSON.stringify(detail)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && getComputedStyle(document.querySelector(${JSON.stringify(detail)})).opacity === "1"`,
					);
					assert.match(await b.text(`${detail} h2`), new RegExp(`^${title}$`));
					// The context's popover holds the cache's detail too where the cache's figure is hidden, under a
					// heading of its own: the popover's one title stays the context's.
					const second = await b.evaluate<string[]>(
						`[...document.querySelectorAll(${JSON.stringify(`${detail} h3`)})].map((heading) => heading.textContent)`,
					);
					assert.deepEqual(
						second,
						kind === "context" && look.viewport.phone ? ["Cache hit rate, last request"] : [],
					);
					await b.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
					await b.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
					await b.wait(`document.querySelector(${JSON.stringify(detail)}) === null`);
				}
				// An answer from the test model provider: its request measured the context, and the ledger counts it.
				await b.type("[data-message]", "hello");
				await b.click("[data-composer-send]");
				await b.wait(
					`/^[1-9]/.test(document.querySelector('[data-figure="context"] [data-figure-value]')?.innerText ?? "")`,
				);
				const [contextText] = await figureTexts(world);
				assert.match(contextText!, /^[1-9][\d.]*K?\/128K$/);
				await b.click('[data-figure="context"]');
				await b.wait(`document.querySelector('[data-figure-detail="context"] [data-figure-headline]') !== null`);
				assert.match(await b.text('[data-figure-detail="context"] [data-figure-headline]'), /^\d+% used$/);
			});

			it("the cost is the session's, a subagent's spend in it; its popover lists the agents, a press shows one's own", async () => {
				const { world } = w!;
				const b = world.page.browser;
				await world.page.open(`/probe?session=${session}`);
				await b.wait(`document.querySelector('[data-figure="cost"] [data-figure-value]')?.innerText === "$0.00"`);
				const probe = (call: (writer: Reference<typeof TranscriptProbe>, ctx: Context) => Promise<unknown>) =>
					world.page.server.host.root(
						async (ctx) => call(await ctx.get(TranscriptProbe, { session }), ctx),
						context,
					);
				const at = (await probe((writer, ctx) => writer.spend({ cost: 1.25 }, ctx))) as EntryId;
				const reviewer = (await probe((writer, ctx) => writer.fork({ at }, ctx))) as ConversationKey;
				await asAgents(
					world.page.server.host,
					session,
					(thing, ctx) => thing.addAgent!({ conversation: reviewer, name: "reviewer" }, ctx),
					context,
				);
				await probe((writer, ctx) => writer.spend({ conversation: reviewer, cost: 2.5 }, ctx));
				await b.wait(`document.querySelector('[data-figure="cost"] [data-figure-value]')?.innerText === "$3.75"`);
				assert.equal(
					await b.evaluate(`document.querySelector('[data-figure="cost"]').getAttribute("aria-label")`),
					"Cost of this session: $3.75",
				);
				await b.click('[data-figure="cost"]');
				const detail = '[data-figure-detail="cost"]';
				await b.wait(`document.querySelectorAll('${detail} [data-cost-agent]').length === 3`);
				const shown = () =>
					b.evaluate<string[]>(
						`[...document.querySelectorAll('${detail} h2, ${detail} [data-figure-headline], ${detail} dl > div:last-child dd')].map((e) => e.textContent)`,
					);
				assert.deepEqual(
					await shown(),
					["Cost, this session", "$3.75", "$2.50"],
					"the newest answer is the reviewer's",
				);
				const rows = () =>
					b.evaluate<string[]>(
						`[...document.querySelectorAll('${detail} [data-cost-agent]')].map((e) => e.innerText.replace(/\\s+/g, " ") + (e.getAttribute("aria-pressed") === "true" ? " (pressed)" : ""))`,
					);
				assert.deepEqual(await rows(), ["Session $3.75 (pressed)", "Main this one $1.25", "reviewer $2.50"]);
				await b.click(`${detail} [data-cost-agent="${reviewer}"]`);
				await b.wait(`document.querySelector('${detail} h2')?.textContent === "Cost, reviewer"`);
				assert.deepEqual(await shown(), ["Cost, reviewer", "$2.50", "$2.50"]);
				assert.deepEqual(await rows(), ["Session $3.75", "Main this one $1.25", "reviewer $2.50 (pressed)"]);
				await b.click(`${detail} [data-cost-agent="${ROOT_CONVERSATION}"]`);
				assert.deepEqual(await shown(), ["Cost, Main", "$1.25", "$1.25"]);
				await b.click(`${detail} [data-cost-agent=""]`);
				assert.deepEqual(await shown(), ["Cost, this session", "$3.75", "$2.50"], "Session: the session again");
			});

			it("a streamed answer renders them once, at its commit, not per token", async () => {
				const { world } = w!;
				const b = world.page.browser;
				await beforeLoad(b, COUNT_FIGURE_RENDERS);
				await world.page.open(`/probe?session=${session}`);
				await world.shows('[data-composer-figures] [data-figure="cost"]');
				await frames(b);
				await b.evaluate("window.figureRenders = 0");
				await world.page.server.host.root(
					async (ctx) =>
						(await ctx.get(TranscriptProbe, { session })).stream(
							{ text: "streamed ".repeat(200), deltas: 200 },
							ctx,
						),
					context,
				);
				await b.wait(`document.body.textContent.includes("streamed streamed")`);
				await frames(b);
				const renders = await b.evaluate<number>("window.figureRenders");
				// The answer's commit adds an entry (one render); the streamed pieces render nothing.
				assert.ok(renders >= 1 && renders <= 2, `${renders} renders of the figures for 200 streamed pieces`);
			});
		});
	}
});
