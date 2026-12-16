// The session defaults' Settings part (`defaults-form.tsx`, `DefaultsSettings`) on page stand-ins: a model picked while
// the last pick's write is out goes too, in order (live picks overlap; the latest wins). Its other cases in a browser:
// `defaults-form.test.ts`.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/p4/v1";
import { MachineRow, Machines } from "@earendil-works/p4/v1/environments";
import { ListedProvider, ModelProviderV2, SessionModels } from "@earendil-works/p4/v1/providers";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { componentOf, useThing } from "@earendil-works/p4/v1/web";
import { ModelPicker, type ModelPickerProps } from "@earendil-works/p4/v1/web/providers";
import { waitFor } from "@testing-library/dom";
import { FIRST_DEFAULTS, SessionDefaultsKind } from "../contract.ts";
import { DEFAULTS, DefaultsSettings } from "../defaults-form.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("defaults", SessionDefaultsKind);
const provider = ids.thing("test", ModelProviderV2);

/** The models a new session's agents get at Pi: none, the list whole. */
const MODELS: StandIn = (() => {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
	return {
		serve: (host) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(_params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					definition: async () => null,
					list: async () => [],
					typed: async () => [],
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
})();

/** `Machines` at Pi: none. */
const MACHINES: StandIn = (() => {
	const rows = standInRows("machines", ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }), []);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(
				Machines,
				(_params, _principal, _admitted, self) => ({ machines: rows.list(self, "machines").value }),
				{
					admit: () => constant(allow({})),
				},
			);
		},
	};
})();

/** The part, held as its host holds it. */
function Part() {
	const hold = useThing(SessionDefaultsKind, pi, thing, DEFAULTS);
	return hold.kind === "ready" ? (
		<DefaultsSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={{ value: undefined, inner: [], go: () => {}, replace: () => {} }}
			thing={thing}
			workspace={pi}
		/>
	) : null;
}

/** A model picker that picks `alpha` or `beta` on its two buttons. */
function TwoModels({ onChange }: ModelPickerProps) {
	return (
		<>
			{["alpha", "beta"].map((model) => (
				<button
					key={model}
					type="button"
					onClick={() => onChange?.({ provider, model: ids.model(model), thinking: "medium" })}
				>
					{model}
				</button>
			))}
		</>
	);
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

// Astra, ERNDL-1793 round 1: the second pick was refused busy while the first one's write was out.
it("takes a second model picked while the first one's write is out: both go, in order", async () => {
	const picked: string[] = [];
	const answers: (() => void)[] = [];
	page = await pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing, kind: SessionDefaultsKind.name, name: "Defaults", ticks: ["edit", "read"] }],
			},
			components: [componentOf(ModelPicker, TwoModels)],
			serve: [
				MACHINES,
				MODELS,
				standIn(SessionDefaultsKind, () => ({
					defaults: () => constant(FIRST_DEFAULTS),
					setFields: (args) =>
						new Promise((resolve) => {
							picked.push(String(args.model?.model ?? "none"));
							answers.push(() =>
								resolve({ ...FIRST_DEFAULTS, ...(args.model === undefined ? {} : { model: args.model }) }),
							);
						}),
				})),
			],
		},
		context,
	);
	page.render(<Part />);
	await page.user.click(await page.screen.findByText("alpha"));
	await waitFor(() => assert.equal(picked.length, 1));
	await page.user.click(page.screen.getByText("beta"));
	await waitFor(() => assert.deepEqual(picked, ["alpha", "beta"], "the second pick went with the first still out"));
	for (const answer of answers) answer();
	assert.deepEqual(page.errors, []);
});
