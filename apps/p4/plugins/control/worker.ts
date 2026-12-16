// The control plugin on a session's worker: the agents' apply, restart, config, list and switch tools (target §6).
// Each call holds `pi.control.agent-plugins { session }` for its call scope, which asks at the call whether the
// session's agents hold Work on This device. When the object answering `apply` was replaced before it returned (a
// reload of the server facet), the answer says only that: a rollout that already started continues, one still queued
// does not. `restart` restarts the session's worker with the server and the run goes on after; a rerun of the call
// after it (replay safe) finds a server started later than the one it memoized before asking, and answers without
// asking again. A restart onto a checkout the server would not start on (not installed or built as it is now) is
// refused with each problem and what to run, and the server keeps running. A switch cut off (its worker reloaded or
// stopped, as turning off a plugin the session runs on does) is never run again and claims nothing: the change goes on
// in the server, and the list says where it stands.

import {
	bool,
	ChangeAnswer,
	configReportLines,
	contribute,
	defineFacet,
	isChordError,
	type JsonValue,
	lit,
	obj,
	opt,
	type SessionId,
	type Static,
	SwitchRequest,
	sleep,
	union,
} from "@earendil-works/p4/v1";
import { chord, defineExtension, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/p4/v1/worker/harness";
import { type AgentApplied, AgentConfig, AgentPluginList, AgentPlugins, APPLIED } from "./agent-contract.ts";
import { applyAnswer, restartedText, type SwitchHints, switchAnswer } from "./answer.ts";
import { controlPlugin } from "./plugin.ts";
import { APPLY_TOOL, CONFIG_TOOL, CONTROL_TOOLS, LIST_TOOL, RESTART_TOOL, SWITCH_TOOL } from "./tool-names.ts";

/** The memo a restart keeps before it asks: when the server it asked started. */
const RESTART_FROM = "pi.control.restart-from";

/**
 * How long a restart's call waits, once the server answered, for the server's close to end this worker. Past it the
 * server did not restart (its close stuck, or no supervisor after all): the call fails, saying so.
 */
const RESTART_WAIT_MS = 120_000;

/**
 * The apply tool's answer: the apply (`applied`: its plugins and record), or `replaced`: the object answering the
 * call was replaced before it returned (a reload of the control plugin's server facet). A rollout that already started
 * continues; a call still queued behind it was cancelled with it: neither is told as this call's.
 */
const ApplyToolAnswer = union([obj({ kind: lit("applied"), ...APPLIED }), obj({ kind: lit("replaced") })]);

/** The apply tool's answer (see `ApplyToolAnswer`). */
type ApplyToolAnswer = Static<typeof ApplyToolAnswer>;

/** What the apply tool says when the object answering it was replaced (see `ApplyToolAnswer`). */
const REPLACED =
	"The control object was replaced before this call returned. A rollout that already started continues; check the " +
	"Plugins page for the latest record and pending changes.";

export default defineFacet((host) => {
	contribute(host, controlPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: controlPlugin.id("agent"),
				namespace: {
					name: CONTROL_TOOLS,
					description:
						"Apply your edits of Pi's plugins (their files on the server's machine), restart the server for " +
						"edits of its own code, read its config files (why a value is what it is), list the plugins and " +
						"turn plugins on and off; each needs Work on This device.",
				},
				tools: [
					applyTool(session),
					restartTool(session),
					configTool(session),
					listTool(session),
					switchTool(session),
				],
			}),
		]);
	});
});

/** `apply`: the base's one apply path, as `p4 apply` runs it; the record as the answer. */
function applyTool(session: SessionId) {
	return defineTool({
		name: APPLY_TOOL,
		description:
			"Builds the plugins whose files changed and loads them on the server and in every session's worker (this " +
			"one too), as `p4 apply` does; the pages get the new web scripts published and load them after this call " +
			"answers, so a web facet that builds but fails to load in a page shows in the next apply's web step (and on " +
			"the Plugins page and in the server log). While a file of the page's base code changed the web step " +
			"publishes nothing and fails `base code changed: restart first` with those files: restart " +
			`(${RESTART_TOOL}), then apply. ` +
			'Answers `{ kind: "applied", plugins, record }`: the plugins it ' +
			"added, changed or removed, and the apply's record (each step's hosts, what failed there with Chord's " +
			"`file:line:column: text` lines or a page's `failed to load in a page: …`, the step that stopped it, and " +
			`\`restartNeeded\`: the files of Pi's own code that changed, which only a restart loads: ${RESTART_TOOL}, ` +
			"which first checks that the checkout is installed and built (`npm ci --ignore-scripts`, `npm run build`)). " +
			'An apply that reloads the control plugin\'s own server code may answer only `{ kind: "replaced" }`: the ' +
			"object answering it was replaced; check the Plugins page for the latest record and pending changes. Needs " +
			"Work on This device.",
		parameters: obj({}),
		structuredOutputSchema: ApplyToolAnswer,
		execute: async (_args, _api, context) => {
			const applied = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).apply({}, ctx),
				context,
			).catch((error: unknown) => {
				// The object the call waits on ended under it (a reload of this plugin's server facet): whether this
				// call's own rollout runs is not known here (one that started goes on, one still queued is cancelled).
				if (isChordError(error, "released")) return undefined;
				throw error;
			});
			if (applied === undefined)
				return {
					...answered<ApplyToolAnswer>({ kind: "replaced" }),
					output: [{ type: "text" as const, text: REPLACED }],
				};
			// A plugin failing or the apply stopped is an error result with the record still its value (a script's call
			// resolves with it): the card shows it failed, with the lines.
			return {
				...answered<ApplyToolAnswer>({ kind: "applied", ...applied }),
				output: [{ type: "text" as const, text: appliedText(applied) }],
				isError: failedApply(applied),
			};
		},
	});
}

/**
 * `restart`: the server restarts, and this session's worker with it. The call answers only after the restart: once the
 * server answered it waits for this worker's end (the server's close stops it), which cuts the call off; the call is
 * replay safe, so the next worker runs it again, finds a server started later than the one it memoized before asking,
 * and answers, naming the starts that died before the new server served (`failedStarts`) and its log. A call that
 * answered at once would let the run go on into the closing server (a model request failing on its closed link)
 * instead of after the restart. Refused at the ask where the checkout would not start (`restartSupervised`).
 */
function restartTool(session: SessionId) {
	return defineTool({
		name: RESTART_TOOL,
		description:
			"Restarts the server, which loads the changed files of Pi's own code (an apply's `restartNeeded`). First it " +
			"checks that the server would start on the checkout as it is now: its packages installed as " +
			"package-lock.json says, its built files (`dist/`) not older than their sources, its code loading. If not, " +
			"the restart is refused, the server keeps running, and the error says each problem and what to run " +
			"(`npm ci --ignore-scripts`, `npm run build` at the checkout's root); run it, then restart again. Else the " +
			"server stops and starts again at once, this session's worker with it; your run continues after the " +
			"restart, and this call answers then (`{ restarted: true }`). Should a start still die before it serves, " +
			"its supervisor starts it again a few times (about 30 s); the answer then says how many starts failed and " +
			"where the log is. Only where a supervisor runs the server (`p4 start`): refused otherwise, with why. " +
			"Needs Work on This device.",
		parameters: obj({}),
		structuredOutputSchema: obj({ restarted: lit(true) }),
		// The main agent's (the session's top-level conversations'): a subagent restarts no server.
		scope: "main",
		replay: "safe",
		execute: async (_args, api, context) => {
			const restarted = await chord(async (ctx) => {
				const ref = await ctx.get(AgentPlugins, { session });
				const now = ref.started.value;
				// Kept before the ask: a rerun after the restart meets a server started later and asks no second restart.
				if ((await api.memo(RESTART_FROM, now, context)) !== now)
					return { failedStarts: ref.failedStarts.value, log: ref.log.value };
				await ref.restart({}, ctx);
				return undefined;
			}, context);
			if (restarted !== undefined)
				return {
					...answered({ restarted: true as const }),
					output: [{ type: "text" as const, text: restartedText(restarted.failedStarts, restarted.log) }],
				};
			// This worker ends with the server's close, which cuts the call off here (see the function's head).
			await sleep(RESTART_WAIT_MS, context);
			throw new Error(
				"control: the server took the restart but has not restarted within 2 minutes: ask a person to look at it",
			);
		},
	});
}

/**
 * `config`: the server's config files as `p4 config` prints them: each layer's sources (the device policy's, the Pi's
 * own), the parts they may show, problems, and each owner's entries; with `check` everything read again first and the
 * owners' reports waited for. Nothing of a credential is in it.
 */
function configTool(session: SessionId) {
	return defineTool({
		name: CONFIG_TOOL,
		description:
			"Reads the server's config files (pi.json, mcp.json, models.json, keybindings.json and the plugins' own), as " +
			"`p4 config` prints them: per file its layers (device policy, this Pi), where each source's chain of links " +
			"ends, the values its file lets show (others as `(set)`), its problems (a file that doesn't parse, an owner " +
			"or mode refused), and each owner's entries (applied, not applied, waiting, held, next start) with why. " +
			"Answers why a setting is what it is (`bash` off: the coding tools' entry). `check: true` reads every file " +
			"again first and waits for every owner's report (`checked` false when one didn't come). Values that may be " +
			"secret are never shown. Needs Work on This device.",
		parameters: obj({ check: opt(bool()) }),
		structuredOutputSchema: AgentConfig,
		execute: async ({ check }, _api, context) => {
			const report = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).config(check === undefined ? {} : { check }, ctx),
				context,
			);
			return {
				// A report is JSON by its schema (`AgentConfig`); its optional fields' `undefined` is TypeScript's alone.
				structuredOutput: report as AgentConfig & { [key: string]: JsonValue },
				output: [{ type: "text" as const, text: configReportLines(report.files).join("\n") }],
			};
		},
	});
}

/** `list`: every listed plugin as `p4 plugin list --json` prints it. */
function listTool(session: SessionId) {
	return defineTool({
		name: LIST_TOOL,
		description:
			"Lists Pi's plugins as `p4 plugin list --json` prints them: per plugin its `name`, `title`, `description`, " +
			"`origin` (earendil, installed, yours), its `switch` (`required`; `free` with `on` and whether the app or the " +
			"manifest's default set it; `locked` with `on` and what locks it: pi.json, the device policy, or the base; " +
			"`null` for a refused or shadowed folder), its `state` (off, off_pending: off but not removed everywhere " +
			"yet, on_pending: on but not running everywhere yet, loaded, changed, failed, needs_install, refused, " +
			"shadowed), the plugins it `requires` and those of them that are off (`needs`). Needs Work on This device.",
		parameters: obj({}),
		structuredOutputSchema: AgentPluginList,
		execute: async (_args, _api, context) => {
			const list = await chord(async (ctx) => (await ctx.get(AgentPlugins, { session })).list({}, ctx), context);
			return answered<AgentPluginList>(list);
		},
	});
}

/** What the switch tool says to send instead of a refused switch: the plugins to name with it, or `others: "leave"`. */
const TOOL_HINTS: SwitchHints = {
	all: (names) => `send plugins: ${JSON.stringify(names)}`,
	alone: 'send others: "leave"',
	restartBy: RESTART_TOOL,
};

/**
 * `switch`: plugins turned on or off through the server's one change queue, answered as the owner's switch is. A
 * refusal (nothing written) and a switch not delivered everywhere yet are error results, the answer still their value;
 * the text says what to send instead (the plugins it needs, or `others: "leave"`).
 */
function switchTool(session: SessionId) {
	return defineTool({
		name: SWITCH_TOOL,
		description:
			"Turns plugins on or off (`on`), as the Plugins page's switch and `p4 plugin on|off` do: written, then " +
			"rolled out to the server, every session's worker and the pages. The switch is checked whole first: a " +
			"plugin required, locked (pi.json, the device policy, the base) or unknown refuses it, and so does a " +
			"plugin other plugins need (turning off) or one needing plugins that are off (turning on): name them too, " +
			'or send `others: "leave"` to switch the named plugins alone. Answers `{ kind: "delivered", switched, ' +
			'states, record }`; `{ kind: "refused", refusals }` (nothing written) and `{ kind: "owed", …, why }` ' +
			"(written, not on or off on every host yet: apply, or the same switch again, retries) are error results. " +
			"Turning off a plugin this session runs on (sessions, the harness) ends this run: the call is cut off and " +
			`never run again; ${LIST_TOOL} says where the change stands. Needs Work on This device.`,
		parameters: SwitchRequest,
		structuredOutputSchema: ChangeAnswer,
		execute: async (request, _api, context) => {
			const answer = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).switch(request, ctx),
				context,
			);
			const said = switchAnswer(request, answer, TOOL_HINTS);
			return {
				// An answer is JSON by its schema (`ChangeAnswer`); its optional fields' `undefined` is TypeScript's alone.
				structuredOutput: answer as ChangeAnswer & { [key: string]: JsonValue },
				output: [{ type: "text" as const, text: said.lines.join("\n") }],
				isError: !said.ok,
			};
		},
	});
}

/** An apply's text for the model and the card: what it applied, then the record's lines. */
function appliedText({ plugins, record }: AgentApplied): string {
	const count = plugins.length === 1 ? "1 plugin" : `${plugins.length} plugins`;
	return [
		plugins.length === 0 ? "Applied: nothing changed" : `Applied: ${count} (${plugins.join(", ")})`,
		...applyAnswer(record, RESTART_TOOL).lines,
	].join("\n");
}

/** Whether an apply failed somewhere: a plugin failing on a host, a host failing, or the apply stopped. */
function failedApply({ record }: AgentApplied): boolean {
	return (
		record.stopped !== null ||
		record.steps.some(({ hosts }) =>
			hosts.some((host) => host.kind === "failed" || (host.kind === "reloaded" && host.failed.length > 0)),
		)
	);
}
