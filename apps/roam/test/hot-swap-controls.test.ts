// The hot-swap probe's controls (`hotSwapRun`, testing.md "Hot swap"): it reports a leak on every host with its holder
// on the path, visits listed apps beyond Home's own buttons, finds a plugin in any layout Chord discovers,
// rejects what it can't test (an unknown removal, a failed
// first load), keeps a plugin whose new code fails on its old generation (a setup or an evaluation throwing) without
// calling that retained, sees a removed plugin's every generation go, catches a generation a restarted object's late
// contribution leaves in a reader that changed first, keeps a memoized child's handler of another plugin and a child's
// self-read one both within the bar (at most the current and the previous generation), waits out a reload's hand-over
// within its bound and reports one past it, and leaves nothing behind.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: parts 5 (a whole hot-swap tour a case)
// roam-test: service worker (failures during live updates)

import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it as each } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { hotSwapRun } from "../src/api/v1/testing/hot-swap/probe.ts";
import { assertClean } from "./hot-swap-built-ins.ts";
import { inParts } from "./test-part.ts";
import { eventually } from "./until.ts";

const it = inParts(each);

/** A test plugin of `test/plugins`. */
const testPlugin = (name: string) => fileURLToPath(new URL(`plugins/${name}/`, import.meta.url));

/** A few applies of a few test plugins, each step's garbage collected on three hosts. */
const BUILDS = { timeout: 300_000 };

/** The sample's web setup, its first statement thrown in by `throwing`. */
const SETUP = "defineFacet(() => {";

/** What `handingOver`'s facets share across generations: the newest one's closure and the timers under way. */
type HandOver = { held: () => void; readonly timers: Set<ReturnType<typeof setTimeout>> };

/**
 * A server facet that hands its predecessor over as sessions' worker does at a reload: each generation keeps the one
 * before it `ms` on a timer (a closure of that generation), then lets it go.
 */
function handingOver(ms: number): string {
	return `import { defineFacet } from "@earendil-works/pi-roam/v1";

export default defineFacet(() => {
	const kept = globalThis as { hotSwapHandOver?: { held: () => void; timers: Set<ReturnType<typeof setTimeout>> } };
	const handOver = (kept.hotSwapHandOver ??= { held: () => {}, timers: new Set() });
	const previous = handOver.held;
	handOver.held = () => {};
	const timer = setTimeout(() => {
		handOver.timers.delete(timer);
		void previous;
	}, ${ms});
	handOver.timers.add(timer);
});
`;
}

/** `source` whose web facet throws at its setup or its evaluation at generation `at` (`kind`), else as it is. */
function throwing(kind: "setup" | "evaluation", at: number) {
	return (file: { readonly kind: string }, gen: number, source: string): string => {
		if (file.kind !== "web" || gen !== at) return source;
		return kind === "setup"
			? source.replace(SETUP, `${SETUP}\n\tthrow new Error("setup throws");`)
			: source.replace("export default", 'throw new Error("evaluation throws");\nexport default');
	};
}

describe("the hot-swap probe's controls", { skip: BROWSER_SKIP }, () => {
	it("visits Home and a listed app with no button on Home, even in the idle lane's first tour", BUILDS, async () => {
		const report = await hotSwapRun({ lane: "idle", plugins: [testPlugin("test-home")], applies: 2 }, context);
		assertClean(report);
		assert.ok(report.toured.includes("home"), report.text);
		assert.ok(report.toured.includes("app roam-test-home.launcher"), report.text);
	});

	it(
		"reports a leaking plugin's every retired generation on each host, with the holder on its path",
		BUILDS,
		async () => {
			try {
				const report = await hotSwapRun(
					{ lane: "idle", plugins: [testPlugin("hot-swap-leak")], applies: 3 },
					context,
				);
				const kept = report.retained.map((each) => `${each.step}: ${each.host}#${each.gen}`).sort();
				assert.deepEqual(
					kept,
					// The bar: after apply k every generation up to k - 2 gone; the leak keeps each one for good.
					[
						"apply 2: page#0",
						"apply 2: server#0",
						"apply 2: worker#0",
						"apply 3: page#0",
						"apply 3: page#1",
						"apply 3: server#0",
						"apply 3: server#1",
						"apply 3: worker#0",
						"apply 3: worker#1",
					],
					report.text,
				);
				// The holder: the window's listener on the page, the process-wide array on the server and the worker.
				const holders = { page: "EventListener", server: "hotSwapLeak", worker: "hotSwapLeak" } as const;
				for (const each of report.retained) {
					assert.ok(
						each.path.join("\n").includes(holders[each.host]),
						`${each.host}'s path names its holder\n${report.text}`,
					);
				}
				assert.deepEqual(report.applyFailures, [], report.text);
			} finally {
				delete (globalThis as { hotSwapLeak?: unknown }).hotSwapLeak;
			}
		},
	);

	for (const { ms, retained } of [
		{ ms: 2000, retained: [] },
		// An hour: past the bound however slow the applies run on a loaded machine; the case clears its timers at its end.
		{ ms: 3_600_000, retained: ["apply 2: server#0", "apply 3: server#0", "apply 3: server#1"] },
	]) {
		it(
			`${retained.length === 0 ? "waits out" : "reports past"} a reload's hand-over bound: a retired generation kept ${ms} ms`,
			BUILDS,
			async () => {
				try {
					const report = await hotSwapRun(
						{
							lane: "idle",
							kinds: ["server"],
							plugins: [testPlugin("hot-swap-sample")],
							applies: 3,
							edit: (file, _gen, source) => (file.kind === "server" ? handingOver(ms) : source),
						},
						context,
					);
					assert.deepEqual(
						report.retained.map((each) => `${each.step}: ${each.host}#${each.gen}`).sort(),
						retained,
						report.text,
					);
					for (const each of report.retained) {
						assert.ok(each.path.join("\n").includes("Timeout"), `the hand-over's timer holds it\n${report.text}`);
					}
					assert.deepEqual(report.applyFailures, [], report.text);
				} finally {
					const handOver = (globalThis as { hotSwapHandOver?: HandOver }).hotSwapHandOver;
					for (const timer of handOver?.timers ?? []) clearTimeout(timer);
					delete (globalThis as { hotSwapHandOver?: unknown }).hotSwapHandOver;
				}
			},
		);
	}

	it("finds a plugin whose facet lies in src/ and reports its leak", BUILDS, async () => {
		try {
			const report = await hotSwapRun(
				{ lane: "idle", kinds: ["server"], plugins: [testPlugin("hot-swap-layout-b")], applies: 2 },
				context,
			);
			assert.deepEqual(report.marked, ["hot-swap-layout-b/server"], report.text);
			assert.deepEqual(
				report.retained.map((each) => `${each.host} ${each.plugin}#${each.gen}`),
				["server hot-swap-layout-b#0"],
				report.text,
			);
		} finally {
			delete (globalThis as { hotSwapLayoutLeak?: unknown }).hotSwapLayoutLeak;
		}
	});

	it("rejects a removal naming no plugin folder", BUILDS, async () => {
		await assert.rejects(
			hotSwapRun({ lane: "idle", plugins: [testPlugin("hot-swap-sample")], remove: ["hot-swap-sampl"] }, context),
			/remove names no plugin folder: hot-swap-sampl/,
		);
	});

	it("ends the run when the first load fails, naming what the page doesn't run", BUILDS, async () => {
		await assert.rejects(
			hotSwapRun(
				{ lane: "idle", kinds: ["web"], plugins: [testPlugin("hot-swap-sample")], edit: throwing("setup", 0) },
				context,
			),
			/first load: the run can't go on[\s\S]*first load: page: hot-swap-sample: [^\n]*setup throws/,
		);
	});

	it(
		"keeps a plugin whose new server setup throws on its old generation, and calls nothing retained",
		BUILDS,
		async () => {
			const report = await hotSwapRun(
				{
					lane: "idle",
					plugins: [testPlugin("hot-swap-sample")],
					applies: 2,
					// Generation 1's server setup throws: the server keeps generation 0; the page and the worker move on.
					edit: (file, gen, source) =>
						file.kind === "server" && gen === 1
							? source.replace(SETUP, `${SETUP}\n\tthrow new Error("kept old");`)
							: source,
				},
				context,
			);
			assert.deepEqual(
				report.retained.map((each) => each.plugin),
				[],
				report.text,
			);
			assert.ok(
				report.applyFailures.length === 1 && report.applyFailures[0]!.includes("kept old"),
				`one failure, the throwing setup's:\n${report.text}`,
			);
		},
	);

	for (const kind of ["setup", "evaluation"] as const) {
		it(`keeps a plugin whose new page ${kind} throws on its old generation there`, BUILDS, async () => {
			const report = await hotSwapRun(
				{
					lane: "idle",
					kinds: ["web"],
					plugins: [testPlugin("hot-swap-sample")],
					applies: 2,
					edit: throwing(kind, 1),
				},
				context,
			);
			assert.deepEqual(
				report.retained.map((each) => each.plugin),
				[],
				report.text,
			);
			assert.ok(
				report.applyFailures.length === 1 && report.applyFailures[0]!.startsWith("apply 1: page:"),
				`the page's failure, at apply 1:\n${report.text}`,
			);
		});
	}

	for (const kind of ["web", "server"] as const) {
		it(
			`reports the rejected generation a failing ${kind} setup leaked, and keeps the old one unblamed`,
			BUILDS,
			async () => {
				try {
					const report = await hotSwapRun(
						{
							lane: "idle",
							kinds: [kind],
							plugins: [testPlugin("hot-swap-sample")],
							applies: 2,
							// Generation 1's setup leaks a closure of its own, then throws: kept on generation 0; checked at apply 2.
							edit: (file, gen, source) =>
								file.kind === kind && gen === 1
									? source.replace(
											SETUP,
											`${SETUP}\n\t(globalThis as { leakedSetup?: (() => void)[] }).leakedSetup ??= [];\n\t(globalThis as { leakedSetup?: (() => void)[] }).leakedSetup!.push(() => {});\n\tthrow new Error("leaks, then throws");`,
										)
									: source,
						},
						context,
					);
					const host = kind === "web" ? "page" : "server";
					assert.deepEqual(
						report.retained.map((each) => `${each.host} ${each.plugin}#${each.gen}`),
						[`${host} hot-swap-sample#1`],
						report.text,
					);
					assert.ok(
						report.retained[0]!.path.join("\n").includes("leakedSetup"),
						`the path names the leak\n${report.text}`,
					);
					assert.ok(
						report.applyFailures.length === 1 && report.applyFailures[0]!.includes("leaks, then throws"),
						`the setup's failure, kept on generation 0:\n${report.text}`,
					);
				} finally {
					delete (globalThis as { leakedSetup?: unknown }).leakedSetup;
				}
			},
		);
	}

	it("lists a failure the page's publication and its client both report once", BUILDS, async () => {
		// The page as the first step hands it, for the apply below to wait on its client's report.
		let opened: OpenedPage | undefined;
		const report = await hotSwapRun(
			{
				lane: "idle",
				kinds: ["web"],
				plugins: [testPlugin("hot-swap-sample")],
				applies: 2,
				edit: throwing("setup", 1),
				afterStep: async (page) => {
					opened = page;
				},
				// The publication names the plugin the page's client reports too (a publication names build failures only),
				// once the client reported: both reports are read for the same step.
				targets: async (server) => {
					const apply = server.apply.bind(server);
					let applied = 0;
					server.apply = async (ctx) => {
						const errors = opened!.browser.errors.length;
						const result = await apply(ctx);
						// Only the first apply's: generation 2 takes the page again.
						if (++applied > 1) return result;
						await eventually(
							() => opened!.browser.errors.length,
							(count) => count > errors,
						);
						const failed = { plugin: "hot-swap-sample", error: new Error("setup throws") };
						const steps = result.steps.map((step) => ({
							...step,
							hosts: step.hosts.map((host) =>
								step.name === "web" && host.kind === "reloaded"
									? { ...host, report: { ...host.report, failed: [...host.report.failed, failed] } }
									: host,
							),
						}));
						return { ...result, steps };
					};
					return [];
				},
			},
			context,
		);
		assert.deepEqual(
			report.applyFailures.map((line) => line.split(":").slice(0, 3).join(":")),
			["apply 1: page: hot-swap-sample"],
			report.text,
		);
	});

	for (const applies of [0, 1]) {
		it(
			`rejects a run that applies ${applies === 0 ? "nothing" : "once"}: the bar checks from the second apply on`,
			BUILDS,
			async () => {
				await assert.rejects(
					hotSwapRun({ lane: "idle", kinds: ["web"], plugins: [testPlugin("hot-swap-sample")], applies }, context),
					new RegExp(`applies is a whole number of at least 2, not ${applies}`),
				);
			},
		);
	}

	it("rejects a removal of every marked plugin: no apply is left to check it by", BUILDS, async () => {
		await assert.rejects(
			hotSwapRun({ lane: "idle", plugins: [testPlugin("hot-swap-sample")], remove: ["hot-swap-sample"] }, context),
			/remove takes every marked plugin/,
		);
	});

	it("reports the failure a removal causes in a plugin nobody edited", BUILDS, async () => {
		const report = await hotSwapRun(
			{
				lane: "idle",
				kinds: ["server"],
				plugins: [testPlugin("hot-swap-donor"), testPlugin("hot-swap-consumer")],
				applies: 2,
				remove: ["hot-swap-donor"],
			},
			context,
		);
		assert.deepEqual(report.retained, [], report.text);
		assert.ok(
			report.applyFailures.some((line) => line.startsWith("removal: server: hot-swap-consumer:")),
			`the consumer's failed rebuild, reported:\n${report.text}`,
		);
	});

	it("ends the run when an expected generation is gone after collecting", BUILDS, async () => {
		await assert.rejects(
			hotSwapRun(
				{
					lane: "idle",
					kinds: ["web"],
					plugins: [testPlugin("hot-swap-sample")],
					applies: 2,
					// Generation 1's facet keeps nothing of its script: its token can't be kept, the check can't prove anything.
					edit: (_file, gen, source) =>
						gen === 1 ? source.replace("defineFacet(() => {})", "defineFacet(Boolean)") : source,
				},
				context,
			),
			/page hot-swap-sample\/web#1, gone after collecting/,
		);
	});

	it("rejects an alone lane naming no plugin", BUILDS, async () => {
		await assert.rejects(
			hotSwapRun({ lane: "alone", alone: [], plugins: [testPlugin("hot-swap-sample")], applies: 2 }, context),
			/names no plugin to apply/,
		);
	});

	it("sees a removed plugin's every generation go", BUILDS, async () => {
		const report = await hotSwapRun(
			{
				lane: "idle",
				plugins: [testPlugin("hot-swap-sample"), testPlugin("hot-swap-steady")],
				applies: 2,
				remove: ["hot-swap-sample"],
			},
			context,
		);
		assertClean(report);
		assert.ok(report.text.includes("- after the removal: every generation retired before it collected"), report.text);
	});

	it(
		"collects a generation whose restarted object contributes after the reload, to a reader that changed first",
		BUILDS,
		async () => {
			// Each step's commits, as the reader logged them: `"<plain>/<late>"` value numbers.
			const logs = new Map<string, string[]>();
			const report = await hotSwapRun(
				{
					lane: "idle",
					kinds: ["web"],
					plugins: [testPlugin("hot-swap-reader"), testPlugin("hot-swap-plain"), testPlugin("hot-swap-late")],
					// The reader stays: only its contributors are applied.
					unmarked: { "hot-swap-reader/web": "the reader, never reloaded" },
					afterStep: async (page, step) => {
						logs.set(
							step,
							await page.browser.evaluate<string[]>("globalThis.__hotSwapReaderLog?.splice(0) ?? []"),
						);
					},
				},
				context,
			);
			assertClean(report);
			// Each apply: a commit with only the plain value new, then a later one with the late value new.
			let before = logs.get("first load")?.at(-1);
			assert.ok(before !== undefined, `the first load drew both: ${[...logs]}`);
			for (const [step, log] of logs) {
				if (step === "first load") continue;
				const pairs = [before, ...log].map((pair) => pair.split("/"));
				const plainOnly = pairs.findIndex(
					(pair, i) => i > 0 && pair[0] !== pairs[i - 1]![0] && pair[1] === pairs[i - 1]![1],
				);
				assert.ok(plainOnly > 0, `${step}: a commit with the plain change alone: ${log}`);
				const lateAfter = pairs.findIndex((pair, i) => i > plainOnly && pair[1] !== pairs[i - 1]![1]);
				assert.ok(
					plainOnly > 0 && lateAfter > plainOnly,
					`${step}: the plain change alone, then the late one: ${log}`,
				);
				before = log.at(-1) ?? before;
			}
		},
	);

	it(
		"keeps a memoized child's handler of another plugin at most one apply, as a child reading it itself",
		BUILDS,
		async () => {
			// The bar: a memoized child keeping the handler it was given until it renders again keeps at most the previous
			// generation (the page remounts after an apply); a generation kept for good fails (the leak controls).
			// Whether the reader drew both buttons at each step: a clean run over a reader drawn nowhere proves nothing.
			const undrawn: string[] = [];
			const report = await hotSwapRun(
				{
					lane: "idle",
					kinds: ["web"],
					applies: 3,
					plugins: [
						testPlugin("hot-swap-memo"),
						testPlugin("hot-swap-handler-memo"),
						testPlugin("hot-swap-handler-id"),
					],
					unmarked: { "hot-swap-memo/web": "the reader, never reloaded" },
					afterStep: async (page, step) => {
						const both = `document.querySelectorAll('[data-hot-swap-memo="prop"], [data-hot-swap-memo="id"]').length === 2`;
						if (!(await page.browser.evaluate<boolean>(both))) undrawn.push(step);
					},
				},
				context,
			);
			assertClean(report);
			assert.deepEqual(undrawn, [], "the steps whose page drew no reader");
		},
	);

	it("leaves nothing behind: no tokens, no folders, after a run and after a failing one", BUILDS, async () => {
		const temp = await mkdtemp(join(tmpdir(), "pi-roam-hot-swap-control-"));
		try {
			const sample = [testPlugin("hot-swap-sample")];
			assertClean(await hotSwapRun({ lane: "idle", plugins: sample, applies: 2, temp }, context));
			assert.deepEqual(await readdir(temp), [], "the run's folders removed");
			await assert.rejects(
				hotSwapRun({ lane: "idle", kinds: ["web"], plugins: sample, edit: throwing("setup", 0), temp }, context),
			);
			assert.deepEqual(await readdir(temp), [], "the failed run's folders removed");
			assert.equal((globalThis as { __hsTokens?: unknown[] }).__hsTokens, undefined, "the server's tokens let go");
		} finally {
			await rm(temp, { recursive: true, force: true });
		}
	});
});
