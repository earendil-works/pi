// The subagents' bar (`SubagentsBar`, target §9 "Subagents"; ERNDL-1428): one quiet line in the composer's own column,
// right above the main conversation's composer, while the session has subagents (nothing at all without): a small chip
// per running subagent (a working mark and its name; a press opens it), as many as fit the line on a desktop, the rest
// as "+N" that opens the list; on a phone the chips scroll sideways in their line. Then "3 subagents" (or "2 archived"
// once none is left unarchived, the list opening with its Archived fold open), which opens the list
// (`agent-list.tsx`): on a desktop a popover above the bar, anchored to that button's end, its height the room above it
// (it never covers the composer); on a phone a sheet (`useSheet`: Back closes it first). A row opens its transcript
// (the host's `useOpenConversation`). All of it is A's, read on the server: the bar never wakes the session's worker.

import { Chip, Popover } from "@earendil-works/elanor-react";
import type { ConversationKey, SessionId } from "@earendil-works/p4/v1";
import {
	SessionMark,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	useOpenConversation,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AgentList, WORKING } from "./agent-list.tsx";
import { type Agents, type Subagent, useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The bar and its list for `session` (see the file's head). */
export function SubagentsBarView({ session }: { readonly session: SessionId }) {
	const agents = useAgents(session);
	if (agents === undefined) return null;
	// Every subagent is named on A, archived ones too.
	const archived = agents.named.size - agents.subagents.length;
	if (agents.subagents.length === 0 && archived === 0) return null;
	return <Bar agents={agents} archived={archived} session={session} />;
}

/** The bar of a session with subagents: `archived` of them archived. */
function Bar({
	session,
	agents,
	archived,
}: {
	readonly session: SessionId;
	readonly agents: Agents;
	readonly archived: number;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const open = useOpenConversation();
	const popup = usePopup();
	const sheet = useSheet();
	// One array while A's lists don't change (`useAgents` keeps its value): the chips are measured again only then.
	const running = useMemo(() => agents.subagents.filter(({ row }) => row.run.kind === "busy"), [agents.subagents]);
	const chips = useRef<HTMLDivElement>(null);
	const fit = useFitting(chips, running, narrow);
	const onlyArchived = agents.subagents.length === 0;
	// Each opening starts the list afresh: its filter, its fold.
	const [opening, setOpening] = useState(0);
	const showList = () => {
		setOpening((count) => count + 1);
		if (narrow) sheet.open(SHEET);
		else popup.onOpenChange(true);
	};
	const close = () => {
		if (sheet.isOpen(SHEET)) sheet.close();
		popup.onOpenChange(false);
	};
	const list = (
		<AgentList
			agents={agents}
			archivedOpen={onlyArchived}
			key={opening}
			onOpen={(conversation: ConversationKey) => {
				close();
				open?.(conversation);
			}}
			session={session}
		/>
	);
	const count = (
		<button
			className={styles.count}
			data-subagents-count={onlyArchived ? undefined : agents.subagents.length}
			data-subagents-archived-count={onlyArchived ? archived : undefined}
			onClick={narrow ? showList : undefined}
			type="button"
		>
			{onlyArchived ? t("archivedCount", archived) : t("subagents", agents.subagents.length)}
		</button>
	);
	const hidden = running.length - fit;
	return (
		<div className={styles.bar} data-subagents-bar="">
			<div className={styles.chips} data-subagents-chips="" ref={chips}>
				{running.map(({ name, row }, at) => (
					<Chip.Root
						className={styles.chip}
						data-cut={at < fit ? undefined : ""}
						data-subagents-chip={name}
						key={row.conversation}
						render={
							<button onClick={() => open?.(row.conversation)} tabIndex={at < fit ? 0 : -1} type="button" />
						}
						variant="soft"
					>
						<Chip.Icon>
							<SessionMark row={WORKING} />
						</Chip.Icon>
						<Chip.Label>{name}</Chip.Label>
					</Chip.Root>
				))}
			</div>
			{hidden > 0 ? (
				<button
					aria-label={t("moreRunning", hidden)}
					className={styles.more}
					data-subagents-more-running={hidden}
					onClick={showList}
					type="button"
				>
					{`+${hidden}`}
				</button>
			) : null}
			{narrow || sheet.isOpen(SHEET) ? (
				<>
					{count}
					{sheet.isOpen(SHEET) ? (
						<SheetFrame onClose={sheet.close} title={t("listTitle")}>
							<div className={styles.sheet} data-subagents-list="">
								{list}
							</div>
						</SheetFrame>
					) : null}
				</>
			) : (
				<Popover.Root
					onOpenChange={(next) => {
						if (next) setOpening((value) => value + 1);
						popup.onOpenChange(next);
					}}
					open={popup.open}
				>
					<Popover.Trigger render={count} />
					<Popover.Portal>
						{/* Above the bar, never flipped over the composer: its height is the room above (the list scrolls). */}
						<Popover.Positioner align="end" collisionAvoidance={{ side: "none" }} side="top" sideOffset={4}>
							<Popover.Popup aria-label={t("listTitle")} className={styles.popup} data-subagents-list="">
								{list}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			)}
		</div>
	);
}

/** The list's sheet on a phone. */
const SHEET = "subagents";

/** The room kept for "+N" when the chips don't all fit, in pixels (its width at the bar's type, with its gap). */
const MORE_ROOM = 40;

/**
 * How many of the `running` chips in `chips` fit its line (a desktop's: the rest are cut, "+N" opens the list): all of
 * them when they do, else as many as leave room for "+N". On a phone (`narrow`) all: the line scrolls. Measured after
 * each layout that can change it (the chips, the line's width).
 */
function useFitting(chips: RefObject<HTMLDivElement | null>, running: readonly Subagent[], narrow: boolean): number {
	const [fit, setFit] = useState(running.length);
	useLayoutEffect(() => {
		const line = chips.current;
		if (line === null || narrow) {
			setFit(running.length);
			return;
		}
		const measure = () => {
			const elements = [...line.children] as HTMLElement[];
			const gap = Number.parseFloat(getComputedStyle(line).columnGap) || 0;
			// The line's width without "+N": the bar's room for chips, whether "+N" shows now or not.
			const more = line.nextElementSibling?.matches("[data-subagents-more-running]") === true;
			const room = line.clientWidth + (more ? (line.nextElementSibling as HTMLElement).offsetWidth + gap : 0);
			const widths = elements.map((element) => element.offsetWidth);
			const whole = widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, widths.length - 1);
			if (whole <= room) {
				setFit(widths.length);
				return;
			}
			let used = 0;
			let count = 0;
			for (const width of widths) {
				const next = used + (count === 0 ? 0 : gap) + width;
				if (next > room - MORE_ROOM) break;
				used = next;
				count++;
			}
			setFit(count);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(line.parentElement!);
		return () => observer.disconnect();
	}, [chips, running, narrow]);
	return Math.min(fit, running.length);
}
