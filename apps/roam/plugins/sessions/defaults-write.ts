// The session defaults a command menu command changes (target §21, "Commands and keys"): the nearest at or above a
// place (`useNearestDefaultsAt`; a session holds none, so at a session those above it), written where they live, only
// the fields given (`setFields`, Edit's: another editor's change of the others stays). The write is there only where
// the reader may make it (defaults they read, with Edit on them), so a handler over it is mounted only then and the
// menu never offers a change that would be refused. It runs through the hook's action over the defaults thing, which
// stays held while a write is out (the menu page that picked it is gone by then); a pick answers the write's promise,
// so a refusal reaches the base's failure notice. Set current model as default, Set default model… and Change default
// location… write through it. Those two pages may also write at a place the reader picks (`useDefaultsIn`): its own
// defaults, else new ones made there that start from the values in effect there, since the nearest defaults apply whole
// (new ones holding the model alone would take every other value from the first ones).

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type Result, useAction, useMakeIn, useMessages, useThing, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { FIRST_DEFAULTS, type LocationChoice, SessionDefaultsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { type NearestDefaults, useNearestDefaultsAt } from "./nearest-defaults.ts";

/** What a menu command changes of the defaults: the model, the location (a folder or a scratch folder). */
export type DefaultsChange = { readonly model?: ModelChoice; readonly location?: LocationChoice };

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

/**
 * The defaults a write at `place` changes (see the file's head): the nearest there, and their write while the reader
 * may make it there: Edit on the place's own defaults, else Make of them there (none in a session: their kind applies
 * only below).
 */
export function useDefaultsIn(place: WorkspaceId): Defaults {
	const { t } = useMessages(messages);
	const nearest = useNearestDefaultsAt(place, place);
	const own = nearest.kind === "ready" && nearest.home === place ? nearest.thing : undefined;
	const hold = useThing(SessionDefaultsKind, place, own, NO_READ);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const editing = useAction(hold.kind === "ready" ? hold.held : undefined);
	const at = useWorkspace(nearest.kind === "ready" && own === undefined ? place : undefined, MAKES);
	const makes = at.kind === "ready" && at.held.data.makes.includes(SessionDefaultsKind.name);
	const making = useAction(at.kind === "ready" ? at.held : undefined);
	const makeIn = useMakeIn();
	const name = t("defaultsTitle");
	const start = nearest.kind === "ready" ? (nearest.defaults ?? FIRST_DEFAULTS) : undefined;
	const write = useMemo(() => {
		if (edit !== undefined) return (change: DefaultsChange) => editing.run((ctx) => edit.setFields(change, ctx));
		if (!makes || start === undefined) return undefined;
		return (change: DefaultsChange) =>
			making.run((ctx) =>
				makeIn(place, SessionDefaultsKind, { name, input: { defaults: { ...start, ...change } } }, ctx),
			);
	}, [edit, editing, makes, start, making, makeIn, place, name]);
	return useMemo(() => ({ nearest, write }), [nearest, write]);
}

/** What a place is read for when its defaults are made there: what the reader may make there. */
const MAKES = ["makes"] as const;
