// The subagents' bar (`SubagentsBar`, target §9 "Subagents"; ERNDL-1428): one quiet line in the composer's own column,
// right above the main conversation's composer, while the session has subagents not archived (nothing at all
// otherwise: an archived one is the agents' to restore when a person asks). A pill per subagent, the working ones first
// and then by last activity, its status mark before its name while it works or failed (an idle one has none); a press
// opens it. On a desktop as many as fit the line, the rest as "+N", which opens the list (`agent-list.tsx`: Main,
// every subagent, the archived ones' fold) in a popover above the bar, as high as the room above it (it never covers
// the composer); on a phone the pills scroll sideways in their line. All of it is A's, read on the server: the bar
// never wakes the session's worker.

import { Chip, Popover } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useMessages, useNarrowViewport, usePopup } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { markOf, SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { type OpenConversation, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { memo, type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { AgentList, runMark } from "./agent-list.tsx";
import { type Agents, type Subagent, useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The bar and its list for `session` (see the file's head). */
export function SubagentsBarView({ session }: { readonly session: SessionId }) {
	const agents = useAgents(session);
	if (agents === undefined || agents.subagents.length === 0) return null;
	return <Bar agents={agents} session={session} />;
}

/** The bar of a session with subagents not archived. */
function Bar({ session, agents }: { readonly session: SessionId; readonly agents: Agents }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const open = useOpenConversation();
	const popup = usePopup();
	// One array while no subagent changed (`useAgents` keeps it): the pills are measured again only then.
	const ordered = agents.subagents;
	const pills = useRef<HTMLDivElement>(null);
	const fit = useFitting(pills, ordered, narrow);
	// Each opening starts the list afresh: its filter, its fold.
	const [opening, setOpening] = useState(0);
	// A row's press closes the list and opens it: one function while the popup and the host's opener stay.
	const { onOpenChange } = popup;
	const openFromList = useCallback(
		(conversation: ConversationKey) => {
			onOpenChange(false);
			open?.(conversation);
		},
		[onOpenChange, open],
	);
	const hidden = ordered.length - fit;
	return (
		<div className={styles.bar} data-subagents-bar="">
			<div className={styles.chips} data-subagents-chips="" ref={pills}>
				{ordered.map(({ name, row }, at) => (
					<SubagentChip key={row.conversation} name={name} onOpen={open} row={row} shown={at < fit} />
				))}
				{hidden > 0 ? (
					<Popover.Root
						onOpenChange={(next) => {
							if (next) setOpening((value) => value + 1);
							popup.onOpenChange(next);
						}}
						open={popup.open}
					>
						<Popover.Trigger
							render={
								<button
									aria-label={t("moreSubagents", hidden)}
									className={styles.more}
									data-subagents-hidden={hidden}
									type="button"
								/>
							}
						>
							{`+${hidden}`}
						</Popover.Trigger>
						<Popover.Portal>
							{/* Above the bar, never flipped over the composer: its height is the room above (the list scrolls). */}
							<Popover.Positioner align="start" collisionAvoidance={{ side: "none" }} side="top" sideOffset={4}>
								<Popover.Popup aria-label={t("listTitle")} className={styles.popup} data-subagents-list="">
									<AgentList agents={agents} key={opening} onOpen={openFromList} session={session} />
								</Popover.Popup>
							</Popover.Positioner>
						</Popover.Portal>
					</Popover.Root>
				) : null}
			</div>
		</div>
	);
}

/**
 * A subagent's pill: its status mark before its name while it works or failed, a press opening it; `shown` while it
 * fits the line (else cut, out of the tab order). A memo: a pill renders only when its row, name or place changes.
 */
const SubagentChip = memo(function SubagentChip({
	name,
	row,
	shown,
	onOpen,
}: {
	readonly name: string;
	readonly row: Subagent["row"];
	readonly shown: boolean;
	readonly onOpen: OpenConversation | undefined;
}) {
	const mark = runMark(row.run);
	return (
		<Chip.Root
			className={styles.chip}
			data-cut={shown ? undefined : ""}
			data-subagents-chip={name}
			data-subagents-chip-state={row.run.kind}
			render={
				<button
					{...PANE_OPENS}
					onClick={() => onOpen?.(row.conversation)}
					tabIndex={shown ? 0 : -1}
					type="button"
				/>
			}
			variant="soft"
		>
			{/* An idle one has no mark: no empty slot before its name. */}
			{markOf(mark) === "idle" ? null : (
				<Chip.Icon>
					<SessionMark row={mark} />
				</Chip.Icon>
			)}
			<Chip.Label>{name}</Chip.Label>
		</Chip.Root>
	);
});

/** The room kept for "+N" when the pills don't all fit, in pixels (its width at the bar's type). */
const MORE_ROOM = 40;

/**
 * How many of the `shown` pills in `pills` fit its line (a desktop's: the rest are cut, out of the flow, and "+N"
 * follows the last shown, opening the list): all of them when they do, else as many as leave room for "+N". On a phone
 * (`narrow`) all: the line scrolls. Measured after each layout that can change it (the pills, the line's width).
 */
function useFitting(pills: RefObject<HTMLDivElement | null>, shown: readonly Subagent[], narrow: boolean): number {
	const [fit, setFit] = useState(shown.length);
	useLayoutEffect(() => {
		const line = pills.current;
		if (line === null || narrow) {
			setFit(shown.length);
			return;
		}
		const measure = () => {
			// The pills: every element but "+N" (cut ones are out of the flow, still measured).
			const elements = [...line.children].filter((element) => !element.matches("[data-subagents-hidden]"));
			const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
			const room = line.clientWidth;
			const widths = elements.map((element) => (element as HTMLElement).offsetWidth);
			const whole = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
			if (whole <= room) {
				setFit(widths.length);
				return;
			}
			let used = 0;
			let count = 0;
			for (const width of widths) {
				const next = used + (count === 0 ? 0 : gap) + width;
				if (next + gap + MORE_ROOM > room) break;
				used = next;
				count++;
			}
			setFit(count);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(line);
		return () => observer.disconnect();
	}, [pills, shown, narrow]);
	return Math.min(fit, shown.length);
}
