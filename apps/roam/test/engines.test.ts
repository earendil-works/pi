// Browser tests for lazy Markdown engines (Shiki loaded by the transcript's warm-up), retry after a failed chunk load,
// and plain code until its block settles; and
// the page's two faces of Shiki going on after the other loaded a language that rebuilt a grammar they kept states of;
// and the compiled patterns the page keeps, at most their bound.
// roam-test: service worker (serving and retrying the page's chunks)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochOf, type Reference, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { PatternCache, pageEngines } from "../src/web/engines.ts";
import { TranscriptProbe } from "./plugins/transcript-probe/contract.ts";

const TRANSCRIPT_PROBE = fileURLToPath(new URL("plugins/transcript-probe/", import.meta.url));

// Content hashes vary; compare lazy chunks by name.
const FETCHED = `performance.getEntriesByType("resource").map((entry) => new URL(entry.name).pathname)
	.filter((path) => path.includes("/lazy/")).map((path) => path.split("/").at(-1).replace(/\\.[A-Z0-9]+\\.js$/, ""))`;

// Words of one color in a row are one element (`code-ahead.ts`): `export const `.
const colored = (word: string, answer = "[data-transcript-answer]") =>
	`[...document.querySelectorAll(${JSON.stringify(
		`${answer} pre span`,
	)})].some((span) => span.childElementCount === 0 && span.textContent.split(/\\s/).includes(${JSON.stringify(word)}) && getComputedStyle(span).color !== getComputedStyle(span.closest("code")).color)`;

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

// Start with a plain answer so the first formula or diagram is also its engine’s first use; Shiki comes with the
// transcript's warm-up. `blocked`: chunks refused from the page's start, the warm-up's too.
async function enginesWorld(viewport: Viewport, colorScheme: "light" | "dark", blocked: readonly string[] = []) {
	const page = await openPage(
		{ plugins: [TRANSCRIPT_PROBE], leaveOut: ["chrome", "home", "onboarding"], as: owner, viewport, colorScheme },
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
	if (blocked.length > 0) {
		await browser.call("Network.enable");
		await browser.call("Network.setBlockedURLs", { urls: blocked });
	}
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
		it(`draw formulas, diagrams and code: KaTeX and Pele at first use, Shiki with the transcript's warm-up (${form}, ${colorScheme})`, async () => {
			const { page, browser, answer } = await enginesWorld(viewport, colorScheme);
			try {
				let before: readonly string[] = [];
				const fetched = async () => {
					const now = await browser.evaluate<string[]>(FETCHED);
					const added = now.filter((name) => !before.includes(name));
					before = now;
					return added;
				};
				// The transcript warms Shiki and its common grammars at an idle moment; KaTeX and Pele wait for their parts.
				await browser.wait(`${FETCHED}.includes("typescript") && ${FETCHED}.includes("json")`);
				const plain = await fetched();
				for (const library of ["core", "langs", "engine-javascript", "javascript", "typescript", "json"])
					assert.ok(plain.includes(library), `${library} warmed: ${plain.join(", ")}`);
				for (const library of ["katex", "lazy"]) assert.ok(!plain.includes(library), library);

				await answer("A formula: $$\\frac{1}{3}$$", formulas(1));
				const formula = await fetched();
				assert.ok(formula.includes("katex"), formula.join(", "));
				assert.ok(!formula.includes("core") && !formula.includes("lazy"), formula.join(", "));

				await answer(diagram("Done"), drawn("Done"));
				const pele = await fetched();
				assert.ok(pele.includes("lazy"), `Pele's lazy module: ${pele.join(", ")}`);
				assert.ok(!pele.includes("core") && !pele.includes("langs"), pele.join(", "));

				await answer("Code:\n\n```ts\nexport const a = 1;\n```\n", colored("export"));
				assert.deepEqual(await fetched(), [], "TypeScript's code colored with what the warm-up loaded");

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
		// Each library's first chunk refused from the page's start (the warm-up's load of Shiki fails too): KaTeX's, Pele's
		// lazy module, Shiki's list of languages.
		const blocked = ["*/lazy/katex.*", "*/lazy/lazy.*", "*/lazy/langs.*"];
		const { page, browser, answer } = await enginesWorld(DESKTOP, "dark", blocked);
		try {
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

// Astra, round 1: loading a language rebuilds the grammars embedding it, and the states each face keeps of the old
// grammar failed ("Not supported!") once the other face loaded it.
describe("the page's two faces of Shiki", () => {
	const open = "```ts\nconst a = 1;";
	const rest = "const b = 2;\n```\n# Done";

	it("Markdown goes on with code being written after a step loaded the language its fence names", async () => {
		const { code, markdown } = pageEngines();
		await markdown.highlighter?.draft(open, "md");
		await code.load("ts");
		const lines = await markdown.highlighter?.draft(`${open}\n${rest}`, "md");
		assert.equal(lines?.length, 5);
	});

	it("a step goes on from its state after Markdown loaded the language its code embeds", async () => {
		const { code, markdown } = pageEngines();
		const grammar = await code.load("md");
		assert.equal(grammar.kind, "ready");
		if (grammar.kind !== "ready") return;
		const first = grammar.tokenize(open, undefined);
		assert.equal(first.kind, "tokens");
		await markdown.highlighter?.highlight("const a = 1;", "ts");
		const next = grammar.tokenize(rest, first.kind === "tokens" ? first.state : undefined);
		assert.equal(next.kind, "replaced", "the state's grammar was rebuilt: color from the start");
	});
});

// Astra, round 1: the regex engine's default cache kept every pattern for the page's life, some made of the code.
describe("the page's compiled patterns", () => {
	it("keep at most their bound, the least recently used dropped first", () => {
		const cache = new PatternCache(2);
		cache.set("a", /a/);
		cache.set("b", /b/);
		assert.ok(cache.get("a") !== undefined);
		cache.set("c", /c/);
		assert.deepEqual([...cache.keys()], ["a", "c"], "b, used least lately, dropped");
	});

	it("stay within the bound for code making a pattern each (a heredoc's end label)", async (t) => {
		let most = 0;
		const set = PatternCache.prototype.set;
		t.mock.method(
			PatternCache.prototype,
			"set",
			function (this: PatternCache, ...args: Parameters<PatternCache["set"]>) {
				set.apply(this, args);
				most = Math.max(most, this.size);
				return this;
			},
		);
		const { code } = pageEngines();
		const grammar = await code.load("sh");
		assert.equal(grammar.kind, "ready");
		if (grammar.kind !== "ready") return;
		const script = Array.from({ length: 1200 }, (_, at) => `cat <<END${at}\nline\nEND${at}`).join("\n");
		let state: unknown;
		for (const part of script.match(/(?:.*\n){1,30}/g) ?? []) {
			const result = grammar.tokenize(part.slice(0, -1), state);
			assert.equal(result.kind, "tokens");
			if (result.kind === "tokens") state = result.state;
		}
		assert.equal(most, 1024, "the patterns kept at their bound");
	});
});
