// The providers plugin's page contract (`@earendil-works/pi-roam/v1/web/providers`, target §14, §18).
// Its tokens' components are the web facet's, so a live apply changes them on every open page. `useSessionModels`
// holds each provider's `ModelProviderModels` once for the page, shared across sessions and components, and answers a
// hold's states, so a reader says a refusal or a failure instead of waiting for good. `firstOffered` is the one rule for
// the model a new session uses while Session defaults name none.

import type { Context, KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	type CommandResult,
	type PreHold,
	plugin,
	type ReadData,
	useHeld,
	useHeldEach,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type Ref as ReactRef, useMemo, useState } from "react";
import {
	type ListedProvider,
	type ModelInfo,
	type ModelsRefreshedAt,
	type PromptCache,
	type PromptCacheChange,
	type ProviderId,
	type ProviderRows,
	SessionModels,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { modelOffer } from "./model-offer.ts";
import { ModelProviderModels } from "./own.ts";

/** The model a new session uses while Session defaults name none: the first offered, at the medium level. */
export { firstOffered } from "./first-offered.ts";
/** A model choice as a text names it: its model's name and the thinking level it runs at. */
export { shownChoice } from "./thinking-levels.ts";

/** The plugin's names on the page: its component tokens. */
const providersWeb = plugin("pi.providers");

/**
 * The model picker's look: `"field"`, Elanor's field triggers in a group, for a form; `"ghost"`, compact ghost triggers
 * with no ▾ as the toolbar's own parts (no group: the toolbar, a flex row such as the composer's footer, lays them
 * out); `"rows"`, settings rows in a `RowList`: Model opens a searchable drawer on a phone, a popover on a desktop;
 * Thinking opens a short dropdown at both widths.
 */
export type ModelPickerVariant = "field" | "ghost" | "rows";

/**
 * What the picker takes: the model providers' rows (`undefined` while loading), the choice, how to change it, where the
 * focus goes once a list closes, and its triggers' look.
 */
export type ModelPickerProps = {
	readonly models: readonly ProviderRows[] | undefined;
	readonly value: ModelChoice | null;
	/** Without it the choice is plain text. */
	readonly onChange?: (choice: ModelChoice) => void;
	/** With it the model's list offers "No model" first (the choice `null`, checked while chosen), its pick here. */
	readonly onNone?: () => void;
	/**
	 * Where the focus goes when a list closes (a pick, Escape, its trigger) instead of the trigger, the new value
	 * announced from the trigger (a composer's text; give it only off a touch screen, where focusing a text raises the
	 * keyboard).
	 */
	readonly returnFocus?: () => void;
	/**
	 * `"field"` (the default) in a form, `"ghost"` in a toolbar (the composer's footer), `"rows"` in a settings list
	 * (the picker is its rows: the caller places it in a `RowList`). With no model offered and nothing chosen, a
	 * picker that can change the choice still opens, its list saying there are none, and a read-only ghost picker draws
	 * nothing; a ghost picker shows a choice no longer offered plainly: its host says why above its field
	 * (`useModelNotice`).
	 */
	readonly variant?: ModelPickerVariant;
	/**
	 * Where a list with no models offers "Add a model provider" (the add sheet there, narrowed to model providers);
	 * without it that list only says there are none.
	 */
	readonly addProvidersAt?: WorkspaceId;
	/** Receives the picker's handle while it can change the choice (to open its list from elsewhere). */
	readonly ref?: ReactRef<ModelPickerHandle> | undefined;
};

/** What a placing view can do with a picker that can change the choice. */
export type ModelPickerHandle = {
	/**
	 * Opens the model's list as a press of its trigger does (its popover); on a touch screen as a tap does, its search
	 * not focused (it would raise the keyboard).
	 */
	readonly open: () => void;
};

/**
 * The model picker (`model-picker.tsx`): the model and its thinking level, each a trigger naming itself and opening a
 * list, the models searched and grouped by model provider. In a form, a group named "Model", which a caller captions
 * and never makes a field's one control; in a toolbar (`"ghost"`), the toolbar's own parts (see `variant`). It offers the
 * thinking levels the chosen model runs at (every one for a model not offered) and shows the one the choice runs at,
 * which may not be the choice's own: a model picked keeps the choice's level, only a level picked changes it.
 */
export const ModelPicker = providersWeb.component<ModelPickerProps>("model-picker");

/**
 * What `ProviderMark` takes: the provider thing's kind (whose mark it draws), its name (its first letter is the mark of a
 * kind with no logo or icon of its own; omitted: the built-in kind's name), whether the mark is read out under that
 * name, and its size.
 */
export type ProviderMarkProps = {
	readonly kind: KindName;
	readonly name?: string;
	/** Read out as an image named `name`; omitted, the mark is hidden from assistive tech (its name stands beside it). */
	readonly labelled?: boolean;
	/** A CSS length, its width and height; omitted, the place's `--provider-mark-size`, else the icon size. */
	readonly size?: string;
};

/**
 * A model provider's mark by its kind (`provider-marks.tsx`): a built-in kind's logo, single-colour in the text colour
 * where it stands (models.dev's logos, vendored), OpenRouter's glyph in its grape (its cloud colourway on dark), the
 * built-in `radius` type Radius's symbol as the Radius plugin offers it (`RadiusMark`, `/v1/web/radius`); another
 * plugin's kind the icon its plugin registered for it (the Radius plugin's models provider: Radius's symbol); else the
 * first letter of its name, in the same box.
 */
export const ProviderMark = providersWeb.component<ProviderMarkProps>("provider-mark");

/**
 * What `ModelCommands` takes: the choice its holder can change (`value`), the models (`undefined` while loading), and
 * how the holder takes a change (`onChange`, as the picker's: the composer's shows at once).
 */
export type ModelCommandsProps = {
	readonly models: readonly ProviderRows[] | undefined;
	readonly value: ModelChoice | null;
	readonly onChange: (choice: ModelChoice) => void;
};

/**
 * The menu's Change model… and Thinking level… (target §21, "Commands and keys") for a model choice its holder can
 * change, rendered where the choice is held while it can be changed (a session's composer with Configure, the start
 * screen), handled in the holder's command scope: each a page of the choices the picker offers, the current one
 * checked, a pick going to `onChange`; Thinking level… only while the model reasons. Draws nothing.
 */
export const ModelCommands = providersWeb.component<ModelCommandsProps>("model-commands");

/**
 * What `ModelChoices` takes: the models, the choice to check, and what a pick of another model does (its choice keeping
 * `value`'s thinking level, else the picker's first one), answering as a menu pick does (a call's promise: its refusal
 * reaches the base's failure notice).
 */
export type ModelChoicesProps = {
	readonly models: readonly ProviderRows[];
	readonly value: ModelChoice | null;
	readonly onPick: (choice: ModelChoice) => CommandResult;
};

/**
 * The models as a command menu page's choices (`CommandGroup`s of `CommandItem`s, filtered by the menu's query):
 * grouped and ordered as the picker's list before anything is typed, ranked as its search while the query has words,
 * the current one checked.
 */
export const ModelChoices = providersWeb.component<ModelChoicesProps>("model-choices");

/**
 * What `ThinkingChoices` takes: the models (`undefined` while they load), the choice whose thinking level to change,
 * and what a pick of another level does (the choice with that level), answering as a menu pick does.
 */
export type ThinkingChoicesProps = {
	readonly models: readonly ProviderRows[] | undefined;
	readonly value: ModelChoice | null;
	readonly onPick: (choice: ModelChoice) => CommandResult;
};

/**
 * The thinking levels the choice's model runs at (every one while the models load, and for a model not offered) as a
 * command menu page's choices (a `CommandGroup` of `CommandItem`s, filtered by the menu's query), the one the choice
 * runs at checked, as `ModelPicker` shows it; while the choice's model doesn't reason, or there is no choice, a group
 * saying so and no choice.
 */
export const ThinkingChoices = providersWeb.component<ThinkingChoicesProps>("thinking-choices");

/** What `ModelsRow` takes: a model provider's models (its `models` list's rows) and its provider's name. */
export type ModelsRowProps = { readonly models: readonly ModelInfo[]; readonly providerName: string };

/**
 * A model provider's models in its Settings part, as the built-in kinds show them: one row, "Models 16 ›", opening the
 * list in a sheet (searched by name when it is long). A row: placed in a `RowList`; any model provider kind's.
 */
export const ModelsRow = providersWeb.component<ModelsRowProps>("models-row");

/**
 * What `ModelsRefreshedRow` takes: when a model provider's models were last refreshed (its `modelsRefreshedAt`), and
 * its Refresh for a reader with Manage (none: no button): `run` starts a refresh, `pending` while one is out. The
 * caller runs the refresh in an action of its own and shows its failure where its part says.
 */
export type ModelsRefreshedRowProps = {
	readonly refreshedAt: ModelsRefreshedAt;
	readonly refresh?: { readonly run: () => void; readonly pending: boolean };
};

/**
 * When a model provider's models were last refreshed, as the built-in kinds show it: a row, "Models last refreshed
 * Dec 14, 2026, 2:03 PM" (or "Not yet"), with `refresh` a "Refresh models" row under it; nothing for models without a
 * live catalog (`none`). Rows: placed in a `RowList`; any model provider kind's.
 */
export const ModelsRefreshedRow = providersWeb.component<ModelsRefreshedRowProps>("models-refreshed-row");

/**
 * What `PromptCacheSettings` takes: the model provider (its thing's id), its prompt cache settings, and its
 * `setPromptCache` (none: shown read-only, for a reader without Manage or a part shown read-only).
 */
export type PromptCacheSettingsProps = {
	readonly provider: ProviderId;
	readonly promptCache: PromptCache;
	readonly set: ((change: PromptCacheChange, context: Context) => Promise<PromptCache>) | undefined;
};

/**
 * A model provider's prompt cache settings in its Settings part (`ModelProvider`'s `promptCache`), shown only while
 * its models have prompt cache tiers (pi-ai's `model.promptCache`, as the server reads them from the provider's
 * definitions): a heading, then "Cache retention  Short (5 minutes) ›" (pi-ai's tiers, each with the lifetimes its
 * models give it) and the "Keep cache warm" switch, each changed at once; the refusal under them. Any model provider
 * kind's Settings part renders it.
 */
export const PromptCacheSettings = providersWeb.component<PromptCacheSettingsProps>("prompt-cache-settings");

/**
 * What a host says above its field when `choice` can't answer among `models` (Max's Composer spec: a notice about a
 * state, no ×, gone with the state): no model offered here, or the choice no longer offered, and that messages get no
 * answer until that changes; `undefined` while either loads, or while the choice is offered or one can be chosen.
 */
export function useModelNotice(
	models: readonly ProviderRows[] | undefined,
	choice: ModelChoice | null | undefined,
): string | undefined {
	const { t } = useMessages(messages);
	if (models === undefined || choice === undefined) return undefined;
	if (choice === null) return modelOffer(models, null) === "none" ? t("noModelsNotice", t("noProviders")) : undefined;
	return modelOffer(models, choice) === "gone" ? t("modelGone", choice.model) : undefined;
}

/**
 * The models some agents in `workspace` may use, as a hold's states: loading; not given (`unavailable`, its words: the
 * host's, else ours); failed (its words); ready with the rows, as the picker takes them. `own`, the session
 * `workspace`'s own agents; `new`, a new session's agents there. A provider joining later is left out until its models
 * are in (`useRows`).
 */
export type SessionModelsHold =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly rows: readonly ProviderRows[] };

/** The models some agents in `workspace` may use (see `SessionModelsHold`). */
export function useSessionModels(workspace: WorkspaceId | undefined, agents: "own" | "new"): SessionModelsHold {
	const { t } = useMessages(messages);
	const params = useMemo(() => (workspace === undefined ? undefined : { workspace, agents }), [workspace, agents]);
	const hold = useHeld(SessionModels, params, LIST);
	const rows = useRows(hold.kind === "ready" ? hold.held.data : undefined, params);
	const why = hold.kind === "unavailable" ? (hold.why ?? t("modelsUnavailable")) : undefined;
	const error = hold.kind === "failed" ? hold.error : undefined;
	return useMemo((): SessionModelsHold => {
		if (why !== undefined) return { kind: "unavailable", why };
		if (error !== undefined) return { kind: "failed", error };
		return rows === undefined ? LOADING : { kind: "ready", rows };
	}, [why, error, rows]);
}

const LOADING = { kind: "loading" } as const;

/**
 * Holds ahead (`preHold`) the models offered at `workspace` to `agents`, as `useSessionModels` holds them (its params
 * and its read set, so its first answer carries the providers): a screen about to show a model picker there.
 */
export function preHoldSessionModels(preHold: PreHold, workspace: WorkspaceId, agents: "own" | "new"): void {
	preHold(SessionModels, { workspace, agents }, LIST);
}

/** What `useSessionModels` reads of the list: the providers with their names, and whether it is complete. */
const LIST = ["listed", "complete"] as const;

/** What each provider's hold reads: its name and its models (the first answer carries them). */
const MODELS = ["providerName", "models"] as const;

/** No providers. */
const NONE: readonly ListedProvider[] = [];

/**
 * The rows of the providers `list` (of the session models `of`) names: `undefined` until it is complete and every
 * provider's hold has answered; then the ready providers' rows, a provider gone or refused left out. A provider joining
 * later is left out while its hold loads, and while the server's list is incomplete again (it loads the new provider's
 * rows), so the rows shown stay (an open model list stays open) and it comes in once ready.
 */
function useRows(
	list: ReadData<typeof SessionModels, typeof LIST> | undefined,
	of: object | undefined,
): readonly ProviderRows[] | undefined {
	const listed = list?.listed.rows ?? NONE;
	const params = useMemo(() => listed.map(({ provider }) => ({ provider })), [listed]);
	const holds = useHeldEach(ModelProviderModels, params, MODELS);
	const complete = list?.complete === true;
	const settled = holds.every((hold) => hold.kind !== "loading");
	// The session models whose rows were answered once: a later load leaves out the provider it loads.
	const [answered, setAnswered] = useState<object | undefined>(undefined);
	if (complete && settled && answered !== of) setAnswered(of);
	const shown = (complete && settled) || answered === of;
	return useMemo(() => {
		if (!shown) return undefined;
		const rows: ProviderRows[] = [];
		for (const [at, { provider, name }] of listed.entries()) {
			const hold = holds[at];
			if (hold?.kind !== "ready") continue;
			const { providerName, models } = hold.held.data;
			rows.push({ provider, name, providerName, models: models.rows });
		}
		return rows;
	}, [shown, listed, holds]);
}
