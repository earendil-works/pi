// The subagents' summary (`SubagentsBar`, target §9): one chip above the session's composer saying what the subagents
// do: while any works the agents' working mark runs and it
// counts them ("Subagents · 3 running"); at rest the same mark still and how many there are ("Subagents · 8"); failed
// ones counted in either ("· 1 failed"); one subagent by its name. A run that ends holds the working look a moment
// (`SETTLE_MS`), so a subagent steered on at once never flickers it. Its press opens the list in a popover over the
// conversation, at every width as Elanor's model picker opens its list: as wide as the composer and above it, at most
// about nine rows high (it scrolls past them); Escape, a press outside or Back close it (`usePopup`), the focus back on
// the chip; a row's press closes it and opens its subagent in a tab of the session's area (`SubagentPane`, through the
// host's `useOpenConversation`). Nothing while no subagent is left unarchived (Mario: "all archived" told nothing), nor
// in a host with no opener. It reads A's subagents alone, so the main conversation's activity renders none of it. All of it is A's, read on the server: the summary never wakes the
// session's worker.

import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { type OpenConversation, useOpenConversation, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentList } from "./agent-list.tsx";
import { type Group, groupOf } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** The summary and its list for `session` (see the file's head). */
export function SubagentsBarView({ session }: { readonly session: SessionId }) {
	const hold = useSessionAgent(session, BAR_READ);
	const open = useOpenConversation();
	// Nothing while A loads, is refused or failed (a quiet line: the session's header says why), with no subagent left
	// unarchived, or where nothing opens one.
	if (hold.kind !== "ready" || open === undefined) return null;
	const { subagents } = hold.held.data;
	if (subagents.rows.length === 0) return null;
	return <Bar open={open} rows={subagents.rows} session={session} />;
}

/** What the summary reads of A: its subagents not archived. */
const BAR_READ = ["subagents"] as const;

/** The summary of a session with subagents `rows` (not archived), and its list while open; `open` opens a tab. */
function Bar({
	session,
	rows,
	open,
}: {
	readonly session: SessionId;
	readonly rows: readonly SubagentRow[];
	readonly open: OpenConversation;
}) {
	const popup = usePopup();
	const { t } = useMessages(messages);
	const counts = useCounts(rows);
	const settled = useSettled(counts);
	const [first, second] = rows;
	const only = second === undefined ? first?.name : undefined;
	// The composer's column: the popover's anchor, so it is as wide as the composer.
	const line = useRef<HTMLDivElement>(null);
	const focus = useRef<HTMLDivElement>(null);
	const { onOpenChange } = popup;
	// A tab opened from the list: the focus is the new view's, never back on the chip (on a phone the strip hides the
	// transcript, the chip with it): set by the row's press, read once as the popover hands the focus back.
	const toTab = useRef(false);
	const finalFocus = useCallback(() => {
		const tab = toTab.current;
		toTab.current = false;
		return !tab;
	}, []);
	// A row's press closes the list and opens its subagent's tab. One function while the popup and the opener stay.
	const onOpen = useCallback(
		(conversation: ConversationKey) => {
			toTab.current = true;
			onOpenChange(false);
			open(conversation);
		},
		[onOpenChange, open],
	);
	return (
		<div className={styles.bar} data-subagents-bar="" ref={line}>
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
							<AgentList onOpen={onOpen} session={session} />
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
type SummaryWord = { readonly key: "running" | "all" | "failed"; readonly text: string };

/**
 * What the summary says after its title: while any runs, how many run; at rest, how many there are; then how many
 * failed, if any.
 */
function useSummaryWords(counts: Counts): readonly SummaryWord[] {
	const { t } = useMessages(messages);
	const all = counts.running + counts.failed + counts.done;
	const first: SummaryWord =
		counts.running > 0
			? { key: "running", text: t("runningCount", counts.running) }
			: { key: "all", text: t("allCount", all) };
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
							aria-label={
								quiet
									? title
									: t(
											"summaryLabel",
											title,
											words.map(({ text }) => text),
										)
							}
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
