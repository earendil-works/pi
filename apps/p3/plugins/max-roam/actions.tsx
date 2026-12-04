// The composer's footer items, after p2 Elanor's (plugins/chat/composer.tsx) and Elanor's composer example: the model
// and thinking pickers (ghost triggers, each a direct child of `Composer.Footer`) and, at its end, the figures
// (context, cache hit, cost), wired to p3. The models come from `SessionModels` (per login the session may Use), the
// choice is the session's (`SessionObject.setModel`, the Manage tick; a pick shows before the server takes it, see
// model-choice.ts), the figures from the transcript's last assistant usage and the conversation's `pi.usage` ledger.

import {
	announce,
	Composer,
	type DropdownRootChangeEventReason,
	Meter,
	type SearchableDropdownRootChangeEventReason,
} from "@earendil-works/elanor-react";
import type { Usage } from "@earendil-works/pi-ai";
import { useMemo, useRef, useState } from "react";
import styles from "./chat/chat.module.css";
import { CacheDetail, ContextDetail, CostDetail, Figure } from "./chat/figures.tsx";
import { useCoarsePointer } from "./chat/media.ts";
import { cacheHitRate } from "./model/index.ts";
import type { Choice } from "./model-choice.ts";
import type { ModelFacts } from "./model-facts.ts";
import { groupedModels, isSearch, providerOrder, recentProviders, searchedModels } from "./model-list.ts";
import { Dropdown, SearchableDropdown, Skeleton } from "./ui/index.ts";
import { useLoading } from "./ui/skeleton/use-loading.ts";

/**
 * The model and thinking level, in the composer's footer; only who may Manage the session chooses. Must sit inside
 * `Composer.Root`: a pick or a close puts the focus back in its text.
 */
export function ModelPickers({
	facts,
	disabled,
	onChoose,
}: {
	facts: ModelFacts;
	disabled: boolean;
	onChoose: (choice: Choice) => void;
}) {
	const { loading, listed, byId } = facts;
	const arrived = useLoading(loading).arrived ? styles.arrived : undefined;
	const [query, setQuery] = useState("");
	// Read from device storage when the list opens, not on every render.
	const [recent, setRecent] = useState(recentProviders);
	const current = facts.provider;
	const order = useMemo(
		() =>
			providerOrder(
				listed.map((each) => each.provider),
				recent,
				current,
			),
		[listed, recent, current],
	);
	const groups = useMemo(() => groupedModels(listed, order), [listed, order]);
	const all = useMemo(() => groups.flatMap((group) => group.models.map((each) => each.id)), [groups]);
	const searching = isSearch(query);
	const found = useMemo(
		() => (searching ? searchedModels(listed, query, order) : []),
		[searching, listed, query, order],
	);
	const foundIds = useMemo(() => found.map((each) => each.id), [found]);
	const modelFocus = useBackToText();
	const thinkingFocus = useBackToText();
	return (
		<>
			<SearchableDropdown.Root
				items={all}
				// Base UI's filter decides only whether an item matches, not the order: the search passes its ranked results.
				filteredItems={searching ? foundIds : all}
				// Enter takes the first result while typing, until another is highlighted (spec row).
				autoHighlight
				onInputValueChange={setQuery}
				value={facts.value}
				disabled={disabled || loading}
				onOpenChange={(open, details) => {
					if (open) setRecent(recentProviders());
					else modelFocus.closed(details.reason);
				}}
				onValueChange={(next) => {
					if (next === null) return;
					const entry = byId.get(next);
					if (entry === undefined) return;
					onChoose({ kind: "model", entry });
					modelFocus.picked(`Model: ${entry.model.name} (${entry.providerName})`);
				}}
			>
				<SearchableDropdown.Trigger
					variant="ghost"
					density="compact"
					aria-label="Model"
					className={styles.model}
					ref={modelFocus.trigger}
				>
					<span className={styles.modelLabel}>
						{loading ? (
							<Skeleton fit="text" loading>
								Model name
							</Skeleton>
						) : (
							<>
								<span className={`${styles.modelName} ${arrived ?? ""}`}>{facts.name ?? "Default model"}</span>
								{facts.provider !== undefined && (
									<span className={`${styles.modelProvider} ${arrived ?? ""}`}>({facts.provider})</span>
								)}
							</>
						)}
					</span>
				</SearchableDropdown.Trigger>
				<SearchableDropdown.Portal>
					<SearchableDropdown.Positioner>
						<SearchableDropdown.Popup
							aria-label="Choose a model"
							ref={modelFocus.popup}
							finalFocus={modelFocus.finalFocus}
						>
							<SearchableDropdown.InputGroup>
								<SearchableDropdown.Input aria-label="Search models" placeholder="Search models" />
							</SearchableDropdown.InputGroup>
							<SearchableDropdown.Empty>No models found.</SearchableDropdown.Empty>
							<SearchableDropdown.List>
								{searching
									? found.map((each) => (
											<SearchableDropdown.Item key={each.id} value={each.id}>
												{each.name}
												<span className={styles.provider}>{each.provider}</span>
												<SearchableDropdown.ItemCheck />
											</SearchableDropdown.Item>
										))
									: groups.map((group) => (
											<SearchableDropdown.Group key={group.provider}>
												<SearchableDropdown.GroupLabel>{group.provider}</SearchableDropdown.GroupLabel>
												{group.models.map((each) => (
													<SearchableDropdown.Item key={each.id} value={each.id}>
														{each.name}
														<SearchableDropdown.ItemCheck />
													</SearchableDropdown.Item>
												))}
											</SearchableDropdown.Group>
										))}
							</SearchableDropdown.List>
						</SearchableDropdown.Popup>
					</SearchableDropdown.Positioner>
				</SearchableDropdown.Portal>
			</SearchableDropdown.Root>
			{(facts.thinkingLevels.length > 0 || loading) && (
				<Dropdown.Root
					value={facts.thinkingLevel ?? null}
					disabled={disabled || loading || facts.value === null}
					onOpenChange={(open, details) => {
						if (!open) thinkingFocus.closed(details.reason);
					}}
					onValueChange={(next) => {
						if (next === null) return;
						onChoose({ kind: "thinking", level: next });
						thinkingFocus.picked(`Thinking level: ${next}`);
					}}
				>
					<Dropdown.Trigger
						variant="ghost"
						density="compact"
						aria-label="Thinking level"
						className={styles.thinking}
						ref={thinkingFocus.trigger}
					>
						{loading ? (
							<span>
								<Skeleton fit="text" loading>
									medium
								</Skeleton>
							</span>
						) : (
							<Dropdown.Value placeholder="Thinking" className={arrived} />
						)}
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup ref={thinkingFocus.popup} finalFocus={thinkingFocus.finalFocus}>
								<Dropdown.List>
									{facts.thinkingLevels.map((level) => (
										<Dropdown.Item key={level} value={level}>
											{level}
											<Dropdown.ItemCheck />
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
			)}
		</>
	);
}

/**
 * Sends one picker's focus back on close, picked or not, to the composer's text at its caret (Max's Composer spec,
 * "Model and thinking level"). On a touch screen Base UI's default (the trigger) stays: focusing the text raises the
 * keyboard.
 * `trigger` and `popup` are the refs of its trigger and popup; the Root's `onOpenChange` calls `closed`, its
 * `onValueChange` calls `picked`.
 */
function useBackToText() {
	const actions = Composer.useActions();
	const touch = useCoarsePointer();
	const trigger = useRef<HTMLButtonElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	// Moved at once, not in `finalFocus`: that runs only when the popup unmounts after its exit animation, and a key
	// typed meanwhile lands in the closing search and reopens the picker. A microtask, because Select focuses the
	// pressed item after `onOpenChange` returns.
	const closed = (reason: SearchableDropdownRootChangeEventReason | DropdownRootChangeEventReason): void => {
		if (!touch && (reason === "item-press" || reason === "escape-key" || reason === "trigger-press"))
			queueMicrotask(() => actions.focus({ at: "caret" }));
	};
	// Base UI calls this on unmount, also after Tab or a press on another control moved the focus on: only a focus on
	// nothing (a press outside, unless it selected text there) or still in the popup goes back. Returns false because
	// the composer's `focus` moves it and restores the caret. The guard keeps a focus on any other control, the trigger
	// too, so `closed` handles `trigger-press`.
	const finalFocus = (): false => {
		const focused = document.activeElement;
		const onNothing = (focused === null || focused === document.body) && getSelection()?.isCollapsed !== false;
		if (onNothing || popup.current?.contains(focused)) actions.focus({ at: "caret" });
		return false;
	};
	// With the focus in the text, a screen reader does not hear the trigger's new value; on touch the focus is back on
	// the trigger, which reads it.
	const picked = (text: string): void => {
		if (!touch && trigger.current !== null) announce(text, trigger.current);
	};
	// Touch is told apart by the media query, not by Base UI's `closeType` inside `finalFocus`: given any function, Base
	// UI skips its check that the focus moved on, so a tap on the text with a picker open would pull the focus back.
	return { trigger, popup, closed, picked, finalFocus: touch ? undefined : finalFocus };
}

/** A count in few characters: "850", "8.7K", "128K", "1M", "1.05M". */
function compact(value: number): string {
	const short = (scaled: number, digits: number): string => String(Number(scaled.toFixed(digits)));
	if (value < 999.5) return String(Math.round(value));
	if (value < 99_950) return `${short(value / 1000, 1)}K`;
	if (value < 999_500) return `${Math.round(value / 1000)}K`;
	return `${short(value / 1_000_000, 2)}M`;
}

/** A cost in whole dollars, never longer than a few characters: "$0", "<$1", "$12", "$1.2K". */
function dollars(value: number): string {
	if (value <= 0) return "$0";
	if (value < 1) return "<$1";
	return `$${compact(value)}`;
}

/** The conversation's `pi.usage` ledger, as the view's documents hold it. */
type UsageState = {
	readonly models?: Readonly<Record<string, Usage>>;
	readonly tools?: Readonly<Record<string, Usage>>;
};

/**
 * Below the composer: how full the model's context is, the latest request's cache hit rate and what the conversation
 * has cost; pressed, each opens more about itself (figures.tsx).
 */
export function ConversationStatus({
	latest,
	usageDoc,
	limit,
	fresh,
}: {
	/** The last answer's usage; `undefined` before one. */
	latest: Usage | undefined;
	/** The view's `pi.usage` document. */
	usageDoc: unknown;
	/** The answering model's context window; `undefined` while not known, `null` without one. */
	limit: number | null | undefined;
	/** Nothing was said here yet: the figures are zero. */
	fresh: boolean;
}) {
	// What the model saw last: its prompt (fresh and cached) and what it wrote.
	const used = fresh ? 0 : latest === undefined ? undefined : latest.input + latest.cacheRead + latest.output;
	const hit = fresh ? null : latest === undefined ? undefined : (cacheHitRate(latest) ?? null);
	// `pi.usage` is Durable's usage ledger (`UsageState`), as the worker wrote it; absent until the first answer.
	const ledger = usageDoc as UsageState | undefined;
	const cost = useMemo(() => {
		if (fresh) return 0;
		if (ledger === undefined) return undefined;
		let total = 0;
		for (const bucket of [ledger.models, ledger.tools])
			for (const usage of Object.values(bucket ?? {})) total += usage.cost.total;
		return total;
	}, [ledger, fresh]);
	const share = used !== undefined && limit ? Math.round((used / limit) * 100) : undefined;
	const usedArrived = useLoading(used === undefined || limit === undefined).arrived ? styles.arrived : undefined;
	const hitArrived = useLoading(hit === undefined).arrived ? styles.arrived : undefined;
	const costArrived = useLoading(cost === undefined).arrived ? styles.arrived : undefined;
	return (
		<span className={styles.figures}>
			<Figure
				label={
					share !== undefined && limit ? `Context: ${share}% of ${limit.toLocaleString()} tokens used` : "Context"
				}
				detail={<ContextDetail used={used} limit={limit} stats={undefined} />}
			>
				<Meter.Root
					value={Math.min(share ?? 0, 100)}
					semantic={
						share !== undefined && share >= 95
							? "negative"
							: share !== undefined && share >= 80
								? "warning"
								: "neutral"
					}
					aria-hidden="true"
					className={styles.meter}
					// The figure is a button, which takes only phrasing content: spans instead of Base UI's divs.
					render={<span />}
				>
					<Meter.Track className={styles.meterTrack} render={<span />}>
						<Meter.Indicator className={styles.meterIndicator} render={<span />} />
					</Meter.Track>
					<Meter.Value className={styles.meterValue}>
						{() =>
							used !== undefined && limit !== undefined ? (
								<span
									className={usedArrived}
								>{`${compact(used)}/${limit === null ? "–" : compact(limit)}`}</span>
							) : (
								<span>
									<Skeleton fit="text" loading>
										000K/1M
									</Skeleton>
								</span>
							)
						}
					</Meter.Value>
				</Meter.Root>
			</Figure>
			<Figure
				label={hit ? `Cache hit: ${Math.round(hit * 100)}%` : "Cache hit"}
				detail={<CacheDetail latest={latest} usage={undefined} />}
			>
				<span>
					{hit === undefined ? (
						<Skeleton fit="text" loading>
							CH 00%
						</Skeleton>
					) : (
						<span className={hitArrived}>{`CH ${hit === null ? "–" : `${Math.round(hit * 100)}%`}`}</span>
					)}
				</span>
			</Figure>
			<Figure
				label={cost === undefined ? "Cost" : `Cost: ${dollars(cost)}`}
				detail={<CostDetail latest={latest} usage={undefined} />}
			>
				{cost === undefined ? (
					<span>
						<Skeleton fit="text" loading>
							$00
						</Skeleton>
					</span>
				) : (
					<span className={costArrived}>{dollars(cost)}</span>
				)}
			</Figure>
		</span>
	);
}
