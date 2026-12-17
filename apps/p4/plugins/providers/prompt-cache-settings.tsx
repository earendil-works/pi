// A model provider's prompt cache settings in its Settings part (`PromptCacheSettings`, `/v1/web/providers`), shown
// only while its models have prompt cache tiers (`ModelProviderPromptCache`, read on the server from each model's
// definition). Each tier is named as pi-ai names it, with the lifetimes its models give it. Each change is sent at once;
// without `set` (no Manage, or the part shown read-only) the rows can't be changed.

import {
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { ModelProviderPromptCache, type PromptCacheRetention } from "./contract.ts";
import type { PromptCacheSettingsProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The retentions, in the pick's order. */
const RETENTIONS: readonly PromptCacheRetention[] = ["short", "long"];

/** What the hold reads: the tiers. */
const TIERS = ["tiers"] as const;

/** The cache retention tiers the provider's models offer. */
export function usePromptCacheTiers(provider: PromptCacheSettingsProps["provider"]) {
	const hold = useHeld(ModelProviderPromptCache, { provider }, TIERS);
	return hold.kind === "ready" ? hold.held.data.tiers : undefined;
}

/** The prompt cache settings: see the file's head. */
export function PromptCacheSettingsView({ provider, promptCache, set }: PromptCacheSettingsProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const tiers = usePromptCacheTiers(provider);
	if (tiers === undefined || tiers.length === 0) return null;
	/** `retention`'s name, with the lifetimes the models give it ("Short (5 minutes)"; the name alone when none does). */
	const label = (retention: PromptCacheRetention) => {
		const name = t(retention === "short" ? "retentionShort" : "retentionLong");
		const lifetimes = tiers.flatMap((tier) => (tier.retention === retention ? [t("lifetime", tier.seconds)] : []));
		return lifetimes.length === 0 ? name : t("retentionLifetimes", name, lifetimes.join(", "));
	};
	return (
		<>
			<RowHeading>{t("promptCache")}</RowHeading>
			<RowList>
				<PickRow
					data={{ "data-providers-cache-retention": "" }}
					label={t("cacheRetention")}
					onPick={set === undefined ? undefined : (retention) => action.overlap((ctx) => set({ retention }, ctx))}
					options={RETENTIONS.map((value) => ({ value, label: label(value) }))}
					value={promptCache.retention}
				/>
				<SwitchRow
					checked={promptCache.warm}
					data={{ "data-providers-keep-warm": "" }}
					description={t("keepWarmHint")}
					label={t("keepWarm")}
					onChange={set === undefined ? undefined : (warm) => action.overlap((ctx) => set({ warm }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
