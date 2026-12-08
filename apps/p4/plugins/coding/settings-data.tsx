// The settings sheet's data (target §20, "The settings sheet"): what one level's sheet is drawn from, held side by side
// so they go out in one wave: the level's `Workspace` (its name, `makes`, its Rename, Move and Hide ticks, its "Show
// things from above"), its management listing whole (`useManagedThings`: let-in rows and bare rows for a Move, Hide or
// Share holder, nearest last, the hidden ones a Hide holder's), the kinds' data (`ThingKindsView`: which kinds are
// `override` or one per place, what each implements), the composed `CodingSettings`, and the reader (You). The model
// over them is `settingsModelOf`; its calls go through the level's reference as held when they are made.

import {
	forbidden,
	type KindName,
	type Reference,
	SessionWorkspace,
	ThingKindsView,
	type Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	useHeld,
	useKindIcon,
	useManagedThings,
	useMe,
	useNames,
	useRegistry,
	useViewHost,
	useWatch,
	useWorkspace,
	type ViewHost,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useMemo, useRef } from "react";
import { type CodingRoute, MAIN } from "./app-route.ts";
import { CodingSettings, type CodingSettingsSection, type SettingsLevel } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type SettingsActs, type SettingsMay, type SettingsModel, settingsModelOf } from "./settings-model.ts";

/**
 * The settings sheet's model of `level` (of workspace kind `kind`, from its path row; unknown while the path loads) for
 * the app rooted at `root`, the section the route names (`section`), moving through `route`.
 */
export function useSettingsModel(
	level: WorkspaceId,
	kind: KindName | undefined,
	root: WorkspaceId,
	section: string | undefined,
	route: ViewRoute<CodingRoute>,
): SettingsModel {
	const held = useWorkspace(level);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const makes = useWatch(ref?.makes);
	const rows = useManagedThings(level);
	const kinds = useWatch(useHeld(ThingKindsView, {})?.kinds);
	const sections = useRegistry(CodingSettings) ?? NO_SECTIONS;
	const me = useMe();
	const iconOf = useKindIcon();
	const names = useNames();
	const host = useViewHost();
	const [rename, move, hide] = [
		withTicks(ref, "rename") !== undefined,
		withTicks(ref, "move") !== undefined,
		withTicks(ref, "hide") !== undefined,
	];
	const may = useMemo<SettingsMay | undefined>(
		() => (ref === undefined ? undefined : { rename, move, hide }),
		[ref, rename, move, hide],
	);
	// The level's reference the calls go through, read when a call is made.
	const current = useRef(ref);
	current.current = ref;
	const act = useMemo(() => actsOf(level, route, host, () => current.current), [level, route, host]);
	const at: SettingsLevel = level === root ? "root" : kind === SessionWorkspace.name ? "session" : "place";
	const name = info?.name;
	const showsThings = info?.present === true ? info.showsThings : undefined;
	const person = me?.kind === "person" ? me.person : undefined;
	const owner = me?.kind === "person" && me.owner;
	return useMemo(
		() =>
			settingsModelOf({
				level,
				at,
				name,
				sections,
				rows: held.kind === "denied" ? DENIED : rows,
				makes,
				may,
				kinds,
				showsThings,
				person,
				iconOf,
				thingName: names.thing,
				owner,
				shown: section,
				act,
			}),
		[
			level,
			at,
			name,
			sections,
			held.kind,
			rows,
			makes,
			may,
			kinds,
			showsThings,
			person,
			owner,
			iconOf,
			names,
			section,
			act,
		],
	);
}

const NO_SECTIONS: readonly CodingSettingsSection[] = [];

const DENIED = { kind: "denied" } as const;

/** The sheet's calls: the route's moves, and the level's writes through its reference as held when made. */
function actsOf(
	level: WorkspaceId,
	route: ViewRoute<CodingRoute>,
	host: ViewHost,
	current: () => Reference<typeof Workspace> | undefined,
): SettingsActs {
	// Offered by its tick, gone since (a role changed while the sheet was open): said, never silently dropped.
	const gone = (): never => {
		throw forbidden("coding: a settings action whose tick went", { message: messages.message("notAllowed") });
	};
	return {
		open: (section, how) =>
			how === "push" ? route.go({ kind: "settings", section }) : route.replace({ kind: "settings", section }),
		close: () => route.replace(MAIN),
		hide: (thing, shown, ctx) => (withTicks(current(), "hide") ?? gone()).hideThing({ thing, shown }, ctx),
		remove: (thing, ctx) => (withTicks(current(), "move") ?? gone()).removeThing({ thing }, ctx),
		rename: (thing, name, ctx) => (withTicks(current(), "rename") ?? gone()).renameThing({ thing, name }, ctx),
		setShowsThings: (shown, ctx) => (withTicks(current(), "hide") ?? gone()).setShowsThings({ shown }, ctx),
		openThing: (row) => {
			const target = { kind: "thing", workspace: level, thing: row.thing } as const;
			if (row.letIn) host.openTarget(target);
			else host.openTarget(target, { kind: "settings" });
		},
	};
}
