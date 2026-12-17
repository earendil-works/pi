// A configurable model provider's models in its Settings, for whoever holds Configure: "Models 16 ›" opens the list
// (searched when long), a model opens its own sheet with its effective values and, under a value an override changed,
// the catalog's ("Default: …"). With the configuration writable (`change`), a catalog model's name, context window, max
// output and reasoning are overridden there, each field reset on its own (`setOverride`, `null` removes it); a custom
// model says "Added here" and is removed; "+ Add model" adds one by id, name, API and limits (`setModel`). Anything
// else of a model goes through Edit as JSON. Each sheet full height on a phone, Back closes it.

import { Button, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import {
	ActionRow,
	ErrorLine,
	InputRow,
	type Owned,
	PickRow,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	useAction,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import {
	COMPATIBLE_APIS,
	type ModelFields,
	type ModelId,
	type ModelInfo,
	type ModelView,
	type ProviderConfigView,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { modelSearch } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The sheets these rows open. */
const MODELS_SHEET = "models";
const MODEL_SHEET = "model";
const ADD_SHEET = "add-model";

/** Configure's read of one model. */
export type ModelInspect = Owned & {
	readonly model: (args: { readonly model: ModelId }, context: Context) => Promise<ModelView>;
};

/** Configure's changes of the models: an override, a custom model. */
export type ModelChange = Owned & {
	readonly setOverride: (
		args: { readonly model: ModelId; readonly patch: Record<string, unknown> },
		context: Context,
	) => Promise<ProviderConfigView>;
	readonly setModel: (
		args: { readonly model: ModelId; readonly definition: Record<string, unknown> | null },
		context: Context,
	) => Promise<ProviderConfigView>;
};

/** The fields a model's sheet edits, each its message key and kind. */
const FIELDS = [
	{ field: "name", label: "fieldName", kind: "text" },
	{ field: "contextWindow", label: "fieldContextWindow", kind: "number" },
	{ field: "maxTokens", label: "fieldMaxTokens", kind: "number" },
] as const;

/** "Models 16 ›" and its sheets: see the file's head. `change` undefined: read only. */
export function ConfiguredModelsRow({
	models,
	providerName,
	inspect,
	change,
	compatible,
	inPage = false,
}: {
	readonly models: readonly ModelInfo[];
	readonly providerName: string;
	readonly inspect: ModelInspect;
	readonly change: ModelChange | undefined;
	readonly compatible: boolean;
	readonly inPage?: boolean;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [chosen, setChosen] = useState<ModelId | undefined>(undefined);
	const list = (
		<Stack gap="small">
			<ModelList
				models={models}
				onChoose={(model) => {
					setChosen(model);
					sheet.open(MODEL_SHEET);
				}}
				providerName={providerName}
			/>
			{change === undefined ? null : (
				<RowList>
					<ActionRow
						data={{ "data-providers-add-model": "" }}
						label={t("addModel")}
						onChoose={() => sheet.open(ADD_SHEET)}
					/>
				</RowList>
			)}
		</Stack>
	);
	return (
		<>
			{inPage ? (
				list
			) : (
				<ValueRow
					data={{ "data-providers-models-open": "" }}
					label={t("models")}
					onChoose={() => sheet.open(MODELS_SHEET)}
					value={String(models.length)}
				/>
			)}
			{sheet.isOpen(MODELS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("models")}>
					{list}
				</SheetFrame>
			) : null}
			{sheet.isOpen(MODEL_SHEET) && chosen !== undefined ? (
				<SheetFrame onClose={sheet.close} title={models.find(({ model }) => model === chosen)?.name ?? chosen}>
					<ModelSheet change={change} inspect={inspect} model={chosen} onRemoved={sheet.close} />
				</SheetFrame>
			) : null}
			{sheet.isOpen(ADD_SHEET) && change !== undefined ? (
				<SheetFrame onClose={sheet.close} title={t("addModel")}>
					<AddModel change={change} compatible={compatible} onDone={sheet.close} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The account's models, searched by name when the list is long; each a row, chosen with `onChoose` when given. */
export function ModelList({
	models,
	providerName,
	onChoose,
}: {
	readonly models: readonly ModelInfo[];
	readonly providerName: string;
	readonly onChoose?: (model: ModelInfo["model"]) => void;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	// Each model's words folded once per list, not once per keystroke.
	const search = useMemo(() => modelSearch(models, providerName), [models, providerName]);
	const shown = useMemo(() => search.filter(query), [search, query]);
	return (
		<Stack gap="small">
			{models.length >= SEARCH_FROM ? (
				<Search
					aria-label={t("search")}
					onChange={(event) => setQuery(event.currentTarget.value)}
					placeholder={t("search")}
					value={query}
				/>
			) : null}
			{models.length === 0 ? <Text>{t("noModels")}</Text> : null}
			{models.length > 0 && shown.length === 0 ? <Text>{t("noneFound")}</Text> : null}
			<RowList>
				{shown.map(({ model, name }) => (
					<ValueRow
						data={{ "data-providers-model": model }}
						key={model}
						label={name}
						onChoose={onChoose === undefined ? undefined : () => onChoose(model)}
					/>
				))}
			</RowList>
		</Stack>
	);
}

/** One model's values, read when the sheet opens and again after each change of it (see the file's head). */
function ModelSheet({
	model,
	inspect,
	change,
	onRemoved,
}: {
	readonly model: ModelId;
	readonly inspect: ModelInspect;
	readonly change: ModelChange | undefined;
	readonly onRemoved: () => void;
}) {
	const { t } = useMessages(messages);
	const reading = useAction(inspect);
	const action = useAction(change);
	const [view, setView] = useState<ModelView | undefined>(undefined);
	useEffect(() => {
		let current = true;
		void reading
			.overlap((ctx) => inspect.model({ model }, ctx))
			.then((read) => {
				if (current && read.kind === "done") setView(read.value);
			});
		return () => {
			current = false;
		};
	}, [inspect, model, reading.overlap]);
	if (view === undefined) return <ErrorLine text={reading.error} />;
	/** Runs change `call`, then reads the model again. */
	const write = async (call: (context: Context) => Promise<unknown>) => {
		if ((await action.run(call)).kind !== "done") return;
		const read = await reading.overlap((ctx) => inspect.model({ model }, ctx));
		if (read.kind === "done") setView(read.value);
	};
	return (
		<Stack data-providers-model-sheet={view.custom ? "custom" : "catalog"} gap="small">
			{view.custom ? <RowNote>{t("addedHere")}</RowNote> : null}
			<RowList>
				{FIELDS.map(({ field, label }) => (
					<FieldRow
						catalog={view.catalog?.[field]}
						field={field}
						key={field}
						label={t(label)}
						onReset={
							change === undefined || view.custom
								? undefined
								: () => void write((ctx) => change.setOverride({ model, patch: { [field]: null } }, ctx))
						}
						onSave={
							change === undefined || view.custom
								? undefined
								: (value) => void write((ctx) => change.setOverride({ model, patch: { [field]: value } }, ctx))
						}
						value={view.effective[field]}
					/>
				))}
				<SwitchRow
					checked={view.effective.reasoning}
					data={{ "data-providers-model-reasoning": view.effective.reasoning ? "on" : "off" }}
					description={defaultLine(view.catalog?.reasoning, view.effective.reasoning, (v) => t("defaultValue", v))}
					label={t("fieldReasoning")}
					onChange={
						change === undefined || view.custom
							? undefined
							: // Back to the catalog's value: the override's field removed, never pinned to it.
								(on) => {
									const reasoning = on === view.catalog?.reasoning ? null : on;
									void write((ctx) => change.setOverride({ model, patch: { reasoning } }, ctx));
								}
					}
				/>
				{change === undefined ||
				view.custom ||
				view.catalog === null ||
				view.catalog.reasoning === view.effective.reasoning ? null : (
					<ActionRow
						data={{ "data-providers-model-reset": "reasoning" }}
						disabled={action.pending}
						label={t("resetReasoning")}
						onChoose={() => void write((ctx) => change.setOverride({ model, patch: { reasoning: null } }, ctx))}
					/>
				)}
				<ValueRow label={t("api")} value={view.effective.api} />
				<ValueRow label={t("fieldInput")} value={view.effective.input.join(", ")} />
			</RowList>
			{view.custom && change !== undefined ? (
				<RowList>
					<ActionRow
						danger
						data={{ "data-providers-model-remove": "" }}
						disabled={action.pending}
						label={t("removeModel")}
						onChoose={async () => {
							const done = await action.run((ctx) => change.setModel({ model, definition: null }, ctx));
							if (done.kind === "done") onRemoved();
						}}
					/>
				</RowList>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** "Default: …" under a value an override changed (`catalog`: the catalog's value; none for a custom model). */
function defaultLine(catalog: unknown, effective: unknown, said: (value: string) => string): string | undefined {
	return catalog === undefined || catalog === effective ? undefined : said(String(catalog));
}

/**
 * One field of a model: its value typed in place, saved on Enter (a number for a number field), with Reset where an
 * override changed it from the catalog's. Read only without `onSave`.
 */
function FieldRow({
	field,
	label,
	value,
	catalog,
	onSave,
	onReset,
}: {
	readonly field: (typeof FIELDS)[number]["field"];
	readonly label: string;
	readonly value: ModelFields[(typeof FIELDS)[number]["field"]];
	readonly catalog: ModelFields[(typeof FIELDS)[number]["field"]] | undefined;
	readonly onSave: ((value: string | number) => void) | undefined;
	readonly onReset: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const shown = draft ?? String(value);
	const changed = catalog !== undefined && catalog !== value;
	const number = FIELDS.find((one) => one.field === field)?.kind === "number";
	if (onSave === undefined) {
		return (
			<ValueRow
				data={{ "data-providers-model-field": field }}
				description={defaultLine(catalog, value, (v) => t("defaultValue", v))}
				label={label}
				value={String(value)}
			/>
		);
	}
	const save = () => {
		if (draft === undefined) return;
		const typed = number ? Number(draft) : draft.trim();
		if ((number && !Number.isFinite(typed)) || typed === "") return;
		onSave(typed);
		setDraft(undefined);
	};
	return (
		<InputRow
			data={{ "data-providers-model-field": field }}
			description={defaultLine(catalog, value, (v) => t("defaultValue", v))}
			end={
				changed && onReset !== undefined ? (
					<Button data-providers-model-reset={field} hierarchy="secondary" onClick={onReset}>
						{t("reset")}
					</Button>
				) : undefined
			}
			label={label}
			onChange={setDraft}
			onSubmit={save}
			value={shown}
		/>
	);
}

/**
 * "+ Add model": a custom model by its id, name, API (the provider's or its connection's unless one is chosen: a model
 * that names none keeps the route and so the key), context window, max output, reasoning, whether it takes images and
 * its prices per million tokens. A number that isn't one holds Add with a line saying so.
 */
function AddModel({
	change,
	compatible,
	onDone,
}: {
	readonly change: ModelChange;
	readonly compatible: boolean;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(change);
	const [id, setId] = useState("");
	const [name, setName] = useState("");
	// "": the provider's own API, or the endpoint's connection's (no route of its own).
	const [api, setApi] = useState("");
	const [numbers, setNumbers] = useState<Readonly<Record<NumberField, string>>>(NO_NUMBERS);
	const [reasoning, setReasoning] = useState(false);
	const [images, setImages] = useState(false);
	const parsed = parsedNumbers(numbers);
	const add = async () => {
		const model = id.trim() as ModelId;
		if (model === "" || parsed === undefined) return;
		const { contextWindow, maxTokens, ...prices } = parsed;
		const priced = Object.values(prices).some((price) => price !== undefined);
		const definition = {
			id: model,
			...(name.trim() === "" ? {} : { name: name.trim() }),
			...(api === "" ? {} : { api }),
			...(contextWindow === undefined ? {} : { contextWindow }),
			...(maxTokens === undefined ? {} : { maxTokens }),
			reasoning,
			...(images ? { input: ["text", "image"] } : {}),
			...(priced
				? {
						cost: {
							input: prices.input ?? 0,
							output: prices.output ?? 0,
							cacheRead: prices.cacheRead ?? 0,
							cacheWrite: prices.cacheWrite ?? 0,
						},
					}
				: {}),
		};
		const done = await action.run((ctx) => change.setModel({ model, definition }, ctx));
		if (done.kind === "done") onDone();
	};
	/** The input row of number field `field`. */
	const numberRow = (field: NumberField, label: string) => (
		<InputRow
			data={{ "data-providers-new-model-number": field }}
			key={field}
			label={label}
			onChange={(value) => setNumbers((now) => ({ ...now, [field]: value }))}
			value={numbers[field]}
		/>
	);
	return (
		<Stack gap="small">
			<RowList>
				<InputRow data={{ "data-providers-new-model-id": "" }} label={t("fieldId")} onChange={setId} value={id} />
				<InputRow label={t("fieldName")} onChange={setName} value={name} />
				{compatible ? (
					<PickRow
						data={{ "data-providers-new-model-api": api }}
						label={t("api")}
						onPick={setApi}
						options={[
							{ value: "", label: t("apiInherited") },
							...COMPATIBLE_APIS.map((value) => ({ value, label: value })),
						]}
						value={api}
					/>
				) : (
					<InputRow label={t("api")} onChange={setApi} placeholder={t("providerDefault")} value={api} />
				)}
				{numberRow("contextWindow", t("fieldContextWindow"))}
				{numberRow("maxTokens", t("fieldMaxTokens"))}
				<SwitchRow checked={reasoning} label={t("fieldReasoning")} onChange={setReasoning} />
				<SwitchRow checked={images} label={t("fieldImages")} onChange={setImages} />
			</RowList>
			<RowNote>{t("pricesHint")}</RowNote>
			<RowList>
				{numberRow("input", t("priceInput"))}
				{numberRow("output", t("priceOutput"))}
				{numberRow("cacheRead", t("priceCacheRead"))}
				{numberRow("cacheWrite", t("priceCacheWrite"))}
			</RowList>
			{parsed === undefined ? <RowNote>{t("checkNumbers")}</RowNote> : null}
			<div>
				<Button
					data-providers-new-model-add=""
					disabled={action.pending || id.trim() === "" || parsed === undefined}
					onClick={() => void add()}
				>
					{t("addModel")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** The number fields of "+ Add model": the limits, then the prices per million tokens. */
type NumberField = "contextWindow" | "maxTokens" | "input" | "output" | "cacheRead" | "cacheWrite";

/** No number typed. Never changed. */
const NO_NUMBERS: Readonly<Record<NumberField, string>> = {
	contextWindow: "",
	maxTokens: "",
	input: "",
	output: "",
	cacheRead: "",
	cacheWrite: "",
};

/**
 * `numbers` as numbers (an empty field: none); `undefined` while one isn't a number, or a limit isn't a positive whole
 * one, or a price is negative.
 */
function parsedNumbers(
	numbers: Readonly<Record<NumberField, string>>,
): Partial<Record<NumberField, number>> | undefined {
	const found: Partial<Record<NumberField, number>> = {};
	for (const [field, text] of Object.entries(numbers) as [NumberField, string][]) {
		if (text.trim() === "") continue;
		const value = Number(text);
		const limit = field === "contextWindow" || field === "maxTokens";
		if (!Number.isFinite(value) || value < 0 || (limit && (value === 0 || !Number.isInteger(value))))
			return undefined;
		found[field] = value;
	}
	return found;
}
