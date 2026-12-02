// The model picker's page for its browser tests (test code): a home view with pickers in each state, on fixed rows: one
// to choose with (its choice shown beside it), one read-only, one loading, one with no models, one whose value is not
// offered. Its own home view sorts first (`p4-providers-picker`), so the page opens on it.

import { defineFacet, defineMessages, type ModelChoice, Translations } from "@earendil-works/p4/v1";
import { homeView, ModelPicker } from "@earendil-works/p4/v1/web";
import { useState } from "react";

const messages = defineMessages("providers-picker", { en: { home: "Picker" } });

/** Two model providers' rows: two Anthropic models (one reasoning), one OpenAI model. */
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const ROWS = [
	{
		id: "a",
		providerName: "Anthropic",
		models: [
			{ id: "haiku", name: "Claude Haiku", reasoning: false, contextWindow: 200_000, cost: COST },
			{ id: "sonnet", name: "Claude Sonnet", reasoning: true, contextWindow: 1_000_000, cost: COST },
		],
	},
	{
		id: "b",
		providerName: "OpenAI",
		models: [{ id: "gpt", name: "GPT", reasoning: false, contextWindow: 128_000, cost: COST }],
	},
];

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	homeView(self, { view: "providers-picker.home", title: messages.message("home"), View: Pickers });
});

/** The pickers. */
function Pickers() {
	const [value, setValue] = useState<ModelChoice | null>(null);
	return (
		<div>
			<div data-picker="main">
				<ModelPicker models={ROWS} onChange={setValue} value={value} />
				<output data-choice="">{value === null ? "" : `${value.provider}/${value.model}/${value.thinking}`}</output>
			</div>
			<div data-picker="read">
				<ModelPicker models={ROWS} value={{ provider: "a", model: "sonnet", thinking: "high" }} />
			</div>
			<div data-picker="loading">
				<ModelPicker models={undefined} onChange={setValue} value={null} />
			</div>
			<div data-picker="none">
				<ModelPicker models={[]} onChange={setValue} value={null} />
			</div>
			<div data-picker="gone">
				<ModelPicker models={ROWS} value={{ provider: "x", model: "gone", thinking: "off" }} />
			</div>
		</div>
	);
}
