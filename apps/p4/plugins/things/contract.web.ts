// The things plugin's contract for web facets (target §5): `thingPage` and `pluginTitle` (`thing-page.ts`), the hooks
// a kind's views use (`useThing`, `useWorkspace`; `useAction`, `useErrorText`, `useMessageText`; `useNames`), and the
// types they take (`ThingViewProps`, `MakeProps`). Tokens, data and hooks only, no component of its own: the base
// bundle carries this file (`/v1/web` re-exports it), so a live apply of the things plugin doesn't change them for
// other plugins. The page's components (Settings, the add dialog, Who may) are ERNDL-1311's, its views' host
// ERNDL-1254's.

import { BACKGROUND_CONTEXT, type Context } from "@earendil-works/p4/v1";
import { useCallback, useState } from "react";
import { useErrorText } from "./texts.ts";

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
