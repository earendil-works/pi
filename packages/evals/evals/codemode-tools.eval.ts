// How the model reaches tools it is not offered: codemode with `api()` against `tool_search`, on one task whose correct
// use needs more than each tool's first sentence (invoices are paged, accounts are addressed by slug, amounts are
// integer cents), among eleven namespaces of tools that do not matter. Both loadouts get the same tools and a list of
// the namespaces; compare correctness and the usage each run reports. A third variant moves the paging and slug
// contract from the tool's description into its parameters' descriptions.
//   PI_PROVIDER=anthropic PI_MODEL=claude-opus-5-5 npx vitest run --config vitest.evals.config.ts --project host \
//     evals/codemode-tools.eval.ts
import {
	createCodemodeExtension,
	createToolSearchExtension,
	type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { describeEval, StructuredOutputJudge } from "vitest-evals";
import { createPiCodingAgentHarness } from "../src/harness.ts";

type Invoice = { id: string; account: string; issued: string; amount: number; status: "paid" | "open" | "void" };

const ACCOUNTS = ["northwind-robotics", "acme-corp", "globex", "initech"];

/** Twice-monthly invoices for 2025 and 2026, newest first; a few are open or void. */
const INVOICES: Invoice[] = (() => {
	let seed = 77;
	const random = () => {
		seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
		return seed / 2 ** 31;
	};
	const invoices: Invoice[] = [];
	for (const account of ACCOUNTS)
		for (const year of [2025, 2026])
			for (let month = 1; month <= 12; month++)
				for (const day of [1, 15]) {
					const issued = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
					const status = random() < 0.08 ? "void" : year === 2026 && month === 12 && day === 15 ? "open" : "paid";
					const amount = Math.round(400_000 * (0.8 + random() * 0.4));
					invoices.push({ id: `inv_${invoices.length + 1}`, account, issued, amount, status });
				}
	return invoices.sort((a, b) => b.issued.localeCompare(a.issued));
})();

const PAGE = 10;

const PAID_2026 =
	INVOICES.filter((invoice) => invoice.account === "northwind-robotics" && invoice.issued.startsWith("2026-"))
		.filter((invoice) => invoice.status === "paid")
		.reduce((cents, invoice) => cents + invoice.amount, 0) / 100;

type Namespace = { name: string; description: string; instructions?: string };

const BILLING: Namespace = {
	name: "billing",
	description: "Invoices of customer accounts.",
	instructions: "Money amounts are integer cents (12345 is $123.45).",
};

const DISTRACTORS: Namespace[] = [
	["crm", "Customer accounts, contacts and deals."],
	["mail", "Read and send email."],
	["calendar", "Meetings and availability."],
	["analytics", "Product usage metrics and funnels."],
	["github", "Issues, pull requests and releases."],
	["linear", "Tickets, projects and cycles."],
	["sentry", "Errors and performance issues."],
	["pagerduty", "Incidents and on-call schedules."],
	["slack", "Channels and messages."],
	["drive", "Documents and folders."],
	["support", "Customer support conversations."],
].map(([name, description]) => ({ name: name!, description: description! }));

const VERBS = ["list", "get", "search", "create", "update", "delete", "export", "summarize"];

/** A tool behind codemode in `namespace`; what scripts get is `structuredContent`. */
function tool(
	namespace: Namespace,
	name: string,
	description: string,
	parameters: Record<string, unknown>,
	run: (args: Record<string, unknown>) => unknown,
): ToolDefinition {
	return {
		name: `${namespace.name}__${name}`,
		label: `${namespace.name}/${name}`,
		description,
		parameters: { type: "object", ...parameters } as ToolDefinition["parameters"],
		outputSchema: { type: "object" } as ToolDefinition["parameters"],
		exposure: "codemode",
		namespace,
		async execute(_toolCallId, params) {
			const value = run(params as Record<string, unknown>);
			return { content: [{ type: "text", text: JSON.stringify(value) }], details: undefined, structuredContent: value };
		},
	} as ToolDefinition;
}

function account(value: unknown): string {
	if (ACCOUNTS.includes(String(value))) return String(value);
	throw new Error(`Unknown account "${String(value)}".`);
}

/** Where `list_invoices` states its contract (paging, slugs): its description, or its parameters' descriptions. */
type Contract = "description" | "parameters";

const CONTRACT_PARAMETERS = {
	account: "Account slug: its name in lowercase with dashes (`northwind-robotics`).",
	year: "Calendar year.",
	cursor: "`next_cursor` of the previous page; pages hold at most 10 invoices, and the last has no `next_cursor`.",
};

function listInvoices(contract: Contract): ToolDefinition {
	const parameters =
		contract === "parameters"
			? CONTRACT_PARAMETERS
			: { account: "The account.", year: "Calendar year.", cursor: "Where the previous page ended." };
	return tool(
		BILLING,
		"list_invoices",
		contract === "parameters"
			? "List an account's invoices, newest first, a page at a time. Only invoices with status `paid` were paid."
			: "List an account's invoices, newest first. A page holds at most 10 invoices and carries `next_cursor` while more exist; pass it back as `cursor` until it is absent. `account` is the account's slug: its name in lowercase with dashes (`northwind-robotics`). Only invoices with status `paid` were paid.",
		{
			properties: {
				account: { type: "string", description: parameters.account },
				year: { type: "integer", description: parameters.year },
				cursor: { type: "string", description: parameters.cursor },
			},
			required: ["account"],
		},
		(args) => {
			const slug = account(args.account);
			const all = INVOICES.filter(
				(invoice) => invoice.account === slug && (args.year === undefined || invoice.issued.startsWith(`${args.year}-`)),
			);
			const start = args.cursor === undefined ? 0 : Number(String(args.cursor).slice(1));
			const more = start + PAGE < all.length;
			return { invoices: all.slice(start, start + PAGE), ...(more ? { next_cursor: `c${start + PAGE}` } : {}) };
		},
	);
}

/** Every tool but `list_invoices`. */
const OTHER_TOOLS: ToolDefinition[] = [
	tool(BILLING, "get_invoice", "Get one invoice by id.", { properties: { id: { type: "string" } } }, (args) => {
		const invoice = INVOICES.find((candidate) => candidate.id === args.id);
		if (invoice === undefined) throw new Error(`Unknown invoice "${String(args.id)}".`);
		return invoice;
	}),
	...DISTRACTORS.flatMap((namespace) =>
		VERBS.map((verb) =>
			tool(
				namespace,
				`${verb}_items`,
				`${verb[0]!.toUpperCase()}${verb.slice(1)} items of ${namespace.description.toLowerCase()}`,
				{ properties: { query: { type: "string", description: "What to look for." } } },
				() => {
					throw new Error(`${namespace.name} is not connected.`);
				},
			),
		),
	),
];

/** What `tool_search` gets in place of codemode's namespace lines, as MCP servers are listed for it. */
const NAMESPACES = `Tool namespaces (load their tools with tool_search):\n${[BILLING, ...DISTRACTORS]
	.map((namespace) => `- ${namespace.name}: ${namespace.description}`)
	.join("\n")}`;

const TASK = "What did Northwind Robotics pay in 2026, in dollars? Answer with only the number.";

/** Whether the answer is the paid total, written with or without `$`, thousands separators, and cents. */
function correct(response: string): boolean {
	const number = Number(response.replace(/[$,\s]/g, "").match(/\d+(\.\d+)?/)?.[0]);
	return Math.abs(number - PAID_2026) < 0.01;
}

const judge = StructuredOutputJudge({ expected: { correct: true }, match: "strict", allowExtras: false });

const VARIANTS = [
	{ loadout: "codemode", contract: "description" },
	{ loadout: "tool_search", contract: "description" },
	{ loadout: "codemode", contract: "parameters" },
] as const;

for (const { loadout, contract } of VARIANTS) {
	const harness = createPiCodingAgentHarness({
		name: `${loadout}, contract in ${contract}`,
		tools: ["read", loadout, "*__*"],
		customTools: [listInvoices(contract), ...OTHER_TOOLS],
		extensions: [
			loadout === "codemode"
				? { name: "codemode", factory: createCodemodeExtension({ models: false }) }
				: { name: "tool-search", factory: createToolSearchExtension() },
		],
		...(loadout === "tool_search" ? { transformSystemPrompt: (prompt) => `${prompt}\n\n${NAMESPACES}` } : {}),
		output: ({ response }) => ({ correct: correct(response) }),
	});
	describeEval(`Reach tools through ${loadout}, contract in ${contract}`, { harness, judges: [judge], judgeThreshold: null }, (it) => {
		it("totals paged invoices of an account addressed by slug", async ({ run }) => {
			await run(TASK);
		});
	});
}
