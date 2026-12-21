// The model providers' numbers (ERNDL-1260, its description's "Numbers"), on the providers plugin's server facet over
// the things plugin's test host (`plugins/providers/test/server-world.ts`), with pi-ai's real model lists: model
// providers of built-in kinds (Anthropic, OpenAI, Google, OpenRouter, Groq) made in Pi by a person signing in with an
// API key, so every session's agent below gets them (agents Use at Participant: what comes down to a session's
// agents). Holds run on the server's host as each session's worker (a root scope with that principal), as the providers
// plugin's tests hold them. Measured:
// - `SessionModels` cold, a new session's list held by its worker until complete, with 1 and with 5 model providers
//   (the first run apart: it loads the providers' modules and reads their accounts);
// - a model provider's change reaching the last of 100 holders: one of the 5 hidden in a workspace holding the 100
//   sessions, then shown again, timed until every one of their `SessionModels` shows it;
// - the retained heap per session holding `SessionModels` (complete), at 100 and at 1,000 sessions with the 5 model
//   providers (their `ModelProviderModels` and accounts shared), after a full collection;
// - per worker, the heap one provider's request code keeps (pi-ai's Anthropic provider loaded as a worker loads it,
//   `loadProvider`) against all of pi-ai's built-in providers loaded the same way, each read in a process of its own
//   after a full collection; and the size of what a worker keeps of the models in use (3 models' definitions, as
//   `SessionModels.definition` answers them) against its provider's whole list, in JSON bytes.
// Every number is recorded in the result format (`support/result.ts`). A quick run (`PI_ROAM_BENCH_QUICK=1`) times 3 runs
// and reads the heap at 20 and 100 sessions. Run from apps/roam with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/providers.ts

import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	type ParamsOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	untilAborted,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	BUILT_IN_PROVIDERS,
	builtInModelProviders,
	type ProviderId,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import { loadProvider } from "@earendil-works/pi-roam/v1/worker";
import { ModelProviderModels } from "../plugins/providers/own.ts";
import { type Person, type ProvidersServer, providersServer } from "../plugins/providers/test/server-world.ts";
import { benchResults } from "./support/result.ts";

/** The kinds of the model providers made in Pi, in order: the 1-provider rows use the first. */
const KINDS = ["anthropic", "openai", "google", "openrouter", "groq"].map(
	(id) => builtInModelProviders().find(({ name }) => name === `pi.providers.${id}`)!,
);

/**
 * How far the heap per session may grow before it counts: 1 KiB, well under the few KiB a session's own share is
 * expected at and above a collection's noise per session at 100 sessions; recalibrated from the first daily runs' spread.
 */
const PER_SESSION = { kind: "absolute", amount: 1024 } as const;

/** How many models' definitions a worker keeps in the definitions row (the models in use). */
const IN_USE = 3;

/** A side measured in a process of its own: one provider's request code, or all of pi-ai's providers. */
type CodeSide = "one" | "all";

// The heap rows read after a full collection.
setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

const { side } = parseArgs({ options: { side: { type: "string" } } }).values;
if (side === "one" || side === "all") console.log(JSON.stringify({ bytes: await codeHeap(side) }));
else await main();

/** The bench: every row, the code rows in processes of their own. */
async function main(): Promise<void> {
	const results = benchResults("providers");
	const runs = results.runs(10, 3);
	for (const count of [1, 5]) {
		const s = await piWith(count);
		try {
			const times: number[] = [];
			for (let i = 0; i <= runs; i++) {
				const session = await s.workspace(`cold-${i}`);
				const started = performance.now();
				const held = await holdAs(s, worker(session), SessionModels, { workspace: session, agents: "own" });
				await until(held.ref.complete, (complete) => complete, context);
				times.push(performance.now() - started);
				if (held.ref.providers.value.length !== count) throw new Error(`bench: ${count} providers expected`);
				held.release();
			}
			results.time(
				`SessionModels cold to complete, ${count} model provider${count === 1 ? "" : "s"}`,
				times.slice(1),
				{
					cold: times[0]!,
				},
			);
		} finally {
			await s.close();
		}
	}
	const s = await piWith(KINDS.length);
	try {
		await changeRow(s, results.runs(20, 5), results);
		await definitionsRow(s, results);
		for (const sessions of [results.runs(100, 20), results.runs(1_000, 100)]) await heapRow(s, sessions, results);
	} finally {
		await s.close();
	}
	for (const code of ["one", "all"] as const) {
		const readings = Array.from({ length: results.runs(5, 2) }, () => codeHeapApart(code));
		results.memory(
			code === "one" ? "worker heap: one provider's request code" : "worker heap: all of pi-ai's providers",
			readings,
		);
	}
	await results.write();
}

/** A providers server whose Pi has `count` model providers (the first `count` of `KINDS`), made by Ann. */
async function piWith(count: number): Promise<ProvidersServer & { readonly ann: Person; readonly made: ProviderId[] }> {
	const s = await providersServer();
	const ann = await s.person("Ann");
	const made: ProviderId[] = [];
	for (const Kind of KINDS.slice(0, count)) made.push(await s.make(ann, s.pi, Kind, Kind.name));
	return { ...s, ann, made };
}

/** Session `session`'s worker. */
function worker(session: SessionId): PiRoamPrincipal {
	return { kind: "worker", session };
}

/** A reference held as `principal` until `release` (a root scope that lasts as long). */
type Held<C extends Contract> = { readonly ref: Reference<C>; release(): void };

/** `Type` at `params` held as `principal` on the server's host until released. */
async function holdAs<C extends Contract>(
	s: ProvidersServer,
	principal: PiRoamPrincipal,
	Type: C,
	params: ParamsOf<C>,
): Promise<Held<C>> {
	const { context: lifetime, cancel } = withCancel(context);
	const got = Promise.withResolvers<Reference<C>>();
	s.host
		.root(
			async (ctx) => {
				got.resolve(await ctx.get(Type, params));
				await untilAborted(lifetime);
			},
			lifetime,
			{ principal },
		)
		.catch((error: unknown) => got.reject(error));
	return { ref: await got.promise, release: cancel };
}

/** 100 sessions' `SessionModels` held complete: the time until the Agents' Use of one model provider reaches the last. */
async function changeRow(
	s: ProvidersServer & { readonly made: ProviderId[] },
	runs: number,
	results: ReturnType<typeof benchResults>,
): Promise<void> {
	const held: Held<typeof SessionModels>[] = [];
	const team = await s.workspace("team");
	for (let i = 0; i < 100; i++) {
		const session = await s.workspace(`change-${i}`, team);
		const one = await holdAs(s, worker(session), SessionModels, { workspace: session, agents: "own" });
		await until(one.ref.complete, (complete) => complete, context);
		held.push(one);
	}
	const thing = s.made[0]!;
	const times: number[] = [];
	for (let i = 0; i <= runs; i++) {
		const gives = i % 2 === 1;
		const started = performance.now();
		await s.things.setSwitch(
			{ workspace: team, item: { kind: "thing", thing }, ...(gives ? {} : { shown: false }) },
			context,
		);
		await Promise.all(
			held.map(({ ref }) => until(ref.providers, (providers) => providers.includes(thing) === gives, context)),
		);
		times.push(performance.now() - started);
	}
	results.time("a model provider hidden and shown, reaching the last of 100 SessionModels holders", times.slice(1), {
		cold: times[0]!,
	});
	// Shown again outside the timed runs, whichever way the last run left it: the rows after this one read it.
	await s.things.setSwitch({ workspace: team, item: { kind: "thing", thing } }, context);
	await Promise.all(held.map(({ ref }) => until(ref.providers, (providers) => providers.includes(thing), context)));
	for (const one of held) one.release();
}

/** The heap per session holding `SessionModels` (complete) with the 5 model providers, `sessions` sessions at once. */
async function heapRow(s: ProvidersServer, sessions: number, results: ReturnType<typeof benchResults>): Promise<void> {
	const ids: SessionId[] = [];
	for (let i = 0; i < sessions; i++) ids.push(await s.workspace(`heap-${sessions}-${i}`));
	// The shared objects warm first (one session's list held and let go), so the rows count each session's own share.
	const warm = await holdAs(s, worker(ids[0]!), SessionModels, { workspace: ids[0]!, agents: "own" });
	await until(warm.ref.complete, (complete) => complete, context);
	const before = heapAfterGc();
	const held: Held<typeof SessionModels>[] = [];
	for (const session of ids) {
		const one = await holdAs(s, worker(session), SessionModels, { workspace: session, agents: "own" });
		await until(one.ref.complete, (complete) => complete, context);
		held.push(one);
	}
	const after = heapAfterGc();
	results.perOperation(`heap per session holding SessionModels, ${sessions} sessions`, [(after - before) / sessions], {
		threshold: PER_SESSION,
	});
	for (const one of held) one.release();
	warm.release();
}

/** The JSON size of the definitions of the models in use (`IN_USE` of one provider's) against its whole list. */
async function definitionsRow(
	s: ProvidersServer & { readonly made: ProviderId[] },
	results: ReturnType<typeof benchResults>,
): Promise<void> {
	const session = await s.workspace("definitions");
	const provider = s.made[0]!;
	const held = await holdAs(s, worker(session), SessionModels, { workspace: session, agents: "own" });
	await until(held.ref.complete, (complete) => complete, context);
	const rows = await holdAs(s, worker(session), ModelProviderModels, { provider });
	const models = (await until(rows.ref.models, (list) => list.rows.length >= IN_USE, context)).rows;
	const definitions = await s.host.root(
		(ctx) => Promise.all(models.slice(0, IN_USE).map(({ model }) => held.ref.definition!({ provider, model }, ctx))),
		context,
		{ principal: worker(session) },
	);
	const whole = await s.host.root(
		(ctx) => Promise.all(models.map(({ model }) => held.ref.definition!({ provider, model }, ctx))),
		context,
		{ principal: worker(session) },
	);
	results.size(`a worker's definitions of ${IN_USE} models in use, JSON`, [JSON.stringify(definitions).length]);
	results.size("its provider's whole model list as definitions, JSON", [JSON.stringify(whole).length]);
	rows.release();
	held.release();
}

/** V8's `heapUsed` plus `external` after a full collection, in bytes. */
function heapAfterGc(): number {
	gc();
	gc();
	const { heapUsed, external } = process.memoryUsage();
	return heapUsed + external;
}

/** One reading of `code`'s heap in a process of its own, in bytes. */
function codeHeapApart(code: CodeSide): number {
	const child = spawnSync(process.execPath, [...process.execArgv, import.meta.filename, "--side", code], {
		encoding: "utf8",
		timeout: 120_000,
	});
	if (child.status !== 0) throw new Error(`${code}: ${child.stderr}`);
	return (JSON.parse(child.stdout.trim().split("\n").at(-1)!) as { bytes: number }).bytes;
}

/**
 * In this process: the heap `code` keeps once loaded as a worker loads a provider (`loadProvider`: one, or every
 * built-in one), in bytes.
 */
async function codeHeap(code: CodeSide): Promise<number> {
	const before = heapAfterGc();
	const kept = await Promise.all(
		(code === "one" ? ["anthropic"] : BUILT_IN_PROVIDERS.map(({ providerType }) => providerType)).map((id) =>
			loadProvider(id),
		),
	);
	const after = heapAfterGc();
	// Kept until read: the providers' modules and what they made stay reachable through `kept`.
	if (kept.length === 0) throw new Error("bench: nothing loaded");
	return after - before;
}
