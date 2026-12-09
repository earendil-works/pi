// `pi.control.agent-plugins { session }` on the server (`agent-contract.ts`, target §21): a session's agents' apply
// and restart, held by that session's worker only. Each call first asks whether the session's agents hold Work on This
// device, the server's machine (the machine rule, as a session's location asks it): the power of a shell on that
// machine, where `p4 apply` and `p4 restart` run. Asked at the call, so a role taken back refuses the next call. The
// apply is the base's one apply path; the restart answers, then the server closes and its supervisor starts it again,
// refused on a server no supervisor runs (it would only stop).

import {
	allow,
	ChordError,
	type Ctx,
	constant,
	deny,
	epochOf,
	type FacetHost,
	forbidden,
	type P4Principal,
	sessionWorkspace,
	ThisDevice,
} from "@earendil-works/p4/v1";
import {
	type ApplyResult,
	machineAnswer,
	machineAvailable,
	OneThing,
	ServerRuntime,
	Things,
} from "@earendil-works/p4/v1/server";
import { AgentPlugins } from "./agent-contract.ts";
import { messages } from "./messages.ts";

/** When this server process started: one value for its life, also across a reload of the control plugin. */
const STARTED = epochOf(Math.round(performance.timeOrigin));

/** What a session's agents without Work on This device read. */
const NO_WORK =
	"control: applying and restarting need Work on This device (the server's machine) for this session's agents: " +
	"ask a person for that role";

/** What a restart on a server no supervisor runs says. */
const NO_SUPERVISOR =
	"control: this server runs without a supervisor (`p4 server`), so a restart would only stop it: ask a person to " +
	"restart it";

/** Serves `pi.control.agent-plugins` on `host`. */
export function serveAgentPlugins(host: FacetHost<P4Principal>): void {
	host.serve(
		AgentPlugins,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			/** Refuses unless the session's agents hold Work on This device. */
			const mayControl = async (ctx: Ctx<P4Principal>) => {
				const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
				const agents = { kind: "agent", session } as const;
				const answer =
					device === ""
						? undefined
						: await machineAnswer(await ctx.get(Things, {}), sessionWorkspace(session), device, agents, ctx);
				if (answer === undefined || !machineAvailable(agents, answer))
					throw forbidden(NO_WORK, { message: messages.message("noWork") });
			};
			return {
				started: constant(STARTED),
				apply: async (_args, ctx) => {
					await mayControl(ctx);
					const applied = await runtime.value.apply(ctx);
					return { plugins: pluginsOf(applied), record: applied.record };
				},
				restart: async (_args, ctx) => {
					await mayControl(ctx);
					if (!runtime.value.supervised)
						throw new ChordError({
							code: "unavailable",
							message: NO_SUPERVISOR,
						});
					// After this turn: the answer goes out before the close ends the worker's link.
					setImmediate(() => runtime.value.restart());
					return {};
				},
			};
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("control: a session's own worker only"),
				),
		},
	);
}

/** The plugins an apply added, changed or removed on any host, by Chord's name of them, sorted. */
function pluginsOf(applied: ApplyResult): string[] {
	const plugins = new Set<string>();
	for (const { hosts } of applied.steps)
		for (const host of hosts) {
			if (host.kind !== "reloaded") continue;
			const { added, changed, removed } = host.report.plugins;
			for (const plugin of [...added, ...changed, ...removed]) plugins.add(plugin);
		}
	return [...plugins].sort();
}
