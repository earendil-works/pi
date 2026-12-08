// The providers plugin's page contract (target §14, §18; `/v1/web` re-exports it): the model picker's token (its
// component is the web facet's, `model-picker.tsx`, so a live apply changes it on every open page) and the hooks that
// feed it. `useSessionModels(session)` and `useNewSessionModels(workspace)` hold the session's or workspace's
// provider list and each listed provider's `ModelProviderModels` through the page's held objects (one hold per
// provider for the page, shared across sessions and components), and answer the rows in the list's order,
// `undefined` while loading or denied.

import type { Context, ModelChoice, Reference, Watchable } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT, type SessionId, type WorkspaceId, withCancel } from "@earendil-works/p4/v1";
import { plugin, useHeld, useHeldAll, useWatch } from "@earendil-works/p4/v1/web";
import { type Ref as ReactRef, useEffect, useMemo, useRef, useState } from "react";
import {
	type ModelInfo,
	ModelProviderModels,
	NewSessionModels,
	type ProviderId,
	type ProviderRows,
	SessionModels,
} from "./contract.ts";

/** The plugin's names on the page: its component tokens. */
const providersWeb = plugin("p4.providers");

/**
 * The model picker's triggers: Elanor's field triggers for a form, compact ghost ones for a toolbar, or settings rows
 * (`"rows"`: "Model" and "Thinking", each a row of a `RowList` whose press opens its list).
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
	 * (the picker is its rows: the caller places it in a `RowList`).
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
	/** Opens the model's list, as a press of its trigger does (a popover, on a phone its sheet). */
	readonly open: () => void;
};

/**
 * The model picker (`model-picker.tsx`): a group named "Model" of the model and its thinking level, each a trigger
 * naming itself and opening a list, the models searched and grouped by model provider. A caller captions it; it is
 * never a field's one control.
 */
export const ModelPicker = providersWeb.component<ModelPickerProps>("model-picker");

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
