// The Session Info pane's trace of one conversation: its totals, each model call's context as a chart (compactions and
// resets marked), and its runs newest first, each a waterfall of model calls, tool calls and the calls scripts made,
// with the prompt's changes between them. A row opens to its figures and its whole entry. The newest page of entries
// loads again at each tick (with every page between it and what was loaded, so nothing is skipped); earlier pages load
// on demand.

import { Button, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ErrorLine, ExpandLessIcon, ExpandMoreIcon, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import styles from "./info.module.css";
import { type Debug, pageOf, useLoad } from "./loads.ts";
import { messages, type DebugWords as T } from "./messages.ts";
import type { Step } from "./own.ts";
import { Block, Figures, Fold, Json, Pairs } from "./parts.tsx";
import { contextTokens, type Request, type Run, type Span, type Totals, traceOf } from "./trace.ts";

/** The loaded steps, oldest first, and whether earlier ones exist. */
type Loaded = { readonly steps: readonly Step[]; readonly more: boolean };

/** The trace of conversation `conversation`. */
export function TraceSection({
	conversation,
	debug,
	live,
	tick,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	/** Whether the conversation has live tasks: its newest run's calls without a result are still running. */
	readonly live: boolean;
	readonly tick: number;
}) {
	const { t } = useMessages(messages);
	const action = useAction(debug);
	const earlier = useAction(debug);
	const [loaded, setLoaded] = useState<Loaded | undefined>(undefined);
	// What the next refresh merges into, read when it lands (a refresh and an earlier page may be out together).
	const known = useRef<Loaded | undefined>(undefined);
	// Stable: it writes a ref and a state setter only, so the effect below need not depend on it.
	const keep = useCallback((next: Loaded) => {
		known.current = next;
		setLoaded(next);
	}, []);
	useEffect(() => {
		let current = true;
		void tick;
		void action
			.overlap((ctx) => newestSince(debug, conversation, known.current?.steps.at(-1)?.entry ?? 0, ctx))
			.then((answer) => {
				if (current && answer.kind === "done") keep(merged(known.current, answer.value));
			});
		return () => {
			current = false;
		};
	}, [debug, conversation, tick, action.overlap, keep]);
	const loadEarlier = async () => {
		const first = known.current?.steps[0]?.entry;
		const answer = await earlier.run((ctx) => pageOf(debug, conversation, first, ctx));
		if (answer.kind === "done" && known.current !== undefined)
			keep({ steps: [...answer.value.steps, ...known.current.steps], more: answer.value.more });
	};
	if (loaded === undefined)
		return action.error === undefined ? (
			<Text className={styles.faded}>{t("loading")}</Text>
		) : (
			<ErrorLine text={action.error} />
		);
	if (loaded.steps.length === 0) return <p className={styles.note}>{t("noEntries")}</p>;
	return (
		<Trace
			conversation={conversation}
			debug={debug}
			live={live}
			more={loaded.more}
			earlier={
				<>
					<Button
						className={styles.earlier}
						density="compact"
						hierarchy="tertiary"
						onClick={() => void loadEarlier()}
						pending={earlier.pending}
					>
						{t("loadEarlier")}
					</Button>
					<ErrorLine text={earlier.error} />
				</>
			}
			steps={loaded.steps}
		/>
	);
}

/** The newest steps after entry `after`, every page back to it (all of them for `0`'s first page only). */
async function newestSince(
	debug: Debug,
	conversation: ConversationKey,
	after: number,
	context: Context,
): Promise<Loaded> {
	let steps: Step[] = [];
	let before: number | undefined;
	for (;;) {
		const page = await pageOf(debug, conversation, before, context);
		steps = [...page.steps, ...steps];
		const oldest = page.steps[0]?.entry;
		if (after === 0 || !page.more || oldest === undefined || oldest <= after + 1) return { steps, more: page.more };
		before = oldest;
	}
}

/** `fresh` (the newest steps) after the steps of `known` older than them. */
function merged(known: Loaded | undefined, fresh: Loaded): Loaded {
	if (known === undefined || known.steps.length === 0) return fresh;
	const from = fresh.steps[0]?.entry ?? Number.POSITIVE_INFINITY;
	return { steps: [...known.steps.filter((step) => step.entry < from), ...fresh.steps], more: known.more };
}

/** The trace of `steps`: totals, the context chart, the runs newest first. */
function Trace({
	conversation,
	debug,
	live,
	steps,
	more,
	earlier,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly live: boolean;
	readonly steps: readonly Step[];
	readonly more: boolean;
	readonly earlier: ReactNode;
}) {
	const { t } = useMessages(messages);
	const trace = traceOf(steps);
	const runs = [...trace.runs].reverse();
	return (
		<>
			<TotalsFigures runs={trace.runs.length} totals={trace.totals} />
			<Block title={t("contextPerRequest")} note={t("contextPerRequestNote")}>
				<ContextChart requests={trace.requests} />
			</Block>
			<Block title={t("runs")}>
				{runs.map((run, index) => (
					<RunView
						conversation={conversation}
						debug={debug}
						key={run.entry ?? "earlier"}
						live={live && index === 0}
						open={index === 0}
						run={run}
					/>
				))}
				{more ? earlier : null}
			</Block>
		</>
	);
}

/** The trace's or a run's totals as figures. */
function TotalsFigures({ runs, totals }: { readonly runs: number; readonly totals: Totals }) {
	const { t } = useMessages(messages);
	const input = contextTokens(totals);
	return (
		<Figures
			figures={[
				[t("runs"), t("count", runs)],
				[t("modelCalls"), t("count", totals.modelCalls)],
				[t("toolCalls"), t("count", totals.toolCalls)],
				[
					t("errors"),
					<span key="value" className={totals.errors > 0 ? styles.error : undefined}>
						{t("count", totals.errors)}
					</span>,
				],
				[t("input"), t("compact", input)],
				[t("output"), t("compact", totals.output)],
				[t("cacheHit"), input === 0 ? t("none") : `${Math.round((totals.cacheRead / input) * 100)}%`],
				[t("cost"), t("dollars", totals.cost)],
			]}
		/>
	);
}

/** Each model call's input as a bar, its cached part darker; a dashed line before the first after a compaction. */
function ContextChart({ requests }: { readonly requests: readonly Request[] }) {
	const { t } = useMessages(messages);
	const most = Math.max(1, ...requests.map(contextTokens));
	return (
		<div className={styles.chart} data-debug-chart="">
			{requests.map((request) => {
				const total = contextTokens(request);
				return (
					<div
						className={styles.chartBar}
						data-after={request.after ?? undefined}
						data-error={request.error ? "" : undefined}
						key={request.entry}
						style={{ height: `${(total / most) * 100}%` }}
						title={`${t("entry", request.entry)}: ${t("contextBar", total, request.cacheRead)}`}
					>
						<div
							className={styles.chartCached}
							style={{ height: `${total === 0 ? 0 : (request.cacheRead / total) * 100}%` }}
						/>
					</div>
				);
			})}
		</div>
	);
}

/** One run: its input, time and totals over its waterfall. */
function RunView({
	conversation,
	debug,
	run,
	live,
	open,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly run: Run;
	/** Whether it is still running: its calls without a result run on to now. */
	readonly live: boolean;
	readonly open: boolean;
}) {
	const { t } = useMessages(messages);
	const now = useNow(live);
	const end = live ? Math.max(run.end, now) : run.end;
	const span = Math.max(1, end - run.start);
	return (
		<Fold
			end={
				<span className={styles.faded}>
					{t("clock", run.start)} · {t("duration", end - run.start)} · {t("count", run.totals.modelCalls)}/
					{t("count", run.totals.toolCalls)} · {t("dollars", run.totals.cost)}
					{run.totals.errors > 0 ? (
						<span className={styles.error}> · {t("count", run.totals.errors)} ⚠</span>
					) : null}
				</span>
			}
			open={open}
			title={run.input ?? t("earlierRun")}
		>
			{() => (
				<div className={styles.spans} data-debug-run={run.entry ?? "earlier"}>
					{run.spans.map((each) => (
						<SpanRow
							conversation={conversation}
							debug={debug}
							end={end}
							key={each.key}
							live={live}
							span={each}
							start={run.start}
							width={span}
						/>
					))}
				</div>
			)}
		</Fold>
	);
}

/** A row of a run's waterfall, opening to its detail; a marker as a line of its own. */
function SpanRow({
	conversation,
	debug,
	span,
	start,
	end,
	width,
	live,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly span: Span;
	/** The run's start and end (now, for a live run) and their distance. */
	readonly start: number;
	readonly end: number;
	readonly width: number;
	readonly live: boolean;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	if (span.kind === "marker") return <div className={styles.marker}>{markerText(span, t)}</div>;
	const left = ((span.start - start) / width) * 100;
	// A call waiting for its result runs on to the run's end: now, while the run is live.
	const until = span.kind === "waiting" ? end : span.end;
	const size = ((until - span.start) / width) * 100;
	return (
		<>
			<button
				className={styles.span}
				data-debug-span={span.kind}
				data-open={open ? "" : undefined}
				onClick={() => setOpen(!open)}
				type="button"
			>
				<span className={styles.spanName} data-depth={span.kind === "nested" ? "1" : "0"}>
					<span className={styles.dot} data-error={span.error ? "" : undefined} data-kind={span.kind} />
					{spanName(span, t)}
				</span>
				<span className={styles.track}>
					<span
						className={styles.bar}
						data-error={span.error ? "" : undefined}
						data-kind={span.kind}
						style={{ insetInlineStart: `${left}%`, width: `${size}%` }}
					/>
				</span>
				<span className={styles.spanTime}>
					{span.kind !== "waiting"
						? t("duration", span.end - span.start)
						: live
							? t("duration", end - span.start)
							: t("noResultYet")}
				</span>
			</button>
			{open ? <SpanDetail conversation={conversation} debug={debug} span={span} /> : null}
		</>
	);
}

/** A span's name in the waterfall. */
function spanName(span: Exclude<Span, { kind: "marker" }>, t: T): string {
	switch (span.kind) {
		case "model": {
			const { message } = span;
			const tokens = t("compact", contextTokens(message.usage));
			return `${t("modelCall", message.model)} · ${tokens} → ${t("compact", message.usage.output)}`;
		}
		case "tool":
			return span.message.tool;
		case "nested":
		case "waiting":
			return span.call.name;
	}
}

/** A marker's words. */
function markerText(span: Extract<Span, { kind: "marker" }>, t: T): string {
	const { marker } = span;
	switch (marker.kind) {
		case "compaction":
			return t("compacted");
		case "reset":
			return t("reset");
		case "other":
			return t("otherEntry", marker.entryKind);
		case "prompt": {
			const { message } = marker;
			const parts = [
				message.sections.length > 0 ? t("sectionsSet", message.sections.join(", ")) : undefined,
				message.removed.length > 0 ? t("sectionsRemoved", message.removed.join(", ")) : undefined,
				message.toolsAdded.length > 0 ? t("toolsAdded", message.toolsAdded.length) : undefined,
				message.toolsRemoved.length > 0 ? t("toolsRemoved", message.toolsRemoved.length) : undefined,
			].filter((part) => part !== undefined);
			return parts.length === 0 ? t("promptChanged") : t("promptChange", parts.join("; "));
		}
	}
}

/** A span's figures, and its whole entry on demand. */
function SpanDetail({
	conversation,
	debug,
	span,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly span: Exclude<Span, { kind: "marker" }>;
}) {
	const { t } = useMessages(messages);
	const [shown, setShown] = useState(false);
	return (
		<div className={styles.detail} data-debug-detail={span.kind}>
			<Pairs pairs={detailPairs(span, t)} />
			{span.kind === "nested" ? <p className={styles.note}>{t("nestedNote")}</p> : null}
			{span.kind === "tool" && span.message.preview !== "" ? (
				<p className={styles.mono}>{span.message.preview}</p>
			) : null}
			{span.kind === "model" && span.message.preview !== "" ? <p>{span.message.preview}</p> : null}
			<Button
				aria-expanded={shown}
				className={styles.entry}
				density="compact"
				hierarchy="tertiary"
				iconEnd={shown ? <ExpandLessIcon /> : <ExpandMoreIcon />}
				onClick={() => setShown(!shown)}
			>
				{shown ? t("hideEntry") : t("showEntry")}
			</Button>
			{shown ? <EntryJson conversation={conversation} debug={debug} entry={span.entry} /> : null}
		</div>
	);
}

/** A span's figures as pairs. */
function detailPairs(span: Exclude<Span, { kind: "marker" }>, t: T): (readonly [string, ReactNode])[] {
	switch (span.kind) {
		case "model": {
			const { message } = span;
			const { usage } = message;
			return [
				[t("started"), t("moment", message.at)],
				[t("took"), message.durationMs === null ? t("none") : t("duration", message.durationMs)],
				[t("model"), `${message.provider} · ${message.model}`],
				[t("respondedAs"), message.responseModel],
				[t("api"), message.api],
				[t("thinking"), message.thinkingLevel],
				[
					t("stopReason"),
					<span key="value" className={message.stopReason === "error" ? styles.error : undefined}>
						{message.stopReason}
					</span>,
				],
				[
					t("error"),
					message.errorMessage === null ? null : (
						<span key="value" className={styles.error}>
							{message.errorMessage}
						</span>
					),
				],
				[t("input"), t("count", usage.input)],
				[t("cacheRead"), t("count", usage.cacheRead)],
				[t("cacheWrite"), t("count", usage.cacheWrite)],
				[t("output"), t("count", usage.output)],
				[t("reasoning"), usage.reasoning === null ? null : t("count", usage.reasoning)],
				[t("cost"), t("dollars", usage.cost)],
				[t("text"), t("chars", message.textChars)],
				[t("thinkingChars"), t("chars", message.thinkingChars)],
				[t("calls"), message.calls.length === 0 ? null : message.calls.map((call) => call.name).join(", ")],
			];
		}
		case "tool": {
			const { message } = span;
			return [
				[
					t("tool"),
					<span key="value" className={styles.mono}>
						{message.tool}
					</span>,
				],
				[
					t("call"),
					<span key="value" className={styles.mono}>
						{message.call}
					</span>,
				],
				[t("started"), t("moment", span.start)],
				[t("took"), message.durationMs === null ? t("none") : t("duration", message.durationMs)],
				[
					t("outcome"),
					message.isError ? (
						<span key="value" className={styles.error}>
							{t("failed")}
						</span>
					) : (
						t("ok")
					),
				],
				[
					t("size"),
					span.argumentBytes === null ? null : `${t("bytes", span.argumentBytes)} → ${t("chars", message.chars)}`,
				],
				[t("images"), message.images === 0 ? null : t("count", message.images)],
				[
					t("calls"),
					message.nested.length === 0
						? null
						: `${t("count", message.nested.length)}${message.nestedComplete ? "" : "+"}`,
				],
			];
		}
		case "waiting":
			return [
				[
					t("tool"),
					<span key="value" className={styles.mono}>
						{span.call.name}
					</span>,
				],
				[
					t("call"),
					<span key="value" className={styles.mono}>
						{span.call.id}
					</span>,
				],
				[t("called"), t("moment", span.start)],
				[t("outcome"), t("noResultYetNote")],
				[t("size"), t("bytes", span.call.bytes)],
			];
		case "nested":
			return [
				[
					t("tool"),
					<span key="value" className={styles.mono}>
						{span.call.name}
					</span>,
				],
				[
					t("arguments"),
					span.call.args === null ? null : (
						<span key="value" className={styles.mono}>
							{span.call.args}
						</span>
					),
				],
				[t("took"), span.call.durationMs === null ? t("none") : t("duration", span.call.durationMs)],
				[
					t("outcome"),
					span.call.status === "ok" ? (
						t("ok")
					) : span.call.status === "error" ? (
						<span className={styles.error} key="value">
							{t("failed")}
						</span>
					) : (
						t("unfinished")
					),
				],
				[
					t("error"),
					span.call.error === null ? null : (
						<span key="value" className={styles.error}>
							{span.call.error}
						</span>
					),
				],
			];
	}
}

/** Entry `entry` of `conversation`, whole, as JSON. */
export function EntryJson({
	conversation,
	debug,
	entry,
}: {
	readonly conversation: ConversationKey;
	readonly debug: Debug;
	readonly entry: number;
}) {
	const { t } = useMessages(messages);
	const load = useCallback((d: Debug, ctx: Context) => d.entry({ conversation, entry }, ctx), [conversation, entry]);
	// An entry never changes once committed: no tick.
	const { value, error } = useLoad(debug, load, 0);
	if (value === undefined)
		return error === undefined ? <Text className={styles.faded}>{t("loading")}</Text> : <ErrorLine text={error} />;
	return <Json value={value} />;
}

/** How often a live run's clock moves. */
const NOW_MS = 1000;

/** The time now, moving every second while `moving`. */
function useNow(moving: boolean): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!moving) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), NOW_MS);
		return () => clearInterval(timer);
	}, [moving]);
	return now;
}
