/**
 * Load and validate a plan from JSON.
 *
 * Plan files are a trust boundary: they come from a person, a script, or a
 * model. Every field used by the scheduler is checked here before the plan
 * reaches the store.
 */

import { readFileSync } from "node:fs";
import { validatePlan } from "./plan.ts";
import type {
	Acceptance,
	AssertionResult,
	Budget,
	CommandCheck,
	ContractCheck,
	Plan,
	TaskKind,
	TaskSpec,
} from "./types.ts";
import { resolveCommit } from "./worktree.ts";

const TASK_KINDS = new Set<TaskKind>(["implement", "verify", "integrate", "investigate"]);
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.trim() === "") throw new Error(`${field} must be a non-empty string`);
	return value;
}

function optionalStringArray(value: unknown, field: string): string[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
		throw new Error(`${field} must be an array of strings`);
	}
	return value;
}

function requireNumber(value: unknown, field: string): number {
	if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${field} must be a number`);
	return value;
}

function parseAssertions(value: unknown, field: string): AssertionResult[] {
	if (value === undefined) return [];
	if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
	return value.map((item, index) => {
		if (!isRecord(item)) throw new Error(`${field}[${index}] must be an object`);
		return {
			name: requireString(item.name, `${field}[${index}].name`),
			pass: item.pass === undefined ? true : item.pass === true,
			detail: typeof item.detail === "string" ? item.detail : undefined,
		};
	});
}

function parseCommandCheck(value: unknown, field: string): CommandCheck {
	if (!isRecord(value)) throw new Error(`${field} must be an object`);
	return {
		name: requireString(value.name, `${field}.name`),
		command: requireString(value.command, `${field}.command`),
		timeoutMs: requireNumber(value.timeoutMs, `${field}.timeoutMs`),
	};
}

function parseContractCheck(value: unknown, field: string): ContractCheck {
	if (!isRecord(value)) throw new Error(`${field} must be an object`);
	if (!isRecord(value.request)) throw new Error(`${field}.request must be an object`);
	const method = requireString(value.request.method, `${field}.request.method`);
	if (!METHODS.has(method)) throw new Error(`${field}.request.method must be GET, POST, PUT, PATCH, or DELETE`);
	if (!isRecord(value.expect)) throw new Error(`${field}.expect must be an object`);
	const headers = value.request.headers;
	if (headers !== undefined) {
		if (!isRecord(headers) || Object.values(headers).some((header) => typeof header !== "string")) {
			throw new Error(`${field}.request.headers must be an object of strings`);
		}
	}
	return {
		name: requireString(value.name, `${field}.name`),
		request: {
			method: method as ContractCheck["request"]["method"],
			url: requireString(value.request.url, `${field}.request.url`),
			headers: headers as Record<string, string> | undefined,
			body: value.request.body as ContractCheck["request"]["body"],
		},
		expect: {
			status:
				value.expect.status === undefined
					? undefined
					: requireNumber(value.expect.status, `${field}.expect.status`),
			jsonSchema: value.expect.jsonSchema as ContractCheck["expect"]["jsonSchema"],
			assertions: parseAssertions(value.expect.assertions, `${field}.expect.assertions`),
		},
		secrets: optionalStringArray(value.secrets, `${field}.secrets`),
		idempotencyKey: typeof value.idempotencyKey === "string" ? value.idempotencyKey : undefined,
	};
}

export interface ParsePlanJsonOptions {
	/** Hand-written plans may declare contract checks; the planner may not, until they are implemented. */
	allowContracts?: boolean;
}

function parseAcceptance(value: unknown, field: string, options: ParsePlanJsonOptions): Acceptance {
	if (value === undefined) {
		return { commands: [], contracts: [], protectedPaths: [], flakyReruns: 0 };
	}
	if (!isRecord(value)) throw new Error(`${field} must be an object`);
	const commands = value.commands;
	const contracts = options.allowContracts === false ? undefined : value.contracts;
	if (commands !== undefined && !Array.isArray(commands)) throw new Error(`${field}.commands must be an array`);
	if (contracts !== undefined && !Array.isArray(contracts)) throw new Error(`${field}.contracts must be an array`);
	return {
		commands: (commands ?? []).map((item, index) => parseCommandCheck(item, `${field}.commands[${index}]`)),
		contracts:
			options.allowContracts === false
				? []
				: (contracts ?? []).map((item, index) => parseContractCheck(item, `${field}.contracts[${index}]`)),
		protectedPaths: optionalStringArray(value.protectedPaths, `${field}.protectedPaths`),
		flakyReruns: value.flakyReruns === undefined ? 0 : requireNumber(value.flakyReruns, `${field}.flakyReruns`),
	};
}

function parseBudget(value: unknown, field: string): Budget {
	if (!isRecord(value)) throw new Error(`${field} must be an object`);
	return {
		maxMinutes: requireNumber(value.maxMinutes, `${field}.maxMinutes`),
		maxTurns: requireNumber(value.maxTurns, `${field}.maxTurns`),
		maxCostUsd: requireNumber(value.maxCostUsd, `${field}.maxCostUsd`),
	};
}

function parseTask(value: unknown, index: number, options: ParsePlanJsonOptions): TaskSpec {
	const field = `tasks[${index}]`;
	if (!isRecord(value)) throw new Error(`${field} must be an object`);
	const kind = requireString(value.kind, `${field}.kind`);
	if (!TASK_KINDS.has(kind as TaskKind)) throw new Error(`${field}.kind is not a task kind`);
	return {
		id: requireString(value.id, `${field}.id`),
		kind: kind as TaskKind,
		title: requireString(value.title, `${field}.title`),
		dependsOn: optionalStringArray(value.dependsOn, `${field}.dependsOn`),
		writeScope: optionalStringArray(value.writeScope, `${field}.writeScope`),
		acceptance: parseAcceptance(value.acceptance, `${field}.acceptance`, options),
		budget: parseBudget(value.budget, `${field}.budget`),
	};
}

/** Lockfiles a package manager writes next to package.json. */
const DEPENDENCY_LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"];

/** A task that edits package.json may also commit the generated lockfile. */
function withDependencyLockfiles(task: TaskSpec): TaskSpec {
	if (!task.writeScope.includes("package.json")) return task;
	const writeScope = [...task.writeScope];
	for (const lockfile of DEPENDENCY_LOCKFILES) {
		if (!writeScope.includes(lockfile)) writeScope.push(lockfile);
	}
	return { ...task, writeScope };
}

/** Parse a plan value, throwing one readable error on the first invalid field. */
export function parsePlanJson(value: unknown, options: ParsePlanJsonOptions = {}): Plan {
	if (!isRecord(value)) throw new Error("plan must be an object");
	const tasks = value.tasks;
	if (!Array.isArray(tasks)) throw new Error("plan.tasks must be an array");
	const plan: Plan = {
		id: requireString(value.id, "plan.id"),
		requirement: requireString(value.requirement, "plan.requirement"),
		baseCommit: typeof value.baseCommit === "string" && value.baseCommit !== "" ? value.baseCommit : "HEAD",
		policyVersion: value.policyVersion === undefined ? 1 : requireNumber(value.policyVersion, "plan.policyVersion"),
		tasks: tasks.map((task, index) => withDependencyLockfiles(parseTask(task, index, options))),
	};
	const issues = validatePlan(plan);
	if (issues.length > 0) throw new Error(`plan is invalid: ${issues.map((issue) => issue.message).join("; ")}`);
	return plan;
}

/** Read a plan file and resolve its base revision to a commit sha. */
export async function loadPlanFile(filePath: string, repoRoot: string): Promise<Plan> {
	const raw = readFileSync(filePath, "utf8");
	let value: unknown;
	try {
		value = JSON.parse(raw);
	} catch (error) {
		throw new Error(`plan file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
	}
	// External contract checks are not implemented yet, so a plan file that still
	// contains them must not block the run.
	const plan = parsePlanJson(value, { allowContracts: false });
	return { ...plan, baseCommit: await resolveCommit(repoRoot, plan.baseCommit) };
}
