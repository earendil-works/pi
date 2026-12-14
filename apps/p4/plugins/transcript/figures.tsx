// The figures below the composer, at the footer's end: how full the context is (Elanor's `Meter` and "used/size",
// "9.3K/128K"), the newest request's cache hit rate ("CH 99%") and what the conversation cost, in whole dollars ("$0",
// "<$1", "$12"). Always there: before the first answer empty ("0/128K", "CH –", "$0"), a skeleton where a value loads
// (the conversation's first view, or while it isn't current: a failed view, which the transcript says; the context's
// size while the model's window loads); the context's size "–" while what it rests on isn't loaded (the reader's
// earlier messages: Durable's measure is in an answer further back); a narrow composer (a phone's)
// keeps all three and leaves the window's size out ("9.3K": the meter shows how full it is, the name and the popover
// say the size), so the model picker beside them keeps some room. Each is a quiet control that
// opens Elanor's `Popover` with the figure in detail: a title and a headline figure, a bar of its parts and a row per
// part, each part's colour (a data-viz colour) the same in the bar and its row's dot, a row about the whole without a
// dot. Context: the part used, the room left of the window. Cache: the newest request's prompt by where it came from,
// the conversation's own rate. Cost: the conversation's by kind, the last answer's. All of it from committed state
// (`conversation-figures.ts`): the figures render once per commit, never per streamed token, and the spend is summed
// once per ledger.

import { Meter, Popover, Skeleton } from "@earendil-works/elanor-react";
import { useMessages, usePopup } from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo, useSyncExternalStore } from "react";
import { cacheHitRate, promptOf, spentOf, transcriptFigures, type Usage } from "./conversation-figures.ts";
import type { ConversationModel } from "./conversation-model.ts";
import styles from "./figures.module.css";
import { messages } from "./messages.ts";

/**
 * The figures of `model`'s conversation; `size`: its model's context window (`null`: no model, `undefined`: loading).
 */
export function ConversationFigures({
	model,
	size,
}: {
	readonly model: ConversationModel;
	readonly size: number | null | undefined;
}) {
	const { t } = useMessages(messages);
	const state = useSyncExternalStore(model.subscribe, () => model.state());
	const items = useSyncExternalStore(model.subscribe, () => model.items());
	const ledger = useSyncExternalStore(model.subscribe, () => model.ledger());
	const { context, last } = useMemo(() => transcriptFigures(items), [items]);
	const spent = useMemo(() => (ledger === undefined ? undefined : spentOf(ledger)), [ledger]);
	// What a view that isn't there or isn't current says is the transcript's: the figures wait for a current one.
	const loading = state !== "ready";
	const rate = last === undefined ? null : (cacheHitRate(last) ?? null);
	const cost = spent?.cost.total ?? 0;
	const share = shareOf(context, size);
	return (
		<div className={styles.figures} data-composer-figures="">
			<Figure
				detail={<ContextDetail context={context} size={size} />}
				kind="context"
				name={
					loading || size === undefined
						? t("contextName")
						: context === undefined
							? t("contextUnknownName")
							: t("contextFigureName", context, size)
				}
			>
				{/*
				 * Near the window's end, where compaction comes: a warning from 80%, negative from 95%. Hidden from
				 * assistive technology: the trigger's name says the value (else Elanor asks for an `aria-label` here).
				 */}
				<Meter.Root
					aria-hidden
					className={styles.meter}
					render={<span />}
					semantic={share === undefined || share < 0.8 ? "neutral" : share < 0.95 ? "warning" : "negative"}
					value={(share ?? 0) * 100}
				>
					<Meter.Track className={styles.track} render={<span />}>
						<Meter.Indicator render={<span />} />
					</Meter.Track>
				</Meter.Root>
				<Shown loading={loading || size === undefined} sample="0.0K/000K">
					{context === undefined ? t("noFigure") : t("tokenCount", context)}
					<span className={styles.size}>{t("contextSize", size ?? null)}</span>
				</Shown>
			</Figure>
			<Figure
				detail={<CacheDetail last={last} spent={spent} />}
				kind="cache"
				name={loading ? t("cacheName") : t("cacheFigureName", rate)}
			>
				<Shown loading={loading} sample="CH 00%">
					{t("cacheFigure", rate)}
				</Shown>
			</Figure>
			<Figure
				detail={<CostDetail last={last} spent={spent} />}
				kind="cost"
				name={loading ? t("costName") : t("costFigureName", cost)}
			>
				<Shown loading={loading} sample="$00">
					{t("costFigure", cost)}
				</Shown>
			</Figure>
		</div>
	);
}

/**
 * The share of window `size` that `context` tokens fill, at most all of it; `undefined` without a window or a known
 * context.
 */
function shareOf(context: number | undefined, size: number | null | undefined): number | undefined {
	return size === null || size === undefined || context === undefined ? undefined : Math.min(context / size, 1);
}

/** A figure's text, or a skeleton about as wide as the figure usually is while it loads. */
function Shown({ loading, sample, children }: { loading: boolean; sample: string; children: ReactNode }) {
	return loading ? (
		<Skeleton data-figure-loading="" loading>
			{sample}
		</Skeleton>
	) : (
		<span data-figure-value="">{children}</span>
	);
}

/**
 * One figure: a quiet control named `name` for assistive technology (what it is and says) that opens a popover above
 * it with `detail`. The popover closes on Back and Forward (`usePopup`), as the page's menus do.
 */
function Figure({
	kind,
	name,
	detail,
	children,
}: {
	kind: "context" | "cache" | "cost";
	name: string;
	detail: ReactNode;
	children: ReactNode;
}) {
	const popup = usePopup();
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger aria-label={name} className={styles.figure} data-figure={kind}>
				{children}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup data-figure-detail={kind}>{detail}</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** A part of a figure in detail: its key (its colour, `figures.module.css`), its name, its amount and that as shown. */
type Part = { readonly key: PartKey; readonly label: string; readonly value: number; readonly shown: string };

/** The parts' keys: the context used; the prompt from the cache, written to it and not cached; the output. */
type PartKey = "used" | "read" | "written" | "input" | "output";

/**
 * The context in detail: the part used and the room left of the model's window (`size`); `context` undefined: not
 * known until earlier messages load.
 */
function ContextDetail({ context, size }: { context: number | undefined; size: number | null | undefined }) {
	const { t } = useMessages(messages);
	const known = size !== null && size !== undefined;
	const share = shareOf(context, size);
	const used = context === undefined ? t("noFigure") : t("tokenCount", context);
	return (
		<Section
			figure={share === undefined ? used : t("contextShare", share)}
			foot={
				<Foot label={t("contextFree")}>
					{known && context !== undefined ? t("tokenCount", Math.max(size - context, 0)) : t("noFigure")}
					{known ? <span className={styles.of}> {t("contextOf", size)}</span> : null}
				</Foot>
			}
			parts={[{ key: "used", label: t("contextUsed"), value: context ?? 0, shown: used }]}
			title={t("contextName")}
			whole={known ? size : (context ?? 0)}
		/>
	);
}

/**
 * The cache in detail: the newest request's prompt by where it came from (`last`), the conversation's rate (`spent`).
 */
function CacheDetail({ last, spent }: { last: Usage | undefined; spent: Usage | undefined }) {
	const { t } = useMessages(messages);
	const rate = last === undefined ? undefined : cacheHitRate(last);
	const overall = spent === undefined ? undefined : cacheHitRate(spent);
	const part = (key: PartKey, label: string, value: number): Part => ({
		key,
		label,
		value,
		shown: t("tokenCount", value),
	});
	return (
		<Section
			figure={rate === undefined ? t("noFigure") : t("share", rate)}
			foot={
				<Foot label={t("cacheConversation")}>{overall === undefined ? t("noFigure") : t("share", overall)}</Foot>
			}
			parts={[
				part("read", t("cacheRead"), last?.cacheRead ?? 0),
				part("written", t("cacheWritten"), last?.cacheWrite ?? 0),
				part("input", t("cacheMissed"), last?.input ?? 0),
			]}
			title={t("cacheTitle")}
			whole={last === undefined ? 0 : promptOf(last)}
		/>
	);
}

/** The cost in detail: the conversation's by kind (`spent`), the last answer's (`last`). */
function CostDetail({ last, spent }: { last: Usage | undefined; spent: Usage | undefined }) {
	const { t } = useMessages(messages);
	const cost = spent?.cost;
	const part = (key: PartKey, label: string, value: number): Part => ({ key, label, value, shown: t("money", value) });
	return (
		<Section
			figure={t("money", cost?.total ?? 0)}
			foot={<Foot label={t("costLast")}>{last === undefined ? t("noFigure") : t("money", last.cost.total)}</Foot>}
			parts={[
				part("input", t("costInput"), cost?.input ?? 0),
				part("output", t("costOutput"), cost?.output ?? 0),
				part("read", t("costCacheRead"), cost?.cacheRead ?? 0),
				part("written", t("costCacheWrite"), cost?.cacheWrite ?? 0),
			]}
			title={t("costTitle")}
			whole={cost?.total ?? 0}
		/>
	);
}

/**
 * A figure in detail: its title and headline `figure`, a bar of its parts (of `whole`), a row per part, `foot` last.
 */
function Section({
	title,
	figure,
	parts,
	whole,
	foot,
}: {
	title: string;
	figure: string;
	parts: readonly Part[];
	whole: number;
	foot: ReactNode;
}) {
	return (
		<section className={styles.section}>
			<header className={styles.head}>
				<Popover.Title>{title}</Popover.Title>
				<span className={styles.headline} data-figure-headline="">
					{figure}
				</span>
			</header>
			<span aria-hidden className={styles.bar}>
				{whole > 0
					? parts.map((part) =>
							part.value > 0 ? (
								<span data-part={part.key} key={part.key} style={{ flexGrow: part.value / whole }} />
							) : null,
						)
					: null}
			</span>
			<dl className={styles.rows}>
				{parts.map((part) => (
					<div data-part={part.key} key={part.key}>
						<dt>{part.label}</dt>
						<dd>{part.shown}</dd>
					</div>
				))}
				{foot}
			</dl>
		</section>
	);
}

/** A row about the whole, after the parts' rows, without a colour. */
function Foot({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div>
			<dt>{label}</dt>
			<dd>{children}</dd>
		</div>
	);
}
