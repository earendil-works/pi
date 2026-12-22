// A configurable model provider's models in its Settings, for whoever holds Configure: "Models 16 ›" opens the list
// (searched when long), a model opens a drawer or modal with its effective values and, under a value an override changed,
// the catalog's ("Default: …"). With the configuration writable (`change`), a catalog model's name, context window, max
// output and reasoning are overridden there, each field reset on its own (`setOverride`, `null` removes it); a custom
// model says "Added here" and is removed; "+ Add model" adds one by id, name, API and limits (`setModel`). Anything
// else of a model goes through Edit as JSON. Back in a step returns to the same filtered list.

import { Button, Form, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ArrowBackIcon,
	CheckRow,
	ConfirmPopover,
	ErrorLine,
	ExpandLessIcon,
	InputRow,
	NeurologyIcon,
	type Owned,
	PickRow,
	RowList,
	RowNote,
	RowSheet,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RouteChoice } from "./config-sheets.tsx";
import { COMPATIBLE_APIS, type ModelId, type ModelInfo, type ModelView, type ProviderConfigView } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { modelSearch } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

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

type Editor = { kind: "model"; model: ModelId } | { kind: "add" };

/** Keep a browsable list on the Settings page: the first sheet is the only history step in a stack. */
export function ConfiguredModelsRow({
	models,
	providerName,
	inspect,
	change,
	route,
}: {
	readonly models: readonly ModelInfo[];
	readonly providerName: string;
	readonly inspect: ModelInspect | undefined;
	readonly change: ModelChange | undefined;
	readonly route: RouteChoice;
}) {
	const { t } = useMessages(messages);
	const [expanded, setExpanded] = useState(false);
	const [editor, setEditor] = useState<Editor>();
	const list = useRef<HTMLLIElement>(null);

	const opener = useRef<HTMLElement | null>(null);
	useLayoutEffect(() => {
		if (editor !== undefined || opener.current === null) return;
		const target = opener.current;
		opener.current = null;
		if (target.isConnected) target.focus();
		else list.current?.focus();
	}, [editor]);
	const open = (next: Editor) => {
		opener.current =
			next.kind === "model"
				? (list.current?.querySelector<HTMLElement>(`[data-providers-model="${CSS.escape(next.model)}"]`) ?? null)
				: (list.current?.querySelector<HTMLElement>("[data-providers-add-model]") ?? null);
		setEditor(next);
	};
	const overview = (
		<ValueRow
			data={{ "data-providers-models-open": "" }}
			label={t("models")}
			onChoose={() => setExpanded(true)}
			value={String(models.length)}
		/>
	);
	if (!expanded) return overview;
	// A list without any detail or creation steps is already a single task (including managed Radius).
	if (inspect === undefined)
		return (
			<>
				{overview}
				<RowSheet
					Icon={NeurologyIcon}
					title={t("models")}
					line={providerName}
					data={{ "data-providers-models-sheet": "" }}
					onClose={() => setExpanded(false)}
				>
					{() => <ModelList models={models} providerName={providerName} />}
				</RowSheet>
			</>
		);
	return (
		<>
			<ActionRow
				Icon={ExpandLessIcon}
				label={t("hideModels")}
				data={{ "data-providers-models-hide": "" }}
				onChoose={() => setExpanded(false)}
			/>
			<li className={styles.models} ref={list} tabIndex={-1} data-providers-models-list="">
				<ModelList
					models={models}
					providerName={providerName}
					onChoose={(model) => open({ kind: "model", model })}
				/>
				{change === undefined ? null : (
					<RowList>
						<ActionRow
							data={{ "data-providers-add-model": "" }}
							label={t("addModel")}
							onChoose={() => open({ kind: "add" })}
						/>
					</RowList>
				)}
			</li>
			{editor === undefined ? null : (
				<RowSheet
					Icon={NeurologyIcon}
					title={
						editor.kind === "add"
							? t("addModel")
							: (models.find(({ model }) => model === editor.model)?.name ?? editor.model)
					}
					line={providerName}
					data={{ "data-providers-models-sheet": "" }}
					onClose={() => setEditor(undefined)}
				>
					{({ close }) => (
						<Stack align="stretch" gap="small">
							<div>
								<Button
									hierarchy="tertiary"
									iconStart={<ArrowBackIcon />}
									data-providers-models-back
									onClick={close}
								>
									{t("models")}
								</Button>
							</div>
							{editor.kind === "model" ? (
								<ModelSheet change={change} inspect={inspect} model={editor.model} onRemoved={close} />
							) : change === undefined ? null : (
								<AddModel change={change} route={route} onDone={close} />
							)}
						</Stack>
					)}
				</RowSheet>
			)}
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
		<Stack align="stretch" gap="small">
			{query !== "" || models.length >= SEARCH_FROM ? (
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
	const reasoning = useAction(change);
	const [view, setView] = useState<ModelView>();
	const latest = useRef(0);
	const { overlap } = reading;
	useEffect(() => {
		let current = true;
		void overlap((ctx) => inspect.model({ model }, ctx)).then((result) => {
			if (current && result.kind === "done") setView(result.value);
		});
		return () => {
			current = false;
		};
	}, [inspect, model, overlap]);
	if (view === undefined)
		return reading.error === undefined ? <RowNote>{t("loading")}</RowNote> : <ErrorLine text={reading.error} />;

	// Two fields can save independently. Only the read following the last completed write can replace a newer view.
	const save =
		change === undefined || view.custom
			? undefined
			: async (patch: Record<string, unknown>, ctx: Context) => {
					await change.setOverride({ model, patch }, ctx);
					const request = ++latest.current;
					const next = await inspect.model({ model }, ctx);
					if (request === latest.current) setView(next);
				};
	const setReasoning =
		save === undefined
			? undefined
			: (on: boolean | null) => {
					const value = on === view.catalog?.reasoning ? null : on;
					void reasoning.run((ctx) => save({ reasoning: value }, ctx));
				};
	return (
		<Stack align="stretch" data-providers-model-sheet={view.custom ? "custom" : "catalog"} gap="small">
			{view.custom ? <RowNote>{t("addedHere")}</RowNote> : null}
			<RowList>
				{FIELDS.map(({ field, label, kind }) => (
					<FieldRow
						key={field}
						catalog={view.catalog?.[field]}
						value={view.effective[field]}
						field={field}
						kind={kind}
						label={t(label)}
						change={change}
						save={save}
					/>
				))}
				<SwitchRow
					checked={view.effective.reasoning}
					data={{ "data-providers-model-reasoning": view.effective.reasoning ? "on" : "off" }}
					description={defaultLine(view.catalog?.reasoning, view.effective.reasoning, (v) => t("defaultValue", v))}
					label={t("fieldReasoning")}
					disabled={reasoning.pending}
					onChange={setReasoning}
				/>
				{setReasoning !== undefined &&
				view.catalog !== null &&
				view.catalog.reasoning !== view.effective.reasoning ? (
					<ActionRow
						data={{ "data-providers-model-reset": "reasoning" }}
						disabled={reasoning.pending}
						label={t("resetReasoning")}
						onChoose={() => setReasoning(null)}
					/>
				) : null}
				<ValueRow label={t("api")} value={view.effective.api} />
				<ValueRow label={t("fieldInput")} value={view.effective.input.join(", ")} />
			</RowList>
			<ErrorLine text={reasoning.error} />
			{view.custom && change !== undefined ? (
				<Stack align="end">
					<ConfirmPopover
						title={t("removeModel")}
						act={t("removeModel")}
						text={t("removeModelHint", view.effective.name)}
						trigger={
							<Button hierarchy="secondary" semantic="negative" data-providers-model-remove>
								{t("removeModel")}
							</Button>
						}
						onConfirm={async (ctx) => {
							await change.setModel({ model, definition: null }, ctx);
							if (!ctx.abortSignal?.aborted) onRemoved();
						}}
					/>
				</Stack>
			) : null}
		</Stack>
	);
}

/** "Default: …" under a value an override changed (none for a custom model). */
function defaultLine(catalog: unknown, effective: unknown, said: (value: string) => string): string | undefined {
	return catalog === undefined || catalog === effective ? undefined : said(String(catalog));
}

/** A single field commit. Keep a refused draft and any typing that arrived while the previous save was out. */
function FieldRow({
	field,
	label,
	kind,
	value,
	catalog,
	change,
	save,
}: {
	readonly field: (typeof FIELDS)[number]["field"];
	readonly kind: (typeof FIELDS)[number]["kind"];
	readonly label: string;
	readonly value: string | number;
	readonly catalog: string | number | undefined;
	readonly change: ModelChange | undefined;
	readonly save: ((patch: Record<string, unknown>, context: Context) => Promise<void>) | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(change);
	const [draft, setDraft] = useState<string>();
	const description = defaultLine(catalog, value, (v) => t("defaultValue", v));
	const data = { "data-providers-model-field": field };
	if (save === undefined)
		return <ValueRow data={data} description={description} label={label} value={String(value)} />;
	const shown = draft ?? String(value);
	const typed = kind === "number" ? Number(shown) : shown.trim();
	const problem =
		kind === "number"
			? !Number.isSafeInteger(typed) || Number(shown) <= 0
				? t("positiveInteger")
				: undefined
			: typed === ""
				? t("requiredName")
				: undefined;
	const dirty = draft !== undefined && typed !== value;
	const commit = async (next: string | number | null) => {
		if (action.pending || (next !== null && (!dirty || problem !== undefined))) return;
		const done = await action.run((ctx) => save({ [field]: next === catalog ? null : next }, ctx));
		if (done.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<>
			<InputRow
				data={data}
				description={description}
				label={label}
				value={shown}
				onChange={setDraft}
				onSubmit={() => void commit(typed)}
				end={
					dirty ? (
						<Button
							data-providers-model-save={field}
							disabled={problem !== undefined}
							pending={action.pending}
							onClick={() => void commit(typed)}
						>
							{t("save")}
						</Button>
					) : catalog !== undefined && catalog !== value ? (
						<Button
							data-providers-model-reset={field}
							hierarchy="secondary"
							pending={action.pending}
							onClick={() => void commit(null)}
						>
							{t("reset")}
						</Button>
					) : undefined
				}
			/>
			{problem !== undefined || action.error !== undefined ? (
				<li>
					<ErrorLine text={problem ?? action.error} />
				</li>
			) : null}
		</>
	);
}

/**
 * "+ Add model": a custom model by its id, name, API (the provider's or its connection's unless one is chosen: a model
 * that names none keeps the route and so the key), context window, max output, reasoning, whether it takes images and
 * its prices per million tokens. A number that isn't one holds Add with a line saying so.
 */
function AddModel({
	change,
	route,
	onDone,
}: {
	readonly change: ModelChange;
	readonly route: RouteChoice;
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
		if (action.pending || model === "" || parsed === undefined) return;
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
		<Form aria-label={t("addModel")} onFormSubmit={() => void add()}>
			<Stack align="stretch" gap="small" inert={action.pending}>
				<RowList>
					<InputRow
						data={{ "data-providers-new-model-id": "" }}
						label={t("fieldId")}
						onChange={setId}
						value={id}
					/>
					<InputRow label={t("fieldName")} onChange={setName} value={name} />
					{route === "compatible" ? (
						<PickRow
							data={{ "data-providers-new-model-api": api }}
							label={t("api")}
							onPick={setApi}
							presentation="dropdown"
							options={[
								{ value: "", label: t("apiInherited") },
								...COMPATIBLE_APIS.map((value) => ({ value, label: value })),
							]}
							value={api}
						/>
					) : route === "fixed" ? null : (
						<InputRow label={t("api")} onChange={setApi} placeholder={t("providerDefault")} value={api} />
					)}
					{numberRow("contextWindow", t("fieldContextWindow"))}
					{numberRow("maxTokens", t("fieldMaxTokens"))}
					<CheckRow checked={reasoning} label={t("fieldReasoning")} onChange={setReasoning} />
					<CheckRow checked={images} label={t("fieldImages")} onChange={setImages} />
				</RowList>
				<RowNote>{t("pricesHint")}</RowNote>
				<RowList>
					{numberRow("input", t("priceInput"))}
					{numberRow("output", t("priceOutput"))}
					{numberRow("cacheRead", t("priceCacheRead"))}
					{numberRow("cacheWrite", t("priceCacheWrite"))}
				</RowList>
				{parsed === undefined ? <RowNote>{t("checkNumbers")}</RowNote> : null}
				<ErrorLine text={action.error} />
				<Stack align="end">
					<Button
						data-providers-new-model-add=""
						disabled={id.trim() === "" || parsed === undefined}
						pending={action.pending}
						type="submit"
					>
						{t("addModel")}
					</Button>
				</Stack>
			</Stack>
		</Form>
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
		if (!Number.isFinite(value) || value < 0 || (limit && (value === 0 || !Number.isSafeInteger(value))))
			return undefined;
		found[field] = value;
	}
	return found;
}
