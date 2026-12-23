// The probe on the server: the answers a test sets (`ProbeAgents`), which the agents probe
// (`test/plugins/agents-probe`) serves as `SessionAccess` in the sessions plugin's place; `GET /_probe/principal`,
// which answers who a request signed in as (401 for nobody: the route is not public); and commands over the data
// directory's socket for a launched `pi-roam server`, which no test can sign in to: `probe.start` makes a new session
// in Pi as the server and starts its worker (held by the server until it closes), answering its session and pid (a real
// session: the sessions plugin stops the worker of a session that is no workspace), `probe.image` has the last started
// worker fit an image (`Probe.collectsAfterImage`), `probe.script` has it run a code-mode script (`Probe.script`),
// `probe.late-loads` checks pi-ai's late loads here and on that worker (`late-loads.ts`), `probe.commit` commits one
// row.
// roam-test: keeps state (what it holds; `src/api/v1/testing/kept-servers.ts`)

import {
	and,
	arr,
	BACKGROUND_CONTEXT,
	CallerKey,
	contribute,
	defineFacet,
	eq,
	json,
	type PluginName,
	query,
	type Reference,
	SessionId,
	type Source,
	sessionOf,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	createModels,
	Http,
	loadProvider,
	makeWorkspace,
	ServerCommands,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Probe, ProbeAgents } from "./contract.ts";
import { bedrockPayload, oauthAsks } from "./late-loads.ts";
import { probePlugin } from "./plugin.ts";

/** One row per caller let in on a session's agent thing, with its ticks. */
const Answers = probePlugin.table("answers", {
	version: 1,
	columns: { session: SessionId, callerKey: CallerKey, ticks: json(arr(str()), { version: 1 }) },
	key: ["session", "callerKey"],
});

/** Who makes the probe's sessions: the probe, as plugin server code. */
// Its own plugin name: the name the test server loads it by.
const PROBE_SOURCE: Source = { kind: "plugin", plugin: "roam-test-probe" as PluginName };

export default defineFacet((host) => {
	host.serve(ProbeAgents, (_params, self) => {
		const answers = self.table(Answers);
		return {
			answers: self.queries(
				answers,
				{ map: ({ ticks }) => ({ ticks }), reads: ["ticks"] },
				{
					// The key.
					one: ({ session, callerKey }: { session: SessionId; callerKey: CallerKey }) =>
						query(Answers).where((a) => and(eq(a.session, session), eq(a.callerKey, callerKey))),
				},
			),
			letIn: ({ session, callerKey, ticks }, ctx) =>
				self.tx(async (tx) => {
					tx.put(answers, { session, callerKey, ticks });
					return null;
				}, ctx),
			shut: ({ session, callerKey }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(answers, { session, callerKey });
					return null;
				}, ctx),
		};
	});
	/** The workers `probe.start` started, each held until its object ends (the server's close, a reload of the probe). */
	const held: Reference<typeof Probe>[] = [];
	contribute(host, probePlugin.id("start"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const things = self.get(Things, {});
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
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: await things.pi({}, ctx), name: `probe-${held.length + 1}`, input: {}, by: PROBE_SOURCE },
					ctx,
				);
				// Held past the command's answer, until this object ends.
				const session = sessionOf(made.workspace);
				const probe = runtime.value.host.hold(Probe, { session }, BACKGROUND_CONTEXT);
				held.push(probe);
				await until(probe.state, (state) => state.kind === "live", ctx);
				return { session, pid: probe.pid.value };
			},
		});
	});
	contribute(host, probePlugin.id("image"), (self) => {
		self.contribute(ServerCommands, {
			name: "probe.image",
			// The last started worker fits an image and says whether it collected after it (`Probe.collectsAfterImage`).
			run: (ctx) => held.at(-1)!.collectsAfterImage({}, ctx),
		});
	});
	contribute(host, probePlugin.id("script"), (self) => {
		self.contribute(ServerCommands, {
			name: "probe.script",
			// The last started worker runs a code-mode script (`Probe.script`).
			run: (ctx) => held.at(-1)!.script({ code: "return [1, 2, 3].map((n) => n * 2).join(',');" }, ctx),
		});
	});
	contribute(host, probePlugin.id("commit"), (self) => {
		const agents = self.get(ProbeAgents, {});
		self.contribute(ServerCommands, {
			name: "probe.commit",
			// The command's own session and caller key: text the test reads back.
			run: async (ctx) =>
				agents.letIn({ session: "committed" as SessionId, callerKey: "server" as CallerKey, ticks: [] }, ctx),
		});
	});
	contribute(host, probePlugin.id("late-loads"), (self) => {
		self.contribute(ServerCommands, {
			name: "probe.late-loads",
			// pi-ai's late loads here on the server and on the last started worker (`late-loads.ts`).
			run: async (ctx) => ({
				server: {
					oauth: await oauthAsks(await loadProvider("anthropic")),
					bedrock: await bedrockPayload(await loadProvider("amazon-bedrock"), createModels()),
				},
				worker: await held.at(-1)!.lateLoads({}, ctx),
			}),
		});
	});
	contribute(host, probePlugin.id("routes"), (self) => {
		self.contribute(Http, {
			routes: {
				"GET /_probe/principal": {
					handler: async (_request, ctx) => ({ kind: "json", value: ctx.principal ?? null }),
				},
			},
		});
	});
});
