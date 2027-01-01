// The plugins' items in a thing row's ⋯ (`thing-row-sheet.tsx`): those the coding app's rail shows on its rows, a kind's
// own (`CodingRailRows`' `actions`) and those for rows of any kind (`CodingRailActions`), so what a plugin adds to a thing is where its other actions are, in the rail and in a place's
// Settings alike. Each is asked about the row as the rail describes a thing (`RailRow`); none while the coding plugin is
// off.

import { type ManagedRow, reportError, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useLocate, useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	CodingRailActions,
	CodingRailRows,
	type RailAction,
	type RailRow,
} from "@earendil-works/pi-roam/v1/web/coding";

/** The items for a row, by `order`, the kind's own first among equal ones, and the row as they take it. */
export type RowPluginItems = { readonly rail: RailRow; readonly actions: readonly RailAction[] };

/** The plugins' items for `row` at `workspace`, shown as `name`; `undefined` until the place's path is known. */
export function useRowPluginItems(workspace: WorkspaceId, row: ManagedRow, name: string): RowPluginItems | undefined {
	const every = useRegistry(CodingRailActions);
	const ofKinds = useRegistry(CodingRailRows);
	const located = useLocate({ kind: "workspace", workspace });
	if (every === undefined || located.kind !== "ready") return undefined;
	const rail: RailRow = {
		kind: "thing",
		workspace,
		thing: row.thing,
		thingKind: row.kind,
		name,
		from: row.from,
		letIn: row.letIn,
		shares: row.shares,
		places: row.places,
		fixed: row.fixed,
		kept: row.kept !== null,
		hidden: row.hidden,
		path: located.path.map((step) => step.workspace),
	};
	// A stable sort: the kind's own stay first among equal orders, as in the rail.
	const actions = [...(ofKinds?.get(row.kind)?.actions ?? []), ...every]
		.filter((action) => applies(action, rail))
		.sort((a, b) => a.order - b.order);
	return { rail, actions };
}

/** Whether `action` is for `rail`; one that throws is reported once and isn't offered, the menu stays. */
function applies(action: RailAction, rail: RailRow): boolean {
	try {
		return action.appliesTo?.(rail) ?? true;
	} catch (error) {
		if (!reported.has(action)) reportError(`things: appliesTo of the row's item "${action.id}"`, error);
		reported.add(action);
		return false;
	}
}

/** The items told of already, each while its plugin has it. */
const reported = new WeakSet<RailAction>();
