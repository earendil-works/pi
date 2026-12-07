// The mutation check (testing.md rule 12; `test/mutate.ts`) for the sessions plugin's core rules (ERNDL-1250: the agent
// thing's store, the reports and their fence, the facts and their start pass, the start pass and the sweep), and the
// rules the machine rule and the models added (where a session starts, its model requirement, the choices' checks),
// the read mark and the status mark (ERNDL-1276), and `AgentConversation`'s: images as references, an image's size
// from its header (ERNDL-1267), and who sends (ERNDL-1485); sessions and agents on roles (ERNDL-1503): the agent
// thing's and the place's ticks from the rung, a private make's one commit, own agents and a setup agent, the machine's
// Use under the rule for a thing from above.
// Run by hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/sessions/test/mutations.ts

import { type Mutation, mutate } from "../../../test/mutate.ts";

const S = "plugins/sessions";
const STORE = [`${S}/test/store.test.ts`];
const OWN = [`${S}/test/own-agent.test.ts`];
const FACTS = [`${S}/test/facts.test.ts`];
const PASS = [`${S}/test/start-pass.test.ts`];
const SESSION = [`${S}/test/session.test.ts`];
const THING = [`${S}/test/agent-thing.test.ts`];
const HOLDING = [`${S}/test/holding.test.ts`];
const MAKE_FORMS = [`${S}/test/session-make.test.ts`];
const ACCESS = [`${S}/test/session-access.test.ts`];
const THINGS = "plugins/things";

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	// Moved here from the providers plugin's mutations (the order is the holding's, from `AgentThings`, since the
	// harness takes each slot's list as the holding gives it).
	{
		rule: "an interface part's things farthest first",
		file: `${S}/agent-things.ts`,
		find: "return b.depth - a.depth ||",
		replace: "return a.depth - b.depth ||",
		tests: [`${S}/test/agent-things.test.ts`],
	},
	{
		rule: "the fence: decided again in the commit's step against the base's current worker",
		file: `${S}/store.ts`,
		find: "if (!current()) throw new StaleReport();",
		replace: "",
		tests: STORE,
	},
	{
		rule: "the fence: an older worker's report is stale",
		file: `${S}/store.ts`,
		find: 'if (!current) return "stale";',
		replace: "",
		tests: STORE,
	},
	{
		rule: "a report writes the observed columns only, never a choice",
		file: `${S}/store.ts`,
		find: "incarnation,\n\t\t\t\t\tseq: report.seq,",
		replace: "incarnation,\n\t\t\t\t\tmodel: row.model,\n\t\t\t\t\tseq: report.seq,",
		tests: STORE,
	},
	{
		rule: "a session is pending while a wake is set (not only while at work)",
		file: `${S}/store.ts`,
		find: "pending: busy > 0 || wakeAt > 0 ? 1 : 0,",
		replace: "pending: busy > 0 ? 1 : 0,",
		tests: STORE,
	},
	{
		rule: "the current worker's report at or below the last seq is behind, answered with that seq",
		file: `${S}/store.ts`,
		find: 'return { kind: "behind" as const, seq: row.seq };',
		replace: "return STALE;",
		tests: STORE,
	},
	{
		rule: "a reporter answered behind goes on after the server's seq",
		file: `${S}/reporter.ts`,
		find: "this.#seq = answer.seq;",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a report whose answer didn't arrive makes the next one whole",
		file: `${S}/reporter.ts`,
		find: "this.#whole = true;\n\t\t\t\t\treturn;",
		replace: "return;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "removing A removes the worker's data through the runner the route uses",
		file: `${S}/store.ts`,
		find: "await (await runtime.value.runner(ctx))?.remove(row.session, ctx);",
		replace: "",
		tests: STORE,
	},
	{
		rule: "an applied report publishes the session's facts",
		file: `${S}/own-agent.ts`,
		find: "await facts.publish({ session }, ctx);",
		replace: "",
		tests: OWN,
	},
	{
		rule: "a publication writes when the World shows other facts (not only when the report changed them)",
		file: `${S}/facts.ts`,
		find: "if (world === undefined || sameAsWorld(factsOf(row), world)) return;",
		replace: "if (world === undefined || world.summary !== null) return;",
		tests: OWN,
	},
	{
		rule: "the start pass publishes through the session's turn, the row read again there",
		file: `${S}/facts.ts`,
		find: "await publish(row.session, context);",
		replace:
			"await setRowFacts(things, SessionWorkspace, { row: row.session, ...factsOf(row) }, context).catch(() => {});",
		tests: FACTS,
	},
	{
		rule: "the start pass runs at the plugin's start",
		file: `${S}/facts.ts`,
		find: "self.onLive(async (ctx) => void (await healFacts(store, things, publish, ctx)));",
		replace: "",
		tests: FACTS,
	},
	{
		rule: "a change of the runner abandons the pass under way: a replaced runner's call holds up nothing",
		file: `${S}/start-pass.ts`,
		find: 'cancelPass?.(new Error("sessions: the runner changed"));',
		replace: "",
		tests: PASS,
	},
	{
		rule: "a change of the wraps is a pass of its own",
		file: `${S}/start-pass.ts`,
		find: "self.on(wraps, changed);",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a pass that fails throws, so its routine runs it again",
		file: `${S}/start-pass.ts`,
		find: "\t\t\t\tthrow error;",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a pass sweeps before it starts anything",
		file: `${S}/start-pass.ts`,
		find: "await sweepGone(runner, store, context);",
		replace: "",
		tests: PASS,
	},
	{
		rule: "an archived session is skipped",
		file: `${S}/start-pass.ts`,
		find: ".filter(({ archived }) => !archived)",
		replace: "",
		tests: PASS,
	},
	{
		rule: "a refused make runs the agent thing's deleted",
		file: `${S}/agent-thing.ts`,
		find: "await (await ctx.get(AgentStore, {})).remove({ agentThing }, ctx);",
		replace: "",
		tests: SESSION,
	},
	{
		rule: "a session's model is one its agents are offered there (the make's model requirement)",
		file: `${S}/session.ts`,
		find: 'model === null ? start.requires : [...start.requires, { kind: "model", workspace: parent, model }],',
		replace: "start.requires,",
		tests: SESSION,
	},
	{
		rule: "a preset is taken only on a machine the maker may use",
		file: `${S}/start-location.ts`,
		find: "if (answer !== undefined && machineAvailable(caller, answer))\n\t\t\treturn at(preset,",
		replace: "if (answer !== undefined)\n\t\t\treturn at(preset,",
		tests: SESSION,
	},
	{
		rule: "a chosen model is one the session's providers offer",
		file: `${S}/agent-thing.ts`,
		find: "if (args.model !== null) await checkModel(runtime.value.host, session, args.model, ctx);",
		replace: "",
		tests: THING,
	},
	{
		rule: "a move needs the session's agents' Work there",
		file: `${S}/choice-checks.ts`,
		find: "checkMachine(location.machine, agents, await machineAnswer(things, session, location.machine, agents, ctx));",
		replace: "",
		tests: THING,
	},
	{
		rule: "an interface part takes a thing at the binding selected for its interface version",
		file: `${S}/holding.ts`,
		find: 'if (chosen.kind === "bound") want(chosen.binding.contract, interfaceSlot(face, plugin));',
		replace:
			'if (chosen.kind === "bound") want(own?.info.contract ?? chosen.binding.contract, interfaceSlot(face, plugin));',
		tests: HOLDING,
	},
	{
		rule: "parts selecting the same binding share one reference",
		file: `${S}/holding.ts`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "const key = `${contract.version}:${contract.fingerprint}`;",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text put in its place, a template literal there.
		replace: "const key = `${contract.version}:${contract.fingerprint}:${slot}`;",
		tests: HOLDING,
	},
	{
		rule: "a slot whose things didn't change keeps its array",
		file: `${S}/holding.ts`,
		find: "const list = due.has(slot) ? lists.get(slot) : last?.things.get(slot);",
		replace: "const list = due.has(slot) ? lists.get(slot) : [...(last?.things.get(slot) ?? [])];",
		tests: HOLDING,
	},
	{
		rule: "the first set is published once every reference settled",
		file: `${S}/holding.ts`,
		find: "if (last === undefined && !this.#bounded && !entries.every((entry) => entry.settled)) return;",
		replace: "",
		tests: HOLDING,
	},
	{
		rule: "the reporter reports again when the session's settings change (a move)",
		file: `${S}/reporter.ts`,
		find: "moved.start(async () => reporter.changed());",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a reference no longer live takes its thing away",
		file: `${S}/holding.ts`,
		find: '(state.kind === "loading" && !entry.settled)',
		replace: 'state.kind === "loading"',
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the agent thing gives its conversations' choices",
		file: `${S}/agent-thing.ts`,
		find: 'self.list("settings", [[store.settings.ofAgentThing, { agentThing }]])',
		replace: 'self.list("settings", [[store.settings.ofAgentThing, { agentThing: "" }]])',
		tests: THING,
	},
	{
		rule: "OwnAgent gives the session's choices",
		file: `${S}/own-agent.ts`,
		find: 'self.list("choices", [[store.settings.ofAgentThing, agentThing]])',
		replace: 'self.list("choices", [[store.settings.ofAgentThing, { agentThing: "" }]])',
		tests: OWN,
	},
	{
		rule: "the worker follows each change of the choices",
		file: `${S}/settings.ts`,
		find: "const rows = own.choices.value.rows;",
		replace: "const rows = chosen ?? own.choices.value.rows;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a change of the defaults alone keeps the choices' map",
		file: `${S}/settings.ts`,
		find: "if (rows !== chosen) conversations = new Map(",
		replace: "conversations = new Map(",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "a denial while OwnAgent's members open is no failure of the settings follower",
		file: `${S}/settings.ts`,
		find: 'if (context.abortSignal?.aborted !== true && own.state.value.kind === "live") throw error;',
		replace: "throw error;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the settings follower follows OwnAgent's members again after a restore",
		file: `${S}/settings.ts`,
		find: "for (;;) {",
		replace: "for (let spells = 0; spells < 1; spells++) {",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the nearest defaults leave out a thing hidden where the session is made",
		file: `${S}/defaults.ts`,
		find: "findLast((row) => !row.hidden)",
		replace: "findLast(() => true)",
		tests: SESSION,
	},
	{
		rule: "the reporter reads nothing of a harness closing at the session's end",
		file: `${S}/reporter.ts`,
		find: "if (now === undefined || now.harness.closing) return;",
		replace: "if (now === undefined) return;",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "the settings follower ends the worker at once when it sees the end",
		file: `${S}/settings.ts`,
		find: "\t\t\t\t\truntime.value.end();\n",
		replace: "",
		tests: [`${S}/test/worker.test.ts`],
	},
	{
		rule: "target §20: failed comes before unread (ERNDL-1276)",
		file: `${S}/status.ts`,
		find: 'if (row.attention === "failed") return "failed";',
		replace: "",
		tests: [`${S}/test/status.test.ts`],
	},
	{
		rule: "target §20: unread is the read mark before the newest answer (ERNDL-1276)",
		file: `${S}/status.ts`,
		find: "read < answered",
		replace: "read <= answered",
		tests: [`${S}/test/status.test.ts`],
	},
	{
		rule: "target §20: a row without the read mark is never unread (ERNDL-1276)",
		file: `${S}/status.ts`,
		find: 'typeof read === "number" && typeof answered === "number" && read < answered',
		replace: 'typeof answered === "number" && (read ?? 0) < answered',
		tests: [`${S}/test/status.test.ts`],
	},
	{
		rule: "target §20: unread comes before working (ERNDL-1276)",
		file: `${S}/status.ts`,
		find: "const read = row.marks[ReadAt.name];",
		replace: 'if (row.attention === "working") return "working";\n\tconst read = row.marks[ReadAt.name];',
		tests: [`${S}/test/status.test.ts`],
	},
	{
		rule: "target §20: the sessions plugin serves its read mark (ERNDL-1276)",
		file: `${S}/server.ts`,
		find: "serveMarks(host, [ReadAt]);",
		replace: "",
		tests: [`${S}/test/lists.test.ts`],
	},
	{
		rule: "target §20: the read mark only rises (ERNDL-1276)",
		file: `${S}/contract.ts`,
		find: "{ rises: true }",
		replace: "{}",
		tests: [`${S}/test/lists.test.ts`],
	},
	{
		rule: "ERNDL-1343: A's defaults keep the provider a model names",
		file: `${S}/store.ts`,
		find: "tx.update(agents, { agentThing }, { model, provider: providerOf(model) })",
		replace: "tx.update(agents, { agentThing }, { model })",
		tests: [`${S}/test/store.test.ts`],
		fails: "A's defaults no longer name what they named before",
	},
	{
		rule: "ERNDL-1343: a conversation's own choices keep the machine their location names",
		file: `${S}/store.ts`,
		find: 'const machine = location.kind === "set" ? machineOf(location.value) : NO_MACHINE;',
		replace: "const machine = NO_MACHINE;",
		tests: [`${S}/test/store.test.ts`],
		fails: "a conversation's own choices name their machine and provider",
	},
	{
		rule: "ERNDL-1343: choosing the cheaper read visits no more matches than the subtree holds",
		file: `${S}/references.ts`,
		find: "const { items } = await page(left + 1);",
		replace: "const { items } = await page(Number.MAX_SAFE_INTEGER);",
		tests: [`${S}/test/plans.test.ts`],
		fails: "more remote uses of the machine cost",
	},
	{
		rule: "ERNDL-1343: more matches than the subtree holds read the subtree by key",
		file: `${S}/references.ts`,
		find: "if (items.length > left) return undefined;",
		replace: "if (items.length > left) return found;",
		tests: [`${S}/test/references.test.ts`],
		fails: "read by key (more name the things): the same counts",
	},
	{
		rule: "ERNDL-1343: the folder option needs Configure on the session's agents",
		file: `${S}/follow-folder.ts`,
		find: 'if (withTicks(ref, "configure") === undefined) return undefined;',
		replace: "",
		tests: [`${S}/test/follow-folder.test.ts`],
		fails: "no folder offered without Configure",
	},
	{
		rule: "ERNDL-1343: the folder option needs the machine usable to the mover there",
		file: `${S}/follow-folder.ts`,
		find: "!machine.usable || ",
		replace: "",
		tests: [`${S}/test/follow-folder.test.ts`],
		fails: "no folder offered on a machine the mover may not use there",
	},
	{
		rule: "ERNDL-1343: the folder option needs the agents' Work on the machine there",
		file: `${S}/follow-folder.ts`,
		find: " || !machine.agentsWork",
		replace: "",
		tests: [`${S}/test/follow-folder.test.ts`],
		fails: "no folder offered where the agents may not work on the machine",
	},
	{
		rule: "ERNDL-1343: the folder option looks at the main conversation's own location too",
		file: `${S}/follow-folder.ts`,
		find: "return [own, main?.location ?? own];",
		replace: "return [own, own];",
		tests: [`${S}/test/follow-folder.test.ts`],
		fails: "the folder is offered when the main conversation works elsewhere",
	},
	{
		rule: "an entry with images is sent with references, never its bytes",
		file: `${S}/image-references.ts`,
		find: "if (!images && emptied === 0 && entry.edits === undefined) return entry as unknown as JsonValue;",
		replace: "return entry as unknown as JsonValue;",
		tests: [`${S}/test/image-references.test.ts`],
	},
	{
		rule: "a queued write goes out as its id and mode",
		file: `${S}/image-references.ts`,
		find: '(item.mode === "write" ? { id: item.id, mode: item.mode } : shownQueued(item))',
		replace: "shownQueued(item)",
		tests: [`${S}/test/image-references.test.ts`],
	},
	{
		rule: "a view with the same entries reuses their mapping",
		file: `${S}/image-references.ts`,
		find: "if (view.entries !== lastEntries) {",
		replace: "if (true) {",
		tests: [`${S}/test/image-references.test.ts`],
	},
	{
		rule: "fill bytes before a JPEG marker are skipped",
		file: `${S}/image-size.ts`,
		find: "\t\twhile (bytes.at(offset + 1) === 0xff) offset++;\n",
		replace: "",
		tests: [`${S}/test/image-size.test.ts`],
	},
	{
		rule: "ERNDL-1485: a send's author is its admitted person; a request id each sender's own",
		file: `${S}/agent-conversation.ts`,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text searched for, a template literal there.
		find: "requestId: `sessions:${author.person}:${requestId}`",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the source text put in place, a template literal there.
		replace: "requestId: `sessions:${requestId}`",
		tests: [`${S}/test/agent-conversation.test.ts`],
		fails: "one input per sender",
	},
	{
		rule: "ERNDL-1485: the session's own worker and the server send nothing through the feed",
		file: `${S}/agent-conversation.ts`,
		find: 'if (principal?.kind !== "person") throw forbidden(',
		replace: "if (false) throw forbidden(",
		tests: [`${S}/test/agent-conversation.test.ts`],
		fails: "a worker refused",
	},
	{
		rule: "ERNDL-1485: a send's author is the call's own caller, not the person the shared feed was made for",
		file: `${S}/agent-conversation.ts`,
		find: "const author = authorOf(ctx.principal);",
		replace: "const author = authorOf(_principal);",
		tests: [`${S}/test/agent-conversation.test.ts`],
		fails: "the desktop sign-in's name",
	},
	{
		rule: "ERNDL-1503: Configure on the agent thing at Editor: a group's Editor row on a project reaches its sessions",
		file: `${S}/contract.ts`,
		find: 'gives: ["read", "setModel", "moveLocation", "setCompaction"],\n\t\t\tatLeast: editor,',
		replace: 'gives: ["read", "setModel", "moveLocation", "setCompaction"],\n\t\t\tatLeast: admin,',
		tests: ACCESS,
		fails: "Kim's ticks on S's agent through G's Editor row on P",
	},
	{
		rule: "ERNDL-1503: a session's own agents are its Editors from its make's commit",
		file: `${THINGS}/tree.ts`,
		find: 'if (data.agent === true) await this.#roles.systemRow(tx, { kind: "own-agents", session: workspace });',
		replace: "",
		tests: SESSION,
		fails: "its own agents in it: Configure",
	},
	{
		rule: "ERNDL-1503: a private session's maker is in it from its make's commit",
		file: `${THINGS}/tree.ts`,
		find: 'await this.#roles.systemRow(tx, { kind: "maker", at: workspace, by: made.by });',
		replace: "",
		tests: SESSION,
		fails: "present from its first value",
	},
	{
		rule: "ERNDL-1503: Hide is agents' only at Admin: a session's own agents don't hide what comes down",
		file: `${THINGS}/workspace.ts`,
		find: "hide: { people: editor, agents: admin },",
		replace: "hide: { people: editor, agents: editor },",
		tests: SESSION,
		fails: "own agents: no Hide, no Share",
	},
	{
		rule: "ERNDL-1503: Defaults are made (Override here) by agents only at Admin",
		file: `${S}/contract.ts`,
		find: "make: { atLeast: { people: editor, agents: admin } },\n\toverride: true,",
		replace: "make: { atLeast: { people: editor, agents: editor } },\n\toverride: true,",
		tests: SESSION,
		fails: "own agents: no Override here of Defaults",
	},
	{
		rule: "ERNDL-1503: a machine's Use at Participant: a project's Editor uses This device in Pi",
		file: "plugins/environments/contract.ts",
		find: 'gives: ["read"], atLeast: participant },',
		replace: 'gives: ["read"], atLeast: "editor" },',
		tests: SESSION,
		fails: "Kim uses This device through P",
	},
	{
		rule: "the first-login ask shows only while no model reaches a new session",
		file: `${S}/first-login.tsx`,
		find: "rows.length > 0",
		replace: "rows.length >= 0",
		tests: ["plugins/coding/test/coding-app.test.ts"],
	},
	{
		rule: "the first-login ask's sheet is outside the session's form: its submit makes no session",
		file: `${S}/session-make.tsx`,
		// The ask moved inside the form: its sign-in's submit reaches the session's form.
		find: '\t\t\t<FirstLogin workspace={workspace} />\n\t\t\t<form\n\t\t\t\tonSubmit={(event) => {\n\t\t\t\t\tevent.preventDefault();\n\t\t\t\t\tif (blocked) return;\n\t\t\t\t\tonReady({\n\t\t\t\t\t\t...(model === undefined ? {} : { model }),\n\t\t\t\t\t\t...(priv === undefined ? {} : { shared: !priv }),\n\t\t\t\t\t});\n\t\t\t\t}}\n\t\t\t>\n\t\t\t\t<Stack gap="small">\n',
		replace:
			'\t\t\t<form\n\t\t\t\tonSubmit={(event) => {\n\t\t\t\t\tevent.preventDefault();\n\t\t\t\t\tif (blocked) return;\n\t\t\t\t\tonReady({\n\t\t\t\t\t\t...(model === undefined ? {} : { model }),\n\t\t\t\t\t\t...(priv === undefined ? {} : { shared: !priv }),\n\t\t\t\t\t});\n\t\t\t\t}}\n\t\t\t>\n\t\t\t\t<Stack gap="small">\n\t\t\t\t\t<FirstLogin workspace={workspace} />\n',
		tests: MAKE_FORMS,
	},
];

await mutate(MUTATIONS);
