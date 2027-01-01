// A tab group's band from 48rem (`pane-splits.tsx`): the group's tabs gathered into the model a band draws
// (`PaneTabBarProps`: each tab's `PaneTabModel`, the actions, the marks a drop and the title row read), drawn by the
// `PaneTabBar` token (the built-in `tab-bar.tsx`, or a plugin's replacement).

import { type ReactNode, type PointerEvent as ReactPointerEvent, type RefCallback, useMemo } from "react";
import { type Pane, PaneTabBar, type PaneTabModel } from "./contract.web.ts";
import type { PaneGroup, PaneId } from "./tree.ts";

/** What a group's band takes from its layout. */
export type PaneBandProps = {
	readonly group: PaneGroup;
	readonly panes: ReadonlyMap<PaneId, Pane>;
	/** The tab in use as drawn: the group's active one where the host lists it, else its first listed tab. */
	readonly inUse: PaneId | undefined;
	/** Whether the layout's focused pane is in this group: only then the tab in use is framed in blue, its title full. */
	readonly focused: boolean;
	/** Where a tab dragged over this band would drop (before that tab; `null`: after the last), shown as a mark. */
	readonly insertBefore: PaneId | null | undefined;
	readonly onShow: (pane: PaneId) => void;
	readonly onClose: (panes: readonly PaneId[]) => void;
	readonly onKeep: (pane: PaneId) => void;
	readonly onDrag: (pane: PaneId, event: ReactPointerEvent) => void;
	/** What the host shows right after the tabs (`PaneLayoutProps.groupEnd`). */
	readonly end: ReactNode;
	/**
	 * A top band's ref (`PaneLayoutProps.extendIntoTitleBar`): the layout places it in the window's top row or
	 * leaves it in its group (`tab-bar.tsx`'s head). `undefined`: a band as any.
	 */
	readonly topBand: RefCallback<HTMLElement> | undefined;
};

/** A group's band: its model, drawn by `PaneTabBar` (see the file's head). */
export function PaneBand({
	group,
	panes,
	inUse,
	focused,
	insertBefore,
	onShow,
	onClose,
	onKeep,
	onDrag,
	end,
	topBand,
}: PaneBandProps) {
	// The tabs drawn: the group's whose panes the host supplies, made once per change of the group, the panes or the tab
	// in use (the band renders on every drag move, which changes none of them).
	const tabs = useMemo(
		() =>
			group.tabs.flatMap((tab): PaneTabModel[] => {
				const pane = panes.get(tab);
				if (pane === undefined) return [];
				return [
					{
						pane: tab,
						title: pane.title,
						icon: pane.icon,
						unseen: pane.unseen === true,
						closable: pane.closable,
						pending: tab === group.pending,
						active: tab === inUse,
						mark: { "data-pane-tab": tab },
						shows: pane.shows,
					},
				];
			}),
		[group.tabs, group.pending, panes, inUse],
	);
	const band = useMemo(
		() => ({ "data-pane-tabs": "", "data-top-band": topBand === undefined ? undefined : "", ref: topBand }) as const,
		[topBand],
	);
	const actions = useMemo(
		() => ({ show: onShow, close: onClose, keep: onKeep, drag: onDrag }),
		[onShow, onClose, onKeep, onDrag],
	);
	return (
		<PaneTabBar actions={actions} band={band} end={end} focused={focused} insertBefore={insertBefore} tabs={tabs} />
	);
}
