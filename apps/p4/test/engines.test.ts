// Browser tests for lazy Markdown engines, retry after a failed chunk load, and plain code until its block settles.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochOf, type Reference, sessionOf } from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { TranscriptProbe } from "./plugins/transcript-probe/contract.ts";

const TRANSCRIPT_PROBE = fileURLToPath(new URL("plugins/transcript-probe/", import.meta.url));

// Content hashes vary; compare lazy chunks by name.
const FETCHED = `performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname)
	.filter((path) => path.includes("/lazy/")).map((path) => path.split("/").at(-1).replace(/\\.[A-Z0-9]+\\.js$/, ""))`;

const colored = (word: string, answer = "[data-transcript-answer]") =>
	`[...document.querySelectorAll(${JSON.stringify(
		`${answer} pre span`,
	)})].some((span) => span.textContent === ${JSON.stringify(word)} && span.style.color.includes("keyword"))`;

const formulas = (count: number) => `document.querySelectorAll(".katex").length === ${count}`;

const diagram = (node: string) => `A diagram:\n\n\`\`\`mermaid\ngraph LR\n  A[Start] --> B[${node}]\n\`\`\`\n`;

const drawn = (node: string) => `[...document.querySelectorAll("[data-transcript-answer] svg")]
	.some((svg) => svg.textContent.includes(${JSON.stringify(node)}))`;

const FRAMES_30 = `new Promise((resolve) => {
	let left = 30;
	const next = () => (--left === 0 ? resolve(true) : requestAnimationFrame(next));
	requestAnimationFrame(next);
})`;

type StreamInput = Parameters<Reference<typeof TranscriptProbe>["stream"]>[0];

// Start with a plain answer so the first rich block is also its engine’s first use.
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
			window.addEventListener("error", (event) => window.reported.push(event.error ?? event.message));`,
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
			// Sample the open block after 30 frames with a warm grammar; this is not a deadline for highlighting.
			await browser.evaluate(FRAMES_30);
			assert.equal(await browser.evaluate(colored("export", note)), false, "the code being written shows plain");
			await stream({ text: `${writing}\`\`\`\n\nDone.`, deltas: 1, startedAt });
			await browser.wait(colored("export", '[data-transcript-answer="final"]:last-of-type'));
		} finally {
			await page.close(context);
		}
	});

	// The base keeps no rejected promise: the next use imports the library again. Whether that import fetches is the
	// browser's: Chromium keeps a module whose fetch failed until the page reloads, so its import fails again without a
	// request. Either the library draws or the import failed anew (an error object not reported before: a kept
	// rejected promise would answer the old one).
	it("import a library again at its next use once a load failed (desktop, dark)", async () => {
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
				`["katex", "lazy", "langs"].every((chunk) => window.reported.some((error) =>
					String(error?.message ?? error).includes("/lazy/" + chunk + ".")))`,
			);
			assert.equal(await browser.evaluate(formulas(0)), true, "the formula shows its TeX");
			assert.equal(await browser.evaluate(colored("export")), false, "the code shows plain");

			await browser.call("Network.setBlockedURLs", { urls: [] });
			const again = async (text: string, chunk: string, loaded: string) => {
				const before = await browser.evaluate<number>("window.reported.length");
				await answer(
					text,
					`(${loaded}) || window.reported.slice(${before}).some((error) =>
					String(error?.message).includes("/lazy/${chunk}.") && !window.reported.slice(0, ${before}).includes(error))`,
				);
			};
			await again("Another: $$\\frac{2}{3}$$", "katex", formulas(1));
			await again(diagram("Back"), "lazy", drawn("Back"));
			await again("More code:\n\n```ts\nexport const b = 2;\n```\n", "langs", colored("export"));
			assert.deepEqual(await browser.evaluate("window.violations"), []);
		} finally {
			await page.close(context);
		}
	});
});
