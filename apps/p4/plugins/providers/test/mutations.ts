// The mutation check (testing.md rule 9; `test/mutate.ts`) for the providers plugin's rules and the harness's
// interface-wide parts. Run by hand (through `heavy.sh test`), not by `npm test`:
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
		rule: "a failed refresh refuses at once for a while",
		file: `${P}/model-provider-store.ts`,
		find: "return failedAt > 0 && Date.now() - failedAt < RETRY_AFTER_MS;",
		replace: "return false;",
		tests: [`${P}/test/model-provider-store.test.ts`],
	},
	{
		rule: "one refresh at a time per model provider",
		file: `${P}/model-provider-store.ts`,
		find: 'if (row.holder === me) return { kind: "held" } as const;',
		replace: "",
		tests: [`${P}/test/reload.test.ts`],
	},
	{
		rule: "a rotated token is written by the next store when its own is gone",
		file: `${P}/model-provider-store.ts`,
		find: "await settle(thing, version, change, BACKGROUND_CONTEXT);",
		replace: "await settle(thing, version, change, BACKGROUND_CONTEXT).catch(() => undefined);",
		tests: [`${P}/test/reload.test.ts`],
	},
	{
		rule: "no provider text in the log",
		file: `${P}/model-provider-store.ts`,
		find: "its request auth failed`, nameOf(error), ctx);",
		replace: "its request auth failed`, error, ctx);",
		tests: [`${P}/test/model-provider-store.test.ts`],
	},
	{
		rule: "nearest first",
		file: `${P}/session-models.ts`,
		find: ".sort(([a, one], [b, other]) => one.depth - other.depth ||",
		replace: ".sort(([a, one], [b, other]) => other.depth - one.depth ||",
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
		find: "return run(provider, { ...now, provider: provider.id });",
		replace: "return run(provider, now);",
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
		find: "this.#fetch(held, thing, state, model);",
		replace: "changed = state.definitions.delete(model) || changed;\n\t\t\tthis.#fetch(held, thing, state, model);",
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
		find: "this.#held === held && this.#states.get(thing) === state && state.fetching.get(model) === rows;",
		replace: "true;",
		tests: [`${P}/test/models-in-use.test.ts`],
	},
	{
		rule: "a submit waits for the parts' readiness of the settings it runs on",
		file: "plugins/harness/runtime.ts",
		find: "if (opened.value.parts.generation === generation && settings.value === chosen) break;",
		replace: "if (opened.value.parts.generation === generation) break;",
		tests: [`${P}/test/end-to-end.test.ts`],
	},
	{
		rule: "a part's readiness is asked again for other settings",
		file: "plugins/harness/agent-parts.ts",
		find: "if (before !== undefined && before.settings === settings) return before.done;",
		replace: "if (before !== undefined) return before.done;",
		tests: ["plugins/harness/test/agent-parts.test.ts", `${P}/test/end-to-end.test.ts`],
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
		rule: "an interface part gets the things implementing its interface only",
		file: "plugins/harness/agent-parts.ts",
		find: "if (held.implements === name) found.push(held);",
		replace: "found.push(held);",
		tests: ["plugins/harness/test/agent-parts.test.ts"],
	},
	{
		rule: "an interface part's things farthest first",
		file: "plugins/harness/agent-parts.ts",
		find: "return found.sort((a, b) => b.depth - a.depth ||",
		replace: "return found.sort((a, b) => a.depth - b.depth ||",
		tests: ["plugins/harness/test/agent-parts.test.ts"],
	},
];

await mutate(MUTATIONS);
