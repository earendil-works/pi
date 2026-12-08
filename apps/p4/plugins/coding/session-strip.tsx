// A session's area on a phone (target §20, "The session frame"): one view full screen under a strip of Elanor chips,
// Chat (the transcript) first, then every open view in the area's order with its × and, while unseen, its dot, then
// what the frame ends it with (Things · N); a strip only while there is more than Chat to show. A chip focuses its view
// (`act.focus`: from Chat or back to it a step, between two views a replace, so Back from a view lands on Chat); ×
// closes its view (the shown one: Chat shows, in place). The transcript stays mounted while a view shows. The same
// stored area as the desktop's grid, read flat.

import { Chip } from "@earendil-works/elanor-react";
import { type Pane, type PaneId, type PaneNode, panesOf, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useEffect, useRef } from "react";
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
	end,
}: {
	readonly panes: readonly Pane[];
	readonly tree: PaneNode;
	readonly focused: PaneId;
	readonly act: AreaActions;
	readonly end: ReactNode;
}) {
	const { t } = useMessages(messages);
	const byId = new Map(panes.map((pane) => [pane.pane, pane]));
	const chat = byId.get(TRANSCRIPT)!;
	const order = [chat, ...panesOf(tree).flatMap((pane) => (pane === TRANSCRIPT ? [] : (byId.get(pane) ?? [])))];
	const shown = byId.get(focused) ?? chat;
	const chips = useRef<HTMLDivElement>(null);
	useEffect(() => {
		chips.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, []);
	return (
		<div className={styles.stripForm} data-coding-strip-form="">
			{order.length > 1 || end !== undefined ? (
				<div aria-label={t("views")} className={styles.strip} data-coding-strip="" ref={chips} role="tablist">
					{order.map((pane) => (
						<Chip.Root
							data-active={pane === shown ? "" : undefined}
							data-coding-chip={pane.pane}
							key={pane.pane}
							variant={pane === shown ? "soft" : "outline"}
						>
							<Chip.Label
								render={
									<button
										aria-selected={pane === shown}
										className={styles.chipTab}
										onClick={() => act.focus(pane.pane)}
										role="tab"
										type="button"
									/>
								}
							>
								{pane.title}
							</Chip.Label>
							{pane.unseen === true ? (
								<span
									aria-label={t("unseen")}
									className={styles.unseen}
									data-coding-unseen={pane.pane}
									role="img"
								/>
							) : null}
							{pane.closable ? (
								<Chip.Remove
									aria-label={t("closeView", pane.title)}
									data-coding-chip-close={pane.pane}
									onClick={() => act.close([pane.pane])}
								/>
							) : null}
						</Chip.Root>
					))}
					{end}
				</div>
			) : null}
			{/* The transcript stays mounted under a view (its place and draft kept for Back); a view mounts when shown. */}
			<div className={styles.stripBody} data-coding-strip-body={TRANSCRIPT} hidden={shown !== chat}>
				{chat.render()}
			</div>
			{shown === chat ? null : (
				<div className={styles.stripBody} data-coding-strip-body={shown.pane} key={shown.pane}>
					{shown.render()}
				</div>
			)}
		</div>
	);
}
