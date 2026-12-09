// The providers plugin's tests' server: the things plugin's test host (`world`) with Providers and Secrets, the
// base runtime (the host for holds that outlive a call, and the vault's data directory), and a
// test plugin that serves `SessionAccess` from the answers a test sets (ERNDL-1250 serves it in a Pi) and adds test
// providers (`ModelProviderTypes`) with their flows; with what the cases set up there: people, workspaces with a
// session's agent put in, sign-ins run to their attempt, model providers made by a person.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	AgentKind,
	type AttemptId,
	type AuthPrompt,
	and,
	arr,
	CallerKey,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	eq,
	type FlowName,
	flowOf,
	type Host,
	json,
	type KindName,
	method,
	obj,
	opt,
	type P4Principal,
	Plain,
	type PluginFacet,
	type Provider,
	plugin,
	queries,
	query,
	type Reference,
	SessionId,
	SessionWorkspace,
	sessionOf,
	str,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { CredentialFlows, callerKey, OneThing, ServerRuntime, SessionAccess } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { type Attempt, CredentialSignIn } from "../../auth/contract.ts";
import authFacet from "../../auth/server.ts";
import { FileVaultKind } from "../../secrets/contract.ts";
import secretsFacet from "../../secrets/server.ts";
import { serveAgentThing } from "../../sessions/agent-thing.ts";
import { serveAgentThings } from "../../sessions/agent-things.ts";
import { serveDefaults } from "../../sessions/defaults.ts";
import { serveSessionWorkspace } from "../../sessions/session.ts";
import { serveStore } from "../../sessions/store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { Board } from "../../things/test/kinds.ts";
import { type World, world } from "../../things/test/world.ts";
import { ModelProviderTypes } from "../contract.server.ts";
import { ModelProviderV1, type ProviderId } from "../contract.ts";
import { modelProviderFlow, type SignInLabels } from "../model-provider-flow.ts";
import providersFacet from "../server.ts";
import { own } from "./own-ids.ts";

const providersTestPlugin = plugin("providers-test");

/**
 * The sessions plugin's parts a worker's harness needs on this server: its store, the session workspace kind with its
 * agent thing, Defaults (a session's make reads the nearest) and `AgentThings`; not its `SessionAccess` (the test
 * serves its own answers) or its start pass (this tier starts no workers).
 */
const sessionsLite = defineFacet((host) => {
	serveStore(host);
	serveAgentThing(host);
	serveSessionWorkspace(host);
	serveDefaults(host);
	serveAgentThings(host);
});

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** Who sets things up in the tests. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The test's `SessionAccess` answers: who is let in on a session's agent thing, with which ticks. */
const TestAgents = providersTestPlugin.local("agents", {
	version: 1,
	params: {},
	members: {
		answers: queries(obj({ ticks: arr(str()) }), { one: obj({ session: SessionId, callerKey: CallerKey }) }),
		letIn: method(obj({ session: SessionId, callerKey: CallerKey, ticks: opt(arr(str())) })),
		shut: method(obj({ session: SessionId, callerKey: CallerKey })),
	},
});

/** A test provider and the flow name it signs in as (a test kind's, or a flow of no model provider). */
export type TestProvider = { readonly flow: FlowName; readonly provider: Provider };

/** The providers plugin and the things plugin on a test host, with what the cases set up there. */
export type ProvidersServer = {
	readonly w: World;
	readonly host: Host<P4Principal>;
	readonly things: Reference<typeof ThingsStore>;
	/** Pi's workspace, the root. */
	readonly pi: WorkspaceId;
	/** Makes person `name`, put into `workspace` (Pi by default); their principal. */
	person(name: string, workspace?: WorkspaceId): Promise<Person>;
	/**
	 * A session's workspace: a plain workspace named `name` under `parent` (Pi) with the agent of the session of its id
	 * put in (a session's workspace has the session's id); its id.
	 */
	workspace(name: string, parent?: WorkspaceId): Promise<SessionId>;
	/**
	 * A real session named `name` under `parent` (Pi), made by the sessions plugin's session kind (its agent thing and
	 * its own agents' row in its make's commit): what a worker's harness needs, the session's objects; its id.
	 */
	session(name: string, parent?: WorkspaceId): Promise<SessionId>;
	/** Lets `principal` in on session `session`'s agent thing (`SessionAccess` answers it), or takes them out. */
	agent(session: SessionId, principal: P4Principal, letIn: boolean): Promise<void>;
	/** Runs `fn` as `principal` with their `CredentialSignIn`. */
	signInAs<T>(
		principal: P4Principal,
		fn: (sign: Reference<typeof CredentialSignIn>, ctx: Ctx<P4Principal>) => Promise<T>,
	): Promise<T>;
	/** `person` signs in to `flow` by `method`, answering each question with `answer`: the finished attempt's id. */
	signIn(person: Person, flow: FlowName, method: string, answer?: string): Promise<AttemptId>;
	/** `person` makes a model provider of kind `Kind` named `name` in `workspace`, signing in first (an API key). */
	make(person: Person, workspace: WorkspaceId, Kind: { readonly name: KindName }, name?: string): Promise<ProviderId>;
	/** An ordinary Thing in Pi, for store tests that don't need a sign-in or provider kind: their model provider. */
	thing(): Promise<ProviderId>;
	/** Opens the same stores and file vault on a fresh server host. */
	restart(): Promise<ProvidersServer>;
	close(): Promise<void>;
};

/**
 * Starts the providers plugin's server facet on the things plugin's test host, beside `providers` (test providers,
 * each contributed with its flow) and `more`.
 */
export async function providersServer(
	providers: readonly TestProvider[] = [],
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<ProvidersServer> {
	const root = await mkdtemp(join(tmpdir(), "p4-providers-"));
	return startProvidersServer(root, providers, more);
}

async function startProvidersServer(
	root: string,
	providers: readonly TestProvider[],
	more: readonly PluginFacet<P4Principal>[],
): Promise<ProvidersServer> {
	// The vault's make can run as the world loads, before the world has returned its host.
	const dataDir = join(root, "data");
	let w: World | undefined;
	const close = async () => {
		try {
			await w?.close(context);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	};
	const facets: PluginFacet<P4Principal>[] = [
		{
			name: "pi.server",
			facet: defineFacet((host) =>
				host.serve(ServerRuntime, {
					// Things reads the machine, Secrets the data directory, Providers the host after startup, and the
					// sessions plugin's store the work root (a session's folder).
					compose: () =>
						({
							machine: { user: "ann", hostname: "test" },
							get host() {
								return w!.host;
							},
							dataDir,
							workRoot: join(root, "work"),
						}) as unknown as ServerRuntime,
				}),
			),
		},
		{ name: "pi.sessions", facet: sessionsLite },
		{ name: "pi.auth", facet: authFacet },
		{ name: "pi.providers", facet: providersFacet },
		{ name: "pi.secrets", facet: secretsFacet },
		{ name: "providers-test", facet: testFacet(providers) },
		...more,
	];
	try {
		await mkdir(dataDir, { mode: 0o700, recursive: true });
		w = await world(context, facets, { at: join(dataDir, "store.sqlite") });
		await w.host.root(
			async (ctx) => {
				const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
				await until(vault.thing, (thing) => thing !== "", ctx);
			},
			within("the providers test's file vault", context),
		);
	} catch (error) {
		await close();
		throw error;
	}
	const { host } = w;
	const things = await host.get(ThingsStore, {}, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const agents = await host.get(TestAgents, {}, context);
	const signInAs: ProvidersServer["signInAs"] = (principal, fn) =>
		host.root(async (ctx) => fn(await ctx.get(CredentialSignIn, {}), ctx), context, { principal });
	const signIn: ProvidersServer["signIn"] = (person, flow, method, answer = "sk-test") =>
		signInAs(person, async (sign, ctx) => {
			const attempt = await sign.start({ flow, method }, ctx);
			for (;;) {
				const now = await until(sign.attempt, (value) => settled(value, attempt), ctx);
				if (now?.status === "done") return attempt;
				if (now?.status !== "working" || now.prompt === null)
					throw new Error(`sign-in ended: ${JSON.stringify(now)}`);
				await sign.answer({ prompt: now.prompt.prompt, value: answer }, ctx);
				await until(
					sign.attempt,
					(value) => value?.status !== "working" || value.prompt?.prompt !== now.prompt?.prompt,
					ctx,
				);
			}
		});
	return {
		w,
		host,
		things,
		pi,
		person: async (name, workspace = pi) => {
			const id = await things.createPerson({ name, madeBy: BY }, context);
			await things.setRole(
				{ workspace, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
				context,
			);
			return { kind: "person", person: id, name };
		},
		session: async (name, parent = pi) =>
			sessionOf(
				await things.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: parent, name, input: {}, by: BY },
					context,
				),
			),
		workspace: async (name, parent = pi) => {
			// A session's workspace has the session's id.
			const id = sessionOf(
				await things.makeWorkspace({ kind: Plain.name, workspace: parent, name, input: {}, by: BY }, context),
			);
			await things.setRole(
				{ workspace: id, party: { kind: "agent", session: id }, role: "editor", source: BY, by: BY },
				context,
			);
			return id;
		},
		agent: async (session, principal, letIn) => {
			const key = callerKey(principal);
			if (letIn) await agents.letIn({ session, callerKey: key }, context);
			else await agents.shut({ session, callerKey: key }, context);
		},
		signInAs,
		signIn,
		make: async (person, workspace, Kind, name = "Model provider") => {
			const attempt = await signIn(person, flowOf(Kind), "api_key");
			const made = await things.make(
				{ kind: Kind.name, name, workspace, input: { attempt }, by: { kind: "person", person: person.person } },
				context,
			);
			// A thing of a model provider kind: the test's model provider.
			return ids.thing(made, ModelProviderV1);
		},
		thing: async () => {
			const made = await things.make(
				{ kind: Board.name, workspace: pi, name: "Secret Thing", input: {}, by: BY },
				context,
			);
			// The store tests' model provider: the store keys its rows by any thing's id.
			return ids.thing(made, ModelProviderV1);
		},
		restart: async () => {
			await w.close(context);
			return startProvidersServer(root, providers, more);
		},
		close,
	};
}

/** Reads a provider's private persisted row without using its public projection. */
export function storedProvider(w: Pick<World, "path">, provider: ProviderId) {
	using db = new DatabaseSync(w.path, { readOnly: true });
	return db
		.prepare(`SELECT * FROM "pi.providers.model-providers:pi.providers.model-providers" WHERE provider = ?`)
		.get(provider);
}

/** Whether `value` is attempt `attempt` waiting for an answer, done, or ended. */
function settled(value: Attempt | null, attempt: AttemptId): boolean {
	if (value === null || value.attempt !== attempt) return false;
	return value.status !== "working" || value.prompt !== null;
}

/** One row per caller let in on a session's agent thing, with its ticks. */
const Answers = providersTestPlugin.table("answers", {
	version: 1,
	columns: { session: SessionId, callerKey: CallerKey, ticks: json(arr(str()), { version: 1 }) },
	key: ["session", "callerKey"],
});

/** The test plugin: `SessionAccess` from the answers a test set, and the test providers with their flows. */
function testFacet(providers: readonly TestProvider[]) {
	return defineFacet((host, self) => {
		host.serve(TestAgents, (_params, object) => {
			const answers = object.table(Answers);
			return {
				answers: object.queries(
					answers,
					{ map: ({ ticks }) => ({ ticks }), reads: ["ticks"] },
					{
						// The key.
						one: ({ session, callerKey }: { session: SessionId; callerKey: CallerKey }) =>
							query(Answers).where((a) => and(eq(a.session, session), eq(a.callerKey, callerKey))),
					},
				),
				letIn: ({ session, callerKey, ticks }, ctx) =>
					object.tx(async (tx) => {
						tx.put(answers, { session, callerKey, ticks: ticks ?? ["read"] });
						return null;
					}, ctx),
				shut: ({ session, callerKey }, ctx) =>
					object.tx(async (tx) => {
						tx.delete(answers, { session, callerKey });
						return null;
					}, ctx),
			};
		});
		host.serve(SessionAccess, ({ session, callerKey }, _principal, object) => {
			const rows = object.liveQuery(object.get(TestAgents, {}).answers.one, { session, callerKey }, { first: 1 });
			return {
				answer: object.derive([rows], ([{ rows: found }]) =>
					found[0] === undefined
						? null
						: { agentThing: ids.thing(`agent-of-${session}`, AgentKind), ticks: found[0].ticks },
				),
			};
		});
		self.contribute(
			ModelProviderTypes,
			providers.map(({ provider }) => ({
				providerType: own.providerType(provider.id),
				name: provider.name,
				load: async () => provider,
			})),
		);
		self.contribute(
			CredentialFlows,
			providers.map(({ flow, provider }) => modelProviderFlow(flow, signInLabels(provider), async () => provider)),
		);
	});
}

/**
 * The labels of pi-ai provider `provider`'s sign-in methods, as the built-in list (`kinds.ts`) states them: OAuth's
 * login label (else its name), the API key's name when the key has a login.
 */
export function signInLabels(provider: Provider): SignInLabels {
	const { oauth, apiKey } = provider.auth;
	return {
		...(oauth === undefined ? {} : { oauth: oauth.loginLabel ?? oauth.name }),
		...(apiKey?.login === undefined ? {} : { apiKey: apiKey.name }),
	};
}

/** Answers every prompt of a pi-ai login with `answer` (for flows run outside an attempt). */
export function answering(answer: string) {
	return async (_prompt: AuthPrompt) => answer;
}
