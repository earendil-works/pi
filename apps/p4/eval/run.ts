// The eval's command: runs each task against each model, every run in a fresh Pi of its own inside macOS's sandbox
// (`session.ts` under `sandbox.sb`), and writes a summary. The credentials come from pi's `~/.pi/agent/auth.json`, read
// here only and handed to each run on stdin: a subscription's access token without its refresh token (a refresh would
// rotate it and sign pi out), so an access token about to expire is refused with what to do; an API key as it is.
//
//   node --conditions=source --disable-warning=ExperimentalWarning eval/run.ts [--models a,b] [--tasks x,y]
//     [--out dir] [--parallel n] [--timeout minutes] [--thinking level]

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { RunInput, RunResult } from "./session.ts";
import { TASKS } from "./tasks.ts";

/** The models tried when `--models` names none: `<provider>/<model>`, the provider pi-ai's id. */
const MODELS = [
	"anthropic/claude-opus-5-5",
	"openrouter/openai/gpt-6.3-astra",
	"openrouter/z-ai/glm-5.4",
	"openrouter/moonshotai/kimi-k3.1-pro",
	"openrouter/deepseek/deepseek-v4-pro",
];

const EVAL = fileURLToPath(new URL(".", import.meta.url));

const { values } = parseArgs({
	options: {
		models: { type: "string" },
		tasks: { type: "string" },
		out: { type: "string" },
		parallel: { type: "string", default: "2" },
		timeout: { type: "string", default: "20" },
		thinking: { type: "string", default: "medium" },
		summarize: { type: "string" },
	},
});

// `--summarize <dir>`: the summary of runs written before, again (after a change of the summary).
if (values.summarize !== undefined) {
	const dir = resolve(values.summarize);
	const found: RunResult[] = [];
	for (const task of await readdir(dir, { withFileTypes: true }))
		if (task.isDirectory())
			for (const run of await readdir(join(dir, task.name)))
				found.push(JSON.parse(await readFile(join(dir, task.name, run, "result.json"), "utf8")) as RunResult);
	const summary = summarize(found, [], [...new Set(found.map(({ task }) => task))]);
	await writeFile(join(dir, "summary.md"), summary);
	console.log(summary);
	process.exit(0);
}
const models = values.models?.split(",") ?? MODELS;
const tasks = values.tasks?.split(",") ?? TASKS.map(({ id }) => id);
const out = resolve(values.out ?? join(EVAL, "runs", new Date().toISOString().replaceAll(":", "-").slice(0, 19)));
const timeoutMs = Number(values.timeout) * 60_000;
const thinking = values.thinking as RunInput["thinking"];

const auth = JSON.parse(await readFile(join(homedir(), ".pi", "agent", "auth.json"), "utf8")) as Record<
	string,
	Record<string, unknown>
>;

/** One run: a task on a model, with its credential, or why it can't run. */
type Planned = {
	readonly task: string;
	readonly spec: string;
	readonly providerType: string;
	readonly model: string;
	readonly credential: unknown;
	readonly dir: string;
};

const planned: Planned[] = [];
const skipped: string[] = [];
for (const spec of models) {
	const providerType = spec.slice(0, spec.indexOf("/"));
	const model = spec.slice(spec.indexOf("/") + 1);
	const credential = credentialOf(providerType, tasks.length * timeoutMs);
	if (typeof credential === "string") {
		skipped.push(`${spec}: ${credential}`);
		continue;
	}
	for (const task of tasks)
		planned.push({ task, spec, providerType, model, credential, dir: join(out, task, slug(spec)) });
}
await mkdir(out, { recursive: true });
console.log(`eval: ${planned.length} runs into ${out}`);
for (const line of skipped) console.log(`eval: skipped ${line}`);

/** The runs' processes now running: each the leader of its own process group (its server's workers among it). */
const running = new Set<number>();
// Stopping the eval stops every run with everything it started.
for (const signal of ["SIGINT", "SIGTERM"] as const)
	process.once(signal, () => {
		for (const pid of running) process.kill(-pid, "SIGKILL");
		process.exit(130);
	});

const results: RunResult[] = [];
const queue = [...planned];
await Promise.all(
	Array.from({ length: Math.max(1, Number(values.parallel)) }, async () => {
		for (let next = queue.shift(); next !== undefined; next = queue.shift()) results.push(await runOne(next));
	}),
);
const summary = summarize(results, skipped, tasks);
await writeFile(join(out, "summary.md"), summary);
console.log(summary);

/**
 * The credential of `providerType` from pi's `auth.json` for runs lasting up to `forMs`: an API key as it is; a
 * subscription's access token without its refresh token; else why not (no sign-in, or an access token too old).
 */
function credentialOf(providerType: string, forMs: number): unknown {
	const stored = auth[providerType];
	if (stored === undefined) return `no sign-in to ${providerType} in ~/.pi/agent/auth.json`;
	if (stored.type === "api_key") return { type: "api_key", key: stored.key };
	const expires = Number(stored.expires);
	if (!(expires > Date.now() + forMs))
		return `its access token expires before the runs end: use pi with ${providerType} once to refresh it`;
	// No refresh token: p4 must never rotate it (pi's own copy would stop working).
	return { ...stored, refresh: "" };
}

/** Runs `run` in its own sandboxed process; its result, or a failure when the process wrote none. */
async function runOne(run: Planned): Promise<RunResult> {
	await mkdir(run.dir, { recursive: true });
	const home = await mkdtemp(join(tmpdir(), "p4-eval-home-"));
	const input: RunInput = {
		providerType: run.providerType,
		model: run.model,
		thinking,
		credential: run.credential,
		task: run.task,
		out: run.dir,
		timeoutMs,
	};
	const log = createWriteStream(join(run.dir, "log.txt"));
	const started = Date.now();
	console.log(`eval: ${run.task} on ${run.spec}…`);
	const code = await new Promise<number | null>((done) => {
		const child = spawn(
			"sandbox-exec",
			[
				"-f",
				join(EVAL, "sandbox.sb"),
				"-D",
				`HOME=${homedir()}`,
				"-D",
				`OUT=${run.dir}`,
				process.execPath,
				"--conditions=source",
				"--disable-warning=ExperimentalWarning",
				join(EVAL, "session.ts"),
			],
			{
				cwd: EVAL,
				// A minimal environment: no keys or tokens of the person's shell reach the run.
				env: {
					PATH: process.env.PATH,
					HOME: home,
					TMPDIR: tmpdir(),
					LANG: "en_US.UTF-8",
					CHROMIUM_BIN: process.env.CHROMIUM_BIN,
				},
				stdio: ["pipe", "pipe", "pipe"],
				detached: true,
			},
		);
		const pid = child.pid!;
		running.add(pid);
		child.stdout.pipe(log, { end: false });
		child.stderr.pipe(log, { end: false });
		child.stdin.end(JSON.stringify(input));
		child.on("close", (exit) => {
			running.delete(pid);
			done(exit);
		});
	});
	log.end();
	await rm(home, { recursive: true, force: true });
	const result = await readFile(join(run.dir, "result.json"), "utf8").then(
		(text) => JSON.parse(text) as RunResult,
		() => undefined,
	);
	const done = result ?? {
		providerType: run.providerType,
		model: run.model,
		task: run.task,
		durationMs: Date.now() - started,
		timedOut: false,
		failure: `the run's process ended with ${code} and wrote no result: see log.txt`,
		checks: [],
	};
	const passed = done.checks.filter(({ pass }) => pass).length;
	console.log(
		`eval: ${run.task} on ${run.spec}: ${passed}/${done.checks.length}${done.failure === undefined ? "" : " (failed)"}`,
	);
	return done;
}

/** The results as a Markdown table per task, then each run's failed checks and failures. */
function summarize(results: readonly RunResult[], skipped: readonly string[], tasks: readonly string[]): string {
	const lines = ["# Eval", ""];
	for (const task of tasks) {
		lines.push(
			`## ${task}`,
			"",
			"| model | checks | answers | calls (scripts) | api() | docs | tokens in (cache reads) / out | cost | agent / total |",
			"|---|---|---|---|---|---|---|---|---|",
		);
		for (const result of results.filter((each) => each.task === task)) {
			const o = result.observed;
			const passed = result.checks.filter(({ pass }) => pass).length;
			const docs = o?.calls.filter(({ name }) => name.startsWith("docs__")).length ?? 0;
			const scripted = o?.calls.filter(({ fromScript }) => fromScript).length ?? 0;
			const note = result.failure !== undefined ? " ✗" : result.timedOut ? " ⏱" : "";
			lines.push(
				`| ${result.providerType}/${result.model}${note} | ${passed}/${result.checks.length} | ${o?.answers ?? 0} | ` +
					`${o?.calls.length ?? 0} (${scripted}) | ${o?.lookups.length ?? 0} | ${docs} | ` +
					`${thousands((o?.usage.input ?? 0) + (o?.usage.cacheRead ?? 0) + (o?.usage.cacheWrite ?? 0))} (${thousands(o?.usage.cacheRead ?? 0)}) / ` +
					`${thousands(o?.usage.output ?? 0)} | $${(o?.usage.cost ?? 0).toFixed(3)} | ` +
					`${result.agentMs === undefined ? "?" : Math.round(result.agentMs / 1000)} / ${Math.round(result.durationMs / 1000)} s |`,
			);
		}
		lines.push("");
	}
	const notes = results.flatMap((result) => [
		...result.checks
			.filter(({ pass }) => !pass)
			.map(({ check, why }) => `- ${result.task} on ${result.model}: ${check} failed (${why})`),
		...(result.failure === undefined
			? []
			: [`- ${result.task} on ${result.model}: ${result.failure.split("\n")[0]}`]),
	]);
	if (notes.length > 0) lines.push("## Notes", "", ...notes, "");
	if (skipped.length > 0) lines.push("## Skipped", "", ...skipped.map((line) => `- ${line}`), "");
	return lines.join("\n");
}

/** `n` in thousands, `12.3k`; as it is below a thousand. */
function thousands(n: number): string {
	return n < 1000 ? String(n) : `${(n / 1000).toFixed(1)}k`;
}

/** A model spec as a folder name. */
function slug(spec: string): string {
	return spec.replaceAll("/", "__");
}
