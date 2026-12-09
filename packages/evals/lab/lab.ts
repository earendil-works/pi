// The code mode lab: runs scenarios against real models through pi's CLI (this checkout's source, the user's
// ~/.pi/agent sign-ins), records what the model did, and renders `api()` answers over the real MCP catalog.
// See README.md.

import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { type DiscoveryCatalog, discover } from "../../codemode/src/discovery.ts";
import { createMcpResultSchema, createMcpToolName, normalizeMcpInputSchema } from "../../mcp/src/index.ts";
import { loadServers, namespaceOf } from "./catalog.ts";
import type { Scenario } from "./scenario.ts";

const LAB = dirname(fileURLToPath(import.meta.url));
const RESULTS = join(LAB, "results");
const DEFAULT_PI_ROOT = resolve(LAB, "../../..");
/** Providers signed in with OAuth: parallel runs refresh the token at once and can invalidate the sign-in. */
const OAUTH_PROVIDERS = new Set(["anthropic", "openai-codex", "github-copilot"]);

const USAGE = `Usage: node lab.ts <command> ...

  run <scenario> [--model provider/id] [--thinking level] [--reps N] [--parallel N] [--tag name]
                 [--presentation declared|none|hint|pointer|typed|compact|rule|feedback|unwrap] [--pi-root dir] [--force] [-- extra pi args]
      Runs a scenario (scenarios/<name>.ts) N times through pi, records each run in results/.
      --presentation: what the model reads about directly offered tools in scripts (extension.ts).
  report [results dirs...]          Summarizes runs (default: every results dir), one line per dir.
  show <results dir> [run]          What the model wrote and got back in one run (default: the first).
  api '<json args>' [--full]        Renders api(...) over the whole catalog, e.g. '["radius"]' or '[{"query":"x"}]'.
  api --bench                       Total size of api() answers to a fixed set of searches.
  eval <filter> [--model provider/id] [--reps N] [--parallel N] [--file evals/x.eval.ts]
      Runs an evals-package eval (default evals/codemode-tools.eval.ts, tests matching <filter>) N times.
  scenarios                         Lists the scenarios.`;

/** One run's record: what `report` and `show` read. */
type RunRecord = {
	run: number;
	ok: boolean;
	why?: string;
	answer: string;
	requests: number;
	/** Every tool call, by tool name: a model may also go around code mode (`bash` with `curl`). */
	calls: Record<string, number>;
	scripts: { code: string; failed: boolean; output: string }[];
	flags: string[];
	input: number;
	output: number;
	cost: number;
	seconds: number;
	codemodeSectionChars?: number;
};

async function loadScenario(name: string): Promise<{ path: string; scenario: Scenario }> {
	const path = existsSync(name) ? resolve(name) : join(LAB, "scenarios", `${name}.ts`);
	if (!existsSync(path)) throw new Error(`no scenario ${name} (scenarios/<name>.ts or a path)`);
	return { path, scenario: ((await import(path)) as { default: Scenario }).default };
}

async function run(args: string[]): Promise<void> {
	const dash = args.indexOf("--");
	const extra = dash === -1 ? [] : args.slice(dash + 1);
	const { values, positionals } = parseArgs({
		args: dash === -1 ? args : args.slice(0, dash),
		allowPositionals: true,
		options: {
			model: { type: "string", default: "radius/deepseek-v4.1-flash" },
			thinking: { type: "string", default: "high" },
			reps: { type: "string", default: "3" },
			parallel: { type: "string", default: "1" },
			tag: { type: "string" },
			presentation: { type: "string", default: "declared" },
			"pi-root": { type: "string", default: DEFAULT_PI_ROOT },
			force: { type: "boolean", default: false },
		},
	});
	const name = positionals[0];
	if (name === undefined) throw new Error("run needs a scenario");
	const { path, scenario } = await loadScenario(name);
	const reps = Number(values.reps);
	const parallel = Number(values.parallel);
	const provider = values.model.split("/")[0]!;
	if (parallel > 1 && OAUTH_PROVIDERS.has(provider) && !values.force) {
		throw new Error(`${provider} signs in with OAuth; parallel runs can invalidate the sign-in (--force to do it anyway)`);
	}
	const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
	const dir = join(
		RESULTS,
		[stamp, basename(path, ".ts"), values.model.replace(/\//g, "_"), values.tag].filter(Boolean).join("-"),
	);
	mkdirSync(dir, { recursive: true });
	const fake = scenario.catalog !== undefined || scenario.servers !== undefined;
	const piArgs = [
		"--no-session",
		"-p",
		"--mode",
		"json",
		"--model",
		values.model,
		"--thinking",
		values.thinking,
		"--no-context-files",
		"--no-skills",
		"--no-prompt-templates",
		"--no-extensions",
		"-e",
		"builtin:codemode",
		"--tools",
		scenario.tools ?? (fake ? "codemode,mcp__*" : "+codemode"),
		...(fake ? ["--no-mcp", "-e", join(LAB, "extension.ts")] : ["-e", "builtin:mcp"]),
		...extra,
		scenario.prompt,
	];
	writeFileSync(
		join(dir, "meta.json"),
		JSON.stringify(
			{
				scenario: basename(path, ".ts"),
				path,
				model: values.model,
				thinking: values.thinking,
				tag: values.tag,
				presentation: values.presentation,
				piArgs,
			},
			null,
			2,
		),
	);
	console.log(`${scenario.description}\n${dir}`);
	// An empty working directory but for the scenario's files, so no project files reach the prompt.
	const cwd = mkdtempSync(join(tmpdir(), "codemode-lab-"));
	for (const [file, contents] of Object.entries(scenario.files ?? {})) {
		mkdirSync(dirname(join(cwd, file)), { recursive: true });
		writeFileSync(join(cwd, file), contents);
	}
	const records: RunRecord[] = [];
	let next = 1;
	const worker = async () => {
		while (next <= reps) {
			const index = next++;
			const env = { ...process.env, LAB_SCENARIO: path, LAB_PRESENTATION: values.presentation };
			const record = await runOnce(index, dir, cwd, join(values["pi-root"], "pi-test.sh"), piArgs, env, scenario);
			records.push(record);
			console.log(line(record));
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
	records.sort((a, b) => a.run - b.run);
	writeFileSync(join(dir, "runs.jsonl"), `${records.map((record) => JSON.stringify(record)).join("\n")}\n`);
	console.log(summary(records));
}

async function runOnce(
	index: number,
	dir: string,
	cwd: string,
	pi: string,
	piArgs: string[],
	env: NodeJS.ProcessEnv,
	scenario: Scenario,
): Promise<RunRecord> {
	const eventsPath = join(dir, `run-${index}.jsonl`);
	const started = performance.now();
	await new Promise<void>((done) => {
		const child = spawn(pi, piArgs, {
			cwd,
			env,
			// pi -p reads piped stdin as part of the prompt and would wait for it to end.
			stdio: ["ignore", "pipe", "pipe"],
		});
		child.stdout.pipe(createWriteStream(eventsPath));
		child.stderr.pipe(createWriteStream(join(dir, `run-${index}.err`)));
		child.on("close", () => done());
	});
	const record = readRun(eventsPath, index, scenario);
	record.seconds = Math.round((performance.now() - started) / 100) / 10;
	return record;
}

/** Error texts of failed scripts, and what they say the model did wrong. */
const FLAGS: [RegExp, string][] = [
	[/is a namespace, not a tool/, "called-namespace"],
	[/not a function/, "not-a-function"],
	[/does not exist/, "missing-member"],
	[/hides the global/, "shadowed-global"],
	[/api\(\) takes/, "api-misuse"],
	[/is not connected/, "unconnected-tool"],
	[/SyntaxError/, "syntax-error"],
];

function readRun(eventsPath: string, index: number, scenario: Scenario): RunRecord {
	const record: RunRecord = {
		run: index,
		ok: false,
		answer: "",
		requests: 0,
		calls: {},
		scripts: [],
		flags: [],
		input: 0,
		output: 0,
		cost: 0,
		seconds: 0,
	};
	const codes = new Map<string, string>();
	for (const line of readFileSync(eventsPath, "utf8").split("\n")) {
		if (!line.startsWith("{")) continue;
		const event = JSON.parse(line) as { type: string; message?: Message };
		if (event.type !== "message_end" || event.message === undefined) continue;
		const message = event.message;
		if (message.role === "system") {
			const section = message.sections?.codemode;
			if (typeof section === "string") record.codemodeSectionChars = section.length;
		} else if (message.role === "assistant") {
			record.requests++;
			const usage = message.usage ?? {};
			record.input += (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
			record.output += usage.output ?? 0;
			record.cost += usage.cost?.total ?? 0;
			for (const block of message.content ?? []) {
				if (block.type === "toolCall" && block.name !== undefined) {
					record.calls[block.name] = (record.calls[block.name] ?? 0) + 1;
					if (block.name === "codemode") codes.set(block.id ?? "", String(block.arguments?.code ?? ""));
				}
				if (block.type === "text" && block.text) record.answer = block.text;
			}
		} else if (message.role === "toolResult" && message.toolName === "codemode") {
			const output = (message.content ?? []).map((block) => block.text ?? "").join("");
			const failed = message.isError === true || output.startsWith("Script failed");
			record.scripts.push({ code: codes.get(message.toolCallId ?? "") ?? "", failed, output });
			if (failed) for (const [pattern, flag] of FLAGS) if (pattern.test(output)) record.flags.push(flag);
		}
	}
	if (record.requests === 0) record.why = "no model response (see the .err file)";
	else {
		const verdict = scenario.check(record.answer);
		record.ok = verdict === true;
		if (verdict !== true) record.why = verdict;
	}
	return record;
}

type Message = {
	role: string;
	toolName?: string;
	toolCallId?: string;
	isError?: boolean;
	sections?: Record<string, string | null>;
	usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } };
	content?: { type: string; text?: string; name?: string; id?: string; arguments?: { code?: unknown } }[];
};

function line(record: RunRecord): string {
	const failed = record.scripts.filter((script) => script.failed).length;
	return [
		`run ${record.run}: ${record.ok ? "ok  " : "FAIL"}`,
		`scripts=${record.scripts.length}${failed ? ` (${failed} failed)` : ""}`,
		Object.keys(record.calls).some((name) => name !== "codemode")
			? `calls=${Object.entries(record.calls)
					.map(([name, count]) => `${name}×${count}`)
					.join(",")}`
			: "",
		`input=${record.input}`,
		`output=${record.output}`,
		`$${record.cost.toFixed(4)}`,
		`${record.seconds}s`,
		record.flags.length > 0 ? `flags=${record.flags.join(",")}` : "",
		record.why ? `— ${record.why}` : "",
	]
		.filter(Boolean)
		.join(" ");
}

function summary(records: readonly RunRecord[]): string {
	if (records.length === 0) return "no runs";
	const mean = (pick: (record: RunRecord) => number) =>
		records.reduce((sum, record) => sum + pick(record), 0) / records.length;
	const inputs = records.map((record) => record.input).sort((a, b) => a - b);
	const flags = new Map<string, number>();
	for (const record of records) for (const flag of record.flags) flags.set(flag, (flags.get(flag) ?? 0) + 1);
	return [
		`correct ${records.filter((record) => record.ok).length}/${records.length}`,
		`input mean ${Math.round(mean((record) => record.input))} (${inputs[0]}–${inputs.at(-1)})`,
		`scripts mean ${mean((record) => record.scripts.length).toFixed(1)}`,
		`failed scripts ${records.reduce((sum, record) => sum + record.scripts.filter((script) => script.failed).length, 0)}`,
		`cost $${records.reduce((sum, record) => sum + record.cost, 0).toFixed(4)}`,
		flags.size > 0 ? `flags ${[...flags].map(([flag, count]) => `${flag}×${count}`).join(" ")}` : "",
	]
		.filter(Boolean)
		.join(" · ");
}

function listResults(): string[] {
	if (!existsSync(RESULTS)) return [];
	return readdirSync(RESULTS)
		.sort()
		.map((name) => join(RESULTS, name));
}

function readRecords(dir: string): RunRecord[] {
	const path = join(dir, "runs.jsonl");
	if (!existsSync(path)) return [];
	return readFileSync(path, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line) as RunRecord);
}

function report(dirs: readonly string[]): void {
	for (const dir of dirs) {
		const records = readRecords(dir);
		if (records.length > 0) console.log(`${basename(dir)}\n  ${summary(records)}`);
	}
}

function show(dir: string | undefined, index: number): void {
	if (dir === undefined) throw new Error("show needs a results dir");
	const record = readRecords(dir).find((candidate) => candidate.run === index);
	if (record === undefined) throw new Error(`no run ${index} in ${dir}`);
	console.log(line(record));
	for (const [number, script] of record.scripts.entries()) {
		console.log(`\n── script ${number + 1}${script.failed ? " (failed)" : ""} ──\n${script.code}\n── output ──`);
		console.log(script.output.length > 3000 ? `${script.output.slice(0, 3000)}\n… (${script.output.length} chars)` : script.output);
	}
	console.log(`\n── answer ──\n${record.answer}`);
}

/** The catalog as `api()` sees it inside a pi session that has all 42 servers. */
function wholeCatalog(): DiscoveryCatalog {
	const servers = loadServers("all");
	return {
		namespaces: servers.map(namespaceOf),
		tools: servers.flatMap((server) =>
			server.tools.map((tool) => ({
				name: createMcpToolName(server.name, tool.name),
				namespace: namespaceOf(server).name,
				description: tool.description ?? "",
				inputSchema: normalizeMcpInputSchema(tool.inputSchema) as Record<string, unknown>,
				outputSchema: createMcpResultSchema(tool.outputSchema) as Record<string, unknown>,
			})),
		),
	};
}

const BENCH_SEARCHES = [
	"github latest release repository",
	"who is on call right now",
	"list open pull requests",
	"create a jira issue",
	"search sentry errors for a project",
	"send a slack message",
	"query grafana dashboard",
	"list azure storage accounts",
	"twilio send sms",
	"browse a web page screenshot",
	"notion search pages",
	"list organization members",
];

function api(args: string[]): void {
	const catalog = wholeCatalog();
	if (args[0] === "--bench") {
		let total = 0;
		for (const query of BENCH_SEARCHES) {
			const chars = (discover(catalog, "api", [{ query }]) as string).length;
			total += chars;
			console.log(`${String(chars).padStart(6)}  ${query}`);
		}
		console.log(`${String(total).padStart(6)}  total (~${Math.round(total / 4)} tokens)`);
		return;
	}
	if (args[0] === undefined) throw new Error("api needs JSON arguments, e.g. '[\"radius\"]'");
	const text = discover(catalog, "api", JSON.parse(args[0]) as unknown[]) as string;
	console.log(args.includes("--full") || text.length <= 6000 ? text : `${text.slice(0, 6000)}\n… (--full for all)`);
	console.error(`${text.length} chars, ~${Math.round(text.length / 4)} tokens`);
}

async function evalPackage(args: string[]): Promise<void> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			model: { type: "string", default: "radius/deepseek-v4.1-flash" },
			reps: { type: "string", default: "3" },
			parallel: { type: "string", default: "1" },
			file: { type: "string", default: "evals/codemode-tools.eval.ts" },
			force: { type: "boolean", default: false },
		},
	});
	const [provider, ...model] = values.model.split("/");
	if (Number(values.parallel) > 1 && OAUTH_PROVIDERS.has(provider!) && !values.force) {
		throw new Error(`${provider} signs in with OAuth; parallel runs can invalidate the sign-in (--force to do it anyway)`);
	}
	const dir = join(RESULTS, `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-eval-${provider}_${model.join("_")}`);
	mkdirSync(dir, { recursive: true });
	const evals = resolve(LAB, "..");
	let next = 1;
	const reps = Number(values.reps);
	const worker = async () => {
		while (next <= reps) {
			const index = next++;
			const output = join(dir, `run-${index}.json`);
			await new Promise<void>((done) => {
				const child = spawn(
					"npx",
					[
						"vitest",
						"run",
						"--config",
						"vitest.evals.config.ts",
						"--project",
						"host",
						values.file,
						...(positionals[0] ? ["-t", positionals[0]] : []),
						"--reporter=json",
						`--outputFile=${output}`,
					],
					{ cwd: evals, env: { ...process.env, PI_PROVIDER: provider, PI_MODEL: model.join("/") }, stdio: "ignore" },
				);
				child.on("close", () => done());
			});
			for (const result of evalResults(output)) console.log(`run ${index}: ${result}`);
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, Number(values.parallel)) }, worker));
	console.log(dir);
}

/** One line per eval case of a Vitest JSON report: its name, whether it was right, and the session's usage. */
function evalResults(path: string): string[] {
	if (!existsSync(path)) return ["no report (vitest failed to start?)"];
	const report = JSON.parse(readFileSync(path, "utf8")) as {
		testResults: { assertionResults: { meta?: { eval?: { output?: unknown }; harness?: EvalHarnessMeta } }[] }[];
	};
	return report.testResults.flatMap((file) =>
		file.assertionResults.flatMap(({ meta }) => {
			const harness = meta?.harness;
			if (harness === undefined) return [];
			const usage = harness.run?.usage ?? {};
			const extra = usage.metadata ?? {};
			const input = (usage.inputTokens ?? 0) + (extra.cacheReadTokens ?? 0) + (extra.cacheWriteTokens ?? 0);
			return [
				`${harness.name}: ${JSON.stringify(meta?.eval?.output)} input=${input} output=${usage.outputTokens} toolCalls=${usage.toolCalls} $${(extra.estimatedCostUsd ?? 0).toFixed(4)}`,
			];
		}),
	);
}

type EvalHarnessMeta = {
	name?: string;
	run?: {
		usage?: {
			inputTokens?: number;
			outputTokens?: number;
			toolCalls?: number;
			metadata?: { cacheReadTokens?: number; cacheWriteTokens?: number; estimatedCostUsd?: number };
		};
	};
};

async function listScenarios(): Promise<void> {
	for (const file of readdirSync(join(LAB, "scenarios")).filter((name) => name.endsWith(".ts")).sort()) {
		const { scenario } = await loadScenario(join(LAB, "scenarios", file));
		console.log(`${basename(file, ".ts").padEnd(22)} ${scenario.catalog || scenario.servers ? "fake" : "live"}  ${scenario.description}`);
	}
}

// Last, so the constants above are initialized when a command runs.
const [command, ...rest] = process.argv.slice(2);
switch (command) {
	case "run":
		await run(rest);
		break;
	case "report":
		report(rest.length > 0 ? rest : listResults());
		break;
	case "show":
		show(rest[0], Number(rest[1] ?? 1));
		break;
	case "api":
		api(rest);
		break;
	case "eval":
		await evalPackage(rest);
		break;
	case "scenarios":
		await listScenarios();
		break;
	default:
		console.log(USAGE);
}
