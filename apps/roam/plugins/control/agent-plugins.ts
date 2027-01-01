// `pi.control.agent-plugins { session }` on the server: a session's agents' apply, restart, config report, the errors
// pages hit, plugin list, switch, plugin sources and new plugin, held by its worker only.
// Each call asks whether the session's agents hold Work on This device, the server's machine: the power of a shell
// there, where `pi-roam apply`, `pi-roam restart` and `pi-roam plugin` run. Asked at the call, so a role taken back
// refuses the next call.

import {
	allow,
	type Ctx,
	constant,
	deny,
	epochOf,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type PluginName,
	type PluginSourceKey,
} from "@earendil-works/pi-roam/v1";
import { type ApplyResult, type PluginRows, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentPlugins } from "./agent-contract.ts";
import type { NeededBy, SourcesChanged } from "./contract.ts";
import { messages } from "./messages.ts";
import { makeAndInstall } from "./new-plugin.ts";
import { agentPageErrors, appliedPageErrors } from "./page-errors.ts";
import { PLUGIN_FACTS } from "./plugin-facts.ts";
import { pluginList, switchedAnswer } from "./plugin-list.ts";
import { namedBy } from "./plugin-names.ts";
import { restartSupervised } from "./restart.ts";
import { SourcesObject } from "./sources-object.ts";
import { RESTART_TOOL } from "./tool-names.ts";

/** When this server process started: one value for its life, also across a reload of the control plugin. */
const STARTED = epochOf(performance.timeOrigin);

/** What a session's agents without Work on This device read. */
const NO_WORK =
	"control: applying, restarting, switching plugins, changing plugin sources and making plugins need Work on This " +
	"device (the " +
	"server's machine) for this session's agents: ask a person for that role";

/** What a restart on a server no supervisor runs says. */
const NO_SUPERVISOR =
	"control: this server runs without a supervisor (`pi-roam server`), so a restart would only stop it: ask a person to " +
	"restart it";

/** The removal of `source` not made, as others need its plugins: who, and how to remove it all the same. */
function notRemoved(source: PluginSourceKey, needed: NeededBy): SourcesChanged {
	const who = needed.map(({ plugin, requires }) => `${plugin} needs ${requires}`).join(", ");
	const outcome = { kind: "refused", why: `${who}: ask the person, then send anyway: true` } as const;
	return {
		kind: "changed",
		sources: [{ source, label: source, outcome }],
		neededBy: [],
		rollout: { kind: "none" },
		restartNeeded: false,
	};
}

/** Serves `pi.control.agent-plugins` on `host`. */
export function serveAgentPlugins(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AgentPlugins,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const sources = self.get(SourcesObject, {});
			/** Refuses unless the session's agents hold Work on This device. */
			const mayControl = async (ctx: Ctx<PiRoamPrincipal>) => {
				if (!(await PLUGIN_FACTS.agentsHoldWork(session, ctx)))
					throw forbidden(NO_WORK, { message: messages.message("noWork") });
			};
			return {
				started: constant(STARTED),
				apply: async (_args, ctx) => {
					await mayControl(ctx);
					const before = runtime.value.plugins.rows();
					const applied = await runtime.value.apply(ctx);
					const named = namedBy(runtime.value.plugins.rows(), before);
					const touched = pluginsOf(applied);
					return {
						plugins: touched.map(named),
						record: applied.record,
						manifests: manifestsAlone(applied, runtime.value.plugins.rows()),
						pageErrors: await appliedPageErrors(runtime.value, touched, named, ctx),
					};
				},
				errors: async ({ plugin }, ctx) => {
					await mayControl(ctx);
					return agentPageErrors(runtime.value, plugin, ctx);
				},
				restart: async (_args, ctx) => {
					await mayControl(ctx);
					return restartSupervised(runtime.value, NO_SUPERVISOR, ctx);
				},
				howStarted: async (_args, ctx) => {
					await mayControl(ctx);
					return { failedStarts: [...runtime.value.failedStarts], log: runtime.value.log };
				},
				sources: async (_args, ctx) => {
					await mayControl(ctx);
					return sources.list({}, ctx);
				},
				install: async ({ source, turnOn }, ctx) => {
					await mayControl(ctx);
					return sources.add({ source, turnOn: turnOn ?? [] }, ctx);
				},
				removeSource: async ({ source, anyway }, ctx) => {
					await mayControl(ctx);
					const needed = anyway === true ? [] : await sources.neededBy({ source }, ctx);
					return needed.length === 0 ? sources.removeSource({ source }, ctx) : notRemoved(source, needed);
				},
				update: async (args, ctx) => {
					await mayControl(ctx);
					return sources.update(args, ctx);
				},
				retrySource: async (args, ctx) => {
					await mayControl(ctx);
					return sources.retrySource(args, ctx);
				},
				checkUpdates: async (_args, ctx) => {
					await mayControl(ctx);
					return sources.checkUpdates({}, ctx);
				},
				new: async (args, ctx) => {
					await mayControl(ctx);
					return makeAndInstall(args, runtime.value, sources, RESTART_TOOL, ctx);
				},
				config: async ({ check }, ctx) => {
					await mayControl(ctx);
					const { config } = runtime.value;
					const report =
						check === true ? await config.check(ctx) : { files: await config.reports(ctx), checked: false };
					return { files: [...report.files], checked: report.checked };
				},
				list: async (_args, ctx) => {
					await mayControl(ctx);
					return { plugins: (await pluginList(runtime.value, ctx)).plugins };
				},
				switch: async (request, ctx) => {
					await mayControl(ctx);
					return switchedAnswer(
						runtime.value,
						await runtime.value.plugins.change({ kind: "switch", request }, ctx),
						ctx,
					);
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

/** The plugins whose `plugin.json` changed with `applied` and that no host reports. */
export function manifestsAlone(applied: ApplyResult, rows: PluginRows): PluginName[] {
	const touched = new Set(pluginsOf(applied));
	return applied.manifests.filter((name) => !touched.has(rows.byName(name)?.plugin ?? ""));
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
