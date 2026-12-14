// A model provider's prompt cache settings in its Settings part (`PromptCacheSettings`, `/v1/web/providers`).
// Each change is sent at once; without `set` (no Manage, or the part shown read-only) the rows can't be changed.

import { ErrorLine, PickRow, RowHeading, RowList, SwitchRow, useAction, useMessages } from "@earendil-works/p4/v1/web";
import type { PromptCache } from "./contract.ts";
import type { PromptCacheSettingsProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The retentions, in the pick's order. */
const RETENTIONS: readonly PromptCache["retention"][] = ["short", "long"];

/** The prompt cache settings: see the file's head. */
export function PromptCacheSettingsView({ promptCache, set }: PromptCacheSettingsProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<RowHeading>{t("promptCache")}</RowHeading>
			<RowList>
				<PickRow
					data={{ "data-providers-cache-retention": "" }}
					label={t("cacheRetention")}
					onPick={set === undefined ? undefined : (retention) => action.overlap((ctx) => set({ retention }, ctx))}
					options={RETENTIONS.map((value) => ({
						value,
						label: t(value === "short" ? "retentionShort" : "retentionLong"),
					}))}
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
