// The coding plugin's Pinned rail section (target §20, "The rail"), a contribution to `CodingRailSections` like any
// plugin's: the sessions the reader pinned anywhere below the rail's root (`PinnedSessions`), the newest activity
// first, a page at a time, under its label ("Pinned", a group's label as the root's things' "Global"), each a row
// through `RailRowView` at the root's depth (its menu with Unpin, its mark, its time, its link). It reports the rows it
// draws to the tree, which leaves those sessions out until they leave the list. Nothing at all, no label either, while
// there are no pins: so the section draws its own label rather than taking the registry's heading, which is drawn
// whatever a section draws. The list is the app's, held for the app's life: the rail stays mounted (a phone's drawer
// keeps it while closed), and its screen is the app's, not the history entry's, so a move in the app opens no new list.

import { SideNavigation } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { memo, useId, useMemo } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { type PinnedRow, usePinSource, useShownPins } from "./rail-data.tsx";
import type { RailModel } from "./rail-model.ts";
import { Below, MoreItem } from "./rail-sections.tsx";

/** The Pinned section, or nothing (see the file's head). */
export function PinnedSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const label = useId();
	const pinned = usePinSource().usePinned(root);
	useShownPins(pinned.kind === "ready" ? pinned.rows : undefined);
	// A guest can reach a session through an inert root but cannot list pins there. Offer no Pin in that rail.
	if (pinned.kind === "loading" || pinned.kind === "unavailable") return null;
	if (pinned.kind === "ready" && pinned.rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-labelledby={label} data-coding-pinned={root}>
			<SideNavigation.Group aria-labelledby={label} className={styles.pinned} role="group">
				<SideNavigation.GroupLabel className={styles.groupLabel} data-coding-pinned-label="" id={label}>
					{t("pinned")}
				</SideNavigation.GroupLabel>
				{pinned.kind === "failed" ? (
					<ErrorLine text={pinned.error} />
				) : (
					<SideNavigation.List>
						{pinned.rows.map((row) => (
							<PinnedItem key={row.row} model={model} row={row} />
						))}
						{pinned.moreAfter ? <MoreItem more={pinned.more} /> : null}
					</SideNavigation.List>
				)}
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/**
 * A pinned session's item: its row, made again only when its Selection row changes (so its line stays memoized), and
 * its things below it while its fold is open, as a tree row's.
 */
const PinnedItem = memo(function PinnedItem({ row, model }: { readonly row: PinnedRow; readonly model: RailModel }) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	return (
		<SideNavigation.Item data-coding-pinned-item={row.row}>
			<RailRowView model={model} row={railRow} />
			<Below model={model} row={railRow} />
		</SideNavigation.Item>
	);
});

/**
 * A pinned session's rail row: present (a Selection lists only rows its reader is present in) with the row's facts,
 * the kinds living there (it folds by them as a tree row does) and marks; its path its parent and itself, all a
 * Selection's row names (`RailRow`).
 */
function railRowOf(row: PinnedRow): RailRow & { readonly kind: "workspace" } {
	const { touchedAt, attention, summary, marks } = row;
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name: row.name,
		path: [row.parent, row.row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		// A Selection's row says nothing of the place's own access: no mark here.
		access: undefined,
		kinds: row.kinds,
	};
}
