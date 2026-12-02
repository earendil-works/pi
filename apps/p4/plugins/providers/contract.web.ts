// The providers plugin's page contract (target §14, §18; `/v1/web` re-exports it): the model picker's token (its
// component is the web facet's, `model-picker.tsx`, so a live apply changes it on every open page) and the hooks that
// feed it. `useSessionModels(session)` and `useNewSessionModels(workspace)` hold the session's or workspace's
// provider list and each listed provider's `ModelProviderModels` through the page's held objects (one hold per
// provider for the page, shared across sessions and components, D384), and answer the rows in the list's order,
// `undefined` while loading or denied.

import type { ModelChoice, Reference, Watchable } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT, withCancel } from "@earendil-works/p4/v1";
import { defineComponent, useHeld, useHeldAll, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { type ModelInfo, ModelProviderModels, NewSessionModels, type ProviderRows, SessionModels } from "./contract.ts";

/** What the picker takes: the model providers' rows (`undefined` while loading), the choice, and how to change it. */
export type ModelPickerProps = {
	readonly models: readonly ProviderRows[] | undefined;
	readonly value: ModelChoice | null;
	/** Without it the picker is a plain chip of text. */
	readonly onChange?: (choice: ModelChoice) => void;
};

/** The model picker (`model-picker.tsx`): a chip that opens a searchable list of the models, grouped by provider. */
export const ModelPicker = defineComponent<ModelPickerProps>("providers.model-picker");

/** The models session `session`'s agent may use, as the picker takes them; `undefined` while loading or denied. */
export function useSessionModels(session: string | undefined): readonly ProviderRows[] | undefined {
	return useRows(useHeld(SessionModels, session === undefined ? undefined : { session }));
}

/** The models a new session's agents in `workspace` would get; `undefined` while loading or denied. */
export function useNewSessionModels(workspace: string | undefined): readonly ProviderRows[] | undefined {
	return useRows(useHeld(NewSessionModels, workspace === undefined ? undefined : { workspace }));
}

/** No providers. */
const NONE: readonly string[] = [];

/** One provider's name and rows as followed (each `undefined` until its first frame). */
type Followed = { readonly name: string | undefined; readonly models: readonly ModelInfo[] | undefined };

/** The rows of the providers `list` names, once it is complete and each has its rows. */
function useRows(
	list: Reference<typeof SessionModels> | Reference<typeof NewSessionModels> | undefined,
): readonly ProviderRows[] | undefined {
	const providers = useWatch(list?.providers) ?? NONE;
	const complete = useWatch(list?.complete);
	const params = useMemo(() => providers.map((provider) => ({ provider })), [providers]);
	const refs = useHeldAll(ModelProviderModels, params);
	const followed = useFollowed(refs);
	return useMemo(() => {
		if (complete !== true) return undefined;
		const rows: ProviderRows[] = [];
		for (const [at, id] of providers.entries()) {
			const ref = refs[at];
			const now = ref === undefined ? undefined : followed.get(ref);
			if (now?.name === undefined || now.models === undefined) return undefined;
			rows.push({ id, providerName: now.name, models: now.models as ModelInfo[] });
		}
		return rows;
	}, [complete, providers, refs, followed]);
}

/**
 * Each of `refs`' provider name and rows, followed while the component shows them (its rows are computed and sent only
 * while followed); a new map at each frame.
 */
function useFollowed(
	refs: readonly (Reference<typeof ModelProviderModels> | undefined)[],
): ReadonlyMap<Reference<typeof ModelProviderModels>, Followed> {
	const [followed, setFollowed] = useState<ReadonlyMap<Reference<typeof ModelProviderModels>, Followed>>(new Map());
	useEffect(() => {
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		const set = (ref: Reference<typeof ModelProviderModels>, change: Partial<Followed>) =>
			setFollowed((before) => {
				const next = new Map(before);
				next.set(ref, { ...(before.get(ref) ?? { name: undefined, models: undefined }), ...change });
				return next;
			});
		const follow = <T>(member: Watchable<T>, seen: (value: T) => void) =>
			member.watch(context).then(
				(handle) => {
					// A watch made as the effect ended is stopped already.
					if (context.abortSignal?.aborted === true) return;
					seen(handle.value);
					handle.start(async (call) => {
						if (call.kind === "value") seen(call.value);
					});
				},
				() => undefined,
			);
		for (const ref of refs) {
			if (ref === undefined) continue;
			void follow(ref.providerName, (name) => set(ref, { name }));
			void follow(ref.models, (models) => set(ref, { models }));
		}
		return cancel;
	}, [refs]);
	return followed;
}
