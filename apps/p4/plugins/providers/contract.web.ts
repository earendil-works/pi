// The providers plugin's page contract (target §14, §18; `/v1/web` re-exports it): the model picker's token (its
// component is the web facet's, `model-picker.tsx`, so a live apply changes it on every open page), the sign-in form's
// (`sign-in-form.tsx`: another plugin's sign-in shows it, an MCP server's), the hooks that feed the picker, and whether
// a model can answer (`modelOffer`, which the picker draws by) with what a host says above its field when none can
// (`useModelNotice`). `useSessionModels(session)` and `useNewSessionModels(workspace)` hold the session's or
// workspace's provider list and each listed provider's `ModelProviderModels` through the page's held objects (one hold
// per provider for the page, shared across sessions and components), and answer the rows in the list's order,
// `undefined` while loading or denied.

import type { Context, ModelChoice, Reference, ThingId, Watchable } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT, type SessionId, type WorkspaceId, withCancel } from "@earendil-works/p4/v1";
import { plugin, useHeld, useHeldAll, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { type Ref as ReactRef, useEffect, useMemo, useRef, useState } from "react";
import {
	type AttemptId,
	type FlowName,
	type ModelInfo,
	ModelProviderModels,
	NewSessionModels,
	type ProviderId,
	type ProviderRows,
	SessionModels,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's names on the page: its component tokens. */
const providersWeb = plugin("pi.providers");

/**
 * The model picker's look: `"field"`, Elanor's field triggers in a group, for a form; `"ghost"`, compact ghost triggers
 * as the toolbar's own parts (no group: the toolbar, a flex row such as the composer's footer, lays them out); `"rows"`,
 * settings rows ("Model" and "Thinking", each a row of a `RowList` whose press opens its list).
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

/**
 * What the sign-in form takes: the flow, the name its address step opens (a provider's, a server's), where a finished
 * attempt goes (and, with `onUndone`, that the attempt shown is no longer a finished one: another method picked, or one
 * started again), and for a sign-in for a thing (an MCP server's) the thing and how its attempt starts: through the
 * thing, whose tick decides (a page starts only a sign-in for no thing itself).
 */
export type SignInFormProps = {
	readonly flow: FlowName;
	readonly name: string;
	readonly onDone: (attempt: AttemptId) => void;
	readonly onUndone?: () => void;
	readonly forThing?: SignInForThing;
};

/** A sign-in for a thing: the thing, and its attempt's start by `method` through it. */
export type SignInForThing = {
	readonly thing: ThingId;
	readonly start: (method: string, context: Context) => Promise<AttemptId>;
};

/**
 * The sign-in form (`sign-in-form.tsx`): one flow's sign-in on the person's own page, as rows (the method, the address
 * to open, a question, progress). It starts the person's attempt, or resumes their running one of the flow and thing;
 * leaving it while the attempt runs cancels it. It hands the finished attempt's id to `onDone`, for a make or a sign-in
 * again (the credential stays on the server).
 */
export const SignInForm = providersWeb.component<SignInFormProps>("sign-in-form");

/** The model a choice names among the rows, with its provider's name. */
export type OfferedModel = { readonly providerName: string; readonly model: ModelInfo };

/** The model `choice` names among `models`, with its provider's name; `undefined`: not offered there. */
export function offeredModel(models: readonly ProviderRows[], choice: ModelChoice): OfferedModel | undefined {
	const row = models.find(({ provider }) => provider === choice.provider);
	const model = row?.models.find((info) => info.model === choice.model);
	return row === undefined || model === undefined ? undefined : { providerName: row.providerName, model };
}

/**
 * Whether the choice is offered: `"offered"` (the choice is offered, or nothing is chosen and some model is there to
 * choose), `"gone"` (the choice is no longer offered), `"none"` (nothing chosen, and no model offered at all).
 */
export type ModelOffer = "offered" | "gone" | "none";

/** Whether `choice` is offered among `models` (see `ModelOffer`). */
export function modelOffer(models: readonly ProviderRows[], choice: ModelChoice | null): ModelOffer {
	if (choice === null) return models.some((row) => row.models.length !== 0) ? "offered" : "none";
	return offeredModel(models, choice) === undefined ? "gone" : "offered";
}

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

/** The models session `session`'s agent may use, as the picker takes them; `undefined` while loading or denied. */
export function useSessionModels(session: SessionId | undefined): readonly ProviderRows[] | undefined {
	return useRows(useHeld(SessionModels, session === undefined ? undefined : { session }));
}

/** The models a new session's agents in `workspace` would get; `undefined` while loading or denied. */
export function useNewSessionModels(workspace: WorkspaceId | undefined): readonly ProviderRows[] | undefined {
	return useRows(useHeld(NewSessionModels, workspace === undefined ? undefined : { workspace }));
}

/** No providers. */
const NONE: readonly ProviderId[] = [];

/** One provider's name and rows as followed (each `undefined` until its first frame). */
type Followed = { readonly name: string | undefined; readonly models: readonly ModelInfo[] | undefined };

/** Each provider's hold names its models: the first answer carries them. */
const MODELS = { follow: ["models"] } as const;

/** The rows of the providers `list` names, once it is complete and each has its rows. */
function useRows(
	list: Reference<typeof SessionModels> | Reference<typeof NewSessionModels> | undefined,
): readonly ProviderRows[] | undefined {
	const providers = useWatch(list?.providers) ?? NONE;
	const complete = useWatch(list?.complete);
	const params = useMemo(() => providers.map((provider) => ({ provider })), [providers]);
	const refs = useHeldAll(ModelProviderModels, params, MODELS);
	const followed = useFollowed(refs);
	return useMemo(() => {
		if (complete !== true) return undefined;
		const rows: ProviderRows[] = [];
		for (const [at, provider] of providers.entries()) {
			const ref = refs[at];
			const now = ref === undefined ? undefined : followed.get(ref);
			if (now?.name === undefined || now.models === undefined) return undefined;
			rows.push({ provider, providerName: now.name, models: now.models as ModelInfo[] });
		}
		return rows;
	}, [complete, providers, refs, followed]);
}

/** A provider's `ModelProviderModels` as the page holds it. */
type Ref = Reference<typeof ModelProviderModels>;

/** No reference followed. */
const NOTHING_FOLLOWED: ReadonlyMap<Ref, Followed> = new Map();

/**
 * Each of `refs`' provider name and rows, followed while the component shows them (its rows are computed and sent only
 * while followed): a reference that stays keeps its watches, one that leaves is let go with what it showed, so the map
 * holds the current references only; a new map at each frame.
 */
function useFollowed(refs: readonly (Ref | undefined)[]): ReadonlyMap<Ref, Followed> {
	const [followed, setFollowed] = useState(NOTHING_FOLLOWED);
	// Each followed reference's watches' stop, across renders.
	const watches = useRef(new Map<Ref, () => void>());
	useEffect(() => {
		const current = new Set(refs.filter((ref) => ref !== undefined));
		for (const [ref, stop] of watches.current) {
			if (current.has(ref)) continue;
			stop();
			watches.current.delete(ref);
		}
		const set = (ref: Ref, change: Partial<Followed>) =>
			setFollowed((before) => {
				// A frame of a reference let go meanwhile shows nothing.
				if (!watches.current.has(ref)) return before;
				const next = new Map(before);
				next.set(ref, { ...(before.get(ref) ?? { name: undefined, models: undefined }), ...change });
				return next;
			});
		for (const ref of current) {
			if (watches.current.has(ref)) continue;
			const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
			watches.current.set(ref, cancel);
			follow(ref.providerName, context, (name) => set(ref, { name }));
			follow(ref.models, context, (models) => set(ref, { models }));
		}
		setFollowed((before) => {
			if ([...before.keys()].every((ref) => current.has(ref))) return before;
			return new Map([...before].filter(([ref]) => current.has(ref)));
		});
	}, [refs]);
	// Every watch ends with the component.
	useEffect(
		() => () => {
			for (const stop of watches.current.values()) stop();
			watches.current.clear();
		},
		[],
	);
	return followed;
}

/** Follows `member` until `context` ends, each value told to `seen`. */
function follow<T>(member: Watchable<T>, context: Context, seen: (value: T) => void): void {
	void member.watch(context).then(
		(handle) => {
			// A watch made as its reference was let go is stopped already.
			if (context.abortSignal?.aborted === true) return;
			seen(handle.value);
			handle.start(async (call) => {
				if (call.kind === "value") seen(call.value);
			});
		},
		() => undefined,
	);
}
