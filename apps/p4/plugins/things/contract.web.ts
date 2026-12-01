// The things plugin's contract for web facets (target §5): `thingPage` and `pluginTitle` (`thing-page.ts`), the hooks
// a kind's views use (`useThing`, `useWorkspace`; `useAction`, `useErrorText`, `useMessageText`; `useNames`; making a
// thing, `useMakeIn`), and the types they take (`ThingViewProps`, `MakeProps`). Tokens, data and hooks only, no
// component of its own: the base bundle carries this file (`/v1/web` re-exports it), so a live apply of the things
// plugin doesn't change them for other plugins. The page's components (Settings, the add dialog, Who may) are
// ERNDL-1311's, its views' host ERNDL-1254's.

import { BACKGROUND_CONTEXT, type Context, type Contract, type P4Principal } from "@earendil-works/p4/v1";
import { useHost } from "@earendil-works/p4/v1/web";
import { useCallback, useState } from "react";
import { type HeldMakeArgs, type MakeFields, type MemberOf, makeThrough } from "./held-make.ts";
import type { ThingKind } from "./kind.ts";
import { useErrorText } from "./texts.ts";
import { Workspace } from "./workspace.ts";

export type { MakeProps } from "./hooks.ts";
export { type Names, useAgentName, useNames } from "./names.ts";
export { useGroup, useMe } from "./people-page.ts";
export { messageOf, useErrorText, useMessageText } from "./texts.ts";
export {
	type PluginTitle,
	PluginTitles,
	pluginTitle,
	type ThingHold,
	type ThingPage,
	type ThingPageParts,
	ThingPages,
	type ThingTarget,
	type ThingView,
	type ThingViewProps,
	thingFamilyMemberPage,
	thingPage,
	useThing,
	useWorkspace,
} from "./thing-page.ts";
export { type FamilyMemberListing, useFamilyMembers } from "./use-family-members.ts";

/** A call a view makes: whether one runs, and the text of the last failure as the person reads it. */
export type Action = {
	readonly pending: boolean;
	readonly error: string | undefined;
	/** Runs `call` (from an event handler, never during a render); its failure is kept as `error`, never thrown. */
	run(call: (context: Context) => Promise<unknown>): void;
};

/** A view's call state and its `run`. */
export function useAction(): Action {
	const errorText = useErrorText();
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | undefined>(undefined);
	const run = useCallback(
		(call: (context: Context) => Promise<unknown>) => {
			setPending(true);
			setError(undefined);
			call(BACKGROUND_CONTEXT)
				.catch((failure: unknown) => setError(errorText(failure)))
				.finally(() => setPending(false));
		},
		[errorText],
	);
	return { pending, error, run };
}

/**
 * Makes a thing of `Kind` in `workspace` as the signed-in person, through `Workspace.makeThing` (target §8): only a
 * pair their `makes` there offers at the make's commit, the input checked on the server. The input is typed by the kind
 * (a family's: by the family member named, as `makeThing` on the server). Answers its id; refused for an ordinary
 * reason (no Make there, the input refused) with the refusal.
 */
export type MakeIn = {
	<C extends Contract, I>(
		workspace: string,
		Kind: ThingKind<C, I> & { readonly familyMember?: undefined },
		args: MakeFields<NoInfer<I>> & { readonly familyMember?: undefined },
		context: Context,
	): Promise<{ readonly thing: string }>;
	<C extends Contract, M>(
		workspace: string,
		Kind: ThingKind<C> & { readonly familyMember: unknown },
		args: MakeFields<NoInfer<M>> & { readonly familyMember: MemberOf<C, M> },
		context: Context,
	): Promise<{ readonly thing: string }>;
};

/** `makeIn` (see `MakeIn`): holds the workspace for the call and releases it after. */
export function useMakeIn(): MakeIn {
	const host = useHost<P4Principal>();
	return useCallback(
		async (workspace: string, Kind: ThingKind, args: HeldMakeArgs, context: Context) => {
			const ref = await host.get(Workspace, { workspace }, context);
			try {
				return await makeThrough(ref, Kind, args, context);
			} finally {
				ref.release();
			}
		},
		[host],
	);
}
