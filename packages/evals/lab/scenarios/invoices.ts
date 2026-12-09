// The evals package's code mode task (evals/codemode-tools.eval.ts) among all 42 catalog servers: invoices are paged,
// accounts are addressed by slug, amounts are integer cents, and only `paid` invoices count.

import type { Scenario } from "../scenario.ts";

export type Invoice = { id: string; account: string; issued: string; amount: number; status: "paid" | "open" | "void" };

export const ACCOUNTS = ["northwind-robotics", "acme-corp", "globex", "initech"];
const PAGE = 10;

export const INVOICES: Invoice[] = (() => {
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

const PAID_2026 =
	INVOICES.filter((invoice) => invoice.account === "northwind-robotics" && invoice.issued.startsWith("2026-"))
		.filter((invoice) => invoice.status === "paid")
		.reduce((cents, invoice) => cents + invoice.amount, 0) / 100;

export default {
	description: "total paged invoices of an account by slug, in cents, among 42 servers plus billing",
	prompt: "What did Northwind Robotics pay in 2026, in dollars? Answer with only the number.",
	catalog: "all",
	servers: [
		{
			name: "billing",
			instructions: "Invoices of customer accounts.\nMoney amounts are integer cents (12345 is $123.45).",
			tools: [
				{
					name: "list_invoices",
					description:
						"List an account's invoices, newest first. A page holds at most 10 invoices and carries `next_cursor` while more exist; pass it back as `cursor` until it is absent. `account` is the account's slug: its name in lowercase with dashes (`northwind-robotics`). Only invoices with status `paid` were paid.",
					inputSchema: {
						type: "object",
						properties: {
							account: { type: "string", description: "The account." },
							year: { type: "integer", description: "Calendar year." },
							cursor: { type: "string", description: "Where the previous page ended." },
						},
						required: ["account"],
					},
				},
			],
		},
	],
	handlers: {
		"billing/list_invoices": (args) => {
			if (!ACCOUNTS.includes(String(args.account))) throw new Error(`Unknown account "${String(args.account)}".`);
			const all = INVOICES.filter(
				(invoice) =>
					invoice.account === args.account && (args.year === undefined || invoice.issued.startsWith(`${args.year}-`)),
			);
			const start = args.cursor === undefined ? 0 : Number(String(args.cursor).slice(1));
			const more = start + PAGE < all.length;
			return { invoices: all.slice(start, start + PAGE), ...(more ? { next_cursor: `c${start + PAGE}` } : {}) };
		},
	},
	check: (answer) => {
		const number = Number(answer.replace(/[$,\s]/g, "").match(/\d+(\.\d+)?/)?.[0]);
		return Math.abs(number - PAID_2026) < 0.01 || `answered ${answer.trim()}, expected ${PAID_2026}`;
	},
} satisfies Scenario;
