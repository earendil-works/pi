// The coding app's default `SessionStripView`: a session's tabs on a phone, the desktop grid read flat. Chat stays
// pinned, the other tabs scroll between it and the "+" for side entries and unopened things.
// Only the shown view has a close button. A plugin wanting no strip, or another,
// replaces this view (`componentOf(SessionStripView, MyStrip, { replaces: true })`) and draws the tabs from the same
// model, there or elsewhere in the area (`useSessionTabs`).

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages } from "@earendil-works/p4/v1/web";
import { type PaneId, PaneTabMenu } from "@earendil-works/p4/v1/web/layout";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { hasAddChoices } from "./add-view.tsx";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SessionTab, SessionTabs } from "./session-tabs.ts";
import { StripPicker } from "./strip-picker.tsx";

/** The strip over `tabs` (see the file's head): drawn while there is a view besides the transcript or one to add. */
export function SessionStripViewImpl({ tabs, heading }: { readonly tabs: SessionTabs; readonly heading?: ReactNode }) {
	const { t } = useMessages(messages);
	const [chat, ...views] = tabs.views;
	const row = useTabScroll(views, tabs.shown, chat?.pane);
	const canAdd = hasAddChoices(tabs);
	if (chat === undefined || (views.length === 0 && !canAdd)) return null;
	const tab = (view: SessionTab, label?: ReactNode) => (
		<span
			className={styles.stripTab}
			data-active={view.shown ? "" : undefined}
			data-coding-chip={view.pane}
			data-coding-pending={view.pending ? "" : undefined}
			key={view.pane}
		>
			<Tabs.Tab
				className={styles.tabButton}
				onClick={(event) => {
					// A second press on the selected tab can bring its close button back after scrolling.
					if (view.shown) reveal(event.currentTarget.parentElement);
					else tabs.show(view.pane);
				}}
				onDoubleClick={() => tabs.keep(view.pane)}
				title={view.title}
				value={view.pane}
			>
				{label ?? <span className={styles.tabTitle}>{view.title}</span>}
				{view.unseen ? (
					<>
						<span className={styles.unseenLabel}>, {t("unseen")}</span>
						<span aria-hidden="true" className={styles.unseen} data-coding-unseen={view.pane} />
					</>
				) : null}
			</Tabs.Tab>
			{view.shown && view.closable ? (
				<IconButton
					aria-label={t("closeView", view.title)}
					className={styles.tabClose}
					data-coding-chip-close={view.pane}
					onClick={(event) => {
						// Revealing a clipped tab can put × under the second tap of a double tap to keep it.
						if (event.detail > 1) tabs.keep(view.pane);
						else tabs.close([view.pane]);
					}}
				>
					<CloseIcon />
				</IconButton>
			) : null}
		</span>
	);
	return (
		<div className={styles.strip} data-coding-strip="" data-in-title={heading === undefined ? undefined : ""}>
			<Tabs.List aria-label={t("views")} className={styles.stripList}>
				{tab(chat, views.length === 0 ? heading : undefined)}
				<div className={styles.stripViews} data-coding-strip-views="" ref={row}>
					{views.map((view) => tab(view))}
				</div>
			</Tabs.List>
			{canAdd ? <StripPicker entries={tabs.entries} things={tabs.things} onAdd={tabs.open} /> : null}
			<PaneTabMenu
				tabs={tabs.views}
				shown={tabs.shown}
				onShow={(pane) => {
					if (pane === tabs.shown) reveal(row.current?.querySelector("[data-active]") ?? null);
					else tabs.show(pane);
				}}
				onClose={tabs.close}
			/>
		</div>
	);
}

/**
 * Reveal a selection or the newest unseen tab of `views` (but the transcript's, `transcript`), even as titles load.
 * Leave the person's own scrolling alone.
 */
function useTabScroll(views: readonly SessionTab[], shown: PaneId, transcript: PaneId | undefined) {
	const row = useRef<HTMLDivElement>(null);
	const unseen = useRef<ReadonlySet<PaneId> | undefined>(undefined);
	const members = useMembers(views);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the tabs' membership (a pending view replaced too) and the shown one move the row; a title's change doesn't (ResizeObserver handles name changes).
	useLayoutEffect(() => {
		const list = row.current;
		if (list === null) return;
		const previous = unseen.current;
		const now = new Set(views.flatMap((view) => (view.unseen ? [view.pane] : [])));
		unseen.current = now;
		// When restoring an area with unseen tabs, the address's selected view comes first.
		const fresh =
			previous === undefined && shown !== transcript ? undefined : [...now].findLast((pane) => !previous?.has(pane));
		const active = list.querySelector("[data-active]");
		const target = fresh === undefined ? active : list.querySelector(`[data-coding-chip="${CSS.escape(fresh)}"]`);
		const mark = () => {
			const offset = Math.abs(list.scrollLeft);
			list.toggleAttribute("data-fade-start", offset > 1);
			list.toggleAttribute("data-fade-end", offset + list.clientWidth < list.scrollWidth - 1);
			if (active === null) return;
			// Never leave a lone × at the edge after its title has scrolled away.
			const tab = active.getBoundingClientRect();
			const box = list.getBoundingClientRect();
			active.toggleAttribute("data-clipped", tab.left < box.left - 1 || tab.right > box.right + 1);
		};
		const resized = new ResizeObserver(() => {
			reveal(target);
			mark();
		});
		resized.observe(list);
		for (const tab of list.children) resized.observe(tab);
		list.addEventListener("scroll", mark, { passive: true });
		return () => {
			resized.disconnect();
			list.removeEventListener("scroll", mark);
		};
	}, [shown, members, transcript]);
	return row;
}

/** The panes of `views`, the same array while they are the same panes in the same order (compared one by one). */
function useMembers(views: readonly SessionTab[]): readonly PaneId[] {
	const kept = useRef<readonly PaneId[]>([]);
	const now = kept.current;
	const same = now.length === views.length && views.every((view, index) => view.pane === now[index]);
	const members = same ? now : views.map((view) => view.pane);
	useLayoutEffect(() => {
		kept.current = members;
	});
	return members;
}

/** Scroll as little as possible, including the space for the close button. */
function reveal(tab: Element | null) {
	tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
