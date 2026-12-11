// The page's Markdown engines (`src/web/engines.ts`) in a browser, phone in light and desktop in dark: answers in the
// transcript probe's page draw a formula with KaTeX, a diagram with Pele and code in Shiki's colors, each library
// fetched as its own lazy chunk only once a text needs it (a plain answer fetches none; a diagram no highlighter, its
// source staying plain; a second language only its grammar), with no CSP violation and no error; and a library whose
// chunk failed to load (the network refused it) loads again at the next formula, diagram or code once the network is
// back; the code block an answer is still writing shows plain and takes its colors once it settles. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochOf, type Reference, sessionOf } from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { TranscriptProbe } from "./plugins/transcript-probe/contract.ts";

const TRANSCRIPT_PROBE = fileURLToPath(new URL("plugins/transcript-probe/", import.meta.url));

/** The lazy chunks of the base bundle the page fetched so far, by their names without their hashes. */
const FETCHED = `performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname)
	.filter((path) => path.includes("/lazy/")).map((path) => path.split("/").at(-1).replace(/\\.[A-Z0-9]+\\.js$/, ""))`;

/** Whether a code block of an answer `answer` selects holds `word` in Elanor's color for keywords. */
const colored = (word: string, answer = "[data-transcript-answer]") =>
	`[...document.querySelectorAll(${JSON.stringify(
		`${answer} pre span`,
	)})].some((span) => span.textContent === ${JSON.stringify(word)} && span.style.color.includes("keyword"))`;

/** Whether KaTeX drew `count` formulas. */
const formulas = (count: number) => `document.querySelectorAll(".katex").length === ${count}`;

/** An answer with a diagram whose last node reads `node`. */
const diagram = (node: string) => `A diagram:\n\n\`\`\`mermaid\ngraph LR\n  A[Start] --> B[${node}]\n\`\`\`\n`;

/** Whether Pele drew the diagram whose last node reads `node`. */
const drawn = (node: string) => `[...document.querySelectorAll("[data-transcript-answer] svg")]
	.some((svg) => svg.textContent.includes(${JSON.stringify(node)}))`;

/** Waits for thirty frames of the page. */
const FRAMES_30 = `new Promise((resolve) => {
	let left = 30;
	const next = () => (--left === 0 ? resolve(true) : requestAnimationFrame(next));
	requestAnimationFrame(next);
})`;

/** What the probe's `stream` takes. */
type StreamInput = Parameters<Reference<typeof TranscriptProbe>["stream"]>[0];

/**
 * The owner's page in `viewport` and `colorScheme` on a session in Pi with a plain answer, its probe page open: `answer`
 * appends a finished answer and waits until `drawn` holds on the page; `stream` writes through the probe as it is.
 */
async function enginesWorld(viewport: Viewport, colorScheme: "light" | "dark") {
	const page = await openPage(
		{ plugins: [TRANSCRIPT_PROBE], leaveOut: ["chrome", "home"], as: owner, viewport, colorScheme },
		context,
	);
	const { browser } = page;
	const session = sessionOf(
		await page.server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
			const pi = await things.pi({}, ctx);
			return (await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Engines", input: {}, by }, ctx))
				.workspace;
		}, context),
	);
	const stream = (input: StreamInput) =>
		page.server.host.root(async (ctx) => (await ctx.get(TranscriptProbe, { session })).stream(input, ctx), context);
	const write = (text: string) => stream({ text, deltas: 1 });
	await browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `performance.setResourceTimingBufferSize(10000); window.violations = []; window.reported = [];
			document.addEventListener("securitypolicyviolation", (event) =>
				window.violations.push(event.violatedDirective));
			window.addEventListener("error", (event) => window.reported.push(event.message));`,
	});
	await write("Plain words.");
	await page.open(`/probe?session=${session}`);
	await browser.wait(`document.querySelector('[data-transcript-answer="final"]') !== null`);
	return {
		page,
		browser,
		stream,
		answer: async (text: string, drawn: string) => {
			await write(text);
			await browser.wait(drawn);
		},
	};
}

describe("the page's Markdown engines", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport, colorScheme] of [
		["phone", PHONE, "light"],
		["desktop", DESKTOP, "dark"],
	] as const) {
		it(`draw formulas, diagrams and code, each library fetched at first use (${form}, ${colorScheme})`, async () => {
			const { page, browser, answer } = await enginesWorld(viewport, colorScheme);
			try {
				/** The chunks fetched since the last call. */
				let before: readonly string[] = [];
				const fetched = async () => {
					const now = await browser.evaluate<string[]>(FETCHED);
					const added = now.filter((name) => !before.includes(name));
					before = now;
					return added;
				};
				const plain = await fetched();
				for (const library of ["katex", "lazy", "core", "langs"]) assert.ok(!plain.includes(library), library);

				await answer("A formula: $$\\frac{1}{3}$$", formulas(1));
				const formula = await fetched();
				assert.ok(formula.includes("katex"), formula.join(", "));
				assert.ok(!formula.includes("core") && !formula.includes("lazy"), formula.join(", "));

				await answer(diagram("Done"), drawn("Done"));
				const pele = await fetched();
				assert.ok(pele.includes("lazy"), `Pele's lazy module: ${pele.join(", ")}`);
				assert.ok(!pele.includes("core") && !pele.includes("langs"), pele.join(", "));

				await answer("Code:\n\n```ts\nexport const a = 1;\n```\n", colored("export"));
				const code = await fetched();
				for (const part of ["langs", "core", "engine-javascript", "typescript"])
					assert.ok(code.includes(part), `${part}: ${code.join(", ")}`);

				await answer("More:\n\n```python\ndef a():\n    return 1\n```\n", colored("def"));
				assert.ok((await fetched()).includes("python"));

				assert.deepEqual(await browser.evaluate("window.violations"), []);
				assert.deepEqual(browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	// Until Elanor colors an open block's complete lines incrementally, the code block still being written stays plain
	// (the highlighter's drafts cost a frame's budget on a phone) and takes its colors once, when it settles.
	it("a code block still being written shows plain, colored once it settles (desktop, dark)", async () => {
		const { page, browser, answer, stream } = await enginesWorld(DESKTOP, "dark");
		try {
			// Shiki and TypeScript's grammar loaded first: the plain code is the rule, not a load under way.
			await answer("Code:\n\n```ts\nexport const a = 1;\n```\n", colored("export"));
			const startedAt = epochOf(Date.now());
			const writing = "Writing:\n\n```ts\nexport const b = 2;\nexport const c = 3;\n";
			const note = '[data-transcript-answer="note"]';
			await stream({ text: writing, deltas: 1, commit: false, startedAt });
			await browser.wait(
				`document.querySelector(${JSON.stringify(note)})?.textContent.includes("const c = 3") === true`,
			);
			// Thirty frames: a highlighter's draft of the complete lines (its grammar loaded) would be back by then.
			await browser.evaluate(FRAMES_30);
			assert.equal(await browser.evaluate(colored("export", note)), false, "the code being written shows plain");
			await stream({ text: `${writing}\`\`\`\n\nDone.`, deltas: 1, startedAt });
			await browser.wait(colored("export", '[data-transcript-answer="final"]:last-of-type'));
		} finally {
			await page.close(context);
		}
	});

	it("load a library again at its next use once a failed load's network is back (desktop, dark)", async () => {
		const { page, browser, answer } = await enginesWorld(DESKTOP, "dark");
		try {
			// Each library's first chunk refused: KaTeX's, Pele's lazy module, Shiki's list of languages.
			await browser.call("Network.enable");
			await browser.call("Network.setBlockedURLs", {
				urls: ["*/lazy/katex.*", "*/lazy/lazy.*", "*/lazy/langs.*"],
			});
			await answer(
				`A formula: $$\\frac{1}{3}$$\n\n${diagram("Done")}\nCode:\n\n\`\`\`ts\nexport const a = 1;\n\`\`\`\n`,
				// Each refused load reported (Chromium reports a failed import() at each place that awaited it).
				`["katex", "lazy", "langs"].every((chunk) =>
					window.reported.some((message) => message.includes("/lazy/" + chunk + ".")))`,
			);
			const reported = await browser.evaluate<number>("window.reported.length");
			assert.equal(await browser.evaluate(formulas(0)), true, "the formula shows its TeX");
			assert.equal(await browser.evaluate(colored("export")), false, "the code shows plain");

			await browser.call("Network.setBlockedURLs", { urls: [] });
			await answer("Another: $$\\frac{2}{3}$$", formulas(1));
			await answer(diagram("Back"), drawn("Back"));
			await answer("More code:\n\n```ts\nexport const b = 2;\n```\n", colored("export"));
			assert.equal(await browser.evaluate("window.reported.length"), reported, "nothing failed again");
			assert.deepEqual(await browser.evaluate("window.violations"), []);
		} finally {
			await page.close(context);
		}
	});
});
