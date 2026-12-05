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
	type AuthPrompt,
	and,
	arr,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	defineTable,
	eq,
	type Host,
	json,
	local,
	method,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	type Provider,
	queries,
	query,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { OneThing, ServerRuntime, SessionAccess } from "@earendil-works/p4/v1/server";
import { within } from "../../../test/until.ts";
import { FileVaultKind } from "../../secrets/contract.ts";
import secretsFacet from "../../secrets/server.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { Board } from "../../things/test/kinds.ts";
import { type World, world } from "../../things/test/world.ts";
import { CredentialFlows, ModelProviderTypes } from "../contract.server.ts";
import { type Attempt, CredentialSignIn } from "../contract.ts";
import { modelProviderFlow, type SignInLabels } from "../credential-flows.ts";
import providersFacet from "../server.ts";

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** Who sets things up in the tests. */
const BY = { kind: "plugin", plugin: "test" } as const;

/** The test's `SessionAccess` answers: who is let in on a session's agent thing, with which ticks. */
const TestAgents = local("providers-test.agents", {
	version: 1,
	params: {},
	members: {
		answers: queries(obj({ ticks: arr(str()) }), { one: obj({ session: str(), caller: str() }) }),
		letIn: method(obj({ session: str(), caller: str(), ticks: opt(arr(str())) })),
		shut: method(obj({ session: str(), caller: str() })),
	},
});

/** A test provider and the flow name it signs in as (a test kind's, or a flow of no model provider). */
export type TestProvider = { readonly flow: string; readonly provider: Provider };

/** The providers plugin and the things plugin on a test host, with what the cases set up there. */
export type ProvidersServer = {
	readonly w: World;
	readonly host: Host<P4Principal>;
	readonly things: Reference<typeof ThingsStore>;
	/** Pi's workspace, the root. */
	readonly pi: string;
	/** Makes person `name`, put into `workspace` (Pi by default); their principal. */
	person(name: string, workspace?: string): Promise<Person>;
	/**
	 * A session's workspace: a plain workspace named `name` under `parent` (Pi) with the agent of the session of its id
	 * put in (a session's workspace has the session's id); its id.
	 */
	workspace(name: string, parent?: string): Promise<string>;
	/** Lets `principal` in on session `session`'s agent thing (`SessionAccess` answers it), or takes them out. */
	agent(session: string, principal: P4Principal, letIn: boolean): Promise<void>;
	/** Runs `fn` as `principal` with their `CredentialSignIn`. */
	signInAs<T>(
		principal: P4Principal,
		fn: (sign: Reference<typeof CredentialSignIn>, ctx: Ctx<P4Principal>) => Promise<T>,
	): Promise<T>;
	/** `person` signs in to `flow` by `method`, answering each question with `answer`: the finished attempt's id. */
	signIn(person: Person, flow: string, method: string, answer?: string): Promise<string>;
	/** `person` makes a model provider of kind `kind` named `name` in `workspace`, signing in first (an API key). */
	make(person: Person, workspace: string, kind: string, name?: string): Promise<string>;
	/** An ordinary Thing in Pi, for store tests that don't need a sign-in or provider kind. */
	thing(): Promise<string>;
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
			name: "p4.server",
			facet: defineFacet((host) =>
				host.serve(ServerRuntime, {
					// Things reads the machine, Secrets the data directory, and Providers the host after startup.
					compose: () =>
						({
							machine: { user: "ann", hostname: "test" },
							get host() {
								return w!.host;
							},
							dataDir,
						}) as unknown as ServerRuntime,
				}),
			),
		},
		{ name: "@earendil-works/p4-providers", facet: providersFacet },
		{ name: "@earendil-works/p4-secrets", facet: secretsFacet },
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
	const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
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
				await sign.answer({ prompt: now.prompt.id, value: answer }, ctx);
				await until(
					sign.attempt,
					(value) => value?.status !== "working" || value.prompt?.id !== now.prompt?.id,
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
			await things.putParty({ workspace, party: { kind: "person", person: id }, source: BY }, context);
			return { kind: "person", person: id, name };
		},
		workspace: async (name, parent = pi) => {
			const id = await things.makeWorkspace(
				{ kind: "things.plain", workspace: parent, name, input: {}, by: BY },
				context,
			);
			await things.putParty({ workspace: id, party: { kind: "agent", session: id }, source: BY }, context);
			return id;
		},
		agent: async (session, principal, letIn) => {
			const caller =
				principal.kind === "person"
					? `person:${principal.person}`
					: principal.kind === "worker"
						? `worker:${principal.session}`
						: "server";
			if (letIn) await agents.letIn({ session, caller }, context);
			else await agents.shut({ session, caller }, context);
		},
		signInAs,
		signIn,
		make: async (person, workspace, kind, name = "Model provider") => {
			const flow = kind;
			const attempt = await signIn(person, flow, "api_key");
			return things.make(
				{ kind, name, workspace, input: { attempt }, by: { kind: "person", person: person.person } },
				context,
			);
		},
		thing: () => things.make({ kind: Board.name, workspace: pi, name: "Secret Thing", input: {}, by: BY }, context),
		restart: async () => {
			await w.close(context);
			return startProvidersServer(root, providers, more);
		},
		close,
	};
}

/** Reads a provider's private persisted row without using its public projection. */
export function storedProvider(w: Pick<World, "path">, thing: string) {
	using db = new DatabaseSync(w.path, { readOnly: true });
	return db.prepare(`SELECT * FROM "providers.model-providers:providers.model-providers" WHERE thing = ?`).get(thing);
}

/** How many crash-recovery records remain for model provider `thing`. */
export function storedPendingCredentialCount(w: Pick<World, "path">, thing: string): number {
	using db = new DatabaseSync(w.path, { readOnly: true });
	const row = db
		.prepare(
			`SELECT COUNT(*) AS count FROM "providers.model-providers:providers.pending-credentials" WHERE thing = ?`,
		)
		.get(thing) as { count: number };
	return row.count;
}

/** Whether `value` is attempt `attempt` waiting for an answer, done, or ended. */
function settled(value: Attempt | null, attempt: string): boolean {
	if (value === null || value.attempt !== attempt) return false;
	return value.status !== "working" || value.prompt !== null;
}

/** One row per caller let in on a session's agent thing, with its ticks. */
const Answers = defineTable("providers-test.answers", {
	version: 1,
	columns: { session: str(), caller: str(), ticks: json(arr(str()), { version: 1 }) },
	key: ["session", "caller"],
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
						one: ({ session, caller }: { session: string; caller: string }) =>
							query(Answers).where((a) => and(eq(a.session, session), eq(a.caller, caller))),
					},
				),
				letIn: ({ session, caller, ticks }, ctx) =>
					object.tx(async (tx) => {
						tx.put(answers, { session, caller, ticks: ticks ?? ["read"] });
						return null;
					}, ctx),
				shut: ({ session, caller }, ctx) =>
					object.tx(async (tx) => {
						tx.delete(answers, { session, caller });
						return null;
					}, ctx),
			};
		});
		host.serve(SessionAccess, ({ session, caller }, _principal, object) => {
			const rows = object.liveQuery(object.get(TestAgents, {}).answers.one, { session, caller }, { first: 1 });
			return {
				answer: object.derive([rows], ([{ rows: found }]) =>
					found[0] === undefined ? null : { agent: `agent-of-${session}`, ticks: found[0].ticks },
				),
			};
		});
		self.contribute(
			ModelProviderTypes,
			providers.map(({ provider }) => ({ id: provider.id, name: provider.name, load: async () => provider })),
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
