// The session defaults a command menu command changes (target §21, "Commands and keys"): the nearest at or above a
// place (`useNearestDefaultsAt`; a session holds none, so at a session those above it), written where they live, only
// the fields given (`setFields`, Edit's: another editor's change of the others stays). The write is there only where
// the reader may make it (defaults they read, with Edit on them), so a handler over it is mounted only then and the
// menu never offers a change that would be refused. It runs through the hook's action over the defaults thing, which
// stays held while a write is out (the menu page that picked it is gone by then); a pick answers the write's promise,
// so a refusal reaches the base's failure notice. Set current model as default, Set default model… and Change default
// location… write through it.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import { type Result, useAction, useThing } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { SessionDefaultsKind } from "./contract.ts";
import { type NearestDefaults, useNearestDefaultsAt } from "./nearest-defaults.ts";

/** What a menu command changes of the defaults: the model, the location. */
export type DefaultsChange = { readonly model?: ModelChoice; readonly location?: Location };

/** The nearest defaults at a place, and their write while the reader may make it. */
export type Defaults = {
	readonly nearest: NearestDefaults;
	readonly write: ((change: DefaultsChange) => Promise<Result<unknown>>) | undefined;
};

/**
 * The nearest defaults, their list read at `listed` and their thing held at `at` (`useNearestDefaultsAt`: both the
 * place, or Global's list by `PI_WORKSPACE` and its thing by Pi's id once known), and their write (see the file's
 * head); none: no write.
 */
export function useDefaults(listed: WorkspaceId, at: WorkspaceId | undefined): Defaults {
	const nearest = useNearestDefaultsAt(listed, at);
	const thing = nearest.kind === "ready" ? nearest.thing : undefined;
	const hold = useThing(SessionDefaultsKind, at ?? listed, thing, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const edit = held?.can.edit;
	const write = useMemo(
		() =>
			edit === undefined ? undefined : (change: DefaultsChange) => action.run((ctx) => edit.setFields(change, ctx)),
		[edit, action],
	);
	return useMemo(() => ({ nearest, write }), [nearest, write]);
}

/** The defaults' hold for their ticks: Edit's write; their values are `useNearestDefaults`'. */
const NO_READ = [] as const;
