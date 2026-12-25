// The things plugin's extension for the agents (`agent-tools.ts`). The override marks from a things list's order (the
// nearest not hidden in effect over the one before it, a hidden row never in effect, none in a place with none shown);
// each row's `toolsIn`, the kind's namespace, else its interface's, else none (absent from the row); the namespaces a
// conversation's scripts can call (a namespace whose tools none may call is none); the make tools the model may use in
// the session (offered directly, or script-callable while code mode is offered; sorted; none without objects or until
// live); the inert ancestors of the agents' places (once each, no siblings or children, from `under`, never a place
// with a role; one step read per row of a subtree); `workspaces`' order by path; the `where` line (a parent by its
// kind's word, right below Pi, then the make tools), on a cold worker the line shown last (none at first) until the
// session's path has come.
// Through a real session's worker (with the markdown documents, providers and tools plugins, as in production) on a faux model:
// `things` lists what is in the session and comes down to it with what the agents may do, where each lives, named, and
// the namespace of its kind's or interface's callable tools (a model provider's the interface's, the agent thing's its
// `move`; none for This device and AGENTS.md files), kept when a selection leaves only `make`; `kind` takes a row's kind or an
// interface's and refuses a name of none with its fix; a place without a role is refused alike whether it exists or
// not, and so is one whose path denies after the list; a move between the list and the path fails the call with "try
// again"; each call takes each list once and follows nothing after it. Every field of both answers and parameters
// carries a description in its schema, and the descriptions hold for another place than the session (an inert team
// above a role place, a Private child below it, a document whose ticks differ by the place it is seen from). `workspaces`
// lists the session and Pi above it, inert, filters by a workspace kind (then no inert row) and refuses another kind
// with its fix, and without a `kind` reads only the places; every kind the agents read is in agent form and every
// namespace and make tool named is one `api()` shows; the `where` section tells a model offered no tools of no make,
// follows a move of the session and a rename of its parent, and follows what may be made (a document made changes
// nothing; Admin adds coding tools, never session defaults, which shape only sessions made below; the one coding tools
// made there takes it out); on a cold worker it keeps the line the
// model read last until the session's path has come.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	type Context,
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	type KindName,
	kindOfAgent,
	Locate,
	type PathRow,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Presence,
	type RolePlaceRow,
	RolePlaces,
	type Schema,
	sessionOf,
	type ThingId,
	type ThingListRow,
	ThingsList,
	toolOfAgent,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type Agent,
	CODEMODE_TOOL_NAME,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { workerBase } from "../../../test/things/worker-base.ts";
import {
	byPath,
	makeableHere,
	marked,
	PlaceRow,
	type RowFacts,
	serveAgentTools,
	ThingRow,
	toolNamespaces,
	toolsIn,
	whereText,
	withInert,
} from "../agent-tools.ts";
import { thingsExtension } from "./world.ts";

/** The markdown documents plugin: an acting kind with tools, its make offered in the session. */
const DOCUMENTS = fileURLToPath(new URL("../../markdown-documents/", import.meta.url));

/** The providers plugin: the model providers' tools, in their interface's namespace, as in production. */
const PROVIDERS = fileURLToPath(new URL("../../providers/", import.meta.url));

/** The tools plugin: the coding tools' own tools, as in production. */
const TOOLS = fileURLToPath(new URL("../../tools/", import.meta.url));

const id = (text: string) => text as WorkspaceId;
const thing = (text: string) => text as ThingId;

/** A things list's row of kind `kind` at `from` (`null`: here), hidden or not. */
const row = (name: string, kind: string, from: string | null, hidden = false): ThingListRow => ({
	thing: thing(name),
	kind: kind as KindName,
	implements: "" as KindName,
	name,
	view: null,
	from: from === null ? null : id(from),
	level: 0,
	hidden,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: ["read"],
	places: true,
});

/** What `marked` reads besides the rows: the defaults kind overriding, each home named by its id, no tools. */
const facts: RowFacts = {
	overrides: (r) => r.kind === "pi.sessions.defaults",
	home: (workspace) => ({ workspace, name: workspace }),
	toolsIn: () => undefined,
};

/** The override marks `marked` gives `rows`, as `thing:inEffect>overrides`. */
const marks = (rows: readonly ThingListRow[]) =>
	marked(rows, id("s1"), facts).map(
		(r) => `${r.thing}:${r.inEffect ?? "-"}>${r.overrides ?? ""}${r.hidden ? " hidden" : ""}`,
	);

describe("things' rows", () => {
	it("mark the nearest shown override thing in effect over the one before it; others not, hidden never", () => {
		const D = "pi.sessions.defaults";
		assert.deepEqual(
			marks([
				row("pi", D, "pi"),
				row("doc", "pi.markdown-documents.document", "w1"),
				row("ws", D, "w1"),
				row("s1", D, null),
			]),
			["pi:false>", "doc:->", "ws:false>", "s1:true>ws"],
		);
		// A quiet place with Pi's shown again, the webshop's hidden: Pi's applies.
		assert.deepEqual(marks([row("pi", D, "pi"), row("ws", D, "w1", true)]), ["pi:true>", "ws:false> hidden"]);
		// None shown: none in effect.
		assert.deepEqual(marks([row("ws", D, "w1", true)]), ["ws:false> hidden"]);
	});

	it("carry the kind's agent form, where they come from, their home and the agents' ticks", () => {
		const [here] = marked([row("n", "pi.markdown-documents.document", null)], id("s1"), {
			...facts,
			overrides: () => false,
			home: (workspace) => ({ workspace, name: "Fix deploy" }),
		});
		assert.deepEqual(here, {
			thing: "n",
			name: "n",
			kind: "pi__markdown_documents__document",
			from: "here",
			home: { workspace: "s1", name: "Fix deploy" },
			may: ["read"],
		});
	});

	it("name the namespace of the tools callable for each: the thing's own, else the kind's, else its interface's, else none", () => {
		const namespaces = {
			kinds: new Map([
				["pi__markdown_documents__document", "pi__markdown_documents__document"],
				["pi__markdown_documents__tools", "pi__markdown_documents__document"],
				["pi__providers__model_provider", "pi__providers__model_provider"],
				["pi__things__workspace", "pi__things__workspace"],
				["mcp__github", "mcp__github"],
			]),
			things: new Map([[thing("github"), "mcp__github"]]),
		};
		const implementing = (name: string, kind: string, implemented: string) => ({
			...row(name, kind, "pi"),
			implements: implemented as KindName,
		});
		const rows = [
			row("document", "pi.markdown-documents.document", null),
			// Its tools are named under it and listed in the namespace of the tools it switches.
			implementing("document tools", "pi.markdown-documents.tools", "pi.harness.agent-tools"),
			implementing("anthropic", "pi.providers.anthropic", "pi.providers.model-provider"),
			implementing("device", "pi.environments.this-device", "pi.environments.machine"),
			row("agent", "pi.sessions.agent", null),
			row("github", "pi.mcp.server", null),
		];
		assert.deepEqual(
			marked(rows, id("s1"), { ...facts, toolsIn: (r) => toolsIn(r, namespaces) }).map((r) => [r.thing, r.toolsIn]),
			[
				["document", "pi__markdown_documents__document"],
				["document tools", "pi__markdown_documents__document"],
				["anthropic", "pi__providers__model_provider"],
				["device", undefined],
				["agent", undefined],
				["github", "mcp__github"],
			],
		);
		// No `toolsIn` field at all on a row without tools (absent, never `undefined` in the JSON).
		assert.equal("toolsIn" in marked([rows[3]!], id("s1"), facts)[0]!, false);
	});
});

describe("what the agents' conversation can call", () => {
	/** A tool named `name` as an agent resolves it (only its name is read). */
	const tool = (name: string) => ({ name }) as never;
	/** An MCP server's tool, in its own namespace, naming its thing. */
	const github = {
		name: "mcp__github__list",
		namespace: { name: "mcp__github", description: "" },
		thing: "t-github",
	} as never;
	/** A tool switches kind's own tool, listed in the namespace of the tools it switches. */
	const switching = {
		name: "pi__markdown_documents__tools__switch",
		namespace: { name: "pi__markdown_documents__document", description: "" },
	} as never;
	it("is each namespace with a callable tool, by the kind its tools are named under, a thing's own by thing; a namespace whose tools nobody may call is none", () => {
		const agent = {
			extensions: [
				{
					name: "documents",
					namespace: { name: "pi__markdown_documents__document", description: "" },
					tools: [tool("pi__markdown_documents__document__write")],
				},
				{
					name: "machines",
					namespace: { name: "pi__environments__machine", description: "" },
					tools: [tool("hidden")],
				},
				{ name: "document tools", tools: [switching] },
				{ name: "plain", tools: [tool("bash")] },
				{ name: "mcp", tools: [github] },
			],
			callable: [tool("pi__markdown_documents__document__write"), switching, tool("bash"), github],
		} as unknown as Agent;
		const { kinds, things } = toolNamespaces(agent);
		assert.deepEqual(
			[...kinds],
			[
				["pi__markdown_documents__document", "pi__markdown_documents__document"],
				["pi__markdown_documents__tools", "pi__markdown_documents__document"],
				["mcp__github", "mcp__github"],
			],
		);
		assert.deepEqual([...things], [["t-github", "mcp__github"]]);
	});

	it("names the make tools the model may use: offered directly, or script-callable with code mode; none until live", () => {
		const scripted = [
			"pi__markdown_documents__document__make",
			"pi__tools__coding__make",
			"pi__markdown_documents__document__write",
		];
		/** An agent offered `offered` and whose scripts can call `scripted`. */
		const agent = (offered: readonly string[]) =>
			({
				tools: offered.map(tool),
				// The document tools' own make is listed beside the documents': `api()` shows it there, the section doesn't.
				callable: [
					...scripted.map(tool),
					{
						name: "pi__markdown_documents__tools__make",
						namespace: { name: "pi__markdown_documents__document" },
					},
				],
			}) as unknown as Agent;
		const here = (kind: string, makes: readonly string[] | undefined) =>
			({ state: { value: { kind } }, makes: makes === undefined ? undefined : { value: makes } }) as never;
		const makes = [
			"pi.tools.coding",
			"pi.markdown-documents.document",
			"pi.markdown-documents.tools",
			"pi.prompt.agents-files",
		];
		assert.deepEqual(
			[
				makeableHere(here("live", makes), agent([CODEMODE_TOOL_NAME])),
				// No code mode: only a make tool offered to the model directly counts.
				makeableHere(here("live", makes), agent(["pi__tools__coding__make"])),
				makeableHere(here("live", makes), agent([])),
				makeableHere(here("live", undefined), agent([CODEMODE_TOOL_NAME])),
				makeableHere(here("loading", makes), agent([CODEMODE_TOOL_NAME])),
				makeableHere(undefined, agent([CODEMODE_TOOL_NAME])),
			],
			[
				["pi__markdown_documents__document__make", "pi__tools__coding__make"],
				["pi__tools__coding__make"],
				[],
				[],
				[],
				[],
			],
		);
	});
});

describe("the inert places on the agents' paths", () => {
	/** Every place's activity here: made, last touched and attention, as `RolePlaces` gives it with `activity`. */
	const ACTIVITY = { madeAt: ids.epochMs(0), touchedAt: ids.epochMs(0), attention: "none" } as const;
	const place = (ids: string[], role: RolePlaceRow["role"] = "editor"): RolePlaceRow => ({
		workspace: id(ids.at(-1)!),
		kind: "acme.team.team" as KindName,
		name: ids.at(-1)!,
		role,
		path: ids.map((workspace) => ({ workspace: id(workspace), name: workspace })),
		activity: ACTIVITY,
	});
	/** The step of `ids`' path down to `last`. */
	const pathTo = (ids: string[], last: string) =>
		ids.slice(0, ids.indexOf(last) + 1).map((workspace) => ({ workspace: id(workspace), name: workspace }));
	/** The inert row of `last` on the path `ids`. */
	const inert = (ids: string[], last: string): PlaceRow => ({
		workspace: id(last),
		name: last,
		inert: true,
		path: pathTo(ids, last),
	});
	/** A place row as `workspaces` answers it. */
	const placed = (ids: string[], role: RolePlaceRow["role"] = "editor"): PlaceRow => ({
		workspace: id(ids.at(-1)!),
		name: ids.at(-1)!,
		kind: "acme__team__team",
		role,
		path: pathTo(ids, ids.at(-1)!),
		...ACTIVITY,
	});

	it("names each ancestor of the agents' places where they have none, once, on its path: no siblings, no children", () => {
		// The session right below Pi; a project W2 in Team, where the agents have no role.
		const session = ["pi", "s1"];
		const w2 = ["pi", "team", "w2"];
		assert.deepEqual(byPath(withInert([place(session), place(w2, "admin")], PI_WORKSPACE)), [
			inert(session, "pi"),
			placed(session),
			inert(w2, "team"),
			placed(w2, "admin"),
		]);
	});

	it("reads one step per row of a subtree of rows: walked up from each parent to the first step listed", () => {
		let reads = 0;
		/** Path steps whose ids count their reads. */
		const counted = (ids: string[]) =>
			ids.map((name) => ({
				name,
				get workspace() {
					reads++;
					return id(name);
				},
			}));
		// The agents Admin of a chain of 64 nested places: every parent is a row, nothing is inert.
		const rows = Array.from({ length: 64 }, (_, i) => ({
			workspace: id(`w${i}`),
			name: `w${i}`,
			kind: "acme.team.team" as KindName,
			role: "admin" as const,
			path: counted(Array.from({ length: i + 1 }, (_, j) => `w${j}`)),
		}));
		assert.equal(withInert(rows, PI_WORKSPACE).length, 64);
		assert.ok(reads <= rows.length, `${reads} step reads for ${rows.length} rows`);
	});

	it("starts at `under`, inert itself when the agents have no role there; a place with a role is never inert", () => {
		const s2 = ["pi", "team", "w2", "s2"];
		const w2 = ["pi", "team", "w2"];
		assert.deepEqual(byPath(withInert([place(s2), place(w2, "viewer")], id("team"))), [
			inert(s2, "team"),
			placed(w2, "viewer"),
			placed(s2),
		]);
		// A role at `under` itself: nothing above it is listed.
		const team = ["pi", "team"];
		assert.deepEqual(byPath(withInert([place(team), place(w2)], id("team"))), [placed(team), placed(w2)]);
	});
});

describe("the rows' descriptions", () => {
	it("name no plugin's kinds, interfaces or tools: the model reads them whatever is installed", () => {
		const described = JSON.stringify([PlaceRow, ThingRow]);
		assert.deepEqual(described.match(/pi__[a-z_]+/g) ?? [], []);
	});
});

describe("workspaces' order", () => {
	it("is by path: a parent before its children though their ids sort otherwise", () => {
		const place = (ids: string[]): RolePlaceRow => ({
			workspace: id(ids.at(-1)!),
			kind: "acme.team.team" as KindName,
			name: ids.at(-1)!,
			role: "editor",
			path: ids.map((workspace) => ({ workspace: id(workspace), name: workspace })),
		});
		// By key: "a" (below "z") before "z"; by path: "z" first, then its child "a", then "y".
		const rows = [place(["pi", "z", "a"]), place(["pi", "z"]), place(["pi", "y"])];
		assert.deepEqual(
			byPath(rows).map(({ workspace }) => workspace),
			["y", "z", "a"],
		);
	});
});

describe("the where line", () => {
	const step = (workspace: string, kind: string, name: string): PathRow => ({
		workspace: id(workspace),
		kind: kind as KindName,
		name,
		present: true,
		opensWith: null,
	});
	const session = step("s1", "pi.sessions.session", "Fix deploy");
	const pi = step("pi", "pi.things.pi", "Pi");
	it("names the session and its parent by their kinds' words and ids, never their names, or in no workspace; then what may be made", () => {
		const where = (path: PathRow[], makeable: readonly string[] = []) =>
			whereText({ kind: "ready", placement: "workspace", path, row: path.at(-1)! }, makeable);
		assert.deepEqual(
			[
				where([pi, step("w1", "pi.coding.project", "webshop"), session]),
				where([pi, step("f1", "acme.team.team", "Family"), session]),
				where([pi, session]),
				where([pi, session], ["pi__markdown_documents__document__make", "pi__tools__coding__make"]),
				whereText({ kind: "denied" }, ["pi__markdown_documents__document__make"]),
			],
			[
				"You are in session s1, in project w1.",
				"You are in session s1, in team f1.",
				"You are in session s1, in no workspace: right below the root, which people see as Global.",
				"You are in session s1, in no workspace: right below the root, which people see as Global. You may make things here with " +
					"pi__markdown_documents__document__make, pi__tools__coding__make.",
				undefined,
			],
		);
	});
});

describe("the where section on a cold worker", () => {
	let host: Host<PiRoamPrincipal> | undefined;

	after(async () => {
		await host?.close(context);
	});

	it("keeps the line shown last until the session's path has come (a cold worker's first request): no null patch", async () => {
		// No server: the session's `Locate` never comes.
		const errors: unknown[] = [];
		host = createHost<PiRoamPrincipal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
		const loaded = await host.load(
			[...workerBase(() => host!), { name: "pi.agent-tools", facet: defineFacet((h) => serveAgentTools(h)) }],
			context,
		);
		assert.deepEqual(loaded.failed, []);
		const extension = await thingsExtension(host, context);
		const where = extension.sections!.find(({ key }) => key === "where")!;
		const line = "You are in session s1, in no workspace: right below the root, which people see as Global.";
		// Only the shown sections of Durable's prompt input are read while the path hasn't come.
		const render = (shown: Record<string, string>) => where.render({ shown } as never, context);
		assert.deepEqual(
			[await render({ where: `<where>\n${line}\n</where>` }), await render({}), errors],
			[line, undefined, []],
		);
	});
});

describe("the extension in a session", () => {
	let t: TestServer;
	let h: TestHarness;
	let store: TestThings;
	let pi: WorkspaceId;
	let owner: Awaited<ReturnType<typeof machineOwner>>;

	before(async () => {
		t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		h = await testHarness(t, { plugins: [DOCUMENTS, PROVIDERS, TOOLS] }, context);
		store = await thingsStore(t.host, context);
		pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	});

	after(async () => {
		try {
			await h?.close(context);
		} finally {
			await t?.close(context);
		}
	});

	const by = () => ({ kind: "person", person: owner.person }) as const;

	/** The session's agents as a party. */
	const agents = () => ({ kind: "agent", session: sessionOf(h.workspace) }) as const;

	/** Runs `code` as a script of the agents' next turn; answers its result's text and whether it is an error. */
	async function script(code: string): Promise<{ readonly isError: boolean; readonly text: string }> {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await h.ask("go", context)).status, "done");
		return h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!;
	}

	/** A script's value (its result's JSON), failing on an error. */
	function parsed({ isError, text }: { readonly isError: boolean; readonly text: string }): unknown {
		assert.equal(isError, false, text);
		return JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
	}

	/** A place right below `parent`, made by the machine's owner. */
	const placeBelow = (parent: WorkspaceId, name: string) =>
		t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: parent, name, input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);

	/** The extension's tool `verb` as the session's worker has it. */
	async function extensionTool(verb: string) {
		const extension = await thingsExtension(h.host, context);
		return extension.tools!.find(({ name }) => name === agentTool(Workspace.name, verb))!;
	}

	/**
	 * The extension's tool `verb` run on the session's worker as a call of the agents', each `get` of its call scope
	 * seen by `seen` first: what it answers (not `undefined`) stands in for the get's answer; else the reference got,
	 * passed through `got` (a counting stand-in, say).
	 */
	async function runTool(
		verb: string,
		args: object,
		seen: (Type: Contract) => unknown | Promise<unknown>,
		got: (Type: Contract, ref: object) => object = (_Type, ref) => ref,
	): Promise<unknown> {
		const tool = await extensionTool(verb);
		const host = {
			root: <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, scope: Context) =>
				h.host.root((ctx) => {
					const get = async (Type: Contract, params: object) =>
						(await seen(Type)) ?? got(Type, await ctx.get(Type as never, params as never));
					// Other methods (including `value` when a watch opens) read the scope's private fields, not the proxy's.
					return fn(
						new Proxy(ctx, {
							get(target, key) {
								if (key === "get") return get;
								const value: unknown = Reflect.get(target, key);
								return typeof value === "function" ? value.bind(target) : value;
							},
						}),
					);
				}, scope),
		};
		// The stand-in host answers only `root`, all `chord` reads of it; the call's agent, only what `things` reads.
		const api = { agent: async () => ({ extensions: [], callable: [] }) };
		return tool.execute(
			args as never,
			api as never,
			withChordHost(host as unknown as Host<PiRoamPrincipal>, context),
		);
	}

	it("lists what is in the session with what the agents may do, and where it lives, named", async () => {
		const plan = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						DocumentKind,
						{ workspace: h.workspace, name: "Plan", input: {}, by: by() },
						ctx,
					)
				).thing,
			context,
		);
		const { isError, text } = await script(
			'return await tools.pi__things__workspace__things({ kind: "pi__markdown_documents__document" });',
		);
		assert.equal(isError, false, text);
		const rows = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
		assert.deepEqual(rows, [
			{
				thing: plan,
				name: "Plan",
				kind: "pi__markdown_documents__document",
				toolsIn: "pi__markdown_documents__document",
				from: "here",
				home: { workspace: h.workspace, name: "Agent" },
				may: rows[0].may,
			},
		]);
		assert.ok(rows[0].may.includes("read") && rows[0].may.includes("write"), JSON.stringify(rows[0].may));
	});

	it("refuses a kind naming none with its fix, and a place without a role alike, existing or not", async () => {
		const other = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Place,
						{ workspace: pi, name: "Other", input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		const kind = await script('return await tools.pi__things__workspace__things({ kind: "pi__nothing__here" });');
		assert.match(kind.text, /pi__nothing__here is no kind here: use a row's `kind`, or leave `kind` out/);
		const unseen = await script(`return await tools.pi__things__workspace__things({ workspace: "${other}" });`);
		const none = await script('return await tools.pi__things__workspace__things({ workspace: "nowhere" });');
		assert.match(
			unseen.text,
			/is no place you have a role in \(pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it\)/,
		);
		// The scripts' errors, without their wall times.
		const refusal = (text: string) => text.slice(text.indexOf("Error:"));
		assert.equal(refusal(unseen.text).replace(other, "<w>"), refusal(none.text).replace("nowhere", "<w>"));
	});

	it("reads each list once on a cold worker and follows nothing after the call", async () => {
		const holds = await Promise.all(
			[ThingsList, Locate, RolePlaces].map(async (Type) => {
				const refs = t.host.references(Type);
				const mine = (entries: readonly Presence[]) =>
					entries.filter(({ principal }) => (principal as PiRoamPrincipal | undefined)?.kind === "worker").length;
				const watch = await refs.watch(context);
				// Each rise of the worker's holds is a hold made.
				const seen = { before: mine(watch.value), last: mine(watch.value), made: 0 };
				watch.start(async (call) => {
					if (call.kind !== "value") return;
					const now = mine(call.value);
					if (now > seen.last) seen.made += now - seen.last;
					seen.last = now;
				});
				return { seen, watch, now: () => mine(refs.value) };
			}),
		);
		await script(
			"await tools.pi__things__workspace__things({}); return await tools.pi__things__workspace__workspaces({});",
		);
		for (const { watch } of holds) await watch.stop();
		// The list and the places: one hold made each, none before or after the call. The session's path: the `where`
		// section's one hold for the worker's life, shared by the call (none made).
		assert.deepEqual(
			holds.map(({ seen, now }) => [seen.before, seen.made, now()]),
			[
				[0, 1, 0],
				[1, 0, 1],
				[0, 1, 0],
			],
		);
	});

	it("describes every field of its answers' rows and its parameters in their schemas: what the model reads", async () => {
		/** The fields of `schema` (at `at`: an object's, each union member's, an array's items', nested) without a description. */
		const undescribed = (schema: Schema, at = ""): string[] => {
			const { anyOf, items, properties } = schema as {
				anyOf?: Schema[];
				items?: Schema;
				properties?: Record<string, Schema & { description?: string }>;
			};
			if (anyOf !== undefined) return anyOf.flatMap((member) => undescribed(member, at));
			if (items !== undefined) return undescribed(items, at);
			return Object.entries(properties ?? {}).flatMap(([name, field]) => [
				...(field.description === undefined || field.description === "" ? [`${at}${name}`] : []),
				...undescribed(field, `${at}${name}.`),
			]);
		};
		const tools = [await extensionTool("things"), await extensionTool("workspaces")];
		assert.deepEqual(
			tools.flatMap(({ parameters, structuredOutputSchema }) => [
				...undescribed(parameters as Schema),
				...undescribed(structuredOutputSchema as Schema),
			]),
			[],
		);
	});

	it("show a setup agent, Admin of a place, it and every place below, and its things with Admin's ticks", async () => {
		// P › Q, the agents Admin of P; P has session defaults of its own over Pi's.
		const p = await placeBelow(pi, "Setup's place");
		const q = await placeBelow(p, "Below it");
		await store.setRole({ workspace: p, party: agents(), role: "admin", source: by(), by: by() }, context);
		const own = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						SessionDefaultsKind,
						{ workspace: p, name: "P's", input: { defaults: FIRST_DEFAULTS }, by: by() },
						ctx,
					)
				).thing,
			context,
		);
		try {
			const places = parsed(await script("return await tools.pi__things__workspace__workspaces({});")) as {
				workspace: string;
				role: string;
			}[];
			// P before Q (a parent before its children), both Admin; the session too.
			assert.deepEqual(
				places
					.filter(({ workspace }) => workspace === p || workspace === q)
					.map((row) => [row.workspace, row.role]),
				[
					[p, "admin"],
					[q, "admin"],
				],
			);
			assert.ok(places.some(({ workspace }) => workspace === h.workspace));
			const rows = parsed(
				await script(
					`return await tools.pi__things__workspace__things({
						workspace: "${p}",
						kind: "pi__sessions__defaults",
					});`,
				),
			) as { thing: string; from: string; may: string[]; inEffect?: boolean; overrides?: string }[];
			const [pis, mine] = rows;
			assert.deepEqual(
				[rows.length, pis!.from, pis!.inEffect, mine!.thing, mine!.from, mine!.inEffect, mine!.overrides],
				[2, "above", false, own, "here", true, pis!.thing],
			);
			// Admin at P edits P's own; Pi's comes down to P at Participant at most (rule (c)): read only.
			assert.deepEqual(
				[mine!.may.includes("edit"), pis!.may.includes("edit"), pis!.may.includes("read")],
				[true, false, true],
			);
		} finally {
			await store.unsetRole({ workspace: p, party: agents() }, context);
		}
	});

	it("takes each list's snapshot once per call: one watch, one look at its rows, one stop", async () => {
		const reads: string[] = [];
		/** `ref` with its `list` watched through a recorder of each watch, look at its value and stop. */
		const counted = (Type: Contract, ref: object) => {
			if (Type.name !== ThingsList.name && Type.name !== RolePlaces.name) return ref;
			const list = (ref as { readonly list: Watchable<unknown> }).list;
			const watching = {
				watch: async (scope: Context) => {
					reads.push(`${Type.name}: watch`);
					const listed = await list.watch(scope);
					return {
						get value() {
							reads.push(`${Type.name}: look`);
							return listed.value;
						},
						stop: () => {
							reads.push(`${Type.name}: stop`);
							return listed.stop();
						},
					};
				},
			};
			return new Proxy(ref, { get: (target, key) => (key === "list" ? watching : Reflect.get(target, key)) });
		};
		const none = () => undefined;
		await runTool("things", {}, none, counted);
		await runTool("workspaces", {}, none, counted);
		const once = (Type: Contract) => ["watch", "look", "stop"].map((step) => `${Type.name}: ${step}`);
		assert.deepEqual(reads, [...once(ThingsList), ...once(RolePlaces)]);
	});

	it("takes an interface's agent form for `kind`: every machine, This device among them", async () => {
		const rows = parsed(
			await script('return await tools.pi__things__workspace__things({ kind: "pi__environments__machine" });'),
		) as { name: string; kind: string }[];
		assert.ok(rows.length > 0);
		assert.deepEqual(
			rows.map(({ name, kind }) => [name, kind]),
			rows.map(() => ["This device", "pi__environments__this_device"]),
		);
	});

	it("filters the workspaces by a workspace kind, and refuses a kind of things with its fix", async () => {
		const sessions = parsed(
			await script('return await tools.pi__things__workspace__workspaces({ kind: "pi__sessions__session" });'),
		) as { workspace: string; kind: string }[];
		assert.ok(sessions.some(({ workspace }) => workspace === h.workspace));
		assert.deepEqual(new Set(sessions.map(({ kind }) => kind)), new Set(["pi__sessions__session"]));
		const refused = await script(
			'return await tools.pi__things__workspace__workspaces({ kind: "pi__markdown_documents__document" });',
		);
		assert.match(
			refused.text,
			/pi__markdown_documents__document is no workspace kind here: use a row's `kind`, or leave `kind` out/,
		);
	});

	it("reads only the places for the workspaces without a `kind`", async () => {
		const got: string[] = [];
		await runTool("workspaces", {}, (Type) => void got.push(Type.name));
		assert.deepEqual(got, [RolePlaces.name]);
	});

	it("refuses a place whose path denies after its list, as one without a role", async () => {
		await assert.rejects(
			runTool("things", {}, (Type) =>
				Type.name === Locate.name ? { located: { value: { kind: "denied" } } } : undefined,
			),
			new RegExp(
				`${h.workspace} is no place you have a role in \\(pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it\\)`,
			),
		);
	});

	it("fails with 'try again' when a place moves between the list and the path: never an unnamed home", async () => {
		// The session below Before, where document Plan lives (it comes down to the session).
		const { parent } = (await store.workspace(h.workspace, context))!;
		const before = await placeBelow(pi, "Before");
		await store.moveWorkspace({ parent, workspace: h.workspace, to: before }, context);
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ workspace: before, name: "Plan", input: {}, by: by() },
					ctx,
				),
			context,
		);
		// The session moves back between the two reads: Plan's home is no longer on its path.
		let moved = false;
		const run = runTool("things", { kind: "pi__markdown_documents__document" }, async (Type) => {
			if (Type.name !== Locate.name || moved) return undefined;
			moved = true;
			await store.moveWorkspace({ parent: before, workspace: h.workspace, to: parent }, context);
			return undefined;
		});
		await assert.rejects(run, new RegExp(`a place on ${h.workspace}'s path moved while it was read: try again`));
		assert.equal(moved, true);
	});

	it("names the namespace of each row's kind's or interface's callable tools: a model provider's is the interface's", async () => {
		const rows = parsed(await script("return await tools.pi__things__workspace__things({});")) as {
			name: string;
			kind: string;
			toolsIn?: string;
		}[];
		const of = (kind: string) => rows.filter((row) => row.kind === kind).map((row) => row.toolsIn ?? null);
		assert.deepEqual(
			[
				of("pi__sessions__defaults"),
				of("pi__tools__coding"),
				of("pi__test_model_provider__faux"),
				of("pi__environments__this_device"),
				of("pi__prompt__agents_files"),
				of("pi__sessions__agent"),
				of("pi__markdown_documents__document").every((tools) => tools === "pi__markdown_documents__document"),
			],
			[
				["pi__sessions__defaults"],
				["pi__tools__coding"],
				["pi__providers__model_provider"],
				[null],
				[null],
				// The agent thing has no tools of its own: the session's are `pi__sessions__session`'s.
				[null],
				true,
			],
		);
	});

	it("keeps a namespace whose tools are filtered down to make, and promises no tool on the row's id", async () => {
		const root = await (await h.harness(context)).durable.root(context);
		const documentTools = (await root.agent(context)).callable.filter(({ name }) =>
			name.startsWith("pi__markdown_documents__"),
		);
		await script('return await tools.pi__markdown_documents__document__make({ name: "Only make" });');
		await root.configure(
			{ tools: { remove: documentTools.filter(({ name }) => name !== "pi__markdown_documents__document__make") } },
			context,
		);
		try {
			const rows = parsed(
				await script(
					'return await tools.pi__things__workspace__things({ kind: "pi__markdown_documents__document" });',
				),
			) as { name: string; toolsIn?: string }[];
			assert.equal(rows.find(({ name }) => name === "Only make")?.toolsIn, "pi__markdown_documents__document");
			const { text } = await script('return await api("pi__markdown_documents__document");');
			assert.deepEqual(
				[...text.matchAll(/tools\.(\w+)\(/g)].map((match) => match[1]),
				["pi__markdown_documents__document__make"],
			);
			// What `toolsIn` means, as the model reads it: the namespace, which of its tools take the id is theirs to say.
			const lookup = await script('return await api("pi__things__workspace__things");');
			assert.match(lookup.text, /their parameters say which take this thing's id/);
		} finally {
			await root.configure({ tools: null }, context);
		}
	});

	it("tells a model offered no tools nothing it may make", async () => {
		const root = await (await h.harness(context)).durable.root(context);
		await root.configure({ modelTools: [] }, context);
		try {
			h.respond([fauxAssistantMessage([fauxText("ok")])]);
			assert.equal((await h.ask("hi", context)).status, "done");
			assert.deepEqual((await root.agent(context)).tools, []);
			assert.doesNotMatch(h.sections().get("where")!, /You may make things here/);
		} finally {
			await root.configure({ modelTools: null }, context);
		}
	});

	it("lists the places on the session's path where the agents have no role, inert: Pi, named, nothing else", async () => {
		const places = parsed(await script("return await tools.pi__things__workspace__workspaces({});")) as {
			workspace: string;
			inert?: true;
		}[];
		assert.deepEqual(
			places.filter((row) => row.inert === true),
			[{ workspace: pi, name: "Root", inert: true, path: [{ workspace: pi, name: "Root" }] }],
		);
		const sessions = parsed(
			await script('return await tools.pi__things__workspace__workspaces({ kind: "pi__sessions__session" });'),
		) as { inert?: true }[];
		assert.equal(
			sessions.some((row) => row.inert === true),
			false,
		);
	});

	it("names every kind the agents read in agent form: the namespace `api()` takes", async () => {
		const things = parsed(await script("return await tools.pi__things__workspace__things({});")) as {
			kind: string;
			toolsIn?: string;
		}[];
		const places = parsed(await script("return await tools.pi__things__workspace__workspaces({});")) as {
			kind?: string;
		}[];
		const where = h.sections().get("where")!;
		const sentence = "You may make things here with ";
		const makeTools = where.slice(where.indexOf(sentence) + sentence.length, where.lastIndexOf(".")).split(", ");
		const unreachable = await script(
			'return await tools.pi__markdown_documents__document__read({ document: "00000000-0000-0000-0000-000000000000" });',
		);
		const refused = /is no (\S+) you can reach/.exec(unreachable.text)?.[1];
		const names = [
			...things.flatMap(({ kind, toolsIn }) => (toolsIn === undefined ? [kind] : [kind, toolsIn])),
			...places.flatMap(({ kind }) => (kind === undefined ? [] : [kind])),
			refused,
		];
		assert.deepEqual(
			[
				...names.filter((name) => name === undefined || kindOfAgent(name) === undefined),
				...makeTools.filter((tool) => toolOfAgent(tool)?.verb !== "make"),
			],
			[],
		);
		// Each namespace named and each make tool named is one `api()` shows.
		const namespaces = [...new Set(things.flatMap(({ toolsIn }) => toolsIn ?? []))];
		const asked = [...namespaces, ...makeTools].map((name) => JSON.stringify(name)).join(", ");
		const { text } = await script(`return await api(${asked});`);
		assert.deepEqual(
			[
				...namespaces.filter((name) => !text.includes(`tools.${name}__`)),
				...makeTools.filter((tool) => !text.includes(`tools.${tool}(`)),
			],
			[],
		);
	});

	it("describes a role place's role, an inert ancestor and a home without the session's path: another place's", async () => {
		// The agents Admin of Grant in Team, where they have no role; a Private place below Grant, an unused sibling.
		const team = await placeBelow(pi, "Team");
		const grant = await placeBelow(team, "Grant");
		const below = await placeBelow(grant, "Private child");
		await placeBelow(team, "Unused sibling");
		await store.setPrivate({ workspace: below, private: true }, context);
		await store.setRole({ workspace: grant, party: agents(), role: "admin", source: by(), by: by() }, context);
		try {
			const rows = parsed(
				await script(`return await tools.pi__things__workspace__workspaces({ under: "${team}" });`),
			) as { name: string; inert?: true; role?: string }[];
			assert.deepEqual(
				rows.map(({ name, inert, role }) => [name, inert ?? false, role]),
				[
					["Team", true, undefined],
					["Grant", false, "admin"],
					["Private child", false, "admin"],
				],
			);
			// A large namespace's summary omits output field descriptions. Ask for the two tools by name.
			const { text } = await script(
				'return await api("pi__things__workspace__workspaces", "pi__things__workspace__things");',
			);
			assert.deepEqual(
				[
					/role: [^/]+\/\* Your effective role at this workspace \*\//,
					/An ancestor of a listed workspace where you have no role/,
					/on the path from the root to the place you asked about/,
				].filter((claim) => !claim.test(text)),
				[],
			);
		} finally {
			await store.unsetRole({ workspace: grant, party: agents() }, context);
		}
	});

	it("gives each place with a role when it was made, its last input or answer and its attention, live", async () => {
		const lab = await placeBelow(pi, "Lab");
		await store.setRole({ workspace: lab, party: agents(), role: "editor", source: by(), by: by() }, context);
		try {
			type Activity = { readonly madeAt: number; readonly touchedAt: number; readonly attention: string };
			const read = async () =>
				(
					parsed(
						await script(`return await tools.pi__things__workspace__workspaces({ under: "${lab}" });`),
					) as Activity[]
				)[0]!;
			const made = await read();
			// A new place is touched by its make.
			assert.ok(made.madeAt > 0 && made.touchedAt >= made.madeAt && made.attention === "none", "made, untouched");
			await store.setFacts(
				{ row: lab, kind: Place.name, touchedAt: ids.epochMs(1234), attention: "working" },
				context,
			);
			assert.deepEqual(await read(), { ...made, touchedAt: 1234, attention: "working" }, "the place's facts as set");
		} finally {
			await store.unsetRole({ workspace: lab, party: agents() }, context);
		}
	});

	it("gives a row's ticks as seen from the queried place: a tool opening the thing checks its own", async () => {
		// A document in Pi, seen from a place where the agents are Viewer and from their session (Editor).
		const at = await placeBelow(pi, "Read-only place");
		await store.setRole({ workspace: at, party: agents(), role: "viewer", source: by(), by: by() }, context);
		try {
			const shared = await t.host.root(
				async (ctx) =>
					(
						await makeThing(
							await ctx.get(Things, {}),
							DocumentKind,
							{ workspace: pi, name: "Shared document", input: {}, by: by() },
							ctx,
						)
					).thing,
				context,
			);
			const seen = async (workspace: string) =>
				(
					parsed(
						await script(
							`return await tools.pi__things__workspace__things({ workspace: "${workspace}", kind: "pi__markdown_documents__document" });`,
						),
					) as { thing: string; may: string[] }[]
				).find((row) => row.thing === shared)!;
			const [away, own] = [await seen(at), await seen(h.workspace)];
			assert.deepEqual([away.may.includes("write"), own.may.includes("write")], [false, true]);
			// The write opens the document through the session, where the agents may write it.
			const written = await script(
				`return await tools.pi__markdown_documents__document__write({ document: "${shared}", markdown: "from the session" });`,
			);
			assert.equal(written.isError, false, written.text);
			const { text } = await script('return await api("pi__things__workspace__things");');
			assert.match(text, /A tool checks your access again when it opens the thing, which can differ from this list/);
		} finally {
			await store.unsetRole({ workspace: at, party: agents() }, context);
		}
	});

	it("lists the session among the workspaces the agents have a role in", async () => {
		const { text } = await script("return await tools.pi__things__workspace__workspaces({});");
		assert.match(
			text,
			new RegExp(`"workspace":"${h.workspace}","name":"Agent","kind":"pi__sessions__session","role":"editor"`),
		);
	});

	it("says where the session is, following a move of it; a rename of it or its parent changes nothing", async () => {
		await script("return 1;");
		assert.equal(
			h.sections().get("where"),
			`<where>\nYou are in session ${h.workspace}, in no workspace: right below the root, which people see as Global. You may make things here with ` +
				"pi__markdown_documents__document__make.\n</where>",
		);
		const { parent } = (await store.workspace(h.workspace, context))!;
		const family = await placeBelow(pi, "Family");
		await store.moveWorkspace({ parent, workspace: h.workspace, to: family }, context);
		const moved =
			`<where>\nYou are in session ${h.workspace}, in place ${family}. You may make ` +
			"things here with pi__markdown_documents__document__make.\n</where>";
		const { name } = (await store.workspace(h.workspace, context))!;
		try {
			await script("return 2;");
			assert.equal(h.sections().get("where"), moved);
			await store.renameWorkspace({ workspace: family, name: "Home" }, context);
			await store.renameWorkspace({ workspace: h.workspace, name: "Renamed" }, context);
			await script("return 3;");
			assert.equal(h.sections().get("where"), moved);
		} finally {
			await store.renameWorkspace({ workspace: h.workspace, name }, context);
			await store.moveWorkspace({ parent: family, workspace: h.workspace, to: parent }, context);
		}
	});

	it("follows what may be made: a document made changes nothing, Admin adds coding tools, the one here takes it out", async () => {
		await script("return 0;");
		const before = h.sections().get("where");
		await script('return await tools.pi__markdown_documents__document__make({ name: "Another" });');
		assert.equal(h.sections().get("where"), before);
		await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by(), by: by() }, context);
		try {
			await script("return 1;");
			// Session defaults never: they shape only sessions made below their place, and a session holds none.
			assert.doesNotMatch(h.sections().get("where")!, /pi__sessions__defaults__make/);
			assert.match(h.sections().get("where")!, /pi__tools__coding__make/);
			const made = await script("return await tools.pi__tools__coding__make({});");
			assert.equal(made.isError, false, made.text);
			await script("return 2;");
			assert.doesNotMatch(h.sections().get("where")!, /pi__tools__coding__make/);
		} finally {
			await store.setRole(
				{ workspace: h.workspace, party: agents(), role: "editor", source: by(), by: by() },
				context,
			);
		}
	});
});
