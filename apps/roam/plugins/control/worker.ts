// The control plugin on a session's worker: the agents' apply, restart, config, errors, list, switch and plugin source
// tools (target §6).
// Each call holds `pi.control.agent-plugins { session }` for its call scope, which asks at the call whether the
// session's agents hold Work on This device. When the object answering `apply` was replaced before it returned (a
// reload of the server facet), the answer says only that: a rollout that already started continues, one still queued
// does not. `restart` restarts the session's worker with the server and the run goes on after; a rerun of the call
// after it (replay safe) finds a server started later than the one it memoized before asking, and answers without
// asking again. A restart onto a checkout the server would not start on (not installed or built as it is now), or while
// the device policy has a problem the start would refuse, is refused with each problem, and the server keeps running. A switch cut off (its worker reloaded or
// stopped, as turning off a plugin the session runs on does) is never run again and claims nothing: the change goes on
// in the server, and the list says where it stands.

import {
	arr,
	bool,
	type Context,
	type Ctx,
	configReportLines,
	contribute,
	defineFacet,
	isChordError,
	type JsonValue,
	lit,
	NewPluginArgs,
	obj,
	opt,
	type PiRoamPrincipal,
	PluginName,
	PluginSourceKey,
	type Reference,
	type SessionId,
	type Static,
	SwitchRequest,
	sleep,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { chord, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	type AgentApplied,
	AgentConfig,
	AgentPageErrors,
	AgentPluginList,
	AgentPlugins,
	APPLIED,
	NewPluginAnswer,
} from "./agent-contract.ts";
import {
	AS_RECORDED,
	applyAnswer,
	manifestLines,
	restartedText,
	type SwitchHints,
	sourceAnswer,
	sourceRowLines,
	switchAnswer,
} from "./answer.ts";
import {
	InstallAnswer,
	PLUGIN_SWITCHES,
	PluginToolsKind,
	recordFailed,
	SOURCE_TEXT,
	SourceRow,
	SourcesChanged,
	SwitchedAnswer,
	UpdateAnswer,
} from "./contract.ts";
import { appliedPageErrorsLine, pageErrorLines } from "./page-error-lines.ts";
import { controlPlugin } from "./plugin.ts";
import {
	APPLY_TOOL,
	CHECK_UPDATES_TOOL,
	CONFIG_TOOL,
	CONTROL_TOOLS,
	ERRORS_TOOL,
	INSTALL_TOOL,
	LIST_TOOL,
	NEW_TOOL,
	REMOVE_TOOL,
	RESTART_TOOL,
	RETRY_TOOL,
	SOURCES_TOOL,
	SWITCH_TOOL,
	UPDATE_TOOL,
} from "./tool-names.ts";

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

export default defineFacet((host, self) => {
	switchesTools(self, PluginToolsKind, {
		description: `Plugin tools: which of the plugin tools (\`${CONTROL_TOOLS}\`) the agents at and below their place get.`,
		names: PLUGIN_SWITCHES,
		seed: "Plugin tools",
		makes: "a plugin",
	});
	contribute(host, controlPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		switchedTools(
			self,
			PluginToolsKind,
			[
				applyTool(session),
				restartTool(session),
				configTool(session),
				errorsTool(session),
				listTool(session),
				switchTool(session),
				...sourceTools(session),
				newTool(session),
			],
			{
				name: CONTROL_TOOLS,
				description:
					"Pi's plugins: list, install, update, remove, turn on and off, make one, apply your edits; restart " +
					"the server; read config files and page errors; each needs Work on This device.",
			},
		);
	});
});

/** `apply`: the base's one apply path, as `pi-roam apply` runs it; the record as the answer. */
function applyTool(session: SessionId) {
	return defineTool({
		name: APPLY_TOOL,
		description:
			"Builds the plugins whose files changed and loads them on the server and in every session's worker (this " +
			"one too), as `pi-roam apply` does; open pages load the new web scripts by themselves after this call " +
			"answers (never ask anyone to reload), so a web facet that builds but fails to load in a page shows in the " +
			"next apply's web step (and on the Plugins page and in the server log); errors a page hits later while it runs (a view throwing, a " +
			`handler, a promise) are not in this answer: read them with ${ERRORS_TOOL} after a change to page code. ` +
			"While a file of the page's base code changed the web step " +
			"publishes nothing and fails `base code changed: restart first` with those files: restart " +
			`(${RESTART_TOOL}), then apply. ` +
			'Answers `{ kind: "applied", plugins, manifests, record, pageErrors }`: the plugins it ' +
			"added, changed or removed, those whose plugin.json changed though no host reports them (`manifests`: in effect now), those of them with page errors now (`pageErrors`; an apply that published a " +
			"plugin's page code anew clears its own), and the apply's record (each step's hosts, what failed there with Chord's " +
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
				isError: recordFailed(applied.record),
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
			"(`npm ci --ignore-scripts`, `npm run build` at the checkout's root); run it, then restart again. It is " +
			"refused too while the machine's device policy has a problem the start would refuse (its file and place " +
			"said): only the machine's admin fixes that. Else the " +
			"server stops and starts again at once, this session's worker with it; your run continues after the " +
			"restart, and this call answers then (`{ restarted: true }`). Should a start still die before it serves, " +
			"its supervisor starts it again a few times (about 30 s); the answer then says how many starts failed and " +
			"where the log is. Only where a supervisor runs the server (`pi-roam start`): refused otherwise, with why. " +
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
				if ((await api.memo(RESTART_FROM, now, context)) !== now) return ref.howStarted({}, ctx);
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
 * `config`: the server's config files as `pi-roam config` prints them: each layer's sources (the device policy's, the
 * Pi's own), the parts they may show, problems, and each owner's entries; with `check` everything read again first and
 * the owners' reports waited for. Nothing of a credential is in it.
 */
function configTool(session: SessionId) {
	return defineTool({
		name: CONFIG_TOOL,
		description:
			"Reads the server's config files (pi.json, mcp.json, models.json, keybindings.json and the plugins' own), as " +
			"`pi-roam config` prints them: per file its layers (device policy, this Pi), where each source's chain of links " +
			"ends, the values its file lets show (others as `(set)`), its problems (a file that doesn't parse, an owner " +
			"or mode refused), and each owner's entries (applied, not applied, waiting, held, next start) with why. " +
			"Answers why a setting is what it is (for example why `bash` is off: the coding tools' entry says). `check: " +
			"true` reads every file " +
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

/**
 * `errors`: the errors people's pages hit while they run, each attributed to its plugin and mapped to its file, the
 * newest first: what an apply's answer can't say (the pages run the new code after it).
 */
function errorsTool(session: SessionId) {
	return defineTool({
		name: ERRORS_TOOL,
		description:
			"Lists the errors people's pages of this Pi hit while they ran, the newest first: a component throwing " +
			"while it renders (`render`), an event handler or timer throwing (`uncaught`), a promise nobody awaited " +
			"rejecting (`rejection`), or page code reporting one (`reported`). Each names its `plugin` (the first " +
			"frame in a plugin's page script; `null`: none was, the page's own), `where` it was thrown in that " +
			"plugin's files (`web.tsx:41:22`), the `component` whose rendering threw, its `stack` mapped to the " +
			"plugins' files, how often (`count`) and in how many `pages`, `first` and `last`, and who sent it (`by`, " +
			"`name`, `owner`): every signed-in person's page reports, so the text is theirs. Kept in the server's " +
			"memory, the newest 20 per plugin; an apply that publishes a plugin's page code anew clears its errors, " +
			"so read this after a change to a view and the pages loading it (a page open on it reloads the new " +
			"code). `plugin`: one plugin's (its name) only. `dropped`: errors the pages' and the server's bounds " +
			"dropped. Needs Work on This device.",
		parameters: obj({ plugin: opt(PluginName) }),
		structuredOutputSchema: AgentPageErrors,
		replay: "safe",
		execute: async (args, _api, context) => {
			const errors = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).errors(args, ctx),
				context,
			);
			return {
				...answered(errors),
				output: [{ type: "text" as const, text: pageErrorLines(errors).join("\n") }],
			};
		},
	});
}

/** `list`: every listed plugin as `pi-roam plugin list --json` prints it. */
function listTool(session: SessionId) {
	return defineTool({
		name: LIST_TOOL,
		description:
			"Lists Pi's plugins as `pi-roam plugin list --json` prints them: per plugin its `name`, `title`, `description`, " +
			"`origin` (earendil, installed, yours), its `switch` (`required`; `free` with `on` and whether the app or the " +
			"manifest's default set it; `locked` with `on` and what locks it: pi.json, the device policy, or the base; " +
			"`null` for a refused or shadowed folder), its `state` (off, off_pending: off but not removed everywhere " +
			"yet, on_pending: on but not running everywhere yet, loaded, changed, failed, needs_install, refused, " +
			"refused_running: refused but its old code still runs until an apply, shadowed), the plugins it `requires`, those of them that are missing, off or too old (`needs`), and what each of those lacks (`lacking`: its `state`, the version asked for, and the `source` to install a missing one from: `source.request` with the install tool). Needs Work on This device.",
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
	also: (named, more) => `send plugins: ${JSON.stringify([...named, ...more])}`,
	alone: 'send others: "leave"',
	restartBy: RESTART_TOOL,
	// A worker has no rows: the record's Chord names, as stored.
	named: AS_RECORDED,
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
			"Turns plugins on or off (`on`), as the Plugins page's switch and `pi-roam plugin on|off` do: written, then " +
			"rolled out to the server, every session's worker and the pages. The switch is checked whole first: a " +
			"plugin required, locked (pi.json, the device policy, the base) or unknown refuses it, and so does a " +
			"plugin other plugins need (turning off) or one needing plugins that are off (turning on): name them too, " +
			'or send `others: "leave"` to switch the named plugins alone. Answers `{ kind: "delivered", switched, ' +
			'sources, record, states }` (each switched plugin\'s state after); `{ kind: "refused", refusals }` (nothing ' +
			'written) and `{ kind: "owed", …, why }` ' +
			"(written, not on or off on every host yet: apply, or the same switch again, retries) are error results. " +
			"Turning off a plugin this session runs on (sessions, the harness) ends this run: the call is cut off and " +
			`never run again; ${LIST_TOOL} says where the change stands. \`plugins\`: plugin names; \`on\`: true turns ` +
			'them on; `others`: `"ask"` (default: refuse when other plugins must follow) or `"leave"`. Also refused: a ' +
			"plugin the device policy denies, or a name two plugins claim. Needs Work on This device.",
		parameters: SwitchRequest,
		structuredOutputSchema: SwitchedAnswer,
		execute: async (request, _api, context) => {
			const answer = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).switch(request, ctx),
				context,
			);
			const said = switchAnswer(request, answer, TOOL_HINTS);
			return {
				// An answer is JSON by its schema (`SwitchedAnswer`); its optional fields' `undefined` is TypeScript's alone.
				structuredOutput: answer as SwitchedAnswer & { [key: string]: JsonValue },
				output: [{ type: "text" as const, text: said.lines.join("\n") }],
				isError: !said.ok,
			};
		},
	});
}

/** The plugin sources' tools: two that read (replay safe) and four that change what runs (not). */
function sourceTools(session: SessionId) {
	/** Runs `call` on the session's `pi.control.agent-plugins` in `context`. */
	const agents = <T>(
		call: (ref: Reference<typeof AgentPlugins>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		context: Context,
	) => chord(async (ctx) => call(await ctx.get(AgentPlugins, { session }), ctx), context);
	/** The rows as a tool answers them: whole, with their lines as the text. */
	const listed = (rows: readonly SourceRow[]) => ({
		structuredOutput: { sources: rows } as { sources: SourceRow[] } & { [key: string]: JsonValue },
		output: [{ type: "text" as const, text: sourceRowLines(rows).join("\n") || "No plugin sources." }],
	});
	/** A change as a tool answers it: the answer whole, its lines as the text, an error result when it failed. */
	const changed = <T extends InstallAnswer | SourcesChanged | UpdateAnswer>(answer: T) => {
		const { lines, failed } = sourceAnswer(answer, RESTART_TOOL);
		return {
			// An answer is JSON by its schema; its optional fields' `undefined` is TypeScript's alone.
			...answered(answer as T & { [key: string]: JsonValue }),
			output: [{ type: "text" as const, text: lines.join("\n") }],
			isError: failed,
		};
	};
	const Rows = obj({ sources: arr(SourceRow) });
	return [
		defineTool({
			name: SOURCES_TOOL,
			description:
				"Lists Pi's plugin sources (npm packages, git repositories, folders it installed plugins from): each with " +
				"where it is listed (added here, pi.json, device policy), its version running, what it asks for when that " +
				"differs, its plugins, its state (ready, failed and why, pending, missing) and its last update check. Needs " +
				"Work on This device.",
			parameters: obj({}),
			structuredOutputSchema: Rows,
			replay: "safe",
			execute: async (_args, _api, context) => listed(await agents((ref, ctx) => ref.sources({}, ctx), context)),
		}),
		defineTool({
			name: CHECK_UPDATES_TOOL,
			description:
				"Checks every plugin source that follows something (a range, a tag, a branch) for an update now: reads its " +
				"registry or remote only, never installs or retries. Answers the sources with each one's check. Needs Work " +
				"on This device.",
			parameters: obj({}),
			structuredOutputSchema: Rows,
			replay: "safe",
			execute: async (_args, _api, context) =>
				listed(await agents((ref, ctx) => ref.checkUpdates({}, ctx), context)),
		}),
		defineTool({
			name: INSTALL_TOOL,
			description:
				"Installs a plugin source and rolls its plugins out: `npm:<package>[@<version|range|tag>]`, " +
				"`git:<host>/<path>[@<ref>]`, a git URL, or an absolute folder (or ~/…). Its server code runs on the " +
				"server's machine with access to all of this Pi's data: install only what the person asked for. With it come " +
				"the plugins it requires that its plugin.json gives a source for (`requiresFrom`): one that isn't here is " +
				"installed, one too old is updated, all of it or nothing; tell the person what `with` and `notes` say. Answers " +
				'`{ kind: "installed", source, label, outcome, plugins, with, notes, rollout, switched, restartNeeded }` (`with`: ' +
				"what came with it, each with its outcome and plugins; `notes`: what was removed, stays off or came on), `listed` (a source already), or " +
				"`refused`/`failed` with why (an error result, as a pending outcome or an owed rollout). " +
				"`turnOn`: plugins here that it requires and that are off, turned on after the install " +
				"(`switched`: that switch's answer); any other name refuses the install. Needs Work on This device.",
			parameters: obj({ source: SOURCE_TEXT, turnOn: opt(arr(PluginName)) }),
			structuredOutputSchema: InstallAnswer,
			execute: async (args, _api, context) => changed(await agents((ref, ctx) => ref.install(args, ctx), context)),
		}),
		defineTool({
			name: REMOVE_TOOL,
			description:
				"Removes a plugin source added here (one listed in pi.json is the file's to edit; the device policy's " +
				"can't be): its plugins stop, their data stays. Refused, saying who, while other plugins need its own: ask the " +
				"person, then send `anyway: true`. Answers each source's outcome, the plugins that needed its own, and the " +
				"rollout. `source` is a source's `source` field as the sources tool lists it. Needs Work on This device.",
			parameters: obj({ source: PluginSourceKey, anyway: opt(bool()) }),
			structuredOutputSchema: SourcesChanged,
			execute: async (args, _api, context) =>
				changed(await agents((ref, ctx) => ref.removeSource(args, ctx), context)),
		}),
		defineTool({
			name: UPDATE_TOOL,
			description:
				"Updates a plugin source to what its last update check found, or to its newest match now (no `source`: every " +
				"source with an update found), and rolls it out. What the new version requires comes with it, as with an " +
				"install: one that isn't here is installed, one too old is updated, all of it or nothing; tell the person what " +
				'`changed.sources` and `notes` say. Answers `{ kind: "updated", changed, notes }`: `changed` each source\'s ' +
				"outcome, those it brought along among them, and the rollout; `notes` what was removed, stays off or came on. " +
				"`source` is a source's `source` field as the sources tool lists it. Needs Work on This device.",
			parameters: obj({ source: opt(PluginSourceKey) }),
			structuredOutputSchema: UpdateAnswer,
			// The answer says all it did, as the install tool's: the call shows in the transcript.
			execute: async (args, _api, context) =>
				changed(await agents((ref, ctx) => ref.update({ ...args, yes: true }, ctx), context)),
		}),
		defineTool({
			name: RETRY_TOOL,
			description:
				"Tries a plugin source's install or link again (after it failed, or a folder came back): it fetches, " +
				"installs and rolls out code. Answers the source's outcome and the rollout. `source` is a source's `source` " +
				"field as the sources tool lists it. Needs Work on This device.",
			parameters: obj({ source: PluginSourceKey }),
			structuredOutputSchema: SourcesChanged,
			execute: async (args, _api, context) =>
				changed(await agents((ref, ctx) => ref.retrySource(args, ctx), context)),
		}),
	];
}

/**
 * The new plugin tool's answer: the made repository and its install (`made`), or `replaced`: the object answering the
 * call was replaced before it returned (a reload of the control plugin's server facet), so the folder may have been
 * made, and installed, or not; never made again.
 */
const NewToolAnswer = union([NewPluginAnswer, obj({ kind: lit("replaced"), folder: str() })]);

/** The new plugin tool's answer (see `NewToolAnswer`). */
type NewToolAnswer = Static<typeof NewToolAnswer>;

/** What the new plugin tool says after the made folder: the commands to run there, and the guide. */
const NEXT_STEPS =
	"Next, in a shell in that folder: npm install --ignore-scripts, npm run format, npm run check, npm test, npm run " +
	'test:page. Read the guide: pi__docs__tools__read({ doc: "pi:writing-plugins" }) (or the file docs/writing-plugins.md in ' +
	`Pi Roam's folder). Edit, then ${APPLY_TOOL}. A plugin of someone else's yours can't work without goes into plugin.json's ` +
	"`requires` and `requiresFrom`, which says where it comes from (the guide's step 4).";

/**
 * `new`: a plugin repository in a new folder on the server's machine (`ServerRuntime.newPlugin`), added as a folder
 * source. Not replay safe (it writes): a restart answers `interrupted`; the folder then exists and the sources say
 * whether it was installed.
 */
function newTool(session: SessionId) {
	return defineTool({
		name: NEW_TOOL,
		description:
			"Creates a new Pi Roam plugin in a new folder on the server's machine and installs it as a plugin source: " +
			"plugin.json, a starter counter kind with a view and two tests, README, CHANGELOG, tsconfig and Biome config, " +
			"and package.json with the npm metadata people find it by (description, keyword pi-roam-plugin, license MIT; " +
			"add repository once it has a remote, never make one up). " +
			'Read the guide first: pi__docs__tools__read({ doc: "pi:writing-plugins" }) (or the file docs/writing-plugins.md in ' +
			"Pi Roam's folder). Then in a shell there: npm install --ignore-scripts, npm run format, npm run check, npm test, " +
			"npm run test:page. " +
			"`folder` is a full path or ~/…, new and outside every plugin root; `name` dot-separated kebab-case parts " +
			'(acme.reading-list). Answers `{ kind: "made", folder, files, install, lines, failed }`: the folder always, ' +
			"the install as the plugin sources answered it (an error result when it failed or isn't known). Needs Work " +
			"on This device.",
		parameters: NewPluginArgs,
		structuredOutputSchema: NewToolAnswer,
		execute: async (args, _api, context) => {
			const made = await chord(
				async (ctx) => (await ctx.get(AgentPlugins, { session })).new(args, ctx),
				context,
			).catch((error: unknown) => {
				// The object the call waits on ended under it: the folder may have been made; it is never made again.
				if (isChordError(error, "released")) return null;
				throw error;
			});
			if (made === null)
				return {
					...answered<NewToolAnswer>({ kind: "replaced", folder: args.folder }),
					output: [
						{
							type: "text" as const,
							text:
								`The control object was replaced before this call returned: ${args.folder} may have been ` +
								`made and installed. Check it, and ${SOURCES_TOOL}; don't make it again.`,
						},
					],
					isError: true,
				};
			return {
				// An answer is JSON by its schema; its optional fields' `undefined` is TypeScript's alone.
				...answered(made as NewToolAnswer & { [key: string]: JsonValue }),
				output: [{ type: "text" as const, text: [`Made ${made.folder}`, ...made.lines, NEXT_STEPS].join("\n") }],
				isError: made.failed,
			};
		},
	});
}

/**
 * An apply's text for the model and the card: what it applied, the record's lines, then the plugins it touched with
 * page errors.
 */
function appliedText({ plugins, manifests, record, pageErrors }: AgentApplied): string {
	const count = plugins.length === 1 ? "1 plugin" : `${plugins.length} plugins`;
	const errors = appliedPageErrorsLine(pageErrors);
	return [
		...(plugins.length === 0
			? [manifests.length === 0 ? "Applied: nothing changed" : "Applied"]
			: [`Applied: ${count} (${plugins.join(", ")})`]),
		...manifestLines(manifests),
		...applyAnswer(record, RESTART_TOOL).lines,
		...(errors === undefined ? [] : [errors]),
	].join("\n");
}
