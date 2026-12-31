// The coding plugin's Hidden rail section (target §20, "The rail"), a contribution to `CodingRailSections` like any
// plugin's: one fold above the Archive, folded until the person opens it (`rail-folds.ts`), holding the sessions they
// hid anywhere below the rail's root (`HiddenSessions`), the newest activity first, a page at a time, each a row through
// `RailRowView` with Unhide in its menu. The tree leaves these sessions out by their mark (`rail-sections.tsx`) and
// Pinned by its Selection (`pins.ts`). Nothing at all while none is hidden.

import { SideNavigation } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages, VisibilityOffIcon } from "@earendil-works/pi-roam/v1/web";
import { memo, useMemo } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { type PinnedRow, usePinSource } from "./rail-data.tsx";
import { type RailFold, useRailFold } from "./rail-folds.ts";
import type { RailModel } from "./rail-model.ts";
import { FoldLine, MoreItem, Nested } from "./rail-sections.tsx";

/** The root's fold of hidden sessions. */
const HIDDEN: RailFold = { kind: "hidden-sessions" };

/** The Hidden section, or nothing (see the file's head). */
export function HiddenSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useRailFold(root, HIDDEN);
	const hidden = usePinSource().useHidden(root);
	// A guest can reach a session through an inert root but cannot list the Selection there.
	if (hidden.kind === "loading" || hidden.kind === "unavailable") return null;
	if (hidden.kind === "ready" && hidden.rows.length === 0) return null;
	return (
		<div data-coding-hidden={open ? "open" : "folded"}>
			<SideNavigation.Root>
				<SideNavigation.List>
					<SideNavigation.Item>
						<FoldLine
							data={{ "data-coding-hidden-fold": "" }}
							Icon={VisibilityOffIcon}
							nameData={{ "data-coding-hidden-name": "" }}
							onToggle={setOpen}
							open={open}
							title={t("hidden")}
						/>
					</SideNavigation.Item>
				</SideNavigation.List>
			</SideNavigation.Root>
			{!open ? null : hidden.kind === "failed" ? (
				<ErrorLine text={hidden.error} />
			) : (
				<Nested>
					<SideNavigation.Root>
						<SideNavigation.List>
							{hidden.rows.map((row) => (
								<HiddenItem key={row.row} model={model} row={row} />
							))}
							{hidden.moreAfter ? <MoreItem more={hidden.more} /> : null}
						</SideNavigation.List>
					</SideNavigation.Root>
				</Nested>
			)}
		</div>
	);
}

/** A hidden session's item: its row, made again only when its Selection row changes (so its line stays memoized). */
const HiddenItem = memo(function HiddenItem({ row, model }: { readonly row: PinnedRow; readonly model: RailModel }) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	return (
		<SideNavigation.Item data-coding-hidden-item={row.row}>
			<RailRowView model={model} row={railRow} />
		</SideNavigation.Item>
	);
});

/**
 * A hidden session's rail row: present (a Selection lists only rows its reader is present in) with the row's facts and
 * marks; its path its parent and itself, all a Selection's row names (`RailRow`).
 */
function railRowOf(row: PinnedRow): RailRow {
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
	};
}
