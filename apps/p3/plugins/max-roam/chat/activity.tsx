// A run of the agent's work in the transcript: a wheel (Elanor's Ticker) of its thinking and tool calls. While the
// agent works the newest step faces the reader, in the present tense ("Running npm test"), and breathes; a failed one
// is red; once the run is over the wheel rolls to its summary ("Thought, read 3 files, ran 2 commands · 6 steps"). The
// reader can roll it back. The tools' words come from the plugins that own them (`ToolActivities`).

import {
	AutoAwesomeIcon,
	BuildIcon,
	ChevronRightIcon,
	CodeIcon,
	DraftIcon,
	EditIcon,
	ForumIcon,
	LanIcon,
	RefreshIcon,
	SearchIcon,
	ShapesIcon,
	SmartToyIcon,
	TerminalIcon,
} from "@earendil-works/p3/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
	type ChatItem,
	elapsed,
	type Kind,
	type Label,
	live,
	plain,
	plainText,
	summary,
	type ToolActivityTable,
	type WheelEntry,
	wheelThought,
} from "../model/index.ts";
import { StepLabel, Ticker } from "../ui/index.ts";
import styles from "./chat.module.css";
import { useReveal } from "./reveal.ts";

/** The icon of each kind of step. */
export const ICONS: Record<Kind, () => ReactNode> = {
	command: () => <TerminalIcon />,
	search: () => <SearchIcon />,
	handoff: () => <RefreshIcon />,
	read: () => <DraftIcon />,
	edit: () => <EditIcon />,
	script: () => <CodeIcon />,
	agent: () => <SmartToyIcon />,
	artifact: () => <ShapesIcon />,
	file: () => <DraftIcon />,
	port: () => <LanIcon />,
	message: () => <ForumIcon />,
	tool: () => <BuildIcon />,
};

/** A step's words: its verb, what it acted on (a command in the code typeface), a quiet extra such as a count. */
export function Words({ label }: { label: Label }) {
	return (
		<StepLabel.Root>
			{label.verb && <StepLabel.Verb>{label.verb}</StepLabel.Verb>}
			{label.object && <StepLabel.Target kind={label.style ?? "words"}>{label.object}</StepLabel.Target>}
			{label.extra && <StepLabel.Extra>{label.extra}</StepLabel.Extra>}
		</StepLabel.Root>
	);
}

/** How long a run has taken: counting while the agent works, the total once it is done. */
function useElapsed(startedAt: number | undefined, endedAt: number | undefined, working: boolean): string | undefined {
	const [mounted] = useState(() => Date.now());
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!working) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [working]);
	const start = startedAt ?? (working ? mounted : undefined);
	const end = working ? now : endedAt;
	return start === undefined || end === undefined ? undefined : elapsed(end - start);
}

/** A run that ended this long ago (ms) at most ended before the reader's eyes. */
const JUST_ENDED = 3000;

/**
 * When the transcript the wheels are in was last taken whole (`performance.now()`: opened, the connection or the
 * page back; the store's `syncedAt`): what its wheels show then, and for `CATCHING_UP` after, was not seen happening.
 */
export const CaughtUpAt = createContext<number | undefined>(undefined);
/** After the transcript was taken whole, its wheels take what comes this long (ms) as caught up, not happening. */
export const CATCHING_UP = 1000;

/** What faces the reader on the wheel: its content, its plain words for screen readers, and whether it failed. */
type Face = { key: string; label: string; content: ReactNode; failed?: boolean };

export function ActivityRow({
	item,
	tools,
	open = false,
	onOpen,
}: {
	item: Extract<ChatItem, { type: "activity" }>;
	tools: ToolActivityTable;
	/** More about this run is showing (the conversation's panel or sheet): the line says so. */
	open?: boolean;
	/**
	 * Called when the line is pressed (not dragged): shows the run's steps, at `step`, the one the wheel shows (by
	 * its key), or at the end (`undefined`: its newest, or a finished run's summary).
	 */
	onOpen?: ((step: string | undefined) => void) | undefined;
}) {
	const { steps, working } = item;
	const entries: readonly WheelEntry[] = item.entries ?? steps.map((step) => ({ kind: "call", step }));
	const time = useElapsed(item.startedAt, item.endedAt, working);
	const faces: Face[] = [];
	for (const entry of entries) {
		if (entry.kind === "call") {
			const label = live(entry.step, tools);
			faces.push({
				key: entry.step.id,
				label: plain(label),
				failed: entry.step.status === "error",
				content: (
					<>
						{ICONS[label.kind]()}
						<Words label={label} />
					</>
				),
			});
		} else if (entry.kind === "thought") {
			const words = entry.live ? "Thinking…" : "Thought";
			faces.push({
				key: entry.id,
				label: words,
				content: (
					<>
						<AutoAwesomeIcon />
						<StepLabel.Root>{words}</StepLabel.Root>
					</>
				),
			});
		}
	}
	// Before the first step: the wheel stands for the run.
	if (!faces.length)
		faces.push({
			key: "waiting",
			label: "Working",
			content: (
				<>
					<AutoAwesomeIcon />
					<StepLabel.Root>Working…</StepLabel.Root>
				</>
			),
		});
	if (!working) {
		// "Read 3 files, ran 2 commands": what the run did. Thinking is said only when it is all the run did: nearly
		// every model thinks before it acts, and "Thought" first on every summary said nothing.
		const thought = entries.some((entry) => entry.kind === "thought");
		const done = !steps.length && thought ? "Thought" : summary(steps, tools);
		const count = faces.length;
		faces.push({
			key: "done",
			label: done,
			// Without an icon, and its words where the transcript's text starts: a finished run is a line of the
			// conversation, not something under way.
			content: (
				<StepLabel.Root className={styles.done}>
					{done}
					<StepLabel.Extra>
						{count} {count === 1 ? "step" : "steps"}
					</StepLabel.Extra>
				</StepLabel.Root>
			),
		});
	}
	// The wheel rolls for what happens before the reader's eyes: a step arriving while the agent works, and the run
	// ending. Steps that only arrive on this page (a conversation opened again whose run went on or ended meanwhile,
	// the page back from the background, earlier messages loading) are not happening now: there the wheel is at its
	// newest face at once, as a new one.
	const caughtUpAt = useContext(CaughtUpAt);
	const [wheel, setWheel] = useState({ faces: faces.length, working, drawn: 0 });
	if (wheel.faces !== faces.length || wheel.working !== working) {
		const ended = wheel.working && !working && (item.endedAt === undefined || Date.now() - item.endedAt < JUST_ENDED);
		const seen =
			document.visibilityState === "visible" &&
			(caughtUpAt === undefined || performance.now() - caughtUpAt > CATCHING_UP);
		const now = (working || ended) && seen;
		setWheel({ faces: faces.length, working, drawn: wheel.drawn + (wheel.faces !== faces.length && !now ? 1 : 0) });
	}
	const thought = wheelThought(entries, working);
	// Below the wheel only its newest block: a thought of several in a row shows the one being written.
	const block = thought && (thought.last ?? { id: thought.id, text: thought.text });
	return (
		<>
			<div className={styles.activity} data-state={working ? "working" : "done"} data-open={open ? "" : undefined}>
				<Ticker.Root
					key={wheel.drawn}
					className={styles.wheel}
					active={working}
					onActivate={onOpen ? (key) => onOpen(key === "done" || key === "waiting" ? undefined : key) : undefined}
					aria-expanded={onOpen ? open : undefined}
				>
					{faces.map((face) => (
						<Ticker.Item key={face.key} label={face.label} negative={face.failed}>
							{face.content}
						</Ticker.Item>
					))}
				</Ticker.Root>
				{time !== undefined && <span className={styles.elapsed}>{time}</span>}
				{/* Pressed, the line goes to the run's steps: a small chevron says there is more that way. */}
				{onOpen && <ChevronRightIcon className={styles.wheelMore} aria-hidden="true" />}
			</div>
			{block && thoughtWords(block.text) && (
				// Coming in while the run works: a thought often reaches the page whole (its block ended, the call
				// after it already there), so not only while it streams.
				<ThoughtLines key={block.id} block={block} live={working} />
			)}
		</>
	);
}

/**
 * A thought's words as they show below the wheel: without the blank lines around and between its paragraphs (a
 * model's summaries separate their parts with them, which below a line as quiet as the wheel's leave gaps), and
 * without Markdown's markers.
 */
const thoughtWords = (text: string): string => plainText(text.trim().replace(/\n\s*\n/g, "\n"));

/**
 * A working run's newest thought (its newest block), below its wheel, while it is written and until the next one or the
 * agent's text takes its place: its first few lines, a longer one scrolled by the reader. For screen readers the wheel
 * says what goes on.
 */
function ThoughtLines({ block, live }: { block: { id: string; text: string }; live: boolean }) {
	const box = useRef<HTMLDivElement>(null);
	const words = useRef<HTMLSpanElement>(null);
	// As if written there, letter by letter, while it comes in.
	const { shown } = useReveal(block.id, thoughtWords(block.text), live, words);
	// Longer than the box: the reader can scroll it (a scroll area that keeps its scrolling: the page does not take
	// over at its ends). Faded at the edge with more beyond.
	useLayoutEffect(() => {
		const element = box.current;
		const inner = words.current;
		if (!element || !inner) return;
		const edges = (): void => {
			element.toggleAttribute("data-above", element.scrollTop > 0.5);
			element.toggleAttribute("data-more", element.scrollHeight - element.clientHeight - element.scrollTop > 0.5);
		};
		edges();
		const observer = new ResizeObserver(edges);
		observer.observe(inner);
		element.addEventListener("scroll", edges, { passive: true });
		return () => {
			observer.disconnect();
			element.removeEventListener("scroll", edges);
		};
	}, []);
	return (
		<div ref={box} className={styles.thought} aria-hidden="true">
			<span ref={words}>{shown}</span>
		</div>
	);
}
