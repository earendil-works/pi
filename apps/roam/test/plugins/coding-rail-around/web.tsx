// A plugin's rows around a workspace row in the coding rail (`CodingRailRowExtensions`), as a third party contributes
// them: for the active session row it draws a "parent" session row above it (its level list, same depth) and "child"
// session rows nested below it, each through `RailRowView` (so each opens, shows its mark and time, and has its row
// menu). The related sessions live under a folded project named "Kin place" in the same world, so the test proves
// rows render around the active row without changing the built-in tree's rows. The extension applies to every present
// session row and draws only when the row is active (`active`), proving the components get the active state.

import { SideNavigation } from "@earendil-works/elanor-react";
import { type ChildRow, defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailRowExtension,
	type CodingRailRowExtensionProps,
	CodingRailRowExtensions,
	type RailRow,
	RailRowView,
} from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailRowExtensions, [KIN_ROWS]);
});

/** What a related session's rail row needs: the same row shape the coding rail's model gives a level's session. */
function railRowOf(root: WorkspaceId, place: WorkspaceId, child: ChildRow): RailRow {
	return {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [root, place, child.workspace],
		presence: child.presence,
		access: child.presence.kind === "present" ? child.presence.access : undefined,
	};
}

/** The folded "Kin place" project and its sessions: one parent above and two children below. */
type Kin = {
	readonly place: WorkspaceId;
	readonly parent: ChildRow | undefined;
	readonly children: readonly ChildRow[];
};

const CHILDREN = ["children"] as const;

/** Finds the folded project "Kin place" and holds its sessions; `undefined` while the holds are on their way. */
function useKin(row: RailRow): Kin | undefined {
	const root = row.path[0];
	const top = useWorkspace(root, CHILDREN);
	const place =
		top.kind === "ready"
			? top.held.data.children.rows.find(
					(child) => child.kind !== SessionWorkspace.name && child.name === "Kin place",
				)
			: undefined;
	const level = useWorkspace(place?.workspace, CHILDREN);
	if (place === undefined || level.kind !== "ready") return undefined;
	const sessions = level.held.data.children.rows.filter(
		(child) => child.kind === SessionWorkspace.name && child.presence.kind === "present",
	);
	const parent = sessions.find((child) => child.name === "Kin parent");
	return {
		place: place.workspace,
		parent,
		children: sessions.filter((child) => child.name.startsWith("Kin child")),
	};
}

/** The related rows need their own place in their paths. */
function relatedRows(row: RailRow, kin: Kin): { readonly parent?: RailRow; readonly children: readonly RailRow[] } {
	if (row.kind !== "workspace") return { children: [] };
	const root = row.path[0];
	return {
		...(kin.parent === undefined ? {} : { parent: railRowOf(root, kin.place, kin.parent) }),
		children: kin.children.map((child) => railRowOf(root, kin.place, child)),
	};
}

function useRelated(row: RailRow): { readonly parent?: RailRow; readonly children: readonly RailRow[] } | undefined {
	const kin = useKin(row);
	return kin === undefined ? undefined : relatedRows(row, kin);
}

function KinBefore({ row, model, active }: CodingRailRowExtensionProps) {
	const related = useRelated(row);
	if (!active || related?.parent === undefined) return null;
	return (
		<SideNavigation.Item data-test-rail-around="before" data-test-rail-around-row={related.parent.workspace}>
			<RailRowView model={model} row={related.parent} />
		</SideNavigation.Item>
	);
}

function KinAfter({ row, model, active }: CodingRailRowExtensionProps) {
	const related = useRelated(row);
	if (!active || related === undefined || related.children.length === 0) return null;
	return (
		<>
			{related.children.map((child) => (
				<SideNavigation.Item
					data-test-rail-around="after"
					data-test-rail-around-row={child.kind === "workspace" ? child.workspace : ""}
					key={child.kind === "workspace" ? child.workspace : child.thing}
				>
					<RailRowView model={model} row={child} />
				</SideNavigation.Item>
			))}
		</>
	);
}

export const KIN_ROWS: CodingRailRowExtension = {
	id: "roam-test-rail-around.kin",
	order: 10,
	appliesTo: (row) =>
		row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name && row.presence.kind === "present",
	before: KinBefore,
	after: KinAfter,
};
