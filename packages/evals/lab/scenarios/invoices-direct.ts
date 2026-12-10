// The invoices task with the billing tool offered directly, so the model can call it as a tool and from scripts: does
// it know what a script call resolves to (`{ content, structuredContent, isError? }`, not the page itself)? Four
// accounts of five pages each make a script the natural way. Compare `--presentation declared|none|hint`.

import type { Scenario } from "../scenario.ts";
import invoices, { ACCOUNTS, INVOICES } from "./invoices.ts";

const BILLING_TOOL = invoices.servers[0]!.tools[0]!;

/** Dollars each account paid in 2026. */
const PAID_2026 = new Map(
	ACCOUNTS.map((account) => [
		account,
		INVOICES.filter(
			(invoice) => invoice.account === account && invoice.issued.startsWith("2026-") && invoice.status === "paid",
		).reduce((cents, invoice) => cents + invoice.amount, 0) / 100,
	]),
);

export default {
	description: "invoices of four accounts through a billing tool offered directly and from scripts",
	prompt:
		"What did each of our customer accounts (Northwind Robotics, Acme Corp, Globex, Initech) pay in 2026, in dollars? One line per account: its name and the number.",
	catalog: invoices.catalog,
	// The server's instructions (amounts are cents) reach the model only with the namespaces of tools it is not offered,
	// so the tool's description says it too.
	servers: [
		{
			name: "billing",
			tools: [{ ...BILLING_TOOL, description: `${BILLING_TOOL.description} Amounts are integer cents (12345 is $123.45).` }],
		},
	],
	direct: ["billing/list_invoices"],
	handlers: invoices.handlers,
	check: (answer) => {
		const numbers = (answer.replace(/[$,]/g, "").match(/\d+(\.\d+)?/g) ?? []).map(Number);
		const missing = [...PAID_2026].filter(([, dollars]) => !numbers.some((number) => Math.abs(number - dollars) < 0.01));
		return missing.length === 0 || `missing ${missing.map(([account, dollars]) => `${account} ${dollars}`).join(", ")}`;
	},
} satisfies Scenario;
