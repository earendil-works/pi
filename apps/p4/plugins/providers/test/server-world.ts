// The providers plugin's tests' server: the things plugin's test host (`world`) with Providers, the sessions plugin and
// the secrets plugin (each built as a Pi builds it), the base runtime (the host for holds that outlive a call, the
// vault's data directory, This device's home) and a test plugin that adds test providers (`ModelProviderTypes`) with
// their flows; with what the cases set up there: people, sessions (a session's agents let in on its agent thing, or a
// person by a role there), sign-ins run to their attempt, model providers made by a person.
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type AuthPrompt,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Host,
	type KindName,
	type P4Principal,
	type PluginFacet,
	type Provider,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { builtInPlugin, ids, pluginFacet, type TestThings, thingsStore } from "@earendil-works/p4/v1/testing";
import { Board } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { within } from "../../../test/until.ts";
import { CredentialFlows, ModelProviderTypes } from "../contract.server.ts";
import { type Attempt, type AttemptId, type FlowName, flowOf, ModelProviderV1, type ProviderId } from "../contract.ts";
import { modelProviderFlow, type SignInLabels } from "../credential-flows.ts";
import { CredentialSignIn } from "../own.ts";
import providersFacet from "../server.ts";
import { own } from "./own-ids.ts";

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** Who sets things up in the tests. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** A test provider and the flow name it signs in as (a test kind's, or a flow of no model provider). */
export type TestProvider = { readonly flow: FlowName; readonly provider: Provider };

/** The providers plugin and the things plugin on a test host, with what the cases set up there. */
export type ProvidersServer = {
	readonly w: World;
	readonly host: Host<P4Principal>;
	readonly things: TestThings;
	/** Pi's workspace, the root. */
	readonly pi: WorkspaceId;
	/** Makes person `name`, put into `workspace` (Pi by default); their principal. */
	person(name: string, workspace?: WorkspaceId): Promise<Person>;
	/**
	 * A session named `name` under `parent` (Pi), made by the sessions plugin's session kind (its agent thing and its
	 * own agents' row in its make's commit): what a worker's harness needs, the session's objects; its id.
	 */
	session(name: string, parent?: WorkspaceId): Promise<SessionId>;
	/**
	 * A session as `session` makes it: where its own agents are let in on its agent thing (`SessionAccess` answers
	 * them); its id.
	 */
	workspace(name: string, parent?: WorkspaceId): Promise<SessionId>;
	/**
	 * Lets `principal` in on session `session`'s agent thing (a Viewer row on it: `SessionAccess` answers it), or takes
	 * them out (a None row).
	 */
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
							home: ids.folder(join(root, "home")),
						}) as unknown as ServerRuntime,
				}),
			),
		},
		await pluginFacet(builtInPlugin("sessions"), "server", context),
		{ name: "pi.providers", facet: providersFacet },
		await pluginFacet(builtInPlugin("secrets"), "server", context),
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
	const things = await thingsStore(host, context);
	const pi = things.pi;
	const session = async (name: string, parent: WorkspaceId = pi) =>
		sessionOf(
			await things.makeWorkspace(
				{ kind: SessionWorkspace.name, workspace: parent, name, input: {}, by: BY },
				context,
			),
		);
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
		session,
		workspace: session,
		agent: async (session, principal, letIn) => {
			const party =
				principal.kind === "person"
					? ({ kind: "person", person: principal.person } as const)
					: principal.kind === "worker"
						? ({ kind: "agent", session: principal.session } as const)
						: undefined;
			if (party === undefined) throw new Error("providers world: the server is let in everywhere");
			const thing = (await things.placesIn(session, context)).find(({ kind }) => kind === AgentKind.name)!.thing;
			await things.setRole(
				{ workspace: session, thing, party, role: letIn ? "viewer" : "none", source: BY, by: BY },
				context,
			);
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

/** The test plugin: the test providers with their flows. */
function testFacet(providers: readonly TestProvider[]) {
	return defineFacet((_host, self) => {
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
