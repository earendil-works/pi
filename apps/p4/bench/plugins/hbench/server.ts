// The harness bench on the server (see `contract.ts`): commands over the data directory's socket for a launched
// `p4 server`: `hbench.start` starts the worker of a new session (held by the server until it closes) and answers once
// its harness resumed, with its session and pid; `hbench.answer` has every held worker stream one answer at once;
// `hbench.burst` has every held worker take 20 turns, two in three with a tool call; `hbench.image` and
// `hbench.large-image` have every held worker prepare one 3000x2000 or 4000x3000 PNG; `hbench.heap` answers what every
// held worker's V8 holds, with its pid.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { HBench } from "./contract.ts";

/** The tags of the burst's turns, in turn: what the stub answers (`bench/support/stub.ts`). */
const BURST = ["[tool:read]", "[tool:bash]", "[text]"] as const;

export default defineFacet((host) => {
	/** The workers the server holds, each until this facet's objects end (the server's close). */
	const held: Reference<typeof HBench>[] = [];
	contribute(host, "hbench.start", (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async () => held,
			(holds) => {
				for (const hold of holds.splice(0)) hold.release();
			},
		);
		self.contribute(ServerCommands, {
			name: "hbench.start",
			run: async (ctx) => {
				const session = `hbench-${held.length + 1}`;
				// Held past the command's answer, until this object ends.
				const bench = runtime.value.host.hold(HBench, { session }, BACKGROUND_CONTEXT);
				held.push(bench);
				await until(bench.state, (state) => state.kind === "live", ctx);
				await bench.resumed({}, ctx);
				return { session, pid: bench.pid.value };
			},
		});
	});
	contribute(host, "hbench.answer", (self) => {
		self.contribute(ServerCommands, {
			name: "hbench.answer",
			run: (ctx) => everyWorker(held, ["[stream] a question"], ctx),
		});
	});
	for (const [name, size] of [
		["hbench.image", { width: 3000, height: 2000 }],
		["hbench.large-image", { width: 4000, height: 3000 }],
	] as const) {
		contribute(host, name, (self) => {
			self.contribute(ServerCommands, {
				name,
				run: async (ctx) => {
					await Promise.all(held.map((bench) => bench.image(size, ctx)));
					return { workers: held.length };
				},
			});
		});
	}
	contribute(host, "hbench.heap", (self) => {
		self.contribute(ServerCommands, {
			name: "hbench.heap",
			run: (ctx) =>
				Promise.all(held.map(async (bench) => ({ pid: bench.pid.value, ...(await bench.heap({}, ctx)) }))),
		});
	});
	contribute(host, "hbench.burst", (self) => {
		self.contribute(ServerCommands, {
			name: "hbench.burst",
			run: (ctx) =>
				everyWorker(
					held,
					Array.from({ length: 20 }, (_, i) => `${BURST[i % 3]} question ${i}`),
					ctx,
				),
		});
	});
});

/** Runs `turns` on every worker of `held` at once, each in order; throws unless every turn ended `done`. */
async function everyWorker(held: readonly Reference<typeof HBench>[], turns: readonly string[], ctx: Context) {
	const statuses = await Promise.all(
		held.map(async (bench) => {
			const settled: string[] = [];
			for (const text of turns) settled.push(await bench.turn(text, ctx));
			return settled;
		}),
	);
	const failed = statuses.flat().filter((status) => status !== "done");
	if (failed.length > 0) throw new Error(`hbench: turns ended ${failed.join(", ")}`);
	return { workers: held.length, turns: turns.length };
}
