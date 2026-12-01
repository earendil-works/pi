// The composer's footer items, after p2 Elanor's (plugins/chat/composer.tsx) and Elanor's composer example: the model
// and thinking pickers (ghost triggers, each a direct child of `Composer.Footer`) and, at its end, the figures
// (context, cache hit, cost), wired to p3. The models come from `SessionModels` (per login the session may Use), the
// choice is the session's (`SessionObject.setModel`, the Manage tick), the figures from the transcript's last
// assistant usage and the conversation's `pi.usage` ledger.

import { Meter } from "@earendil-works/elanor-react";
import type { Usage } from "@earendil-works/pi-ai";
import { useMemo, useState } from "react";
import styles from "./chat/chat.module.css";
import { CacheDetail, ContextDetail, CostDetail, Figure } from "./chat/figures.tsx";
import { cacheHitRate } from "./model/index.ts";
import type { ModelFacts } from "./model-facts.ts";
import { groupedModels, providerOrder, recentProviders, searchedModels, usedProvider } from "./model-list.ts";
import { Dropdown, SearchableDropdown, Skeleton } from "./ui/index.ts";
import { useLoading } from "./ui/skeleton/use-loading.ts";

/** What a pick asks for: a model (its picker value) or a thinking level. */
export type Choice = { readonly value?: string; readonly thinkingLevel?: string };

/** The model and thinking level, below the composer; only who may Manage the session chooses. */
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
	const [picking, setPicking] = useState(false);
	const [query, setQuery] = useState("");
	// The list (model-list.ts): grouped by provider before anything is typed, one list by match while searching.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `picking` says when the list opens.
	const order = useMemo(
		() =>
			providerOrder(
				listed.map((each) => each.provider),
				recentProviders(),
				facts.value === null ? undefined : byId.get(facts.value)?.providerName,
			),
		[listed, byId, facts.value, picking],
	);
	const groups = useMemo(() => groupedModels(listed, order), [listed, order]);
	const found = useMemo(() => searchedModels(listed, query, order), [listed, query, order]);
	const shown = query.trim() ? found : groups.flatMap((group) => group.models);
	const ids = useMemo(() => shown.map((each) => each.id), [shown]);
	return (
		<>
			<SearchableDropdown.Root
				items={ids}
				filter={null}
				onInputValueChange={setQuery}
				value={facts.value}
				disabled={disabled || loading}
				open={picking}
				onOpenChange={setPicking}
				onValueChange={(next) => {
					if (typeof next !== "string") return;
					const entry = byId.get(next);
					if (entry === undefined) return;
					usedProvider(entry.providerName);
					onChoose({ value: next });
				}}
			>
				<SearchableDropdown.Trigger variant="ghost" density="compact" aria-label="Model" className={styles.model}>
					<span className={styles.modelLabel}>
						{loading ? (
							<Skeleton fit="text" loading>
								Model name
							</Skeleton>
						) : (
							<>
								<span className={`${styles.modelName} ${arrived ?? ""}`}>{facts.name ?? "Default model"}</span>
								{facts.value !== null && (
									<span className={`${styles.modelProvider} ${arrived ?? ""}`}>
										({byId.get(facts.value)?.providerName})
									</span>
								)}
							</>
						)}
					</span>
				</SearchableDropdown.Trigger>
				<SearchableDropdown.Portal>
					<SearchableDropdown.Positioner>
						<SearchableDropdown.Popup aria-label="Choose a model">
							<SearchableDropdown.InputGroup>
								<SearchableDropdown.Input aria-label="Search models" placeholder="Search models" />
							</SearchableDropdown.InputGroup>
							<SearchableDropdown.Empty>No models found.</SearchableDropdown.Empty>
							<SearchableDropdown.List>
								{query.trim()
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
					onValueChange={(next) => {
						if (typeof next === "string") onChoose({ thinkingLevel: next });
					}}
				>
					<Dropdown.Trigger
						variant="ghost"
						density="compact"
						aria-label="Thinking level"
						className={styles.thinking}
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
							<Dropdown.Popup>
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
