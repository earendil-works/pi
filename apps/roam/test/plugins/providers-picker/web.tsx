// The model picker's page for its browser tests (test code): a global app with pickers in each state, on fixed rows:
// one to choose with, captioned as a form captions it (its choice and how many changes it reported shown beside it),
// one read-only, one read-only with no choice, one loading in each look, one with no models, one whose value is not
// offered, one with a value and no models at all, one whose only provider offers no model, one in the ghost look whose
// lists give the focus back to a text field (`returnFocus`), and a sheet with a make form holding a picker (a submit is
// an error). It is the only global app the tests load (they leave Home out), so home draws it. With
// `localStorage`'s `providers-picker.hooks` set (`{ workspace, session }`) it shows instead what the hooks answer:
// `useSessionModels` of a new session's agents in the workspace from two components, and of the session's own.

import { Button, Fieldset } from "@earendil-works/elanor-react";
import { defineFacet, type SessionId, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import type { ModelId, ModelInfo, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { appView, FolderIcon, RowList, SheetFrame, useSheet } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useRef, useState } from "react";
import { providersPickerPlugin } from "./plugin.ts";

const messages = providersPickerPlugin.messages({ en: { home: "Picker" } });

/** A fixed provider's id: the test plugin's own, made here. */
const providerId = (id: string) => id as ProviderId;

/** A fixed model's id: the test plugin's own, made here. */
const modelId = (id: string) => id as ModelId;

/** A fixed model `id`, named `name`. */
const model = (id: string, name: string, reasoning: boolean, contextWindow: number): ModelInfo => ({
	model: modelId(id),
	name,
	reasoning,
	thinkingLevels: reasoning ? [...THINKING_LEVELS] : ["off"],
	contextWindow,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

/** Two model providers' rows, nearest last: Anthropic's two models (one reasoning), then the nearer OpenAI's one. */
const ROWS = [
	{
		provider: providerId("a"),
		name: "Anthropic",
		providerName: "Anthropic",
		models: [model("haiku", "Claude Haiku", false, 200_000), model("sonnet", "Claude Sonnet", true, 1_000_000)],
	},
	{
		provider: providerId("b"),
		name: "OpenAI",
		providerName: "OpenAI",
		models: [model("gpt", "GPT", false, 128_000)],
	},
];

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: providersPickerPlugin.app("home"),
		title: messages.message("home"),
		icon: FolderIcon,
		component: Pickers,
	});
});

/** Where the test names what the hooks are asked for. */
const HOOKS = "providers-picker.hooks";

/** The pickers, or the hooks' answers when the test asks for them. */
function Pickers() {
	// The test sets what the hooks are asked for before it opens the page (home's address names only its app).
	const asked = localStorage.getItem(HOOKS);
	if (asked !== null) {
		// The test's ids, as it stored them: made here.
		const { workspace, session } = JSON.parse(asked) as { workspace: WorkspaceId; session: SessionId };
		return <Hooks session={session} workspace={workspace} />;
	}
	return <Choosing />;
}

/** What the hooks answer: a new session's models in `workspace` (twice, as two components ask), a session's own. */
function Hooks({ workspace, session }: { readonly workspace: WorkspaceId; readonly session: SessionId | undefined }) {
	return (
		<div>
			<NewRows id="one" workspace={workspace} />
			<NewRows id="two" workspace={workspace} />
			<SessionRows session={session} />
		</div>
	);
}

/** `useSessionModels(workspace, "new")`'s rows as JSON (`undefined` while not ready: loading, denied or failed). */
function NewRows({ id, workspace }: { readonly id: string; readonly workspace: WorkspaceId }) {
	const models = useSessionModels(workspace, "new");
	return (
		<pre data-rows={id}>
			{models.kind !== "ready"
				? "undefined"
				: JSON.stringify(models.rows.map((row) => row.models.map((info) => info.model)))}
		</pre>
	);
}

/** `useSessionModels(session, "own")` as JSON. */
function SessionRows({ session }: { readonly session: SessionId | undefined }) {
	const models = useSessionModels(session, "own");
	return <pre data-rows="session">{models.kind !== "ready" ? "undefined" : JSON.stringify(models.rows)}</pre>;
}

/** Enough models to scroll, including a name that wraps on a phone. */
const MANY = [
	{
		...ROWS[0]!,
		models: Array.from({ length: 250 }, (_, i) => ({
			...ROWS[0]!.models[1]!,
			model: modelId(`test-${i}`),
			name: i === 249 ? "Test model 249 with an extended name" : `Test model ${i}`,
		})),
	},
];

/** The pickers in each state. */
function Choosing() {
	const [value, setValue] = useState<ModelChoice | null>(null);
	const [changes, setChanges] = useState(0);
	const [focused, setFocused] = useState<ModelChoice | null>(null);
	const text = useRef<HTMLInputElement>(null);
	const sheet = useSheet();
	const change = (choice: ModelChoice) => {
		setValue(choice);
		setChanges((count) => count + 1);
	};
	return (
		<div>
			<Button data-open-form="" onClick={() => sheet.open("make")}>
				Make
			</Button>
			{sheet.isOpen("make") ? (
				<SheetFrame onClose={sheet.close} title="New session">
					<form
						data-make-form=""
						onSubmit={(event) => {
							event.preventDefault();
							throw new Error("the make form was submitted");
						}}
					>
						<Fieldset.Root>
							<Fieldset.Legend>Model</Fieldset.Legend>
							<ModelPicker models={ROWS} onChange={change} value={value} />
						</Fieldset.Root>
						<Button type="submit">Make</Button>
					</form>
				</SheetFrame>
			) : null}
			<div data-picker="main">
				<Fieldset.Root>
					<Fieldset.Legend>Model</Fieldset.Legend>
					<ModelPicker models={ROWS} onChange={change} value={value} />
				</Fieldset.Root>
				<output data-choice="">{value === null ? "" : `${value.provider}/${value.model}/${value.thinking}`}</output>
				<output data-changes="">{changes}</output>
			</div>
			<div data-picker="read">
				<ModelPicker
					models={ROWS}
					value={{ provider: providerId("a"), model: modelId("sonnet"), thinking: "high" }}
				/>
			</div>
			<div data-picker="read-none">
				<ModelPicker models={ROWS} value={null} />
			</div>
			<div data-picker="loading">
				<ModelPicker models={undefined} onChange={setValue} value={null} />
			</div>
			<div data-picker="loading-ghost">
				<ModelPicker models={undefined} onChange={setValue} value={null} variant="ghost" />
			</div>
			<div data-picker="none">
				<ModelPicker models={[]} onChange={setValue} value={null} />
			</div>
			<div data-picker="gone">
				<ModelPicker models={ROWS} value={{ provider: providerId("x"), model: modelId("gone"), thinking: "off" }} />
			</div>
			<div data-picker="empty-account">
				<ModelPicker models={[{ ...ROWS[0]!, models: [] }]} onChange={setValue} value={null} />
			</div>
			<div data-picker="focus">
				<input aria-label="text" data-text="" ref={text} />
				<ModelPicker
					models={ROWS}
					onChange={setFocused}
					returnFocus={() => text.current?.focus()}
					value={focused}
					variant="ghost"
				/>
			</div>
			<RowList data={{ "data-picker": "settings" }}>
				<ModelPicker models={MANY} onChange={change} value={value} variant="rows" onNone={() => setValue(null)} />
			</RowList>
			<div data-picker="gone-none">
				<ModelPicker
					models={[]}
					onChange={setValue}
					value={{ provider: providerId("x"), model: modelId("gone"), thinking: "off" }}
				/>
			</div>
		</div>
	);
}
