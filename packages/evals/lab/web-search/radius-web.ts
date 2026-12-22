// Web-search scenarios over Radius: the MCP server's `tools_webSearch_run` as the gateway serves it today, and variants
// of a proposed contract. The fake Radius answers from its search provider, Parallel, directly (live Search and
// Extract APIs, `PARALLEL_API_KEY`). Every variant builds the same kind of search request (objective, queries, mode
// `fast`, max_results); the variants differ in what the model is offered (schema, description, an extract operation)
// and in how excerpts come back (cut to ~280 characters or whole). The gateway's fetch policy and excerpt budgets are
// not modeled.
//
// The questions are real web facts (questions.json, from SealQA), unlike the lab's other scenarios: answering them is
// the point. `bash` stays available in every variant because today's tool tells the model to curl result pages; a
// variant without it would be handicapped by that, not by its contract.
//
// The question comes from `LAB_ITEM` (an id in questions.json, or in the file at `LAB_QUESTIONS`), read when a run
// starts; tag runs with it.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadServers, type McpServerSpec, type McpToolSpec } from "../catalog.ts";
import type { Handler, Scenario } from "../scenario.ts";

/** A gateway contract for `tools_webSearch_run`, see {@link CONTRACTS}. */
export type Contract = "shipped" | "flat" | "proposed" | "proposed-no-extract" | "proposed-short-excerpts";

/** The question named by `LAB_ITEM` through the Radius MCP server under `contract`. */
export function webSearchScenario(contract: Contract): Scenario {
	const shape = CONTRACTS[contract];
	const radius = radiusServer(shape);
	const handlers: Record<string, Handler> = {
		"radius/tools_webSearch_run": (args) => search(shape, args),
		"radius/find_operations": findOperations(radius),
		"radius/organizations_webSearch_read": () => ({ ok: true, option: "parallel_zdr_fast", options: [] }),
	};
	if (shape.extract) handlers["radius/tools_webExtract_run"] = extract;
	return {
		description: `web search through Radius MCP, ${contract}: ${shape.summary} (LAB_ITEM picks the question)`,
		// Read only by `run`, so listing scenarios works without a key.
		get prompt() {
			if (!process.env.PARALLEL_API_KEY) throw new Error("PARALLEL_API_KEY is not set");
			return promptOf(question());
		},
		servers: [radius],
		tools: "codemode,bash,mcp__*",
		handlers,
		check: (answer) => check(question().answer, answer),
	};
}

type Shape = {
	summary: string;
	/** Tool arguments under `body` (as the gateway's OpenAPI-derived tools take them today) or at the top level. */
	wrapped: boolean;
	/** `search_queries` and a described objective, or today's single `query`. */
	queries: boolean;
	/** Characters kept of each result's excerpts; `undefined` keeps them whole. */
	excerptChars: number | undefined;
	extract: boolean;
};

/**
 * Today's gateway, as far as it can be observed: the catalog's schema and description, and the searches it sends to
 * Parallel (one query, the objective set to it when the model gives none, mode `fast`). How the gateway cuts excerpts
 * to "~280 chars" is not observable; this joins a result's excerpts and cuts at 280 characters.
 */
const SHIPPED_EXCERPT_CHARS = 280;

const CONTRACTS: Readonly<Record<Contract, Shape>> = {
	shipped: {
		summary: "today's contract, body-wrapped query, ~280-char excerpts, no extract",
		wrapped: true,
		queries: false,
		excerptChars: SHIPPED_EXCERPT_CHARS,
		extract: false,
	},
	flat: {
		summary: "today's search with top-level arguments, nothing required",
		wrapped: false,
		queries: false,
		excerptChars: SHIPPED_EXCERPT_CHARS,
		extract: false,
	},
	proposed: {
		summary: "top-level arguments, objective and queries, whole excerpts, extract",
		wrapped: false,
		queries: true,
		excerptChars: undefined,
		extract: true,
	},
	"proposed-no-extract": {
		summary: "proposed without the extract operation",
		wrapped: false,
		queries: true,
		excerptChars: undefined,
		extract: false,
	},
	"proposed-short-excerpts": {
		summary: "proposed with ~280-char excerpts",
		wrapped: false,
		queries: true,
		excerptChars: SHIPPED_EXCERPT_CHARS,
		extract: true,
	},
};

/** The catalog's Radius server with `tools_webSearch_run` (and `tools_webExtract_run`) as `shape` offers them. */
function radiusServer(shape: Shape): McpServerSpec {
	const [radius] = loadServers(["radius"]);
	if (radius === undefined) throw new Error("catalog: no radius server");
	const tools = radius.tools.map((tool) => {
		if (tool.name !== "tools_webSearch_run") return tool;
		const description = shape.queries ? proposedSearchDescription(shape) : tool.description;
		const inputSchema = shape.wrapped ? tool.inputSchema : shape.queries ? PROPOSED_SEARCH_INPUT : FLAT_SEARCH_INPUT;
		return { ...tool, description, inputSchema };
	});
	return { ...radius, tools: shape.extract ? [...tools, EXTRACT_TOOL] : tools };
}

function proposedSearchDescription(shape: Shape): string {
	const excerpts =
		shape.excerptChars === undefined
			? "Excerpts are chosen for the objective."
			: `Results contain short excerpts (~${shape.excerptChars} chars), chosen for the objective.`;
	const more = shape.extract
		? "When they are not enough, call tools_webExtract_run with the result URLs and the same objective instead of " +
			"fetching raw HTML."
		: "When they are not enough, fetch the returned URLs directly with your HTTP client (such as curl).";
	return [
		"Search the web.",
		"Returns ranked results with excerpts focused on the objective, using the organization's search policy. " +
			"Limits and USD prices per successful search are advertised by the gateway catalog.",
		"",
		"Use when: search the public web; find current online sources.",
		"Side effect: Sends the objective and queries to Parallel. " +
			"Successful ZDR searches charge organization credits; standard searches are free.",
		"Note: Write `objective` as the full question or goal, with the constraints that matter " +
			"(entities, dates, what counts as an answer). " +
			"Give 2-3 short keyword `search_queries` that approach it differently.",
		`Note: ${excerpts} ${more}`,
		"Risk: external-action. HTTP: POST /v1/search.",
	].join("\n");
}

// No field is required by these schemas: models drop wrappers and fields, a schema rejection costs the model a failed
// script, and the gateway can search with the objective as the query.
const FLAT_SEARCH_INPUT = {
	type: "object",
	properties: {
		query: { type: "string", description: "One search query." },
		objective: { type: "string", description: "The research goal." },
		max_results: { type: "integer", minimum: 1 },
	},
};

const PROPOSED_SEARCH_INPUT = {
	type: "object",
	properties: {
		objective: {
			type: "string",
			description: "The full question or goal the search serves. Strongly recommended.",
		},
		search_queries: {
			type: "array",
			items: { type: "string" },
			maxItems: 5,
			description: "2-3 short keyword queries (3-6 words each).",
		},
		query: { type: "string", description: "One query; same as search_queries with one item." },
		max_results: { type: "integer", minimum: 1 },
	},
};

const EXTRACT_TOOL: McpToolSpec = {
	name: "tools_webExtract_run",
	title: "Extract web pages",
	description: [
		"Extract web pages.",
		"Returns the parts of each page that serve the objective, as clean text, using the organization's search policy.",
		"",
		"Use when: read the pages a search returned; read a page the user names.",
		"Side effect: Sends the URLs and objective to Parallel.",
		"Note: Pass up to 20 URLs in one call, with the same objective as the search.",
		"Risk: external-action. HTTP: POST /v1/extract.",
	].join("\n"),
	inputSchema: {
		type: "object",
		properties: {
			urls: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20 },
			objective: { type: "string", description: "What you need from the pages." },
		},
		required: ["urls"],
	},
	outputSchema: {
		type: "object",
		properties: {
			kind: { type: "string", const: "radius#web_extract" },
			provider: { type: "object" },
			results: {
				type: "array",
				items: {
					type: "object",
					properties: {
						url: { type: "string" },
						title: { type: "string" },
						text: { type: "string" },
						publishDate: { type: "string" },
					},
					required: ["url", "title", "text"],
				},
			},
			errors: {
				type: "array",
				items: { type: "object", properties: { url: { type: "string" }, error: { type: "string" } } },
			},
		},
		required: ["kind", "provider", "results", "errors"],
	},
	annotations: {
		title: "Extract web pages",
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: true,
	},
};

const PROVIDER = { id: "parallel", name: "Parallel", url: "https://parallel.ai" };

/**
 * `tools_webSearch_run` under `shape`: its arguments (wire input) mapped to a Parallel search, results cut as it cuts
 * them. Today's wrapped tool needs `query`; the others use the objective as the one query when none is given, since
 * Parallel requires `search_queries`.
 */
async function search(shape: Shape, args: Record<string, unknown>) {
	const fields = shape.wrapped ? wrappedFields(args) : args;
	const queries = shape.queries ? textList(fields.search_queries) : [];
	const single = text(fields.query);
	if (queries.length === 0 && single !== undefined) queries.push(single);
	if (shape.wrapped && queries.length === 0) throw new Error("query: required, non-blank");
	const objective = text(fields.objective) ?? queries[0];
	if (objective === undefined) throw new Error("give an objective or at least one query");
	if (queries.length === 0) queries.push(objective);
	const maxResults = Number(fields.max_results ?? fields.maxResults) || 10;
	const request = { objective, search_queries: queries, mode: "fast", advanced_settings: { max_results: maxResults } };
	const found = await parallel("/v1/search", request);
	return {
		kind: "radius#web_search",
		provider: PROVIDER,
		mode: "fast",
		option: "parallel_zdr_fast",
		query: queries.join(" | "),
		objective,
		searchId: found.search_id,
		results: found.results.map((result) => page(result, shape.excerptChars)),
	};
}

function wrappedFields(args: Record<string, unknown>): Record<string, unknown> {
	const body = args.body;
	if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("body: required object");
	return body as Record<string, unknown>;
}

async function extract(args: Record<string, unknown>) {
	const urls = textList(args.urls);
	const objective = text(args.objective);
	const found = await parallel("/v1/extract", { urls, ...(objective === undefined ? {} : { objective }) });
	return {
		kind: "radius#web_extract",
		provider: PROVIDER,
		results: found.results.map((result) => page(result, undefined)),
		errors: (found.errors ?? []).map((error) => ({ url: error.url ?? "", error: error.error_type ?? "failed" })),
	};
}

function page(result: ParallelResult, excerptChars: number | undefined) {
	const excerpts = result.excerpts ?? [];
	let body = excerpts.join("\n\n");
	if (excerptChars !== undefined) {
		body = excerpts.join(" ").replace(/\s+/g, " ").trim();
		if (body.length > excerptChars) body = `${body.slice(0, excerptChars - 1)}…`;
	}
	const date = result.publish_date ? { publishDate: result.publish_date } : {};
	return { url: result.url, title: result.title ?? "", text: body, ...date };
}

type ParallelResult = { url: string; title?: string | null; publish_date?: string | null; excerpts?: string[] | null };
type ParallelResponse = {
	results: ParallelResult[];
	errors?: { url?: string; error_type?: string }[];
	search_id?: string;
};

const PARALLEL = process.env.PARALLEL_API_URL ?? "https://api.parallel.ai";

async function parallel(path: string, body: Record<string, unknown>): Promise<ParallelResponse> {
	const key = process.env.PARALLEL_API_KEY;
	if (!key) throw new Error("PARALLEL_API_KEY is not set");
	const response = await fetch(`${PARALLEL}${path}`, {
		method: "POST",
		headers: { "x-api-key": key, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
	return (await response.json()) as ParallelResponse;
}

function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function textList(value: unknown): string[] {
	return Array.isArray(value) ? value.map(text).filter((item) => item !== undefined) : [];
}

/** `find_operations` over the server's own tools, ranked by shared words, as the real one ranks by relevance. */
function findOperations(server: McpServerSpec): Handler {
	return (args) => {
		const words = (String(args.query ?? "").toLowerCase().match(/[a-z]+/g) ?? []).filter((word) => word.length > 2);
		const ranked = server.tools
			.filter((tool) => tool.name !== "find_operations")
			.map((tool) => {
				const about = `${tool.name} ${tool.title ?? ""} ${tool.description ?? ""}`.toLowerCase();
				return { tool, score: words.filter((word) => about.includes(word)).length };
			})
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score)
			.slice(0, Number(args.limit) || 10);
		return {
			operations: ranked.map(({ tool }) => ({
				name: tool.name,
				summary: (tool.description ?? "").split("\n")[0],
				arguments: tool.inputSchema,
				risk: /Risk: ([\w-]+)/.exec(tool.description ?? "")?.[1] ?? "read",
			})),
		};
	};
}

type Question = { id: string; question: string; answer: string };

/** questions.json beside this file, or another file of the same shape at `LAB_QUESTIONS`. */
const QUESTIONS = process.env.LAB_QUESTIONS ?? join(dirname(fileURLToPath(import.meta.url)), "questions.json");

function question(): Question {
	const id = process.env.LAB_ITEM;
	// A file is `{ source, canary, questions }` or a bare array of questions.
	const file = JSON.parse(readFileSync(QUESTIONS, "utf8")) as Question[] | { questions: Question[] };
	const all = Array.isArray(file) ? file : file.questions;
	const found = all.find((item) => item.id === id);
	if (found === undefined) {
		throw new Error(`LAB_ITEM=${id ?? ""} names no question; one of ${all.map((item) => item.id).join(", ")}`);
	}
	return found;
}

function promptOf(item: Question): string {
	return `Search the web to answer this question. End with one line: ANSWER: <answer>\n\n${item.question}`;
}

/**
 * The last line starting with `ANSWER:` against the gold. A numeric gold (with an optional currency or unit) passes
 * when any number on that line equals it; other golds pass when the line contains every word of the gold. A rough
 * check that keeps `report` useful (it misses negations such as "not 4"); real comparisons need a judge.
 */
function check(gold: string, answer: string): true | string {
	const line = [...answer.matchAll(/^[\s*_]*ANSWER:[*_]*\s*(.+)$/gim)].at(-1)?.[1]?.trim();
	if (line === undefined) return "no ANSWER: line";
	const goldText = withoutCurrency(gold);
	if (/^\d[\d,.]*\s*[a-z%]*$/i.test(goldText)) {
		const goldNumber = numbers(goldText)[0];
		return numbers(withoutCurrency(line)).includes(goldNumber!) ? true : `expected ${gold}, got ${line}`;
	}
	const words = gold.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
	const said = line.toLowerCase();
	return words.every((word) => said.includes(word)) ? true : `expected ${gold}, got ${line}`;
}

function withoutCurrency(value: string): string {
	return value.replace(/US\$|\$|€|£|\bVND\b|đ/gi, " ").trim();
}

/** The numbers in `value`; "40.000" (dot-grouped thousands) reads as 40000, commas are grouping. */
function numbers(value: string): number[] {
	return (value.match(/\d[\d,.]*\d|\d/g) ?? []).map((token) =>
		Number(/^\d{1,3}(\.\d{3})+$/.test(token) ? token.replace(/\./g, "") : token.replace(/,/g, "")),
	);
}
