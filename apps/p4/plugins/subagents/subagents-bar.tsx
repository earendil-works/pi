// The subagents' bar (`SubagentsBar`, target §9): "Main" and a pill per subagent above the composer of the conversation
// shown, in the main conversation's view and in a subagent's alike, so the way between them stays where it was; the
// shown one's pill is selected (Elanor's chip selection). Nothing at all when every subagent is archived: an archived
// one is the agents' to restore when a person asks. It reads A's subagents list and which conversation is main alone
// (`agents.ts`), so the main conversation's activity renders none of it. All of it is A's, read on the server: the bar
// never wakes the session's worker.

import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { SubagentRow } from "@earendil-works/p4/v1/sessions";
import { Popover, useMessages, useNarrowViewport, usePopup } from "@earendil-works/p4/v1/web";
import { SessionMark, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { type OpenConversation, useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { memo, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AgentList, runStatus } from "./agent-list.tsx";
import { byWork } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The bar and its list for `session`, `conversation` the one shown (see the file's head). */
export function SubagentsBarView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const hold = useSessionAgent(session, BAR_READ);
	const rows = hold.kind === "ready" ? hold.held.data.subagents.rows : undefined;
	// Sorted once per change of A's list (the main conversation's activity changes none of it).
	const ordered = useMemo(() => (rows === undefined ? undefined : byWork(rows)), [rows]);
	const main = hold.kind === "ready" ? hold.held.data.main : null;
	// Nothing while A loads, is refused or failed (a quiet line: the session's header says why), has no main
	// conversation yet, or has no subagents.
	if (main === null || ordered === undefined || ordered.length === 0) return null;
	return <Bar main={main} ordered={ordered} session={session} shown={conversation} />;
}

/** What the bar reads of A: its subagents not archived and which conversation is main. */
const BAR_READ = ["subagents", "main"] as const;

/**
 * The bar of a session with subagents not archived (`ordered`, in the page's order), `shown` the conversation shown.
 * "Main" stays out of the measured line: no "+N" ever hides the way back.
 */
function Bar({
	session,
	ordered,
	main,
	shown,
}: {
	readonly session: SessionId;
	readonly ordered: readonly SubagentRow[];
	readonly main: ConversationKey;
	readonly shown: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const open = useOpenConversation();
	// One array per change of A's list: the pills are measured again only then.
	const pills = useRef<HTMLDivElement>(null);
	const fit = useFitting(pills, ordered, narrow);
	const hidden = ordered.length - fit;
	// The shown subagent among the cut ones: "+N" is selected in its stead.
	const shownAt = ordered.findIndex((row) => row.conversation === shown);
	return (
		<div className={styles.bar} data-subagents-bar="">
			<Chip.Root
				className={styles.chip}
				data-subagents-main=""
				render={<button {...selection(shown === main)} onClick={() => open?.(main)} type="button" />}
				variant="soft"
			>
				<Chip.Label>{t("main")}</Chip.Label>
			</Chip.Root>
			<div className={styles.chips} data-subagents-chips="" ref={pills}>
				{ordered.map((row, at) => (
					<SubagentChip
						key={row.conversation}
						name={row.name}
						onOpen={open}
						row={row}
						selected={at === shownAt}
						shown={at < fit}
					/>
				))}
				{hidden > 0 ? <More hidden={hidden} open={open} selected={shownAt >= fit} session={session} /> : null}
			</div>
		</div>
	);
}

/**
 * The attributes of a pill for the conversation shown (`selected`): Elanor's chip selection look (`data-selected`,
 * the information fill) and `aria-current`, so a screen reader says which one is shown; none for the others. A chip
 * takes them on its rendered element: `Chip.Root` sets its own `data-selected` from a composer's selection alone, and
 * the rendered element's props win over it.
 */
function selection(selected: boolean): { readonly "data-selected"?: ""; readonly "aria-current"?: "true" } {
	return selected ? SELECTED : NOT_SELECTED;
}

const SELECTED = { "data-selected": "", "aria-current": "true" } as const;

const NOT_SELECTED = {} as const;

/**
 * "+N" and the list it opens: its own popup, so whether the list is open lives only while "+N" shows (gone with it,
 * never opening by itself when "+N" comes back).
 */
function More({
	session,
	hidden,
	selected,
	open,
}: {
	readonly session: SessionId;
	readonly hidden: number;
	readonly selected: boolean;
	readonly open: OpenConversation | undefined;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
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
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				onClick={() => setOpening((value) => value + 1)}
				render={
					<button
						aria-label={t("moreSubagents", hidden)}
						className={styles.more}
						{...selection(selected)}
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
						<AgentList key={opening} onOpen={openFromList} session={session} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * A subagent's pill: its status mark before its name while it works or failed, a press opening it; `selected` while
 * its conversation is shown; `shown` while it fits the line (else cut, out of the tab order). A memo: a pill renders
 * only when its row, name, selection or place changes.
 */
const SubagentChip = memo(function SubagentChip({
	name,
	row,
	selected,
	shown,
	onOpen,
}: {
	readonly name: string;
	readonly row: SubagentRow;
	readonly selected: boolean;
	readonly shown: boolean;
	readonly onOpen: OpenConversation | undefined;
}) {
	const status = runStatus(row.run);
	return (
		<Chip.Root
			className={styles.chip}
			data-cut={shown ? undefined : ""}
			data-subagents-chip={name}
			data-subagents-chip-state={row.run.kind}
			render={
				<button
					{...selection(selected)}
					onClick={() => onOpen?.(row.conversation)}
					tabIndex={shown ? 0 : -1}
					type="button"
				/>
			}
			variant="soft"
		>
			{/* An idle one has no mark: no empty slot before its name. */}
			{status === "idle" ? null : (
				<Chip.Icon>
					<SessionMark reason={row.run.kind === "failed" ? row.run.reason : undefined} status={status} />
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
function useFitting(pills: RefObject<HTMLDivElement | null>, shown: readonly SubagentRow[], narrow: boolean): number {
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
