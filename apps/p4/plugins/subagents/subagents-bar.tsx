// The subagents' summary (`SubagentsBar`, target §9): one chip above the composer of the conversation shown (the main
// one's and a subagent's alike; in a subagent's view after "Main", the way back in one press) saying what the subagents
// do: while any works the agents' working mark runs and it
// counts them ("Subagents · 3 running"); at rest the same mark still and how many there are ("Subagents · 8"); failed
// ones counted in either ("· 1 failed"); one subagent by its name. A run that ends holds the working look a moment
// (`SETTLE_MS`), so a subagent steered on at once never flickers it. Its press opens the list in a popover over the
// conversation, at every width as Elanor's model picker opens its list: as wide as the composer and above it, at most
// about nine rows high (it scrolls past them); Escape, a press outside or Back close it (`usePopup`), the focus back on
// the chip; a row's press closes it and opens its subagent in a tab of the session's area, beside what it shows
// (`SubagentPane`; in full view where the host has no area), its "Open in full view" and Main in full view. With every
// subagent archived it stays, saying so ("Subagents · all archived"), the way to them and their Restore; nothing at all
// in a session that never had one. It reads A's subagents lists and which conversation is main alone, so the main
// conversation's activity renders none of it. All of it is A's, read on the server: the summary never wakes the
// session's worker.

import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { SubagentRow } from "@earendil-works/p4/v1/sessions";
import { Popover, useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { useOpenConversation, useSessionSide, WorkingMark } from "@earendil-works/p4/v1/web/transcript";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentList, type ListOpens } from "./agent-list.tsx";
import { type Group, groupOf } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The summary and its list for `session`, `conversation` the one shown (see the file's head). */
export function SubagentsBarView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const hold = useSessionAgent(session, BAR_READ);
	// Nothing while A loads, is refused or failed (a quiet line: the session's header says why), has no main
	// conversation yet, or has no subagents, archived ones neither.
	if (hold.kind !== "ready") return null;
	const { subagents, archivedSubagents, main } = hold.held.data;
	if (main === null || (subagents.rows.length === 0 && archivedSubagents.rows.length === 0)) return null;
	return <Bar main={main} rows={subagents.rows} session={session} shown={conversation} />;
}

/**
 * What the summary reads of A: its subagents, archived ones too (the summary stays while any is), and which
 * conversation is main. The archived list is held here, not in a child drawn only once none is left unarchived: the
 * summary and its open list stay mounted as the last one is archived (`page.md` "Holds" would remount them).
 */
const BAR_READ = ["subagents", "archivedSubagents", "main"] as const;

/**
 * The summary of a session with subagents, and its list while open; `rows` the ones not archived (none: every one is
 * archived); `shown` the one shown. In a subagent's view "Main" before it, the way back in one press.
 */
function Bar({
	session,
	rows,
	main,
	shown,
}: {
	readonly session: SessionId;
	readonly rows: readonly SubagentRow[];
	readonly main: ConversationKey;
	readonly shown: ConversationKey;
}) {
	const open = useOpenConversation();
	const popup = usePopup();
	const { t } = useMessages(messages);
	const counts = useCounts(rows);
	const settled = useSettled(counts);
	const [first, second] = rows;
	const only = second === undefined ? first?.name : undefined;
	// The composer's column: the popover's anchor, so it is as wide as the composer.
	const line = useRef<HTMLDivElement>(null);
	const focus = useRef<HTMLDivElement>(null);
	// A row's press closes the list and opens its subagent: in a tab of the area where the host shows one (beside what
	// it shows), else in full view; "Open in full view" and Main always in full view. One function each while the popup,
	// the area and the host's opener stay.
	const { onOpenChange } = popup;
	const side = useSessionSide();
	const openFull = useCallback(
		(conversation: ConversationKey) => {
			onOpenChange(false);
			open?.(conversation);
		},
		[onOpenChange, open],
	);
	// A tab opened from the list: the focus is the new view's, never back on the chip (on a phone the strip hides the
	// transcript, the chip with it): set by the tab's press, read once as the popover hands the focus back.
	const toTab = useRef(false);
	const finalFocus = useCallback(() => {
		const tab = toTab.current;
		toTab.current = false;
		return !tab;
	}, []);
	// Whether the host has an area (a tab to open), not the area itself: the list's opener stays while the area moves.
	const area = side !== undefined;
	const opens = useMemo<ListOpens>(
		() =>
			area
				? {
						kind: "tab",
						tab: (conversation) => {
							toTab.current = true;
							onOpenChange(false);
							open?.(conversation, "beside");
						},
						full: openFull,
					}
				: { kind: "full", full: openFull },
		[area, onOpenChange, open, openFull],
	);
	return (
		<div className={styles.bar} data-subagents-bar="" ref={line}>
			{shown === main ? null : (
				<Chip.Root
					className={styles.mainChip}
					data-subagents-main=""
					render={<button onClick={() => open?.(main)} type="button" />}
					variant="soft"
				>
					<Chip.Label>{t("main")}</Chip.Label>
				</Chip.Root>
			)}
			<Popover.Root popup={popup}>
				<SummaryChip counts={settled} name={only} />
				<Popover.Portal>
					{/* Above the chip, never flipped over the composer: its height is the room above (the list scrolls); as far
					from the chip as the chip is from the composer (`trayPlace`). */}
					<Popover.Positioner
						align="start"
						anchor={line}
						className={styles.trayPlace}
						collisionAvoidance={{ side: "none" }}
						side="top"
					>
						{/* The popup itself takes the focus as it opens: no row looks chosen before the reader chose one. */}
						<Popover.Popup
							className={styles.tray}
							data-subagents-list=""
							finalFocus={finalFocus}
							initialFocus={focus}
							ref={focus}
						>
							{/* The list's name alone: the chip under it says the counts, the groups say them again. */}
							<Popover.Title className={styles.trayTitle}>{t("listTitle")}</Popover.Title>
							<AgentList opens={opens} session={session} shown={shown} />
						</Popover.Popup>
					</Popover.Positioner>
				</Popover.Portal>
			</Popover.Root>
		</div>
	);
}

/** How many subagents are in each group. */
type Counts = Readonly<Record<Group, number>>;

/** The subagents' counts by group: one object while they stay, so the chip renders only when one changes. */
function useCounts(rows: readonly SubagentRow[]): Counts {
	let failed = 0;
	let running = 0;
	let done = 0;
	for (const row of rows) {
		const group = groupOf(row);
		if (group === "failed") failed++;
		else if (group === "running") running++;
		else done++;
	}
	return useMemo(() => ({ failed, running, done }), [failed, running, done]);
}

/**
 * How long the summary keeps a run's look after the last run ended: a subagent's report steered on to it again (a
 * follow-up from the main agent) starts its next run well within it, so the mark and the words never flicker.
 */
const SETTLE_MS = 1500;

/**
 * The counts the summary shows: the current ones while any subagent runs (a start shows at once), else the last ones
 * with a run until the subagents rested for `SETTLE_MS`; the current ones at once for any other change, and once none
 * is left unarchived (an archived run shows no more).
 */
function useSettled(counts: Counts): Counts {
	const working = counts.running > 0;
	const none = counts.running + counts.failed + counts.done === 0;
	const [rested, setRested] = useState(counts);
	useEffect(() => {
		if (working) {
			setRested(counts);
			return;
		}
		const timer = setTimeout(() => setRested(counts), SETTLE_MS);
		return () => clearTimeout(timer);
	}, [counts, working]);
	return working || none || rested.running === 0 ? counts : rested;
}

/** One of the summary's words: its key, its text, and whether it counts failures (the negative colour). */
type SummaryWord = { readonly key: "running" | "all" | "archived" | "failed"; readonly text: string };

/**
 * What the summary says after its title: while any runs, how many run; at rest, how many there are (none: every one is
 * archived, as the summary shows only then); then how many failed, if any.
 */
function useSummaryWords(counts: Counts): readonly SummaryWord[] {
	const { t } = useMessages(messages);
	const all = counts.running + counts.failed + counts.done;
	const first: SummaryWord =
		counts.running > 0
			? { key: "running", text: t("runningCount", counts.running) }
			: all === 0
				? { key: "archived", text: t("allArchived") }
				: { key: "all", text: String(all) };
	return counts.failed > 0 ? [first, { key: "failed", text: t("failedCount", counts.failed) }] : [first];
}

/** The summary's words after a title, each after a middle dot (see `useSummaryWords`). */
function SummaryWords({ counts }: { readonly counts: Counts }) {
	return useSummaryWords(counts).map(({ key, text }) => (
		<span className={styles.count} data-subagents-count={key} key={key}>
			{text}
		</span>
	));
}

/**
 * The summary chip, the list's trigger: the agents' working mark (running while any subagent runs, else still: one
 * place and size, so starting and stopping moves nothing), its title (the one subagent's name, else "Subagents"; muted
 * at rest) and its words. No caret: the list opens over the conversation from it. A memo: it renders only when a shown
 * count or its name changes.
 */
const SummaryChip = memo(function SummaryChip({
	name,
	counts,
}: {
	readonly name: string | undefined;
	readonly counts: Counts;
}) {
	const { t } = useMessages(messages);
	const title = name ?? t("listTitle");
	const working = counts.running > 0;
	const words = useSummaryWords(counts);
	// One subagent at rest and not failed: its name says it all.
	const quiet = name !== undefined && !working && counts.failed === 0;
	return (
		<Popover.Trigger
			render={
				<Chip.Root
					className={styles.summary}
					data-subagents-summary=""
					data-subagents-summary-state={working ? "running" : "resting"}
					render={
						<button
							aria-label={quiet ? title : t("summaryLabel", title, words.map(({ text }) => text).join(", "))}
							type="button"
						/>
					}
					variant="soft"
				/>
			}
		>
			<Chip.Icon>
				<WorkingMark working={working} />
			</Chip.Icon>
			<Chip.Label>
				<span className={styles.summaryTitle}>{title}</span>
				{quiet ? null : <SummaryWords counts={counts} />}
			</Chip.Label>
		</Popover.Trigger>
	);
});
