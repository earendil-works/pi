// The providers plugin's page contract (`@earendil-works/p4/v1/web/providers`, target §14, §18): the model picker's
// token and a model provider's models row (`ModelsRow`, any kind's Settings part); their components are the web
// facet's (`model-picker.tsx`, `model-provider-settings.tsx`), so a live apply changes them on every open page; the
// hooks that feed the picker, and whether a model can answer (`modelOffer`) with what a host says above its field
// when none can (`useModelNotice`). `useSessionModels(workspace, agents)` holds the provider list of some agents
// in a workspace (a session's own, or a new session's there) and each listed provider's `ModelProviderModels` through
// the page's held objects (one hold per provider for the page, shared across sessions and components), and answers the
// rows in the list's order, each named as the list names it (`SessionModels.names`: its thing's name), `undefined`
// while loading or denied.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { plugin, type ReadData, useHeld, useHeldEach, useMessages } from "@earendil-works/p4/v1/web";
import { type Ref as ReactRef, useMemo, useState } from "react";
import { type ModelInfo, type ProviderId, type ProviderRows, SessionModels } from "./contract.ts";
import { messages } from "./messages.ts";
import { modelOffer } from "./model-offer.ts";
import { ModelProviderModels } from "./own.ts";

/** The plugin's names on the page: its component tokens. */
const providersWeb = plugin("pi.providers");

/**
 * The model picker's look: `"field"`, Elanor's field triggers in a group, for a form; `"ghost"`, compact ghost triggers
 * as the toolbar's own parts (no group: the toolbar, a flex row such as the composer's footer, lays them out);
 * `"rows"`, settings rows ("Model" and "Thinking", each a row of a `RowList` whose press opens its list).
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
	/** Opens the model's list, as a press of its trigger does (its popover). */
	readonly open: () => void;
};

/**
 * The model picker (`model-picker.tsx`): the model and its thinking level, each a trigger naming itself and opening a
 * list, the models searched and grouped by model provider. In a form, a group named "Model", which a caller captions
 * and never makes a field's one control; in a toolbar (`"ghost"`), the toolbar's own parts (see `variant`).
 */
export const ModelPicker = providersWeb.component<ModelPickerProps>("model-picker");

/** What `ModelsRow` takes: a model provider's models (its `info.models`) and its provider's name (`info.providerName`). */
export type ModelsRowProps = { readonly models: readonly ModelInfo[]; readonly providerName: string };

/**
 * A model provider's models in its Settings part, as the built-in kinds show them: one row, "Models 16 ›", opening the
 * list in a sheet (searched by name when it is long). A row: placed in a `RowList`; any model provider kind's.
 */
export const ModelsRow = providersWeb.component<ModelsRowProps>("models-row");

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
 * The models some agents in `workspace` may use, as the picker takes them: `own`, the session `workspace`'s own agents;
 * `new`, a new session's agents there. `undefined` while loading, denied or no longer let in (nothing of an earlier
 * answer stays); a provider joining later is left out until its models are in (`useRows`).
 */
export function useSessionModels(
	workspace: WorkspaceId | undefined,
	agents: "own" | "new",
): readonly ProviderRows[] | undefined {
	const params = useMemo(() => (workspace === undefined ? undefined : { workspace, agents }), [workspace, agents]);
	const hold = useHeld(SessionModels, params, LIST);
	return useRows(hold.kind === "ready" ? hold.held.data : undefined, params);
}

/** What `useSessionModels` reads of the list: its providers, their names and whether it is complete. */
const LIST = ["providers", "names", "complete"] as const;

/** What each provider's hold reads: its name and its models (the first answer carries them). */
const MODELS = ["providerName", "models"] as const;

/** No providers. */
const NONE: readonly ProviderId[] = [];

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
	const providers = list?.providers ?? NONE;
	const names = list?.names;
	const params = useMemo(() => providers.map((provider) => ({ provider })), [providers]);
	const holds = useHeldEach(ModelProviderModels, params, MODELS);
	const complete = list?.complete === true;
	const settled = holds.every((hold) => hold.kind !== "loading");
	// The session models whose rows were answered once: a later load leaves out the provider it loads.
	const [answered, setAnswered] = useState<object | undefined>(undefined);
	if (complete && settled && answered !== of) setAnswered(of);
	const shown = (complete && settled) || answered === of;
	return useMemo(() => {
		if (!shown || names === undefined) return undefined;
		const rows: ProviderRows[] = [];
		for (const [at, provider] of providers.entries()) {
			const hold = holds[at];
			if (hold?.kind !== "ready") continue;
			const { providerName, models } = hold.held.data;
			// Named as the server names its row: the thing's name, else its provider's.
			rows.push({ provider, name: names[provider] ?? providerName, providerName, models: models.rows });
		}
		return rows;
	}, [shown, names, providers, holds]);
}
