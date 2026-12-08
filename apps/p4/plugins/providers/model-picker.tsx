// The model picker (target §18; its token `ModelPicker` in `/v1/web`), the one wherever a model is chosen, in Ramiz's
// look from p3's max-roam: a group of two triggers named for themselves, the model ("Claude Sonnet (Anthropic)") and,
// for a reasoning model or one not offered, the thinking level; field triggers in a form, ghost ones in a toolbar (the
// composer's footer). The model's list is a search over the models grouped by model provider (`model-list.ts`), a check
// at the end of the chosen one; on a wide viewport a popover, on a phone a full-screen sheet (Back closes it first).
// As settings rows (`"rows"`), the two are a "Model" row and a "Thinking" row, each value at the row's end with a ›,
// a press anywhere on the row opening its list. With `onNone` the model's list offers "No model" first.
// The thinking level's list is a popover at both widths. A model picked keeps the level, a level keeps the model;
// picking the choice there is changes nothing. Without `onChange` the choice is plain text; while `models` is
// `undefined`, a skeleton; a `value` no longer offered shows marked (with no models at all, as plain text); no models
// and no choice: the no-models line. The model trigger owns its sheet, so the sheet and its history entry go with it
// when nothing is left to pick.

import { Button, Dropdown, SearchableDropdown, Skeleton, Text } from "@earendil-works/elanor-react";
import { type ModelChoice, ModelProviderV1, THINKING_LEVELS, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddThing,
	CheckIcon,
	ChevronRightIcon,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	usePopup,
	useSheet,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, type Ref, useImperativeHandle, useMemo, useState } from "react";
import type { ModelInfo, ProviderRows } from "./contract.ts";
import type { ModelPickerHandle, ModelPickerProps, ModelPickerVariant } from "./contract.web.ts";
import * as Look from "./dropdown.tsx";
import { messages } from "./messages.ts";
import {
	groupedModels,
	type ListedModel,
	listedProviders,
	type ModelGroup,
	rankedModels,
	recentProviders,
	usedProvider,
} from "./model-list.ts";
import styles from "./model-picker.module.css";
import { useReturnFocus, useReturnFocusAfter } from "./return-focus.ts";
import { searchWords } from "./search.ts";
import * as Search from "./searchable-dropdown.tsx";

/** A thinking level (the harness's). */
type ThinkingLevel = ModelChoice["thinking"];

/** The level a model picked starts with when the choice had none. */
const DEFAULT_LEVEL: ThinkingLevel = "medium";

/** The model chosen among the rows, with its provider's name. */
type Chosen = { readonly providerName: string; readonly model: ModelInfo };

/** The picker: see the file's head (the component behind `ModelPicker`'s token). */
export function ModelPickerView({
	models,
	value,
	onChange,
	onNone,
	returnFocus,
	variant = "field",
	addProvidersAt,
	ref,
}: ModelPickerProps) {
	const { t } = useMessages(messages);
	if (models === undefined) {
		return (
			<Group state="loading" variant={variant}>
				<Skeleton>{t("loadingModels")}</Skeleton>
			</Group>
		);
	}
	// No models (no providers, or providers whose accounts offer none): read only, an empty choice says so and a choice
	// made still shows, marked not available; a picker that can change opens all the same, its list saying there are
	// none, with the way to add a model provider.
	const offered = models.some((row) => row.models.length !== 0);
	if (!offered && value === null && onChange === undefined)
		return <Text data-providers-picker="none">{t("noProviders")}</Text>;
	const chosen = value === null ? undefined : find(models, value);
	if (variant === "rows")
		return <Rows chosen={chosen} models={models} onChange={onChange} onNone={onNone} value={value} />;
	if (onChange === undefined) {
		return (
			<Group state="read" variant={variant}>
				<span className={styles.model}>
					<ModelLabel chosen={chosen} none={t("noModel")} value={value} />
				</span>
				{value !== null && levelsShown(chosen) ? <span className={styles.thinking}>{value.thinking}</span> : null}
			</Group>
		);
	}
	return (
		<Group state="pick" variant={variant}>
			<PickModel
				addProvidersAt={addProvidersAt}
				chosen={chosen}
				handle={ref}
				models={models}
				onChange={onChange}
				onNone={onNone}
				returnFocus={returnFocus}
				value={value}
				variant={variant}
			/>
			{value !== null && levelsShown(chosen) ? (
				<PickLevel onChange={onChange} returnFocus={returnFocus} value={value} variant={variant} />
			) : null}
		</Group>
	);
}

/**
 * The picker as settings rows: "Model" and, for a reasoning model or one not offered, "Thinking", each its value at the
 * end; changeable, the value is its list's trigger, stretched over the row.
 */
function Rows({
	models,
	value,
	chosen,
	onChange,
	onNone,
}: {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly chosen: Chosen | undefined;
	readonly onChange: ((choice: ModelChoice) => void) | undefined;
	readonly onNone: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const level = value !== null && levelsShown(chosen);
	if (onChange === undefined)
		return (
			<>
				<ValueRow label={t("model")} value={<ModelLabel chosen={chosen} none={t("noModel")} value={value} />} />
				{level ? <ValueRow label={t("thinking")} value={value.thinking} /> : null}
			</>
		);
	return (
		<>
			<ValueRow
				control={
					<PickModel
						addProvidersAt={undefined}
						chosen={chosen}
						handle={undefined}
						models={models}
						onChange={onChange}
						onNone={onNone}
						returnFocus={undefined}
						value={value}
						variant="rows"
					/>
				}
				label={t("model")}
			/>
			{level ? (
				<ValueRow
					control={<PickLevel onChange={onChange} returnFocus={undefined} value={value} variant="rows" />}
					label={t("thinking")}
				/>
			) : null}
		</>
	);
}

/**
 * The picker's group (a `fieldset`), named "Model": its controls carry their own names (model, thinking level, search),
 * so a caller captions it and never wraps it as a field's one control (a field would lend both triggers its id and
 * label).
 */
function Group({
	state,
	variant,
	children,
}: {
	readonly state: "loading" | "read" | "pick";
	readonly variant: ModelPickerVariant;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<fieldset
			aria-label={t("model")}
			className={styles.picker}
			data-providers-picker={state}
			data-providers-variant={variant}
		>
			{children}
		</fieldset>
	);
}

/** The model `choice` names among `models`, with its provider's name; `undefined`: not offered. */
function find(models: readonly ProviderRows[], choice: ModelChoice): Chosen | undefined {
	const row = models.find(({ provider }) => provider === choice.provider);
	const model = row?.models.find((info) => info.model === choice.model);
	return row === undefined || model === undefined ? undefined : { providerName: row.providerName, model };
}

/** Whether a choice has a thinking level to show: its model reasons, or is not offered (nothing says it doesn't). */
function levelsShown(chosen: Chosen | undefined): boolean {
	return chosen === undefined || chosen.model.reasoning;
}

/** The model's text: its name and its provider's, `none` for no choice, or the id of a model not offered, marked. */
function ModelLabel({
	value,
	chosen,
	none,
}: {
	readonly value: ModelChoice | null;
	readonly chosen: Chosen | undefined;
	readonly none: string;
}) {
	const { t } = useMessages(messages);
	if (value === null) return <span className={styles.modelName}>{none}</span>;
	if (chosen === undefined) {
		return (
			<span className={styles.modelLabel} data-providers-gone="">
				<WarningIcon aria-label={t("notAvailable")} />
				<span className={styles.modelName}>{value.model}</span>
				<span className={styles.modelProvider}>{t("notAvailable")}</span>
			</span>
		);
	}
	return (
		<span className={styles.modelLabel}>
			<span className={styles.modelName}>{chosen.model.name}</span>
			<span className={styles.modelProvider}>({chosen.providerName})</span>
		</span>
	);
}

/**
 * Elanor's trigger variant and density for the picker's: a form's field, or a toolbar's compact ghost; a row's value
 * its own class besides (`styles.row`: the row's look, stretched over the row).
 */
function triggerLook(variant: ModelPickerVariant) {
	return variant === "field"
		? ({ variant: "default", density: "default" } as const)
		: ({ variant: "ghost", density: "compact" } as const);
}

/** The model picker's sheet on a phone. */
const MODELS_SHEET = "models";

/**
 * The model's trigger and list: a popover on a wide viewport, a sheet on a phone with the same search and rows (a
 * second root, the list inline in the sheet). It owns the sheet: unmounted (nothing left to pick, the picker
 * read-only), the open sheet ends with it and gives its history entry back.
 */
function PickModel({
	models,
	value,
	chosen,
	onChange,
	onNone,
	returnFocus,
	variant,
	addProvidersAt,
	handle,
}: {
	readonly onNone: (() => void) | undefined;
	readonly addProvidersAt: WorkspaceId | undefined;
	readonly handle: Ref<ModelPickerHandle> | undefined;
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly chosen: Chosen | undefined;
	readonly onChange: (choice: ModelChoice) => void;
	readonly returnFocus: (() => void) | undefined;
	readonly variant: ModelPickerVariant;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const focus = useReturnFocus(returnFocus);
	const sheetOpen = sheet.isOpen(MODELS_SHEET);
	useReturnFocusAfter(sheetOpen, returnFocus);
	const { root, shown, opened } = useModelList(models, value, (next) => {
		// The model chosen already, picked again, only closes the list: nothing changes, nothing is written.
		const same = value !== null && value.provider === next.provider && value.model === next.info.model;
		if (!same)
			onChange({ provider: next.provider, model: next.info.model, thinking: value?.thinking ?? DEFAULT_LEVEL });
		usedProvider(next.provider);
		if (sheet.isOpen(MODELS_SHEET)) sheet.close();
		if (!same) focus.picked(t("pickedModel", next.info.name, next.providerName));
	});
	// An open sheet stays a sheet across a rotation: its entry is in the history, so Back must find it shown.
	const inSheet = narrow || sheetOpen;
	// Opened from elsewhere, as its trigger's press opens it.
	useImperativeHandle(
		handle,
		() => ({
			open: () => {
				opened();
				if (inSheet) sheet.open(MODELS_SHEET);
				else popup.onOpenChange(true);
			},
		}),
		[opened, inSheet, sheet, popup],
	);
	// The add sheet for a model provider, asked from an empty list: the list closes first (its sheet's entry goes back).
	const [adding, setAdding] = useState(false);
	const offered = models.some((row) => row.models.length !== 0);
	// "No model", picked: the list closes as after a model's pick.
	const none =
		onNone === undefined
			? undefined
			: {
					chosen: value === null,
					pick: () => {
						if (value !== null) onNone();
						if (sheet.isOpen(MODELS_SHEET)) sheet.close();
						popup.onOpenChange(false);
					},
				};
	const add =
		offered || addProvidersAt === undefined
			? undefined
			: () => {
					if (sheet.isOpen(MODELS_SHEET)) sheet.close();
					popup.onOpenChange(false);
					setAdding(true);
				};
	return (
		<>
			<SearchableDropdown.Root
				{...root}
				// In a sheet the trigger's root never opens its own popup: its press opens the sheet.
				open={inSheet ? false : popup.open}
				onOpenChange={(open, details) => {
					if (open) opened();
					if (inSheet) {
						if (open) sheet.open(MODELS_SHEET);
						return;
					}
					popup.onOpenChange(open);
					if (!open) focus.closed(details.reason);
				}}
			>
				<SearchableDropdown.Trigger
					{...triggerLook(variant)}
					aria-label={t("model")}
					className={variant === "rows" ? styles.row : styles.model}
					data-providers-model-trigger=""
					ref={focus.trigger}
				>
					<ModelLabel chosen={chosen} none={t("chooseModel")} value={value} />
					{/* A ▾ in a toolbar too: a ghost trigger must read as a control, not as text; a row's ›. */}
					{variant === "rows" ? <ChevronRightIcon className={styles.rowChevron} /> : <SearchableDropdown.Icon />}
				</SearchableDropdown.Trigger>
				{inSheet ? null : (
					<SearchableDropdown.Portal>
						<Search.Positioner>
							<Search.Popup
								aria-label={t("chooseModel")}
								data-providers-models=""
								finalFocus={focus.finalFocus}
								ref={focus.popup}
							>
								<ModelList {...shown} add={add} none={none} offered={offered} />
							</Search.Popup>
						</Search.Positioner>
					</SearchableDropdown.Portal>
				)}
			</SearchableDropdown.Root>
			{sheetOpen ? (
				<SheetFrame onClose={sheet.close} title={t("chooseModel")}>
					<SearchableDropdown.Root
						{...root}
						inline
						open
						onOpenChange={(open) => {
							if (!open && sheet.isOpen(MODELS_SHEET)) sheet.close();
						}}
					>
						<div className={styles.sheet} data-providers-models="">
							<ModelList {...shown} add={add} none={none} offered={offered} />
						</div>
					</SearchableDropdown.Root>
				</SheetFrame>
			) : null}
			{adding && addProvidersAt !== undefined ? (
				<AddThing
					kind={ModelProviderV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={addProvidersAt}
				/>
			) : null}
		</>
	);
}

/** What `ModelList` shows: the groups, or while searching the models found. */
type Shown = {
	readonly groups: readonly ModelGroup[];
	readonly found: readonly ListedModel[];
	readonly searching: boolean;
};

/**
 * The model list's state: `root`, the props both of its roots share (the trigger's, and on a phone the sheet's), which
 * hand a pick to `picked` (Base UI's, also of the model selected already); `shown`, what the list shows; `opened`,
 * called as a list opens: it starts with an empty search, the providers ordered by the device's latest picks. The rows'
 * words are folded once per change of `models`; a keystroke folds only the query.
 */
function useModelList(
	models: readonly ProviderRows[],
	value: ModelChoice | null,
	picked: (model: ListedModel) => void,
) {
	const [query, setQuery] = useState("");
	// Read from the device's storage when a list opens, not on every render.
	const [recent, setRecent] = useState(recentProviders);
	const listed = useMemo(() => listedProviders(models), [models]);
	const current = value?.provider;
	const groups = useMemo(() => groupedModels(listed, recent, current), [listed, recent, current]);
	const all = useMemo(() => groups.flatMap((group) => group.models), [groups]);
	const typed = useMemo(() => searchWords(query), [query]);
	const searching = typed.length > 0;
	const found = useMemo(() => (searching ? rankedModels(groups, typed) : all), [searching, groups, typed, all]);
	const selected = useMemo(
		() =>
			value === null
				? null
				: (all.find((each) => each.provider === value.provider && each.info.model === value.model) ?? null),
		[all, value],
	);
	const root = {
		items: all,
		// Base UI's filter decides only whether an item matches, not the order: the search hands its ranked results.
		filteredItems: found,
		isItemEqualToValue: sameModel,
		itemToStringLabel: nameOf,
		// Enter takes the first result while typing, until another is highlighted.
		autoHighlight: true,
		onInputValueChange: setQuery,
		value: selected,
		onValueChange: (next: ListedModel | null) => {
			if (next !== null) picked(next);
		},
	};
	const opened = () => {
		setQuery("");
		setRecent(recentProviders());
	};
	return { root, shown: { groups, found, searching } satisfies Shown, opened };
}

/** Two listed models are the same choice: one provider's one model. */
function sameModel(item: ListedModel, value: ListedModel): boolean {
	return item.provider === value.provider && item.info.model === value.info.model;
}

/** A listed model's text, for the list's accessible names. */
function nameOf(item: ListedModel): string {
	return item.info.name;
}

/** The search, and the models: grouped before anything is typed, ranked with their provider's name while searching. */
function ModelList({
	groups,
	found,
	searching,
	offered,
	add,
	none,
}: Shown & {
	readonly offered: boolean;
	readonly add: (() => void) | undefined;
	/** "No model" first, checked while chosen. */
	readonly none: { readonly chosen: boolean; readonly pick: () => void } | undefined;
}) {
	const { t } = useMessages(messages);
	if (!offered)
		return (
			<div className={styles.none} data-providers-no-models="">
				<Text>{t("noModelsHere")}</Text>
				{add === undefined ? null : (
					<Button data-providers-add-provider="" hierarchy="secondary" onClick={add}>
						{t("addProvider")}
					</Button>
				)}
			</div>
		);
	return (
		<>
			<Search.InputGroup>
				<Search.Input aria-label={t("search")} data-providers-search="" placeholder={t("search")} />
			</Search.InputGroup>
			{none === undefined ? null : (
				<button className={styles.noModel} data-providers-no-model="" onClick={none.pick} type="button">
					{t("noModelRow")}
					{none.chosen ? <CheckIcon /> : null}
				</button>
			)}
			<Search.Empty>{t("noneFound")}</Search.Empty>
			<Search.List>
				{searching
					? found.map((each) => <ModelRow key={each.key} model={each} provider={each.providerName} />)
					: groups.map((group) => (
							<SearchableDropdown.Group data-providers-group={group.provider} key={group.provider}>
								<SearchableDropdown.GroupLabel>{group.providerName}</SearchableDropdown.GroupLabel>
								{group.models.map((each) => (
									<ModelRow key={each.key} model={each} />
								))}
							</SearchableDropdown.Group>
						))}
			</Search.List>
		</>
	);
}

/**
 * A model's row: its name, its provider's name after it where given (a search's results), the check. Memoized: its
 * model is the same object for as long as the rows are, so a keystroke renders only the rows that came or went.
 */
const ModelRow = memo(function ModelRow({
	model,
	provider,
}: {
	readonly model: ListedModel;
	readonly provider?: string;
}) {
	return (
		<Search.Item data-providers-model={model.info.model} value={model}>
			{model.info.name}
			{provider === undefined ? null : <span className={styles.provider}>{provider}</span>}
			<Look.ItemCheck />
		</Search.Item>
	);
});

/**
 * The thinking level's trigger and list, a popover at both widths; the level there is, picked again, changes nothing.
 */
function PickLevel({
	value,
	onChange,
	returnFocus,
	variant,
}: {
	readonly value: ModelChoice;
	readonly onChange: (choice: ModelChoice) => void;
	readonly returnFocus: (() => void) | undefined;
	readonly variant: ModelPickerVariant;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const focus = useReturnFocus(returnFocus);
	return (
		<Dropdown.Root
			value={value.thinking}
			open={popup.open}
			onOpenChange={(open, details) => {
				popup.onOpenChange(open);
				if (!open) focus.closed(details.reason);
			}}
			onValueChange={(next) => {
				if (next === null || next === value.thinking) return;
				onChange({ ...value, thinking: next });
				focus.picked(t("pickedLevel", next));
			}}
		>
			<Dropdown.Trigger
				{...triggerLook(variant)}
				aria-label={t("thinkingLevel")}
				className={variant === "rows" ? styles.row : styles.thinking}
				data-providers-thinking=""
				ref={focus.trigger}
			>
				<Dropdown.Value />
				{/* A ▾ in a toolbar too, as the model's trigger; a row's ›. */}
				{variant === "rows" ? <ChevronRightIcon className={styles.rowChevron} /> : <Dropdown.Icon />}
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Look.Positioner>
					<Look.Popup data-providers-levels="" finalFocus={focus.finalFocus} ref={focus.popup}>
						<Look.List>
							{THINKING_LEVELS.map((level) => (
								<Look.Item data-providers-level={level} key={level} value={level}>
									{level}
									<Look.ItemCheck />
								</Look.Item>
							))}
						</Look.List>
					</Look.Popup>
				</Look.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
