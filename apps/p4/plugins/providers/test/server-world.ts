// Provider server fixtures and their sign-ins, using the built-in Auth and Secrets facets.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type AuthPrompt,
	allow,
	bool,
	type Context,
	type Credential,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Host,
	type KindName,
	listOf,
	lit,
	obj,
	opt,
	type P4Principal,
	type PluginFacet,
	type Provider,
	type Reference,
	Server,
	type SessionId,
	sessionOf,
	str,
	union,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type Attempt,
	AttemptId,
	CredentialSignIn,
	type FlowName,
	flowOf,
	type LoginSource,
} from "@earendil-works/p4/v1/auth";
import { CredentialFlows, CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { builtInPlugin, ids, pluginFacet, type TestThings, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { BY, editorIn } from "../../../test/things/kind-server.ts";
import { Board } from "../../../test/things/kinds.ts";
import type { World } from "../../../test/things/world.ts";
import { vaultRoot, vaultWorld } from "../../../test/vault-world.ts";
import { ModelProviderTypes } from "../contract.server.ts";
import {
	LoginSourceInfo,
	ModelInfo,
	ModelProviderInput,
	ModelProviderV1,
	ModelProviderV2,
	ModelProviderV3,
	ModelProviderV4,
	ProviderId,
	ProviderTypeId,
} from "../contract.ts";
import { labelsOf, piAiFlow, type SignInLabels } from "../credential-flows.ts";
import { ModelProviderAccount, type ProviderSignIn } from "../own.server.ts";
import { providersPlugin } from "../plugin.ts";
import providersFacet from "../server.ts";
import { own } from "./own-ids.ts";

/** A test provider with the built-in kinds' member history, served the same way. */
export function testProviderKind(name: string) {
	return providersPlugin
		.thing(name, {
			implements: ModelProviderV1,
			version: 1,
			make: { atLeast: "editor", for: "people" },
			ticks: {},
			input: obj({ attempt: AttemptId }),
		})
		.evolve((e) =>
			e.addState(
				"source",
				union([
					obj({ kind: lit("stored") }),
					obj({ kind: lit("env"), variable: str({ min: 1 }), followed: bool() }),
				]),
			),
		)
		.evolve((e) => e.state("source", union([LoginSourceInfo, obj({ kind: lit("radius") })])), {
			input: obj({ attempt: opt(AttemptId), source: opt(lit("radius")) }),
		})
		.evolve((e) => e.state("source", LoginSourceInfo), { input: ModelProviderInput })
		.evolve((e) => e, { implements: ModelProviderV2 })
		.evolve((e) => e, { implements: ModelProviderV3 })
		.evolve((e) => e, { implements: ModelProviderV4 });
}

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** A test provider and the flow name it signs in as (a test kind's, or a flow of no model provider). */
export type TestProvider = { readonly flow: FlowName; readonly provider: Provider };

/** Providers, Auth and Things on a test host, with what the cases set up there. */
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
	/** The server's cache directory (pi.dev's catalogs are saved in its `models` folder). */
	readonly cacheDir: string;
};

/** How a providers server starts: where it fetches live model catalogs (a test's stand-in; none by default). */
export type ProvidersServerOptions = { readonly modelCatalogOrigin?: string };

/**
 * Starts the providers plugin's server facet on the things plugin's test host, beside `providers` (test providers,
 * each contributed with its flow) and `more`, with `options`.
 */
export async function providersServer(
	providers: readonly TestProvider[] = [],
	more: readonly PluginFacet<P4Principal>[] = [],
	options: ProvidersServerOptions = {},
): Promise<ProvidersServer> {
	const root = await vaultRoot("p4-providers");
	return startProvidersServer(root, providers, more, options);
}

/** Starts it as `providersServer` does on the data directory under `root` (`root/data`: an old store put there). */
export function providersServerIn(root: string): Promise<ProvidersServer> {
	return startProvidersServer(root, [], [], {});
}

async function startProvidersServer(
	root: string,
	providers: readonly TestProvider[],
	more: readonly PluginFacet<P4Principal>[],
	options: ProvidersServerOptions,
): Promise<ProvidersServer> {
	const { w, stop, close } = await vaultWorld(
		root,
		[
			await pluginFacet(builtInPlugin("sessions"), "server", context),
			await pluginFacet(builtInPlugin("auth"), "server", context),
			{ name: "pi.providers", facet: providersFacet },
			await pluginFacet(builtInPlugin("secrets"), "server", context),
			{ name: "providers-test", facet: testFacet(providers) },
			...more,
		],
		{ home: ids.folder(join(root, "home")), ...options },
	);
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
		person: (name, workspace = pi) => editorIn(things, name, workspace, context),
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
			const thing = await agentThingOf(host, session, context);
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
			return ids.thing(made, ModelProviderV2);
		},
		thing: async () => {
			const made = await things.make(
				{ kind: Board.name, workspace: pi, name: "Secret Thing", input: {}, by: BY },
				context,
			);
			// The store tests' model provider: the store keys its rows by any thing's id.
			return ids.thing(made, ModelProviderV2);
		},
		restart: async () => {
			await stop();
			return startProvidersServer(root, providers, more, options);
		},
		close,
		cacheDir: join(root, "cache"),
	};
}

/** Holds a test credential in Auth and returns the attempt for the provider store to adopt. */
export async function holdProviderSignIn(
	host: Host<P4Principal>,
	{
		person = ids.person("test-provider"),
		flow,
		credential,
		source,
		provider,
		providerType,
	}: Omit<ProviderSignIn, "attempt" | "person"> & {
		readonly person?: Person["person"];
		readonly credential: Credential;
		readonly source?: LoginSource;
	},
	ctx: Context,
): Promise<ProviderSignIn> {
	const signIns = await host.get(CredentialSignIns, { person }, ctx);
	try {
		const attempt = await signIns.hold({ flow, credential, source }, ctx);
		return { provider, providerType, person, flow, attempt };
	} finally {
		signIns.release();
	}
}

/** Reads a provider's private persisted row without using its public projection. */
export function storedProvider(w: Pick<World, "path">, provider: ProviderId) {
	using db = new DatabaseSync(w.path, { readOnly: true });
	return db
		.prepare(`SELECT * FROM "pi.providers.model-providers:pi.providers.model-providers" WHERE provider = ?`)
		.get(provider);
}

/** Every model provider's id in the store's persisted rows, in key order. */
export function storedProviderIds(w: Pick<World, "path">): ProviderId[] {
	using db = new DatabaseSync(w.path, { readOnly: true });
	const rows = db.prepare(`SELECT provider FROM "pi.providers.model-providers:pi.providers.model-providers"`).all();
	// The column holds model provider ids.
	return rows.map((row) => row.provider as ProviderId);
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
			providers.map(({ flow, provider }) => piAiFlow(flow, labelsOf(signInLabels(provider)), async () => provider)),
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

/** An account's models as a list (an ordered member is read only by a list), for the cases to read. */
export const AccountModels = providersPlugin.remote("test-account-models", {
	version: 1,
	params: { provider: ProviderId, providerType: ProviderTypeId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { models: listOf(ModelInfo) },
});

/** Serves `AccountModels`, which `accountModelsOf` reads: a facet a case starts its server with. */
export const accountModels: PluginFacet<P4Principal> = {
	name: "test.account-models",
	facet: defineFacet((host) =>
		host.serve(
			AccountModels,
			({ provider, providerType }, _principal, _admitted, self) => ({
				models: self.list("models", self.get(ModelProviderAccount, { provider, providerType }).rows).value,
			}),
			{ admit: () => constant(allow({})) },
		),
	),
};

/** The account's models (of `provider` at `providerType`) once `ready` holds for them, read as a list. */
export async function accountModelsOf(
	s: ProvidersServer,
	provider: ProviderId,
	providerType: string,
	ready: (rows: readonly ModelInfo[]) => boolean = () => true,
): Promise<readonly ModelInfo[]> {
	return s.host.root(async (ctx) => {
		const ref = await ctx.get(AccountModels, { provider, providerType: own.providerType(providerType) });
		const watch = await ref.models.watch(ctx);
		const { rows } = await until(ref.models, ({ rows }) => ready(rows), within("the account's models", ctx));
		await watch.stop();
		return rows;
	}, context);
}
