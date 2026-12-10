// The subagents' bar (`SubagentsBar`, target §9 "Subagents"; ERNDL-1428): one quiet line in the composer's own column,
// right above the main conversation's composer, while the session has subagents not archived (nothing at all
// otherwise: an archived one is the agents' to restore when a person asks). A pill per subagent, the working ones first
// and then by last activity, each with its status mark (working, failed, idle) and its name; a press opens it. As many
// as fit the line on a desktop, the rest as "+N"; on a phone the pills scroll sideways in their line. At the line's end
// a quiet button opens the list (`agent-list.tsx`: Main, every subagent, the archived ones' fold), as "+N" does: on a
// desktop a popover above the bar, anchored to that button, as high as the room above it (it never covers the
// composer); on a phone a sheet (`useSheet`: Back closes it first). All of it is A's, read on the server: the bar never
// wakes the session's worker.

import { Chip, IconButton, Popover } from "@earendil-works/elanor-react";
import type { ConversationKey, SessionId } from "@earendil-works/p4/v1";
import {
	ExpandLessIcon,
	SessionMark,
	SheetFrame,
	useMessages,
	useNarrowViewport,
	useOpenConversation,
	usePopup,
	useSheet,
} from "@earendil-works/p4/v1/web";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AgentList, byWork, runMark } from "./agent-list.tsx";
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
	const sheet = useSheet();
	// One array while A's lists don't change (`useAgents` keeps its value): the pills are measured again only then.
	const ordered = useMemo(() => [...agents.subagents].sort(byWork), [agents.subagents]);
	const pills = useRef<HTMLDivElement>(null);
	const fit = useFitting(pills, ordered, narrow);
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
			key={opening}
			onOpen={(conversation: ConversationKey) => {
				close();
				open?.(conversation);
			}}
			session={session}
		/>
	);
	const listButton = (
		<IconButton
			aria-label={t("listTitle")}
			className={styles.listButton}
			data-subagents-list-button=""
			hierarchy="tertiary"
			onClick={narrow ? showList : undefined}
		>
			<ExpandLessIcon />
		</IconButton>
	);
	const hidden = ordered.length - fit;
	return (
		<div className={styles.bar} data-subagents-bar="">
			<div className={styles.chips} data-subagents-chips="" ref={pills}>
				{ordered.map(({ name, row }, at) => (
					<Chip.Root
						className={styles.chip}
						data-cut={at < fit ? undefined : ""}
						data-subagents-chip={name}
						data-subagents-chip-state={row.run.kind}
						key={row.conversation}
						render={
							<button onClick={() => open?.(row.conversation)} tabIndex={at < fit ? 0 : -1} type="button" />
						}
						variant="soft"
					>
						<Chip.Icon>
							<SessionMark row={runMark(row.run)} />
						</Chip.Icon>
						<Chip.Label>{name}</Chip.Label>
					</Chip.Root>
				))}
				{hidden > 0 ? (
					<button
						aria-label={t("moreSubagents", hidden)}
						className={styles.more}
						data-subagents-hidden={hidden}
						onClick={showList}
						type="button"
					>
						{`+${hidden}`}
					</button>
				) : null}
			</div>
			{narrow || sheet.isOpen(SHEET) ? (
				<>
					{listButton}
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
					<Popover.Trigger render={listButton} />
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
