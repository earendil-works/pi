// The lists plugin's worker facet, tested alone with `testPlugin`: built as production builds it, evaluated with the
// app's real API module and loaded on a host of its own (an in-memory store) at a list's address. Each test runs code
// as a principal of its choice: a user is granted nothing, the owner `manage` (it gives `clear`); a todo keeps who added
// it, one without text is refused, and clearing leaves a notice as data. The test imports the app's API by its package
// name and the plugin's contract from its `contract.ts`, as the facets do.
// Run from packages/chord:
//   node ../../node_modules/vitest/dist/cli.js --run test/examples/61-tutorial/plugins/lists/worker.test.ts
import { fileURLToPath } from "node:url";
import * as v1 from "@todo/app/v1";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../../../src/context/index.ts";
import type { ChordError } from "../../../../../src/index.ts";
import { type TestedPlugin, testPlugin } from "../../../../../src/node/plugins/index.ts";
import { Todos } from "./contract.ts";

const ADA = { kind: "user", id: "u1", name: "ada" } as const;
const OWNER = { kind: "owner" } as const;

describe("the lists plugin on a list's worker", () => {
	let t: TestedPlugin<v1.TodoPrincipal>;
	beforeEach(async () => {
		t = await testPlugin<v1.TodoPrincipal>(
			fileURLToPath(new URL("./", import.meta.url)),
			{
				kind: "worker",
				api: { name: "@todo/app", versions: ["v1"] },
				modules: { "@todo/app/v1": v1 },
				address: v1.List({ id: "groceries" }),
				principal: { kind: "worker", list: "list|groceries" },
			},
			context,
		);
	});
	afterEach(() => t.close(context));

	it("adds a todo as the principal that called", async () => {
		await t.root(
			async (ctx) => {
				const todos = await ctx.get(Todos, { list: "groceries" });
				expect([[...todos.granted], todos.clear]).toEqual([[], undefined]);
				await todos.add("coffee", ctx);
				expect(todos.items.value.map(({ text, by }) => `${text} (${by})`)).toEqual(["coffee (ada)"]);
			},
			context,
			{ principal: ADA },
		);
	});

	it("refuses a todo without text with invalid/args", async () => {
		await t.root(
			async (ctx) => {
				const todos = await ctx.get(Todos, { list: "groceries" });
				const refused = await todos.add("", ctx).catch((error: ChordError) => error);
				expect(refused).toMatchObject({ code: "invalid", reason: "args" });
			},
			context,
			{ principal: ADA },
		);
	});

	it("lets the owner clear the done todos", async () => {
		await t.root(
			async (ctx) => {
				const todos = await ctx.get(Todos, { list: "groceries" });
				const { clear } = todos;
				if (clear === undefined) throw new Error("the owner is granted clear");
				await todos.add("milk", ctx);
				await todos.add("eggs", ctx);
				await todos.tick({ id: 1, done: true }, ctx);
				await clear(ctx);
				expect(todos.items.value.map(({ text }) => text)).toEqual(["eggs"]);
				expect(todos.notice.value).toEqual({ namespace: "todo.lists", key: "cleared", params: ["owner"] });
			},
			context,
			{ principal: OWNER },
		);
		expect(t.unserved()).toEqual([]);
	});
});
