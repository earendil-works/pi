// The model picker (target §18; its token `ModelPicker` in `/v1/web`), the one wherever a model is chosen, in Ramiz's
// look from p3's max-roam: two ghost triggers, the model ("Claude Sonnet (Anthropic)") and, for a reasoning model or
// one not offered, the thinking level. The model's list is a search over the models grouped by model provider
// (`model-list.ts`), a check at the end of the chosen one; on a wide viewport a popover, on a phone a full-screen sheet
// (Back closes it first). The thinking level's list is a popover at both widths. A model picked keeps the level, a level
// keeps the model. Without `onChange` the choice is plain text; while `models` is `undefined`, a skeleton; a `value`
// no longer offered shows marked (with no models at all, as plain text); no models and no choice: the no-models line.
// The model trigger owns its sheet, so the sheet and its history entry go with it when nothing is left to pick.

import { Dropdown, SearchableDropdown, Skeleton, Text } from "@earendil-works/elanor-react";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/p4/v1";
import { SheetFrame, useMessages, useNarrowViewport, usePopup, useSheet, WarningIcon } from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import type { ModelInfo, ProviderRows } from "./contract.ts";
import type { ModelPickerProps } from "./contract.web.ts";
import * as Look from "./dropdown.tsx";
import { messages } from "./messages.ts";
import {
	groupedModels,
	isSearch,
	type ListedModel,
	type ModelGroup,
	rankedModels,
	recentProviders,
	usedProvider,
} from "./model-list.ts";
import styles from "./model-picker.module.css";
import { useReturnFocus, useReturnFocusAfter } from "./return-focus.ts";
import * as Search from "./searchable-dropdown.tsx";

/** A thinking level (the harness's). */
type ThinkingLevel = ModelChoice["thinking"];

/** The level a model picked starts with when the choice had none. */
const DEFAULT_LEVEL: ThinkingLevel = "medium";

/** The model chosen among the rows, with its provider's name. */
type Chosen = { readonly providerName: string; readonly model: ModelInfo };

/** The picker: see the file's head (the component behind `ModelPicker`'s token). */
export function ModelPickerView({ models, value, onChange, returnFocus }: ModelPickerProps) {
	const { t } = useMessages(messages);
	if (models === undefined) {
		return (
			<span className={styles.picker} data-providers-picker="loading">
				<Skeleton>{t("loadingModels")}</Skeleton>
			</span>
		);
	}
	// No models (no providers, or providers whose accounts offer none): an empty choice says so; a choice made still
	// shows, marked not available, with nothing to pick from.
	const offered = models.some((row) => row.models.length !== 0);
	if (!offered && value === null) return <Text data-providers-picker="none">{t("noProviders")}</Text>;
	const chosen = value === null ? undefined : find(models, value);
	if (onChange === undefined || !offered) {
		return (
			<span className={styles.picker} data-providers-picker="read">
				<span className={styles.model}>
					<ModelLabel chosen={chosen} value={value} />
				</span>
				{value !== null && levelsShown(chosen) ? <span className={styles.thinking}>{value.thinking}</span> : null}
			</span>
		);
	}
	return (
		<span className={styles.picker} data-providers-picker="pick">
			<PickModel chosen={chosen} models={models} onChange={onChange} returnFocus={returnFocus} value={value} />
			{value !== null && levelsShown(chosen) ? (
				<PickLevel onChange={onChange} returnFocus={returnFocus} value={value} />
			) : null}
		</span>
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

/** The model's text: its name and its provider's, "Choose a model", or the id of a model not offered, marked. */
function ModelLabel({ value, chosen }: { readonly value: ModelChoice | null; readonly chosen: Chosen | undefined }) {
	const { t } = useMessages(messages);
	if (value === null) return <span className={styles.modelName}>{t("chooseModel")}</span>;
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
	returnFocus,
}: {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly chosen: Chosen | undefined;
	readonly onChange: (choice: ModelChoice) => void;
	readonly returnFocus: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	const focus = useReturnFocus(returnFocus);
	const sheetOpen = sheet.isOpen(MODELS_SHEET);
	useReturnFocusAfter(sheetOpen, returnFocus);
	const { root, shown, opened } = useModelList(models, value, (next) => {
		onChange({ provider: next.provider, model: next.info.model, thinking: value?.thinking ?? DEFAULT_LEVEL });
		usedProvider(next.provider);
		if (sheet.isOpen(MODELS_SHEET)) sheet.close();
		focus.picked(t("pickedModel", next.info.name, next.providerName));
	});
	// An open sheet stays a sheet across a rotation: its entry is in the history, so Back must find it shown.
	const inSheet = narrow || sheetOpen;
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
					aria-label={t("model")}
					className={styles.model}
					data-providers-model-trigger=""
					density="compact"
					ref={focus.trigger}
					variant="ghost"
				>
					<ModelLabel chosen={chosen} value={value} />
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
								<ModelList {...shown} />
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
							<ModelList {...shown} />
						</div>
					</SearchableDropdown.Root>
				</SheetFrame>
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
 * hand a pick to `picked`; `shown`, what the list shows; `opened`, called as a list opens: it starts with an empty
 * search, the providers ordered by the device's latest picks.
 */
function useModelList(
	models: readonly ProviderRows[],
	value: ModelChoice | null,
	picked: (model: ListedModel) => void,
) {
	const [query, setQuery] = useState("");
	// Read from the device's storage when a list opens, not on every render.
	const [recent, setRecent] = useState(recentProviders);
	const current = value?.provider;
	const groups = useMemo(() => groupedModels(models, recent, current), [models, recent, current]);
	const all = useMemo(() => groups.flatMap((group) => group.models), [groups]);
	const searching = isSearch(query);
	const found = useMemo(() => (searching ? rankedModels(groups, query) : all), [searching, groups, query, all]);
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
function ModelList({ groups, found, searching }: Shown) {
	const { t } = useMessages(messages);
	return (
		<>
			<Search.InputGroup>
				<Search.Input aria-label={t("search")} data-providers-search="" placeholder={t("search")} />
			</Search.InputGroup>
			<Search.Empty>{t("noneFound")}</Search.Empty>
			<Search.List>
				{searching
					? found.map((each) => (
							<Search.Item data-providers-model={each.info.model} key={each.key} value={each}>
								{each.info.name}
								<span className={styles.provider}>{each.providerName}</span>
								<Look.ItemCheck />
							</Search.Item>
						))
					: groups.map((group) => (
							<SearchableDropdown.Group data-providers-group={group.provider} key={group.provider}>
								<SearchableDropdown.GroupLabel>{group.providerName}</SearchableDropdown.GroupLabel>
								{group.models.map((each) => (
									<Search.Item data-providers-model={each.info.model} key={each.key} value={each}>
										{each.info.name}
										<Look.ItemCheck />
									</Search.Item>
								))}
							</SearchableDropdown.Group>
						))}
			</Search.List>
		</>
	);
}

/** The thinking level's trigger and list, a popover at both widths. */
function PickLevel({
	value,
	onChange,
	returnFocus,
}: {
	readonly value: ModelChoice;
	readonly onChange: (choice: ModelChoice) => void;
	readonly returnFocus: (() => void) | undefined;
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
				if (next === null) return;
				onChange({ ...value, thinking: next });
				focus.picked(t("pickedLevel", next));
			}}
		>
			<Dropdown.Trigger
				aria-label={t("thinkingLevel")}
				className={styles.thinking}
				data-providers-thinking=""
				density="compact"
				ref={focus.trigger}
				variant="ghost"
			>
				<Dropdown.Value />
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
