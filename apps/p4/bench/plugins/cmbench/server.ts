// The code-mode bench on the server (see `contract.ts`): commands over the data directory's socket for a launched
// `p4 server`: `cmbench.start` starts the worker of a new session (held by the server until it closes) and answers
// once its harness resumed, with its session and pid; `cmbench.first` has every held worker run its first script,
// which calls a tool, answering each one's times to that call and to settled; `cmbench.script` has every held worker
// run one short script, failing when one failed; `cmbench.spin-1`, `cmbench.spin-3`, `cmbench.wait-1` and
// `cmbench.wait-3` have every held worker start one or three scripts computing, or waiting on a parked nested call;
// `cmbench.stop` ends them; `cmbench.ping` has every held worker ask another conversation for a plain answer, and
// answers how long each took.

import {
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	type Reference,
	type SessionId,
	until,
} from "@earendil-works/p4/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/p4/v1/server";
import { CmBench } from "./contract.ts";

/** The short script `cmbench.script` runs: a little computation, no call; and its whole output, what it returns. */
const SHORT = { code: "return [1, 2, 3].map((n) => n * 2).join(',');", value: "2,4,6" };

export default defineFacet((host) => {
	/** The workers the server holds, each until this facet's objects end (the server's close). */
	const held: Reference<typeof CmBench>[] = [];
	contribute(host, "cmbench.start", (self) => {
		const runtime = self.registry(ServerRuntime);
		self.open(
			async () => held,
			(holds) => {
				for (const hold of holds.splice(0)) hold.release();
			},
		);
		self.contribute(ServerCommands, {
			name: "cmbench.start",
			run: async (ctx) => {
				const session = `cmbench-${held.length + 1}` as SessionId;
				// Held past the command's answer, until this object ends.
				const bench = runtime.value.host.hold(CmBench, { session }, BACKGROUND_CONTEXT);
				held.push(bench);
				await until(bench.state, (state) => state.kind === "live", ctx);
				await bench.resumed({}, ctx);
				return { session, pid: bench.pid.value };
			},
		});
	});
	contribute(host, "cmbench.script", (self) => {
		self.contribute(ServerCommands, {
			name: "cmbench.script",
			run: async (ctx) => {
				// A script that failed throws in its worker: the command fails, no time is recorded.
				await Promise.all(held.map((bench) => bench.script(SHORT, ctx)));
				return { workers: held.length };
			},
		});
	});
	contribute(host, "cmbench.first", (self) => {
		self.contribute(ServerCommands, {
			name: "cmbench.first",
			run: (ctx) => Promise.all(held.map((bench) => bench.first({}, ctx))),
		});
	});
	for (const kind of ["spin", "wait"] as const) {
		for (const count of [1, 3]) {
			contribute(host, `cmbench.${kind}-${count}`, (self) => {
				self.contribute(ServerCommands, {
					name: `cmbench.${kind}-${count}`,
					run: async (ctx) => {
						await Promise.all(held.map((bench) => bench.start({ count, kind }, ctx)));
						return { workers: held.length };
					},
				});
			});
		}
	}
	contribute(host, "cmbench.stop", (self) => {
		self.contribute(ServerCommands, {
			name: "cmbench.stop",
			run: async (ctx) => {
				await Promise.all(held.map((bench) => bench.stop({}, ctx)));
				return { workers: held.length };
			},
		});
	});
	contribute(host, "cmbench.ping", (self) => {
		self.contribute(ServerCommands, {
			name: "cmbench.ping",
			run: (ctx) => Promise.all(held.map((bench) => bench.ping({}, ctx))),
		});
	});
});
