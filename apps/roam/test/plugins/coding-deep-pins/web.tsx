// A plugin's own section in the coding rail drawing rows the tree may not hold (`CodingRailSections`), as a third party
// pins what it likes: below the rail's root's first place, the things living there or coming down (thing rows) and its
// sessions (workspace rows two levels down), and the things of the root's first session (a level the tree never holds
// while it is folded), each through `RailRowView`, so each opens and has its menu also while that place is folded or
// the tree is hidden. It holds what it draws itself. Test code: `data-` hooks.

import { type ChildRow, defineFacet, type ManagedRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useManagedThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "roam-test-deep-pins.pinned", order: 30, component: DeepPins },
	]);
});

/** What it reads of a level: its children. */
const CHILDREN = ["children"] as const;

/** The things and sessions of the root's first place, the things of its first session. */
function DeepPins({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const held = useWorkspace(root, CHILDREN);
	const children = held.kind === "ready" ? held.held.data.children.rows : undefined;
	const place = children?.find((child) => child.kind !== SessionWorkspace.name);
	const session = children?.find((child) => child.kind === SessionWorkspace.name);
	return (
		<div data-test-deep-pins="">
			{place === undefined ? null : (
				<>
					<Things list="place" model={model} path={[root, place.workspace]} />
					<Sessions model={model} path={[root, place.workspace]} />
				</>
			)}
			{session === undefined ? null : <Things list="session" model={model} path={[root, session.workspace]} />}
		</div>
	);
}

/** The things at the place or session at the end of `path`, as thing rows. */
function Things({
	list,
	model,
	path,
}: {
	readonly list: "place" | "session";
	readonly model: RailModel;
	readonly path: readonly WorkspaceId[];
}) {
	const listed = useManagedThings(path.at(-1)!);
	const rows = listed.kind === "ready" ? listed.rows : [];
	return (
		<ul data-test-deep-things={list}>
			{rows.map((row) => (
				<li data-test-pin-from={row.from === null ? "here" : "above"} data-test-pin-kind={row.kind} key={row.thing}>
					<RailRowView model={model} row={thingRow(row, path)} />
				</li>
			))}
		</ul>
	);
}

/** The sessions right below the place at the end of `path`, as workspace rows. */
function Sessions({ model, path }: { readonly model: RailModel; readonly path: readonly WorkspaceId[] }) {
	const held = useWorkspace(path.at(-1)!, CHILDREN);
	const rows = held.kind === "ready" ? held.held.data.children.rows : [];
	return (
		<ul data-test-deep-sessions="">
			{rows
				.filter((child) => child.kind === SessionWorkspace.name)
				.map((child) => (
					<li key={child.workspace}>
						<RailRowView model={model} row={sessionRow(child, path)} />
					</li>
				))}
		</ul>
	);
}

/** A thing listed at the place at the end of `path`, as a rail row. */
function thingRow(row: ManagedRow, path: readonly WorkspaceId[]): RailRow {
	return {
		kind: "thing",
		workspace: path.at(-1)!,
		thing: row.thing,
		thingKind: row.kind,
		name: row.name,
		from: row.from,
		letIn: row.letIn,
		shares: row.shares,
		places: row.places,
		fixed: row.fixed,
		kept: row.kept !== null,
		hidden: row.hidden,
		path,
	};
}

/** A session right below the place at the end of `path`, as a rail row. */
function sessionRow(child: ChildRow, path: readonly WorkspaceId[]): RailRow {
	return {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [...path, child.workspace],
		presence: child.presence,
		access: child.presence.kind === "present" ? child.presence.access : undefined,
		kinds: child.presence.kind === "present" ? child.presence.kinds : undefined,
	};
}
