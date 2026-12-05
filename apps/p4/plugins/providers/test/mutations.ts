// The mutation check (testing.md rule 12; `test/mutate.ts`) for the providers plugin's rules, the harness's
// interface-wide parts and readiness, and the things layer's `model` requirement. Run by hand (through `heavy.sh
// test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/providers/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const P = "plugins/providers";

const MUTATIONS: readonly Mutation[] = [
	{
		rule: "an attempt of another flow makes nothing",
		file: `${P}/model-provider.ts`,
		find: "if (found.flow !== flow) {",
		replace: "if (false) {",
		tests: [`${P}/test/model-provider.test.ts`],
	},
	{
		rule: "an attempt is adopted once",
		file: `${P}/credential-sign-ins.ts`,
		find: "drop(id);\n\t\t\t\t\t\treturn { flow: found.flow, credential: found.credential };",
		replace: "return { flow: found.flow, credential: found.credential };",
		tests: [`${P}/test/model-provider.test.ts`],
	},
	{
		rule: "reload keeps a live credential preparation",
		file: `${P}/model-provider-store.ts`,
		find: "if (recovery.value.incarnation === incarnation) return;",
		replace: "",
		tests: [`${P}/test/reload.test.ts`],
		fails: "reload discarded the live credential preparation",
	},
	{
		rule: "the recovery checkpoint survives reopening the store",
		file: `${P}/model-provider-store.ts`,
		find: "\tpersist: true,\n\tcheckpointWhen: () => true,",
		replace: "",
		tests: [`${P}/test/reload.test.ts`],
		fails: "reopening discarded the live credential preparation",
	},
	{
		rule: "a pending sign-in blocks refresh",
		file: `${P}/model-provider-store.ts`,
		find: 'if ((await tx.get(pendingCredentials, { provider })) !== undefined)\n\t\t\t\t\t\t\treturn { kind: "pending" } as const;',
		replace: "",
		tests: [`${P}/test/model-provider-store.test.ts`],
		fails: "refreshed while sign-in owned the pending row",
	},
	{
		rule: "refresh requires the leased credential revision",
		file: `${P}/model-provider-store.ts`,
		find: 'if (revision !== row.revision) throw new Error("providers: the credential changed");',
		replace: "",
		tests: [`${P}/test/model-provider-store.test.ts`],
		fails: "authorization accepted an untracked Secrets revision",
	},
	{
		rule: "an unreadable preparation does not block Provider startup",
		file: `${P}/model-provider-store.ts`,
		find: "// No proof of a commit or non-commit. Leave this account fenced and check the next.\n\t\t\t\t\t\t\tcontinue;",
		replace: "throw error;",
		tests: [`${P}/test/recovery.test.ts`],
		fails: "an unreadable preparation blocked Provider startup",
	},
	{
		rule: "recovery checks the next preparation after an unreadable one",
		file: `${P}/model-provider-store.ts`,
		find: "// No proof of a commit or non-commit. Leave this account fenced and check the next.\n\t\t\t\t\t\t\tcontinue;",
		replace: "break;",
		tests: [`${P}/test/model-provider-store.test.ts`],
		fails: "recovery left a later readable preparation",
	},
	{
		rule: "sign-in reports an unreadable credential instead of polling",
		file: `${P}/model-provider-store.ts`,
		find: "await withSecret(secrets, { thing: provider, token: row.token }, () => null, ctx);",
		replace: "",
		tests: [`${P}/test/recovery.test.ts`],
		fails: "signing in again did not report the missing vault key",
	},
	{
		rule: "a failed refresh refuses at once for a while",
		file: `${P}/model-provider-store.ts`,
		find: "return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;",
		replace: "return false;",
		tests: [`${P}/test/model-provider-store.test.ts`],
	},

	{
		rule: "no provider text in the log",
		file: `${P}/model-provider-store.ts`,
		find: "its request auth failed`, nameOf(error), ctx);",
		replace: "its request auth failed`, error, ctx);",
		tests: [`${P}/test/model-provider-store.test.ts`],
	},
	{
		rule: "nearest last",
		file: `${P}/session-models.ts`,
		find: ".sort(([a, one], [b, other]) => other.depth - one.depth ||",
		replace: ".sort(([a, one], [b, other]) => one.depth - other.depth ||",
		tests: [`${P}/test/session-models.test.ts`],
	},
	{
		rule: "only the session's own worker and the server get definitions",
		file: `${P}/session-models.ts`,
		find: "(answer === null ? NOT_LET_IN : READER)",
		replace: "(answer === null ? NOT_LET_IN : WORKER)",
		tests: [`${P}/test/session-models.test.ts`],
	},
	{
		rule: "a request carries pi-ai's provider id",
		file: `${P}/held-provider.ts`,
		find: "baseUrl: model.baseUrl, provider: provider.id });",
		replace: "baseUrl: model.baseUrl });",
		tests: [`${P}/test/models-in-use.test.ts`],
	},
	{
		rule: "a provider only for a held model provider with Use",
		file: `${P}/worker.ts`,
		find: 'held.granted.has("use") && code.value.has(held.kind)',
		replace: "code.value.has(held.kind)",
		tests: [`${P}/test/worker.test.ts`],
	},
	{
		rule: "a request keeps the account's endpoint",
		file: `${P}/held-provider.ts`,
		find: "baseUrl: model.baseUrl, ",
		replace: "",
		tests: [`${P}/test/held-provider.test.ts`],
	},
	{
		rule: "a model in use stays defined while it is fetched again",
		file: `${P}/models-in-use.ts`,
		find: "this.#fetch(held, provider, state, model);",
		replace:
			"changed = state.definitions.delete(model) || changed;\n\t\t\tthis.#fetch(held, provider, state, model);",
		tests: [`${P}/test/models-in-use.test.ts`],
	},
	{
		rule: "a model its rows no longer offer is dropped",
		file: `${P}/models-in-use.ts`,
		find: "changed = state.definitions.delete(model) || changed;",
		replace: "",
		tests: [`${P}/test/models-in-use.test.ts`],
	},
	{
		rule: "a late definition counts only for the state and rows it was fetched for",
		file: `${P}/models-in-use.ts`,
		find: "this.#held === held && this.#states.get(provider) === state && state.fetching.get(model) === rows;",
		replace: "true;",
		tests: [`${P}/test/models-in-use.test.ts`],
	},

	{
		rule: "a part's readiness is asked again for other settings",
		file: "plugins/harness/agent-parts.ts",
		find: "if (before !== undefined && before.settings === settings) return before.done;",
		replace: "if (before !== undefined) return before.done;",
		tests: [
			"plugins/harness/test/agent-parts.test.ts",
			"plugins/harness/test/runtime.test.ts",
			`${P}/test/end-to-end.test.ts`,
		],
	},

	{
		rule: "only the server's refusal marks a model refused",
		file: `${P}/models-in-use.ts`,
		find: "if (error instanceof PluginError && error.code === NOT_OFFERED) {",
		replace: "if (true) {",
		tests: [`${P}/test/models-in-use.test.ts`],
	},
	{
		rule: "a model requirement refuses a model no longer offered",
		file: "plugins/things/requires.ts",
		find: "if (!(await offered(workspace, model, context))) {",
		replace: "if (false) {",
		tests: ["plugins/things/test/requires.test.ts"],
	},
	{
		rule: "a model requirement asks for the model, not only its provider",
		file: `${P}/list-offers.ts`,
		find: "const offered = rows.value.some((info) => info.model === model.model);",
		replace: "const offered = true;",
		tests: ["plugins/things/test/requires.test.ts"],
	},
	{
		rule: "a cancelled sign-in holds up no later one",
		file: `${P}/credential-sign-ins.ts`,
		find: "current.end();\n\t\t\t\t\t\t\tcurrent = undefined;",
		replace: "current.end();\n\t\t\t\t\t\t\tawait current.done;",
		tests: [`${P}/test/credential-sign-ins.test.ts`],
	},
	{
		rule: "the page keeps only the current references' rows",
		file: `${P}/contract.web.ts`,
		find: "return new Map([...before].filter(([ref]) => current.has(ref)));",
		replace: "return before;",
		tests: [`${P}/test/contract.web.test.ts`],
	},
	{
		rule: "the search folds as names are",
		file: `${P}/search.ts`,
		find: '.normalize("NFKD")',
		replace: "",
		tests: [`${P}/test/search.test.ts`],
	},
	{
		rule: "every word of a search matches",
		file: `${P}/search.ts`,
		find: "return words.every((word) =>",
		replace: "return words.some((word) =>",
		tests: [`${P}/test/search.test.ts`],
	},
	{
		rule: "an account has its account's models only",
		file: `${P}/model-provider-account.ts`,
		find: "if (has !== undefined && !has.has(model.id)) continue;",
		replace: "",
		tests: [`${P}/test/model-provider-account.test.ts`],
	},
	{
		rule: "an account is of its kind's provider only",
		file: `${P}/model-provider-account.ts`,
		find: "found.providerType !== providerType || ",
		replace: "",
		tests: [`${P}/test/model-provider-account.test.ts`],
	},
	{
		rule: "a failed provider load is tried again",
		file: `${P}/server.ts`,
		find: "if (loaded === loading) loaded = undefined;",
		replace: "",
		tests: [`${P}/test/server.test.ts`],
	},
	{
		rule: "a sign-in cancelled while its provider loads starts no login",
		file: `${P}/credential-flows.ts`,
		find: "interaction.signal.throwIfAborted();\n\t\t\tlet credential",
		replace: "let credential",
		tests: [`${P}/test/credential-flows.test.ts`],
	},
	{
		rule: "a provider's models are shared by its accounts",
		file: `${P}/model-provider-account.ts`,
		find: "SHIPPED.set(type, loading);",
		replace: "",
		tests: [`${P}/test/model-provider-account.test.ts`],
	},
	{
		rule: "a provider's shared models go with its entry",
		file: `${P}/model-provider-account.ts`,
		find: "new WeakMap<ModelProviderType, Promise<Shipped>>()",
		replace: "new Map<ModelProviderType, Promise<Shipped>>()",
		tests: [`${P}/test/model-provider-account.test.ts`],
	},
];

await mutate(MUTATIONS);
