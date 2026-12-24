// The model picker (target §18; its token `ModelPicker` in `/v1/web/providers`), the one wherever a model is chosen.
// Elanor's searchable list in a phone Settings drawer, a searchable dropdown elsewhere. Only the popover takes focus
// in search, and not on a touch screen, where it would raise the keyboard. A provider is named by its row's `name`
// ("Personal Radius" and "Radius" apart, though both are Radius). A ghost trigger has no ▾ (Max's Composer spec,
// its footer's pickers): its fill under the pointer says it is a control.

import {
	Button,
	Dropdown,
	type DropdownTriggerProps,
	SearchableDropdown,
	type SearchableDropdownTriggerProps,
	Skeleton,
	Text,
} from "@earendil-works/elanor-react";
import { map, num, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import {
	AddThing,
	CheckIcon,
	RowSheet,
	SmartToyIcon,
	slotOf,
	useHost,
	useMessages,
	useNarrowViewport,
	usePopup,
	ValueRow,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import {
	memo,
	type ReactNode,
	type Ref,
	useCallback,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import type { ProviderId, ProviderRows } from "./contract.ts";
import { ModelProvider } from "./contract.ts";
import type { ModelPickerHandle, ModelPickerProps, ModelPickerVariant } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { groupedModels, type ListedModel, listedProviders, type ModelGroup, rankedModels } from "./model-list.ts";
import { modelOffer, type OfferedModel, offeredModel } from "./model-offer.ts";
import styles from "./model-picker.module.css";
import { useReturnFocus } from "./return-focus.ts";
import { levelRunAt, levelsShown, offeredLevels } from "./thinking-levels.ts";
import { providersWeb } from "./web-plugin.ts";

/** The level a model picked starts with when the choice had none (the menu's Change model… too). */
export const DEFAULT_LEVEL: ThinkingLevel = "medium";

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
				{variant === "ghost" ? <GhostLoading /> : <FieldLoading />}
			</Group>
		);
	}
	// No models (no providers, or providers whose accounts offer none): read only, an empty choice says so (in a toolbar
	// nothing: the composer says it above its field) and a choice made still shows; a picker that can change opens all
	// the same, its list saying there are none, with the way to add a model provider.
	if (modelOffer(models, value) === "none" && onChange === undefined) {
		return variant === "ghost" ? null : <Text data-providers-picker="none">{t("noProviders")}</Text>;
	}
	const chosen = value === null ? undefined : offeredModel(models, value);
	if (variant === "rows")
		return <Rows chosen={chosen} models={models} onChange={onChange} onNone={onNone} value={value} />;
	if (onChange === undefined) {
		return (
			<Group state="read" variant={variant}>
				<span className={`${partClass("model", variant)} ${styles.text}`} data-providers-picker="read">
					<ModelLabel chosen={chosen} none={t("noModel")} value={value} variant={variant} />
				</span>
				{value !== null && levelsShown(chosen) ? (
					<span className={`${partClass("thinking", variant)} ${styles.text}`} data-providers-picker="read">
						<LevelText level={levelRunAt(value.thinking, chosen)} />
					</span>
				) : null}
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
				<PickLevel chosen={chosen} onChange={onChange} returnFocus={returnFocus} value={value} variant={variant} />
			) : null}
		</Group>
	);
}

/**
 * The picker as settings rows: "Model" and, for a reasoning model or one not offered, "Thinking", each its value at the
 * end. On phones the searchable list opens in a drawer; Thinking stays a short dropdown.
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
	readonly chosen: OfferedModel | undefined;
	readonly onChange: ((choice: ModelChoice) => void) | undefined;
	readonly onNone: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const level = value !== null && levelsShown(chosen);
	if (onChange === undefined)
		return (
			<>
				<ValueRow
					label={t("model")}
					value={<ModelLabel chosen={chosen} none={t("noModel")} value={value} variant="rows" />}
				/>
				{level ? <ValueRow label={t("thinking")} value={levelRunAt(value.thinking, chosen)} /> : null}
			</>
		);
	return (
		<>
			<EditableModel chosen={chosen} models={models} onChange={onChange} onNone={onNone} value={value} />
			{level ? (
				<ValueRow
					control={
						<PickLevel chosen={chosen} onChange={onChange} returnFocus={undefined} value={value} variant="rows" />
					}
					label={t("thinking")}
				/>
			) : null}
		</>
	);
}

/** A model choice that can change, in a sheet or a popover. */
type ModelSelection = {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly onChange: (choice: ModelChoice) => void;
	readonly onNone: (() => void) | undefined;
};

/** An open sheet stays visible as a modal on widening. Read-only rows unmount its owner, closing it. */
function EditableModel(props: ModelSelection & { readonly chosen: OfferedModel | undefined }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	const desktop = useRef<HTMLButtonElement>(null);
	const wasOpen = useRef(false);
	// On widening, dismissal replaces the button the sheet would focus with the desktop trigger.
	useLayoutEffect(() => {
		if (wasOpen.current && !open) desktop.current?.focus({ preventScroll: true });
		wasOpen.current = open;
	}, [open]);
	if (!narrow && !open)
		return <ValueRow label={t("model")} control={<PickModel {...props} rowTrigger={desktop} variant="rows" />} />;
	return (
		<>
			<ValueRow
				label={t("model")}
				data={{ "data-providers-model-trigger": "", "data-providers-picker": "pick" }}
				onChoose={() => setOpen(true)}
				value={<ModelLabel chosen={props.chosen} none={t("chooseModel")} value={props.value} variant="rows" />}
			/>
			{open ? <SheetModels {...props} onClose={() => setOpen(false)} /> : null}
		</>
	);
}

/** Keep the query above the frame: on widening the Settings bottom drawer becomes a modal. */
function SheetModels({
	onClose,
	chosen,
	...selection
}: ModelSelection & { readonly chosen: OfferedModel | undefined; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { choices, query } = useModelList(selection);
	// Fit a short list on open, but don't move search down each time a keystroke leaves fewer results.
	const body = useRef<HTMLDivElement>(null);
	const [height, setHeight] = useState<number>();
	return (
		<RowSheet
			Icon={SmartToyIcon}
			title={t("model")}
			line={<ModelLabel chosen={chosen} none={t("noModel")} value={selection.value} variant="rows" />}
			onClose={onClose}
		>
			{({ close }) => {
				const { root, shown } = choices(close);
				return (
					<div
						className={styles.sheet}
						data-providers-models=""
						ref={body}
						style={{ blockSize: shown.searching ? height : undefined }}
					>
						<SearchableDropdown.Root
							{...root}
							inline
							open
							inputValue={query}
							onInputValueChange={(next) => {
								if (!shown.searching) setHeight(body.current?.offsetHeight);
								root.onInputValueChange(next);
							}}
						>
							<ModelList {...shown} add={undefined} />
						</SearchableDropdown.Root>
					</div>
				);
			}}
		</RowSheet>
	);
}

/**
 * The picker's parts together. In a form, a group (a `fieldset`) named "Model": its controls carry their own names
 * (model, thinking level, search), so a caller captions it and never wraps it as a field's one control (a field would
 * lend both triggers its id and label). In a toolbar, the parts alone: the toolbar lays them out, as the composer's
 * footer does its controls (Elanor's gaps between them, its cut when narrow). Each part carries its state too
 * (`data-providers-picker`), which is the one mark a toolbar's picker has.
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
	if (variant === "ghost") return children;
	return (
		<fieldset
			aria-busy={state === "loading" ? true : undefined}
			aria-label={t("model")}
			className={styles.picker}
			data-providers-picker={state}
		>
			{children}
		</fieldset>
	);
}

/**
 * A part's classes: the model's or the thinking level's and its look's (`field`, `ghost`), or a settings row's value.
 *
 */
function partClass(part: "model" | "thinking", variant: ModelPickerVariant): string {
	return variant === "rows" ? styles.row : `${styles[part]} ${styles[variant]}`;
}

const NO_ITEMS: readonly never[] = [];

/**
 * A toolbar's triggers while the models load, so the row keeps its height; inert (nothing to open yet, nothing to
 * read). A ghost trigger has no fill: a skeleton for its text, as Max's spec shows.
 */
function GhostLoading() {
	const { t } = useMessages(messages);
	return (
		<>
			<SearchableDropdown.Root items={NO_ITEMS}>
				<ModelTrigger data-providers-picker="loading" inert variant="ghost">
					<Skeleton>{t("modelSkeleton")}</Skeleton>
				</ModelTrigger>
			</SearchableDropdown.Root>
			<Dropdown.Root>
				<LevelTrigger data-providers-picker="loading" inert variant="ghost">
					<Skeleton>{DEFAULT_LEVEL}</Skeleton>
				</LevelTrigger>
			</Dropdown.Root>
		</>
	);
}

/**
 * A form's triggers while the models load, so the row keeps its height; inert. A text skeleton would not show on a
 * field trigger's fill, which is the skeleton's own colour: a skeleton over the whole trigger, as Elanor's Skeleton
 * covers a control.
 */
function FieldLoading() {
	const { t } = useMessages(messages);
	return (
		<>
			<SearchableDropdown.Root items={NO_ITEMS}>
				<Skeleton className={styles.model}>
					<ModelTrigger data-providers-picker="loading" inert variant="field">
						<span>{t("modelSkeleton")}</span>
					</ModelTrigger>
				</Skeleton>
			</SearchableDropdown.Root>
			<Dropdown.Root>
				<Skeleton className={styles.thinking}>
					<LevelTrigger data-providers-picker="loading" inert variant="field">
						<span>{DEFAULT_LEVEL}</span>
					</LevelTrigger>
				</Skeleton>
			</Dropdown.Root>
		</>
	);
}

/** The model's trigger in `variant`'s look, its text `children`: the one to pick with and the loading one. */
function ModelTrigger({
	variant,
	children,
	...props
}: Omit<SearchableDropdownTriggerProps, "className" | "variant" | "density"> & {
	readonly variant: ModelPickerVariant;
}) {
	return (
		<SearchableDropdown.Trigger {...props} {...triggerLook(variant)} className={partClass("model", variant)}>
			{children}
			{variant === "ghost" ? null : <SearchableDropdown.Icon />}
		</SearchableDropdown.Trigger>
	);
}

/** The thinking level's trigger in `variant`'s look, its text `children`: the one to pick with and the loading one. */
function LevelTrigger({
	variant,
	children,
	...props
}: Omit<DropdownTriggerProps, "className" | "variant" | "density"> & { readonly variant: ModelPickerVariant }) {
	return (
		<Dropdown.Trigger {...props} {...triggerLook(variant)} className={partClass("thinking", variant)}>
			{children}
			{variant === "ghost" ? null : <Dropdown.Icon />}
		</Dropdown.Trigger>
	);
}

/** The levels a narrow toolbar shortens (`LevelText`); the others are short already. */
const SHORT_LEVELS: Partial<Record<ThinkingLevel, string>> = { minimal: "min", medium: "med" };

/**
 * A chosen thinking level's text: its name, and in a narrow toolbar (a phone's composer, `model-picker.module.css`) its
 * short form where it has one. The lists and the trigger's name keep the full names.
 */
function LevelText({ level }: { readonly level: ThinkingLevel }) {
	const short = SHORT_LEVELS[level];
	if (short === undefined) return level;
	return (
		<>
			<span className={styles.levelFull}>{level}</span>
			<span className={styles.levelShort}>{short}</span>
		</>
	);
}

/**
 * The model's text: its name and its provider's (left out in a narrow toolbar: `model-picker.module.css`), `none` for
 * no choice, or the id of a model not offered: in a form marked so; in a toolbar plain, the composer saying above its
 * field why it gets no answer.
 */
function ModelLabel({
	value,
	chosen,
	none,
	variant,
}: {
	readonly value: ModelChoice | null;
	readonly chosen: OfferedModel | undefined;
	readonly none: string;
	readonly variant: ModelPickerVariant;
}) {
	const { t } = useMessages(messages);
	if (value === null) return <ModelName>{none}</ModelName>;
	if (chosen === undefined && variant === "ghost") return <ModelName>{value.model}</ModelName>;
	if (chosen === undefined) {
		return (
			<span className={styles.modelLabel} data-providers-gone="">
				<WarningIcon aria-label={t("notAvailable")} />
				<ModelName>{value.model}</ModelName>
				<span className={styles.notAvailable}>{t("notAvailable")}</span>
			</span>
		);
	}
	return (
		<span className={variant === "rows" ? styles.rowLabel : styles.modelLabel}>
			<ModelName>{chosen.model.name}</ModelName>
			<span className={styles.modelProvider}>({chosen.providerLabel})</span>
		</span>
	);
}

/** A model's name (or the text in its place), cut short first. */
function ModelName({ children }: { readonly children: ReactNode }) {
	return (
		<span className={styles.modelName} data-providers-name="">
			{children}
		</span>
	);
}

/** Elanor's trigger variant and density for the picker's: a form's field, or a toolbar's (or a row's) compact ghost. */
function triggerLook(variant: ModelPickerVariant) {
	return variant === "field"
		? ({ variant: "default", density: "default" } as const)
		: ({ variant: "ghost", density: "compact" } as const);
}

/** A touch screen: where an open from code opens the model's list as a tap does, the search not focused. */
const TOUCH = "(pointer: coarse)";

/** The model's trigger and popover. A composer's handle may also open it as a tap does. */
function PickModel({
	chosen,
	returnFocus,
	variant,
	addProvidersAt,
	handle,
	rowTrigger,
	...selection
}: ModelSelection & {
	readonly chosen: OfferedModel | undefined;
	readonly variant: ModelPickerVariant;
	readonly returnFocus?: (() => void) | undefined;
	readonly addProvidersAt?: WorkspaceId | undefined;
	readonly handle?: Ref<ModelPickerHandle> | undefined;
	readonly rowTrigger?: Ref<HTMLButtonElement>;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const focus = useReturnFocus(returnFocus);
	const { choices, opened } = useModelList(selection);
	const { root, shown } = choices((next, changed) => {
		// Base UI closes on its own items. "No model" is a separate button.
		if (next === null) popup.onOpenChange(false);
		else if (changed) focus.picked(t("pickedModel", next.info.name, next.providerLabel));
	});
	// Base UI reads the pointer that pressed the trigger: after a tap it focuses the popup and keeps the focus there, so
	// the search, and with it a touch screen's keyboard, stays down. An open from code (the handle: a composer's Choose
	// model) has no press, and Base UI focuses the search; on a touch screen it opens as a tap does instead. Set by each
	// open.
	const [asTap, setAsTap] = useState(false);
	// Opened from elsewhere, as its trigger's press opens it.
	useImperativeHandle(
		handle,
		() => ({
			open: () => {
				setAsTap(matchMedia(TOUCH).matches);
				opened();
				popup.onOpenChange(true);
			},
		}),
		[opened, popup],
	);
	// The add sheet for a model provider, asked from an empty list: the list closes first.
	const [adding, setAdding] = useState(false);
	const add =
		shown.offered || addProvidersAt === undefined
			? undefined
			: () => {
					popup.onOpenChange(false);
					setAdding(true);
				};
	return (
		<>
			<SearchableDropdown.Root
				{...root}
				open={popup.open}
				onOpenChange={(open, details) => {
					// Base UI's own open: its rule for the pointer that opened it.
					if (open) {
						setAsTap(false);
						opened();
					}
					popup.onOpenChange(open, details);
					if (!open) focus.closed(details.reason);
				}}
			>
				<ModelTrigger
					aria-label={t("model")}
					data-providers-model-trigger=""
					data-providers-picker="pick"
					ref={rowTrigger ?? focus.trigger}
					variant={variant}
				>
					<ModelLabel chosen={chosen} none={t("chooseModel")} value={selection.value} variant={variant} />
				</ModelTrigger>
				<SearchableDropdown.Portal>
					<SearchableDropdown.Positioner>
						<SearchableDropdown.Popup
							aria-label={t("chooseModel")}
							data-providers-models=""
							finalFocus={focus.finalFocus}
							initialFocus={asTap ? focus.popup : undefined}
							// Base UI moves a focus on the popup into the search unless a tap opened it, and no prop tells it an
							// open from code counts as one: its escape hatch.
							onFocus={asTap ? (event) => event.preventBaseUIHandler() : undefined}
							ref={focus.popup}
						>
							<ModelList {...shown} add={add} />
						</SearchableDropdown.Popup>
					</SearchableDropdown.Positioner>
				</SearchableDropdown.Portal>
			</SearchableDropdown.Root>
			{adding && addProvidersAt !== undefined ? (
				<AddThing
					kind={ModelProvider}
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
	readonly offered: boolean;
	readonly none: { readonly chosen: boolean; readonly pick: () => void } | undefined;
};

/**
 * When a model of each provider was last chosen (ms) by the person on this device, by provider id: the picker's and the
 * menu's Change model… picks.
 */
export const RecentProviders = providersWeb.pageSlot("recent-providers", {
	initial: {},
	stored: { version: 1, schema: map(num()) },
});

/**
 * The model list's state: `choices` binds its owner's pick handler to the list and records the chosen provider
 * (`RecentProviders`). A reselect closes the list too, without writing the same choice again.
 * `opened`, called as the list opens: it starts with an empty search, the providers ordered by the person's latest
 * picks on this device. The rows' words are folded once per change of `models`, an unchanged model keeping its listed
 * object (so its memoized row doesn't render); a keystroke folds only the query.
 */
function useModelList({ models, value, onChange, onNone }: ModelSelection) {
	const [query, setQuery] = useState("");
	const chosen = slotOf(useHost(), RecentProviders);
	// Read when a list opens, not at each pick: the groups keep their order while the list is open. A list opened before
	// the page knows its person (`Me`) shows the order without the recent picks once (page.md, page slots).
	const [recent, setRecent] = useState(() => recentOf(chosen.read()));
	// Listed anew with each change of the rows, a model unchanged keeping its object: only its changed rows render.
	const [listing, setListing] = useState(() => ({ models, listed: listedProviders(models) }));
	// React renders again at once with the new listing, before anything of this render shows.
	if (listing.models !== models) setListing({ models, listed: listedProviders(models, listing.listed) });
	const { listed } = listing;
	const current = value?.provider;
	const groups = useMemo(() => groupedModels(listed, recent, current), [listed, recent, current]);
	const all = useMemo(() => groups.flatMap((group) => group.models), [groups]);
	const ranked = useMemo(() => rankedModels(groups, query), [groups, query]);
	const searching = ranked !== undefined;
	const found = ranked ?? all;
	const selected = useMemo(
		() =>
			value === null
				? null
				: (all.find((each) => each.provider === value.provider && each.info.model === value.model) ?? null),
		[all, value],
	);
	// Picking the current model again closes the list without writing.
	const pick = (next: ListedModel) => {
		const same = value !== null && value.provider === next.provider && value.model === next.info.model;
		if (!same)
			onChange({ provider: next.provider, model: next.info.model, thinking: value?.thinking ?? DEFAULT_LEVEL });
		return !same;
	};
	const offered = modelOffer(models, null) !== "none";
	// The sheet supplies its close only inside RowSheet. Keep the query and provider order above its frame.
	const choices = (picked: (model: ListedModel | null, changed: boolean) => void) => {
		const none =
			onNone === undefined
				? undefined
				: {
						chosen: value === null,
						pick: () => {
							if (value !== null) onNone();
							picked(null, value !== null);
						},
					};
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
				if (next === null) return;
				const changed = pick(next);
				picked(next, changed);
				chosen.set((before) => ({ ...before, [next.provider]: Date.now() }));
			},
		};
		return { root, shown: { groups, found, searching, offered, none } satisfies Shown };
	};
	// One function for the list's life: the picker's handle is built over it.
	const opened = useCallback(() => {
		setQuery("");
		setRecent(recentOf(chosen.read()));
	}, [chosen]);
	return { choices, opened, query };
}

/** `RecentProviders`' value as `groupedModels` reads it. */
export function recentOf(chosen: Readonly<Record<string, number>>): ReadonlyMap<ProviderId, number> {
	// The keys were written as provider ids by a pick; one that no longer names a provider matches none.
	return new Map(Object.entries(chosen) as [ProviderId, number][]);
}

/** Two listed models are the same choice: one provider's one model. */
function sameModel(item: ListedModel, value: ListedModel): boolean {
	return item.provider === value.provider && item.info.model === value.info.model;
}

/** A listed model's text, for the list's accessible names. */
function nameOf(item: ListedModel): string {
	return item.info.name;
}

/**
 * The search, and the models: grouped by provider before anything is typed, ranked while searching; each row names its
 * provider either way, since the list opens scrolled to the chosen row, its group's label out of sight.
 */
function ModelList({
	groups,
	found,
	searching,
	offered,
	add,
	none,
}: Shown & {
	readonly add: (() => void) | undefined;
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
			<SearchableDropdown.InputGroup>
				<SearchableDropdown.Input aria-label={t("search")} data-providers-search="" placeholder={t("search")} />
			</SearchableDropdown.InputGroup>
			{none === undefined ? null : (
				<button className={styles.noModel} data-providers-no-model="" onClick={none.pick} type="button">
					{t("noModelRow")}
					{none.chosen ? <CheckIcon /> : null}
				</button>
			)}
			<SearchableDropdown.Empty>{t("noneFound")}</SearchableDropdown.Empty>
			<SearchableDropdown.List aria-label={t("modelsTitle")}>
				{searching
					? found.map((each) => <ModelRow key={each.key} model={each} />)
					: groups.map((group) => (
							<SearchableDropdown.Group data-providers-group={group.provider} key={group.provider}>
								<SearchableDropdown.GroupLabel>{group.providerLabel}</SearchableDropdown.GroupLabel>
								{group.models.map((each) => (
									<ModelRow key={each.key} model={each} />
								))}
							</SearchableDropdown.Group>
						))}
			</SearchableDropdown.List>
		</>
	);
}

/**
 * A model's row: its name, its provider's name after it, the check. Memoized: its model is the same object for as long
 * as the rows are, so a keystroke renders only the rows that came or went.
 */
const ModelRow = memo(function ModelRow({ model }: { readonly model: ListedModel }) {
	return (
		<SearchableDropdown.Item className={styles.option} data-providers-model={model.info.model} value={model}>
			{model.info.name}
			<span className={styles.provider}>{model.providerLabel}</span>
			<SearchableDropdown.ItemIndicator data-providers-check="" />
		</SearchableDropdown.Item>
	);
});

/**
 * The thinking level's trigger and list, a popover at both widths: the levels the chosen model runs at, the one the
 * choice runs at shown and checked (`levelRunAt`; the choice keeps its own). The level shown, picked again, changes
 * nothing.
 */
function PickLevel({
	chosen,
	value,
	onChange,
	returnFocus,
	variant,
}: {
	readonly chosen: OfferedModel | undefined;
	readonly value: ModelChoice;
	readonly onChange: (choice: ModelChoice) => void;
	readonly returnFocus: (() => void) | undefined;
	readonly variant: ModelPickerVariant;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const focus = useReturnFocus(returnFocus);
	const shown = levelRunAt(value.thinking, chosen);
	return (
		<Dropdown.Root
			value={shown}
			open={popup.open}
			onOpenChange={(open, details) => {
				popup.onOpenChange(open, details);
				if (!open) focus.closed(details.reason);
			}}
			onValueChange={(next) => {
				if (next === null || next === shown) return;
				onChange({ ...value, thinking: next });
				focus.picked(t("pickedLevel", next));
			}}
		>
			<LevelTrigger
				aria-label={t("thinkingLevel")}
				data-providers-picker="pick"
				data-providers-thinking=""
				ref={focus.trigger}
				variant={variant}
			>
				<Dropdown.Value>{(level: ThinkingLevel) => <LevelText level={level} />}</Dropdown.Value>
			</LevelTrigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup data-providers-levels="" finalFocus={focus.finalFocus} ref={focus.popup}>
						<Dropdown.List>
							{offeredLevels(chosen).map((level) => (
								<Dropdown.Item data-providers-level={level} key={level} value={level}>
									<Dropdown.ItemText>{level}</Dropdown.ItemText>
									<Dropdown.ItemIndicator data-providers-check="" />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
