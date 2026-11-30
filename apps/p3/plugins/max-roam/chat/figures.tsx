// More about each figure below the composer, in a popover it opens: what the context holds (the system prompt, the
// tools, the conversation, the room left), how the latest request used the provider's cache, and what the session
// cost, by kind. Each is a headline figure, a bar of its parts and a row per part, coloured alike.

import { Popover } from "@earendil-works/elanor-react";
import type { Usage } from "@earendil-works/pi-ai";
import type { ReactNode } from "react";

// PORT: `ActiveStats` came from the old app's worker API (src/runtime/conversation-stats.ts);
// copied here as the type alone, since the port takes only the presentational layer.
type ActiveStats = {
	/** Estimated size of the active context, not cumulative usage across requests. */
	contextTokens: number;
	/** Last committed assistant response of the active range, never session-wide totals or live partials. */
	latestAssistantUsage?: Usage;
	/**
	 * Of `contextTokens`, about how many the system prompt (its base and sections, as in effect now) and the tools'
	 * declarations take: estimated from their text, as the provider does not say. The rest is the conversation.
	 */
	systemTokens?: number;
	toolTokens?: number;
};

import styles from "./chat.module.css";

/** A part of a section: its name, its amount, its figure as shown, and its colour (none: the room left). */
type Part = { readonly key: string; readonly label: string; readonly value: number; readonly shown: string };

/** A number of tokens, short: "980", "3.1K", "128K", "1.05M". */
export function tokens(value: number): string {
	const short = (number: number, digits: number) => String(Number(number.toFixed(digits)));
	if (value < 1000) return String(Math.round(value));
	if (value < 99_950) return `${short(value / 1000, 1)}K`;
	if (value < 999_500) return `${Math.round(value / 1000)}K`;
	return `${short(value / 1_000_000, 2)}M`;
}

/** An amount in dollars, as exact as it is worth reading: "$12.40", "$0.031", "$0.0004", "$0". */
function money(value: number): string {
	if (value <= 0) return "$0";
	if (value >= 1) return `$${value.toFixed(2)}`;
	return `$${Number(value.toPrecision(2))}`;
}

const share = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

/** A section: its name and headline figure, a bar of its parts (of `whole`), and a row per part; `foot` below. */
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
	foot?: ReactNode;
}) {
	return (
		<section className={styles.figureSection}>
			<header className={styles.figureHead}>
				<span>{title}</span>
				<span className={styles.figureHeadline}>{figure}</span>
			</header>
			<div className={styles.figureBar} aria-hidden="true">
				{whole > 0 &&
					parts.map((part) =>
						part.value > 0 ? (
							<span
								key={part.key}
								data-part={part.key}
								style={{ flexGrow: part.value, flexBasis: 0 }}
								title={part.label}
							/>
						) : null,
					)}
				{whole > 0 && (
					<span
						data-part="rest"
						style={{
							flexGrow: Math.max(0, whole - parts.reduce((sum, part) => sum + part.value, 0)),
							flexBasis: 0,
						}}
					/>
				)}
			</div>
			<dl className={styles.figureRows}>
				{parts.map((part) => (
					<div key={part.key} data-part={part.key}>
						<dt>{part.label}</dt>
						<dd>{part.shown}</dd>
					</div>
				))}
				{foot}
			</dl>
		</section>
	);
}

/** A row below a section's parts, without a colour: a figure about the whole. */
function Foot({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div data-part="foot">
			<dt>{label}</dt>
			<dd>{children}</dd>
		</div>
	);
}

/**
 * One of the figures below the composer as a ghost control: pressed, it opens a popover above it with `detail`, more
 * about what it sums up. `label`: what it is and says, for assistive technology.
 */
export function Figure({ label, detail, children }: { label: string; detail: ReactNode; children: ReactNode }) {
	return (
		<Popover.Root>
			<Popover.Trigger className={styles.figure} aria-label={label} render={<button type="button" />}>
				{children}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner side="top" align="end" sideOffset={8}>
					<Popover.Popup className={styles.figuresPopup}>{detail}</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * The context in detail: how much of it the system prompt, the tools and the conversation take, and the room left.
 * `used` and `limit`: its size and the model's window (`null`: no model); `stats`: the conversation's numbers.
 */
export function ContextDetail({
	used,
	limit,
	stats,
}: {
	used: number | undefined;
	limit: number | null | undefined;
	stats: ActiveStats | undefined;
}) {
	const system = stats?.systemTokens ?? 0;
	const tools = stats?.toolTokens ?? 0;
	// The system prompt and the tools are estimates; the conversation is what is left of the reported size.
	const conversation = Math.max(0, (used ?? 0) - system - tools);
	const parts: Part[] = [
		{ key: "system", label: "System prompt", value: system, shown: `~${tokens(system)}` },
		{ key: "tools", label: "Tools", value: tools, shown: `~${tokens(tools)}` },
		{ key: "conversation", label: "Conversation", value: conversation, shown: tokens(conversation) },
	];
	const free = limit ? Math.max(0, limit - (used ?? 0)) : undefined;
	return (
		<Section
			title="Context"
			figure={limit && used !== undefined ? `${share(used, limit)} used` : used !== undefined ? tokens(used) : "–"}
			parts={parts}
			whole={limit || (used ?? 0)}
			foot={
				<Foot label="Free">
					{free === undefined ? "–" : tokens(free)}
					<span className={styles.figureOf}> of {limit ? tokens(limit) : "–"}</span>
				</Foot>
			}
		/>
	);
}

/** The cache in detail: the latest request's prompt by where it came from (`latest`), the session's hit rate. */
export function CacheDetail({ latest, usage }: { latest: Usage | undefined; usage: Usage | undefined }) {
	const prompt = latest ? latest.input + latest.cacheRead + latest.cacheWrite : 0;
	const parts: Part[] = [
		{ key: "read", label: "From the cache", value: latest?.cacheRead ?? 0, shown: tokens(latest?.cacheRead ?? 0) },
		{
			key: "written",
			label: "Written to it",
			value: latest?.cacheWrite ?? 0,
			shown: tokens(latest?.cacheWrite ?? 0),
		},
		{ key: "input", label: "Not cached", value: latest?.input ?? 0, shown: tokens(latest?.input ?? 0) },
	];
	const session = usage ? usage.input + usage.cacheRead + usage.cacheWrite : 0;
	return (
		<Section
			title="Cache hit, last request"
			figure={prompt ? share(latest?.cacheRead ?? 0, prompt) : "–"}
			parts={parts}
			whole={prompt}
			foot={<Foot label="This session">{session ? share(usage?.cacheRead ?? 0, session) : "–"}</Foot>}
		/>
	);
}

/** The cost in detail: the session's by kind (`usage`), and the last answer's (`latest`). */
export function CostDetail({ latest, usage }: { latest: Usage | undefined; usage: Usage | undefined }) {
	const spent = usage?.cost;
	const parts: Part[] = spent
		? [
				{ key: "input", label: "Input", value: spent.input, shown: money(spent.input) },
				{ key: "output", label: "Output", value: spent.output, shown: money(spent.output) },
				{ key: "read", label: "Cache reads", value: spent.cacheRead, shown: money(spent.cacheRead) },
				{ key: "written", label: "Cache writes", value: spent.cacheWrite, shown: money(spent.cacheWrite) },
			]
		: [];
	return (
		<Section
			title="Cost, this session"
			figure={spent ? money(spent.total) : "–"}
			parts={parts}
			whole={spent?.total ?? 0}
			foot={<Foot label="Last answer">{latest ? money(latest.cost.total) : "–"}</Foot>}
		/>
	);
}
