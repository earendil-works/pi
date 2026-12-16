// A session's area on a phone (target §20, "The session frame"): one view full screen under the session's strip: Chat
// (the transcript) pinned at the start, the "+" chip adding a view (`add-view.tsx`) and Things · N (what the frame ends
// it with) pinned at the end, and every open view between them in the area's order, a row that scrolls sideways (no
// scrollbar, the platform's momentum, its edges fading) of Elanor chips that keep a readable width (a name cut at about
// twelve characters, in italics while its group's pending tab until a double tap keeps it, the edit `keep`, its dot
// while unseen and its × inside); a strip only while there is more than Chat to show (with a "+", always). The shown
// chip scrolls into view when it changes, and a view opened unseen scrolls its chip into view, so its dot is seen. A
// chip focuses its view (`act.focus`: from Chat or back to it a step, between two views a replace, so Back from a view
// lands on Chat); × closes its view (the shown one: Chat shows, in place). The transcript stays mounted while a view
// shows, and so does a view the area keeps mounted (`Pane.keepMounted`: a thing's view keeping state that lives only in
// the page). The same stored area as the desktop's grid, read flat.

import { Chip } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { groupsOf, type Pane, type PaneId, type PaneNode, panesOf } from "@earendil-works/p4/v1/web/layout";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { TRANSCRIPT } from "./area-grid.ts";
import type { AreaActions } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** The phone's form of a session's area over `panes` (the transcript's and each view's) in `tree`'s order. */
export function SessionStrip({
	panes,
	tree,
	focused,
	act,
	add,
	end,
}: {
	readonly panes: readonly Pane[];
	readonly tree: PaneNode;
	readonly focused: PaneId;
	readonly act: AreaActions;
	/** The "+" chip after the views; none: nothing to add. */
	readonly add: ReactNode;
	readonly end: ReactNode;
}) {
	const { t } = useMessages(messages);
	const byId = new Map(panes.map((pane) => [pane.pane, pane]));
	const chat = byId.get(TRANSCRIPT)!;
	const pending = new Set(groupsOf(tree).flatMap((group) => group.pending ?? []));
	const order = [chat, ...panesOf(tree).flatMap((pane) => (pane === TRANSCRIPT ? [] : (byId.get(pane) ?? [])))];
	const shown = byId.get(focused) ?? chat;
	const views = useRef<HTMLDivElement>(null);
	useScrolledIntoView(views, shown === chat ? undefined : shown.pane, order);
	useFadedEdges(views, order.length);
	const chip = (pane: Pane) => (
		<Chip.Root
			className={pane === chat ? undefined : styles.viewChip}
			data-active={pane === shown ? "" : undefined}
			data-coding-chip={pane.pane}
			data-coding-pending={pending.has(pane.pane) ? "" : undefined}
			key={pane.pane}
			variant={pane === shown ? "soft" : "outline"}
		>
			<Chip.Label
				render={
					<button
						aria-selected={pane === shown}
						className={styles.chipTab}
						onClick={() => act.focus(pane.pane, { by: "tab" })}
						onDoubleClick={() => {
							if (pending.has(pane.pane)) act.arrange({ kind: "keep", pane: pane.pane });
						}}
						role="tab"
						title={pane.title}
						type="button"
					/>
				}
			>
				{pane.title}
				{pane.unseen === true ? <span className={styles.unseenLabel}>, {t("unseen")}</span> : null}
			</Chip.Label>
			{pane.unseen === true ? (
				<span aria-hidden="true" className={styles.unseen} data-coding-unseen={pane.pane} />
			) : null}
			{pane.closable ? (
				<Chip.Remove
					aria-label={t("closeView", pane.title)}
					data-coding-chip-close={pane.pane}
					onClick={() => act.close([pane.pane])}
				/>
			) : null}
		</Chip.Root>
	);
	return (
		<div className={styles.stripForm} data-coding-strip-form="">
			{order.length > 1 || add !== undefined || end !== undefined ? (
				<div className={styles.strip} data-coding-strip="">
					<div className={styles.stripTabs}>
						<div aria-label={t("views")} className={styles.stripList} role="tablist">
							{chip(chat)}
							<div className={styles.stripViews} data-coding-strip-views="" ref={views}>
								{order.slice(1).map(chip)}
							</div>
						</div>
						{add}
					</div>
					{end}
				</div>
			) : null}
			{/* The transcript stays mounted under a view (its place and draft kept for Back); a view mounts when shown, and
			stays while another shows where it keeps mounted. */}
			<div className={styles.stripBody} data-coding-strip-body={TRANSCRIPT} hidden={shown !== chat}>
				{chat.content}
			</div>
			{order.slice(1).map((pane) =>
				pane === shown ? (
					// Keyed by its view: another view is another mount, and a kept one's the same mount shown again.
					<div className={styles.stripBody} data-coding-strip-body={pane.pane} key={pane.pane}>
						{pane.content}
					</div>
				) : pane.keepMounted === true ? (
					// A class of its own, so the chrome's scroll keeping counts only the shown view's place.
					<div className={styles.stripKept} data-coding-strip-kept={pane.pane} key={pane.pane}>
						{pane.content}
					</div>
				) : null,
			)}
		</div>
	);
}

/**
 * Scrolls `views`' chip of `shown` (none: Chat, pinned outside it) into view when it changes, and keeps it there while
 * the chips' widths change (names loading); and the chip of a view that turned up unseen among `order` (the newest),
 * so its dot is seen. The person's own scrolling is left alone otherwise.
 */
function useScrolledIntoView(
	views: RefObject<HTMLDivElement | null>,
	shown: PaneId | undefined,
	order: readonly Pane[],
): void {
	// biome-ignore lint/correctness/useExhaustiveDependencies: a chip added or gone (`order.length`) is observed anew.
	useEffect(() => {
		const row = views.current;
		if (shown === undefined || row === null) return;
		// Observed chips report their size at once, then each change: a chip that widens (its name loaded) moves the
		// ones after it, and the shown one is kept in view.
		const resized = new ResizeObserver(() => chipOf(row, shown)?.scrollIntoView(NEAREST));
		for (const chip of row.children) resized.observe(chip);
		return () => resized.disconnect();
	}, [views, shown, order.length]);
	// The unseen views at the last render: a view unseen now and not then turned up since.
	const unseen = useRef<ReadonlySet<PaneId>>(new Set());
	useEffect(() => {
		const now = new Set(order.flatMap((pane) => (pane.unseen === true ? [pane.pane] : [])));
		const fresh = [...now].filter((pane) => !unseen.current.has(pane)).at(-1);
		unseen.current = now;
		if (fresh !== undefined) chipOf(views.current, fresh)?.scrollIntoView(NEAREST);
	});
}

/** Scrolled only as far as needed, inside the strip's row, not the page. */
const NEAREST: ScrollIntoViewOptions = { block: "nearest", inline: "nearest" };

/** The chip of `pane` in `views`. */
function chipOf(views: HTMLElement | null, pane: PaneId): Element | null | undefined {
	return views?.querySelector(`[data-coding-chip="${CSS.escape(pane)}"]`);
}

/**
 * Marks the edges of `views` that have chips out of sight beyond them (`data-fade-start`, `data-fade-end`), which fade
 * there: a row that fits fades nowhere, and gives its chips the whole room. Follows its scrolling, its size and its
 * `chips`' sizes.
 */
function useFadedEdges(views: RefObject<HTMLDivElement | null>, chips: number): void {
	// biome-ignore lint/correctness/useExhaustiveDependencies: a chip added or gone (`chips`) is observed anew.
	useEffect(() => {
		const row = views.current;
		if (row === null) return;
		const mark = () => {
			const start = row.scrollLeft > 1;
			const end = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
			// Written only when it changes: a scroll fires this on every frame.
			if (start !== row.hasAttribute("data-fade-start")) row.toggleAttribute("data-fade-start", start);
			if (end !== row.hasAttribute("data-fade-end")) row.toggleAttribute("data-fade-end", end);
		};
		mark();
		const resized = new ResizeObserver(mark);
		resized.observe(row);
		for (const chip of row.children) resized.observe(chip);
		row.addEventListener("scroll", mark, { passive: true });
		return () => {
			resized.disconnect();
			row.removeEventListener("scroll", mark);
		};
	}, [views, chips]);
}
