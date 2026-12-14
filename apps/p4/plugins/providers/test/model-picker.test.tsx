// The model picker over the session's models on page stand-ins (`model-picker.tsx` with `useSessionModels`, the real
// ones; 3 providers of 10 models): with the model list open, a model added to one provider renders only its own row
// (every other row keeps its listed object: the provider's list keeps an unchanged model's row), and a provider
// joining leaves the list open, its rows added once its hold is ready. The picker in a browser: `model-picker.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, plugin } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	type StandInList,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { createRef, type RefObject, useState } from "react";
import { type ModelId, ModelInfo, type ProviderId, SessionModels } from "../contract.ts";
import { type ModelPickerHandle, useSessionModels } from "../contract.web.ts";
import { ModelPickerView } from "../model-picker.tsx";
import { ModelProviderModels } from "../own.ts";

const pi = ids.workspace("pi");
const [alpha, beta, gamma, delta] = ["p-a", "p-b", "p-c", "p-d"] as ProviderId[];

/** A model named `name`. */
const model = (name: string): ModelInfo => ({
	model: name as ModelId,
	name,
	reasoning: false,
	contextWindow: 1000,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** A provider's models, by name: the order `ModelProviderModels` lists them in. */
const Models = ordered(ModelInfo, { key: ["model"], order: ["name", "model"] });

/** `delta`'s ten models, told once its `loaded` settles. */
const DeltaRows = plugin("test.providers-picker").local("delta-rows", {
	version: 1,
	params: {},
	members: { rows: Models },
});

/** Each provider's models as a list the test sets. */
const listOfTen = (provider: string): StandInList<typeof ModelInfo> =>
	standInRows(`models-${provider}`, Models, ten(provider));

/** Ten models of `provider`, each a new object. */
const ten = (provider: string): ModelInfo[] => Array.from({ length: 10 }, (_, n) => model(`${provider}-m${n}`));

/**
 * The session's list and each provider's models as the test sets them; `delta`'s models told once `loaded` settles
 * (its hold loads till then).
 */
function served(
	providers: ReturnType<typeof standInValue<string[]>>,
	models: ReadonlyMap<ProviderId, StandInList<typeof ModelInfo>>,
	loaded: Promise<void>,
): StandIn {
	return {
		serve: (host, calls) => {
			for (const list of models.values()) list.serve(host);
			host.serve(DeltaRows, (_params, self) => ({
				rows: self.ordered(async () => {
					await loaded;
					return { value: ten(delta), detach: () => {} };
				}),
			}));
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					providers: providers.watch(self) as never,
					names: constant({}),
					complete: constant(true),
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
			host.serve(
				ModelProviderModels,
				({ provider }, _principal, _admitted, self) => ({
					providerName: constant(`${provider} name`),
					models:
						provider === delta
							? self.list("models", self.get(DeltaRows, {}).rows).value
							: models.get(provider)!.list(self, "models").value,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** The picker over the session's models, its handle in `handle` once it can open its list. */
function Picker({ handle }: { readonly handle: RefObject<ModelPickerHandle | null> }) {
	const rows = useSessionModels(pi, "new");
	const [value, setValue] = useState<ModelChoice | null>(null);
	return <ModelPickerView models={rows} onChange={setValue} ref={handle} value={value} />;
}

/** How many model rows the open list shows. */
const shownRows = () => document.querySelectorAll("[data-providers-model]").length;

describe("the model picker's rows", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("renders only the row a change touches, and stays open while a provider joining loads", async () => {
		const providers = standInValue<string[]>([alpha, beta, gamma]);
		const models = new Map([alpha, beta, gamma].map((provider) => [provider, listOfTen(provider)]));
		const loaded = Promise.withResolvers<void>();
		page = await pageStandIns({ serve: [served(providers, models, loaded.promise)] }, context);
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} />);
		await waitFor(() => assert.ok(handle.current !== null));
		handle.current!.open();
		await waitFor(() => assert.equal(shownRows(), 30));
		page.rendered("ModelRow");
		// Alpha's models told again, every one a new object, one model more.
		models.get(alpha)!.set([...ten(alpha), model("p-a-new")]);
		await waitFor(() => assert.equal(shownRows(), 31));
		assert.deepEqual(page.rendered("ModelRow"), [`${alpha}\np-a-new`], "only the added model's row");
		providers.set([alpha, beta, gamma, delta]);
		// The list's change drew the picker again: still open, its rows as they were while Delta loads.
		await waitFor(() => assert.notEqual(page!.rendered("ModelPickerView").length, 0));
		assert.equal(shownRows(), 31, "the list stays open");
		loaded.resolve();
		await waitFor(() => assert.equal(shownRows(), 41));
		assert.deepEqual(page.errors, []);
	});

	it("keeps its handle while what opens the list stays", async () => {
		const providers = standInValue<string[]>([alpha, beta, gamma]);
		const models = new Map([alpha, beta, gamma].map((provider) => [provider, listOfTen(provider)]));
		page = await pageStandIns({ serve: [served(providers, models, Promise.withResolvers<void>().promise)] }, context);
		const handle = createRef<ModelPickerHandle>();
		page.render(<Picker handle={handle} />);
		await waitFor(() => assert.ok(handle.current !== null));
		const first = handle.current;
		page.rendered("ModelPickerView");
		// A provider's models told again: the picker draws again, the list closed as it was.
		models.get(alpha)!.set([...ten(alpha), model("p-a-new")]);
		await waitFor(() => assert.notEqual(page!.rendered("ModelPickerView").length, 0));
		assert.equal(handle.current, first, "the same handle");
		assert.deepEqual(page.errors, []);
	});
});
