// The returning Home's act's rows (`ModelsRows`): the first run's act once a provider reaches new sessions, in the
// place of its Session defaults: Models (each provider with its mark and its models' count; Session defaults' model, opening its rows with a way back; Add provider, a row as the choice's All
// model providers), and Radius's rows under it while the Pi is signed in to Radius. Its rows are Home's value rows, the
// provider choice's rows (value-rows.module.css).

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProviderV5, type ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, ChevronRightIcon, KeyIcon, SettingsIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useId, useState } from "react";
import { useChosenModel, useMakesProviders } from "./defaults-act.tsx";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import rows from "./value-rows.module.css";

/**
 * Models' rows (see the file's head): each provider with its mark and its models' count; Session defaults' model, opening
 * its rows; then Add provider.
 */
export function ModelsRows({
	pi,
	providers,
	defaults,
	onDefaults,
}: {
	readonly pi: WorkspaceId;
	readonly providers: readonly GlobalThing[];
	readonly defaults: GlobalThing | undefined;
	readonly onDefaults: () => void;
}) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(pi, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const summaryId = useId();
	const choice = useDefaultsModel(pi, defaults, models);
	const maker = useMakesProviders(pi);
	const [adding, setAdding] = useState(false);

	return (
		<>
			<div className={rows.rows}>
				<ProviderList pi={pi} providers={providers} />
				<button
					aria-describedby={choice === undefined ? undefined : summaryId}
					aria-label={t("sessionDefaults")}
					className={rows.row}
					data-home-defaults-row=""
					onClick={onDefaults}
					type="button"
				>
					<span aria-hidden="true" className={rows.mark}>
						<SettingsIcon />
					</span>
					<span className={rows.key}>
						{t("sessionDefaults")}
						{choice === undefined ? null : (
							<span className={rows.detail} id={summaryId}>
								{choice.name} ·&nbsp;{choice.thinking}
							</span>
						)}
					</span>
					<ChevronRightIcon />
				</button>
				{maker ? (
					<button className={rows.row} data-home-add-provider="" onClick={() => setAdding(true)} type="button">
						<span aria-hidden="true" className={rows.mark}>
							<KeyIcon />
						</span>
						<span className={`${rows.key} ${rows.link}`}>{t("addProvider")}</span>
						<ChevronRightIcon />
					</button>
				) : null}
			</div>
			{adding ? (
				<AddThing
					kind={ModelProviderV5}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</>
	);
}

/**
 * A row for each of Global's model providers: its mark, its name and how many models it offers (in a value-rows list;
 * also the first run's Connected act's).
 */
export function ProviderList({
	pi,
	providers,
}: {
	readonly pi: WorkspaceId;
	readonly providers: readonly GlobalThing[];
}) {
	const { t } = useMessages(messages);
	const offered = useSessionModels(pi, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	// A provider can be missing while it joins or if access is refused. Only an answered list can be empty.
	const summary = (provider: ThingId) => {
		if (offered.kind === "loading") return t("loadingModels");
		const count = models?.find((row) => row.provider === provider)?.models.length;
		if (count === undefined) return t("modelsUnavailable");
		return count === 0 ? t("noModels") : t("modelsCount", count);
	};
	return providers.map((provider) => (
		<div className={rows.row} data-home-provider={provider.thing} key={provider.thing}>
			<span aria-hidden="true" className={rows.mark}>
				<Mark kind={provider.kind} name={provider.name} />
			</span>
			<span className={rows.key}>
				{provider.name}
				<span className={rows.detail}>{summary(provider.thing)}</span>
			</span>
		</div>
	));
}

/** The model Session defaults give a new session (the first offered while none is chosen), with its name. */
function useDefaultsModel(
	pi: WorkspaceId,
	defaults: GlobalThing | undefined,
	models: readonly ProviderRows[] | undefined,
): { readonly name: string; readonly thinking: string } | undefined {
	const chosen = useChosenModel(pi, defaults);
	const value = chosen === undefined ? undefined : (chosen ?? firstOffered(models));
	if (value === undefined || value === null) return undefined;
	const name = models
		?.find((row) => row.provider === value.provider)
		?.models.find((info) => info.model === value.model)?.name;
	return { name: name ?? value.model, thinking: value.thinking };
}
