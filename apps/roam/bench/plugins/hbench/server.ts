// The harness bench on the server (see `contract.ts`): commands over the data directory's socket for a launched
// `pi-roam server`: `hbench.start` starts the worker of a new session (held by the server until it closes) and answers
// once its harness resumed, with its session and pid; `hbench.answer` has every held worker stream one answer at once;
// `hbench.burst` has every held worker take 20 turns, two in three with a tool call; `hbench.make-images` has every
// held worker make the images' PNGs; `hbench.image` and `hbench.large-image` have every held worker prepare its
// 3000x2000 or 4000x3000 PNG, failing unless each fitted it; `hbench.heap` answers what every held worker's V8 holds,
// with its pid.

import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	type Host,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Source,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerCommands, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { HBench } from "./contract.ts";
import { hbenchPlugin } from "./plugin.ts";

/** The images' commands, each with its PNG's size and the size it fits into 2000x2000 at. */
const IMAGES = [
	{ name: "hbench.image", size: { width: 3000, height: 2000 }, fitted: { width: 2000, height: 1333 } },
	{ name: "hbench.large-image", size: { width: 4000, height: 3000 }, fitted: { width: 2000, height: 1500 } },
] as const;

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
				// A real session (its workspace, its agent thing and its own agents' row): its worker's harness gives parts
				// only the session's objects, live.
				const session = await benchSession(runtime.value.host, `hbench ${held.length + 1}`, ctx);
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
	contribute(host, "hbench.make-images", (self) => {
		self.contribute(ServerCommands, {
			name: "hbench.make-images",
			run: async (ctx) => {
				const sizes = IMAGES.map(({ size }) => size);
				await Promise.all(held.map((bench) => bench.makeImages(sizes, ctx)));
				return { workers: held.length };
			},
		});
	});
	for (const { name, size, fitted } of IMAGES) {
		contribute(host, name, (self) => {
			self.contribute(ServerCommands, {
				name,
				run: async (ctx) => {
					const results = await Promise.all(held.map((bench) => bench.image(size, ctx)));
					// An image the processor did not fit must fail the bench, not lower its rows.
					for (const { width, height, length } of results) {
						if (width !== fitted.width || height !== fitted.height || length === 0)
							throw new Error(`hbench: ${name} fitted to ${width}x${height} (${length} base64 bytes)`);
					}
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

/** Who makes the bench's sessions. */
const BY: Source = { kind: "plugin", plugin: hbenchPlugin.name };

/** Makes session `name` right below Pi on the server's `host` as the bench plugin; its id. */
function benchSession(host: Host<PiRoamPrincipal>, name: string, context: Context): Promise<SessionId> {
	return host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const made = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by: BY }, ctx);
		return sessionOf(made.workspace);
	}, context);
}
