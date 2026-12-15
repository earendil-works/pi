// How a host supplies navigation around the built-in Settings face, the scope where a thing's title it draws meets
// the face's Rename row, and the command menu's commands on a shown target (`TargetCommands`: Copy link, Share…, Copy
// invite link…) for a host drawing a target's view itself rather than through `HostedView` (the coding app's session
// frame).

import { namedContext, plugin, type Target } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useState } from "react";
import { thingsPlugin } from "./plugin.ts";

/** A host drawing the Settings path itself replaces the face's one-step-up link. */
export const SettingsNavigation = namedContext<"parent" | "path">(thingsPlugin.id("settings-navigation"), "parent");

/**
 * Where a thing's renamable title and its Settings face's Rename row meet: `start`, the start of the edit of the title
 * registered here (none while no renamable title is), and `register`, how a title registers it while mounted (answering
 * its removal).
 */
export type TitleScope = {
	readonly start: (() => void) | undefined;
	readonly register: (start: () => void) => () => void;
};

/**
 * Provided around a host's `ThingTitle` and the thing's `Settings` face it names (`titled: "host"`; the coding app's
 * Settings screen, the chrome's title bar over a page's face), with `useThingTitleScope()`'s value: the face's Rename
 * row starts that title's edit in place. A face with its own head is the scope of its own; a hosted face outside every
 * scope, or in one with no title (a session's pane, named by its bar), has no Rename row.
 */
export const ThingTitleScope = namedContext<TitleScope | undefined>(thingsPlugin.id("thing-title-scope"), undefined);

/** A new scope's value, for a host to provide as `ThingTitleScope`: one object while the title registered stays. */
export function useThingTitleScope(): TitleScope {
	// The registered start in a box of its own, so a function is never taken for a state updater.
	const [title, setTitle] = useState<{ readonly start: () => void } | undefined>(undefined);
	const register = useCallback((start: () => void) => {
		const entry = { start };
		setTitle(entry);
		return () => setTitle((was) => (was === entry ? undefined : was));
	}, []);
	return useMemo(() => ({ start: title?.start, register }), [title, register]);
}

/**
 * The commands on `target` (`target-commands.tsx`: Copy link, Share…, Copy invite link…), handled in the command scope
 * it is rendered in: every hosted view mounts it with its target, and a host drawing a target's view itself (the coding
 * app's session frame) renders it there, so they act on the view the focus is in. Draws Share's sheet while asked.
 */
export const TargetCommands = plugin(thingsPlugin.name).component<{ readonly target: Target }>("target-commands");
