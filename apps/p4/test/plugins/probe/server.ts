// The probe on the server: `SessionAgent` served from the answers a test set (`ProbeAgents`), so the route to session
// workers admits whom a test names, as the harness plugin's answer does in a Pi; `GET /_probe/principal`, which answers
// who a request signed in as (401 for nobody: the route is not public); and commands over the data directory's socket
// for a launched `p4 server`, which no test can sign in to: `probe.start` starts the worker of a new session (held by
// the server until it closes) and answers its session and pid, `probe.image` has the last started worker fit an image
// (`Probe.collectsAfterImage`), `probe.script` has it run a code-mode script (`Probe.script`), `probe.commit` commits
// one row.

import {
	and,
	arr,
	BACKGROUND_CONTEXT,
	contribute,
	defineFacet,
	defineTable,
	eq,
	forbidden,
	json,
	query,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { Http, ServerCommands, ServerRuntime, SessionAgent } from "@earendil-works/p4/v1/server";
import { Probe, ProbeAgents } from "./contract.ts";

/** One row per caller let in on a session's agent thing, with its ticks. */
const Answers = defineTable("probe.answers", {
	version: 1,
	columns: { session: str(), caller: str(), ticks: json(arr(str()), { version: 1 }) },
	key: ["session", "caller"],
});

export default defineFacet((host) => {
	host.serve(ProbeAgents, (_params, self) => {
		const answers = self.table(Answers);
		return {
			answers: self.queries(
				answers,
				{ map: ({ ticks }) => ({ ticks }), reads: ["ticks"] },
				{
					// The key.
					one: ({ session, caller }: { session: string; caller: string }) =>
						query(Answers).where((a) => and(eq(a.session, session), eq(a.caller, caller))),
				},
			),
			letIn: ({ session, caller, ticks }, ctx) =>
				self.tx(async (tx) => {
					tx.put(answers, { session, caller, ticks });
					return null;
				}, ctx),
			shut: ({ session, caller }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(answers, { session, caller });
					return null;
				}, ctx),
		};
	});
	host.serve(SessionAgent, ({ session, caller }, principal, self) => {
		// Asked by the route's admission (the server), as the harness plugin's answer is.
		if (principal.kind !== "server") throw forbidden("probe: the server asks");
		const rows = self.liveQuery(self.get(ProbeAgents, {}).answers.one, { session, caller }, { first: 1 });
		return {
			answer: self.derive([rows], ([{ rows: found }]) =>
				found[0] === undefined ? null : { agent: `agent-of-${session}`, ticks: found[0].ticks },
			),
		};
	});
	/** The workers `probe.start` started, each held until its object ends (the server's close, a reload of the probe). */
	const held: Reference<typeof Probe>[] = [];
	contribute(host, "probe.start", (self) => {
		const runtime = self.registry(ServerRuntime);
		// The server's holds end with this object (the server's close, a reload of the probe).
		self.open(
			async () => held,
			(holds) => {
				for (const hold of holds.splice(0)) hold.release();
			},
		);
		self.contribute(ServerCommands, {
			name: "probe.start",
			run: async (ctx) => {
				const session = `probe-${held.length + 1}`;
				// Held past the command's answer, until this object ends.
				const probe = runtime.value.host.hold(Probe, { session }, BACKGROUND_CONTEXT);
				held.push(probe);
				await until(probe.state, (state) => state.kind === "live", ctx);
				return { session, pid: probe.pid.value };
			},
		});
	});
	contribute(host, "probe.image", (self) => {
		self.contribute(ServerCommands, {
			name: "probe.image",
			// The last started worker fits an image and says whether it collected after it (`Probe.collectsAfterImage`).
			run: (ctx) => held.at(-1)!.collectsAfterImage({}, ctx),
		});
	});
	contribute(host, "probe.script", (self) => {
		self.contribute(ServerCommands, {
			name: "probe.script",
			// The last started worker runs a code-mode script (`Probe.script`).
			run: (ctx) => held.at(-1)!.script({ code: "return [1, 2, 3].map((n) => n * 2).join(',');" }, ctx),
		});
	});
	contribute(host, "probe.commit", (self) => {
		const agents = self.get(ProbeAgents, {});
		self.contribute(ServerCommands, {
			name: "probe.commit",
			run: async (ctx) => agents.letIn({ session: "committed", caller: "server", ticks: [] }, ctx),
		});
	});
	contribute(host, "probe.routes", (self) => {
		self.contribute(Http, {
			routes: {
				"GET /_probe/principal": {
					handler: async (_request, ctx) => ({ kind: "json", value: ctx.principal ?? null }),
				},
			},
		});
	});
});
