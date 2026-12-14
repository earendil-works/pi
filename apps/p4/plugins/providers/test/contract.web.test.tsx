// The page's model hooks (`contract.web.ts`, `useSessionModels`) on page stand-ins: the rows of the providers a list
// names, once it is complete and each provider's hold answered, named as the list names them; a provider leaving the
// list leaves the rows with it, and one joining it is left out while its hold loads and while the server's list is
// incomplete again as it loads that provider's rows (the rows shown stay, never `undefined` in between: an open model
// list stays open) and comes in once ready; access to the list withdrawn drops every row at once (nothing of
// the last answer stays), and given back, they come again. The hooks in a browser on the real server:
// `hooks.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	bool,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	ordered,
	plugin,
	str,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type ModelId, ModelInfo, type ProviderId, SessionModels } from "../contract.ts";
import { useSessionModels } from "../contract.web.ts";
import { ModelProviderModels } from "../own.ts";

const pi = ids.workspace("pi");
const anthropic = "anthropic-login" as ProviderId;
const openai = "openai-login" as ProviderId;

/** One model of a provider, named after it. */
const model = (name: string): ModelInfo => ({
	model: name as ModelId,
	name,
	reasoning: false,
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** The test's own objects. */
const test = plugin("test.providers-page");

/** Whether the person is let in on the session's list now: its admission follows it. */
const Access = test.local("access", { version: 1, params: {}, members: { open: bool() } });

/** A provider's models, by name: the order `ModelProviderModels` lists them in. */
const Models = ordered(ModelInfo, { key: ["model"], order: ["name", "model"] });

/** A provider's one model, named after it, told once `loaded` settles (each provider's own source). */
const ModelRows = test.local("model-rows", { version: 1, params: { provider: str() }, members: { rows: Models } });

/**
 * The session's list (its providers, their names, whether complete) and each provider's models, as the test sets
 * them; the list admitted while `open` is true; OpenAI's models told once `loaded` settles (its hold loads till then).
 */
function served(
	list: {
		readonly providers: ReturnType<typeof standInValue<string[]>>;
		readonly names: ReturnType<typeof standInValue<Record<string, string>>>;
		readonly complete: ReturnType<typeof standInValue<boolean>>;
		readonly open: ReturnType<typeof standInValue<boolean>>;
	},
	loaded: Promise<void> = Promise.resolve(),
): StandIn {
	return {
		serve: (host, calls) => {
			host.serve(Access, (_params, self) => ({ open: list.open.watch(self) }));
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					providers: list.providers.watch(self) as never,
					names: list.names.watch(self),
					complete: list.complete.watch(self),
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
				}),
				{
					admit: (_params, _principal, self) =>
						self.derive([self.get(Access, {}).open], ([open]) =>
							open ? allow({}) : deny("test: not let in on the list"),
						),
				},
			);
			host.serve(ModelRows, ({ provider }, self) => ({
				rows: self.ordered(async () => {
					// OpenAI's hold loads until `loaded` settles.
					if (provider === openai) await loaded;
					return { value: [model(provider)], detach: () => {} };
				}),
			}));
			host.serve(
				ModelProviderModels,
				({ provider }, _principal, _admitted, self) => ({
					providerName: constant(`${provider} name`),
					models: self.list("models", self.get(ModelRows, { provider }).rows).value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** The rows `useSessionModels` answers, as one line: each row's name and models, or `undefined`; each render's in `seen`. */
function Rows({ workspace, seen = [] }: { readonly workspace: WorkspaceId; readonly seen?: string[] }) {
	const rows = useSessionModels(workspace, "new");
	const line =
		rows === undefined
			? "undefined"
			: rows.map((row) => `${row.name}:${row.models.map(({ model }) => model).join("+")}`).join(",");
	seen.push(line);
	return <p data-rows="">{line}</p>;
}

describe("the session's models on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("answers the listed providers' rows once complete, follows the list, and drops them when access goes", async () => {
		const list = {
			providers: standInValue<string[]>([anthropic]),
			names: standInValue<Record<string, string>>({ [anthropic]: "Work Anthropic" }),
			complete: standInValue<boolean>(false),
			open: standInValue<boolean>(true),
		};
		page = await pageStandIns({ serve: [served(list)] }, context);
		page.render(<Rows workspace={pi} />);
		await page.screen.findByText("undefined");
		list.complete.set(true);
		// Named as the list names its row; the provider's own name where the list names none.
		await page.screen.findByText(`Work Anthropic:${anthropic}`);
		list.providers.set([anthropic, openai]);
		await page.screen.findByText(`Work Anthropic:${anthropic},${openai} name:${openai}`);
		list.providers.set([openai]);
		await page.screen.findByText(`${openai} name:${openai}`);
		list.open.set(false);
		await page.screen.findByText("undefined");
		list.open.set(true);
		await page.screen.findByText(`${openai} name:${openai}`);
		assert.deepEqual(page.errors, []);
	});

	it("keeps the rows shown while a provider joining loads, and adds it once its hold is ready", async () => {
		const list = {
			providers: standInValue<string[]>([anthropic]),
			names: standInValue<Record<string, string>>({ [anthropic]: "Work Anthropic" }),
			complete: standInValue<boolean>(true),
			open: standInValue<boolean>(true),
		};
		const loaded = Promise.withResolvers<void>();
		page = await pageStandIns({ serve: [served(list, loaded.promise)] }, context);
		const seen: string[] = [];
		page.render(<Rows seen={seen} workspace={pi} />);
		const shown = `Work Anthropic:${anthropic}`;
		await page.screen.findByText(shown);
		page.rendered("Rows");
		const from = seen.length;
		list.providers.set([anthropic, openai]);
		// The list's change rendered the rows again, OpenAI's hold still loading.
		await waitFor(() => assert.notEqual(page!.rendered("Rows").length, 0));
		assert.deepEqual(new Set(seen.slice(from)), new Set([shown]), "the rows shown stay while OpenAI loads");
		loaded.resolve();
		await page.screen.findByText(`${shown},${openai} name:${openai}`);
		assert.ok(!seen.includes("undefined", from), "never undefined in between");
		assert.deepEqual(page.errors, []);
	});

	it("keeps the rows shown while the server's list is incomplete again for a provider joining", async () => {
		const list = {
			providers: standInValue<string[]>([anthropic]),
			names: standInValue<Record<string, string>>({ [anthropic]: "Work Anthropic" }),
			complete: standInValue<boolean>(true),
			open: standInValue<boolean>(true),
		};
		page = await pageStandIns({ serve: [served(list)] }, context);
		const seen: string[] = [];
		page.render(<Rows seen={seen} workspace={pi} />);
		const shown = `Work Anthropic:${anthropic}`;
		await page.screen.findByText(shown);
		page.rendered("Rows");
		const from = seen.length;
		// OpenAI joins: the server keeps the providers listed before and says the list is incomplete while it loads.
		list.complete.set(false);
		await waitFor(() => assert.notEqual(page!.rendered("Rows").length, 0));
		assert.deepEqual(new Set(seen.slice(from)), new Set([shown]), "the rows shown stay while the list is incomplete");
		list.providers.set([anthropic, openai]);
		list.complete.set(true);
		await page.screen.findByText(`${shown},${openai} name:${openai}`);
		assert.ok(!seen.includes("undefined", from), "never undefined in between");
		assert.deepEqual(page.errors, []);
	});
});
