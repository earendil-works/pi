// A session's area on a phone: the desktop grid read flat. Chat stays pinned, the other tabs scroll between it and
// the group's two actions. Only the shown view has a close button. The area's moves own focus, previews and history.

import { IconButton, Tabs } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages } from "@earendil-works/p4/v1/web";
import { groupsOf, type Pane, type PaneId, type PaneNode, panesOf } from "@earendil-works/p4/v1/web/layout";
import { useLayoutEffect, useRef } from "react";
import { AddViewPicker } from "./add-view.tsx";
import { TRANSCRIPT } from "./area-grid.ts";
import type { AreaActions } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { RecallThingsPicker } from "./recall-things.tsx";
import type { SidePart } from "./session-parts.ts";
import type { SessionThingRows } from "./session-things.tsx";

/** A session's tabs in `tree` order, followed by the same addable entries and recallable things as on desktop. */
export function SessionStrip({
	panes,
	tree,
	focused,
	act,
	entries,
	things,
}: {
	readonly panes: readonly Pane[];
	readonly tree: PaneNode;
	readonly focused: PaneId;
	readonly act: AreaActions;
	readonly entries: readonly SidePart[];
	readonly things: SessionThingRows;
}) {
	const { t } = useMessages(messages);
	const byId = new Map(panes.map((pane) => [pane.pane, pane]));
	const chat = byId.get(TRANSCRIPT)!;
	const pending = new Set(groupsOf(tree).flatMap((group) => group.pending ?? []));
	const views = panesOf(tree).flatMap((pane) => (pane === TRANSCRIPT ? [] : (byId.get(pane) ?? [])));
	const shown = byId.get(focused) ?? chat;
	const row = useTabScroll(tree, views, shown.pane);
	const recall = things.kind === "failed" || things.rows.length > 0;
	function keep(pane: PaneId) {
		if (pending.has(pane)) act.arrange({ kind: "keep", pane });
	}
	const tab = (pane: Pane) => (
		<span
			className={styles.stripTab}
			data-active={pane === shown ? "" : undefined}
			data-coding-chip={pane.pane}
			data-coding-pending={pending.has(pane.pane) ? "" : undefined}
			key={pane.pane}
		>
			<Tabs.Tab
				className={styles.tabButton}
				onClick={(event) => {
					// A second press on the selected tab can bring its close button back after scrolling.
					if (pane === shown) reveal(event.currentTarget.parentElement);
					else act.focus(pane.pane, { by: "tab" });
				}}
				onDoubleClick={() => keep(pane.pane)}
				title={pane.title}
				value={pane.pane}
			>
				<span className={styles.tabTitle}>{pane.title}</span>
				{pane.unseen === true ? (
					<>
						<span className={styles.unseenLabel}>, {t("unseen")}</span>
						<span aria-hidden="true" className={styles.unseen} data-coding-unseen={pane.pane} />
					</>
				) : null}
			</Tabs.Tab>
			{pane === shown && pane.closable ? (
				<IconButton
					aria-label={t("closeView", pane.title)}
					className={styles.tabClose}
					data-coding-chip-close={pane.pane}
					onClick={(event) => {
						// Revealing a clipped tab can put × under the second tap of a double tap to keep it.
						if (event.detail > 1) keep(pane.pane);
						else act.close([pane.pane]);
					}}
				>
					<CloseIcon />
				</IconButton>
			) : null}
		</span>
	);
	return (
		<Tabs.Root className={styles.stripForm} data-coding-strip-form="" value={shown.pane}>
			{views.length > 0 || entries.length > 0 || recall ? (
				<div className={styles.strip} data-coding-strip="">
					<Tabs.List aria-label={t("views")} className={styles.stripList}>
						{tab(chat)}
						<div className={styles.stripViews} data-coding-strip-views="" ref={row}>
							{views.map(tab)}
						</div>
					</Tabs.List>
					{entries.length > 0 ? <AddViewPicker entries={entries} onAdd={act.add} /> : null}
					{recall ? <RecallThingsPicker things={things} onAdd={act.add} /> : null}
				</div>
			) : null}
			{/* Chat keeps its draft. Other views keep their mount only on request, with no scroll keeper while hidden. */}
			<Tabs.Panel
				className={styles.stripChat}
				data-coding-strip-body={TRANSCRIPT}
				hidden={shown !== chat}
				keepMounted
				value={TRANSCRIPT}
			>
				{chat.content}
			</Tabs.Panel>
			{views.map((pane) =>
				pane === shown || pane.keepMounted === true ? (
					<Tabs.Panel
						className={pane === shown ? styles.stripView : styles.stripKept}
						data-coding-strip-body={pane === shown ? pane.pane : undefined}
						data-coding-strip-kept={pane === shown ? undefined : pane.pane}
						keepMounted
						key={pane.pane}
						value={pane.pane}
					>
						{pane.content}
					</Tabs.Panel>
				) : null,
			)}
		</Tabs.Root>
	);
}

/** Reveal a selection or the newest unseen tab, even as titles load. Leave the person's own scrolling alone. */
function useTabScroll(tree: PaneNode, views: readonly Pane[], shown: PaneId) {
	const row = useRef<HTMLDivElement>(null);
	const unseen = useRef<ReadonlySet<PaneId> | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: tree (including preview replacement) and count track tab membership. ResizeObserver handles name changes.
	useLayoutEffect(() => {
		const list = row.current;
		if (list === null) return;
		const previous = unseen.current;
		const now = new Set(views.flatMap((pane) => (pane.unseen === true ? [pane.pane] : [])));
		unseen.current = now;
		// When restoring an area with unseen tabs, the address's selected view comes first.
		const fresh =
			previous === undefined && shown !== TRANSCRIPT ? undefined : [...now].findLast((pane) => !previous?.has(pane));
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
	}, [shown, tree, views.length]);
	return row;
}

/** Scroll as little as possible, including the space for the close button. */
function reveal(tab: Element | null) {
	tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
