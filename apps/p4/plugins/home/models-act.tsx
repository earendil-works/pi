// The returning Home's act's rows (`ModelsRows`): the first run's act once a provider reaches new sessions, in the
// place of its Session defaults: Models (each provider with its mark, its models' count and Disconnect, asked first;
// Session defaults' model, opening its rows with a way back; Add provider, a row as the choice's All
// model providers), and Radius's rows under it while the Pi is signed in to Radius. Its rows are Home's value rows, the
// provider choice's rows (value-rows.module.css).

import { Button } from "@earendil-works/elanor-react";
import { type ThingId, ThingKindsView, type WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV5, type ProviderRows } from "@earendil-works/p4/v1/providers";
import {
	AddThing,
	ChevronRightIcon,
	ConfirmSheet,
	KeyIcon,
	SettingsIcon,
	useHeld,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useId, useState } from "react";
import { useChosenModel } from "./defaults-act.tsx";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { Mark } from "./provider-mark.tsx";
import rows from "./value-rows.module.css";

/** What the workspace hold reads: nothing (its `move` is a call). */
const NO_READ = [] as const;

/** What Models reads of the kinds: which interface each implements. */
const KINDS = ["kinds"] as const;

/**
 * Models' rows (see the file's head): each provider with its mark, its models' count and Disconnect (asked first: sessions using its models
 * stop until another is chosen); Session defaults' model, opening its rows; then Add provider.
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
	const held = useWorkspace(pi, NO_READ);
	const move = held.kind === "ready" ? held.held.can.move : undefined;
	// Who may make a model provider in Pi (Present's makes, watched as the sessions' first-login ask does).
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const view = useHeld(ThingKindsView, {}, KINDS);
	const kinds = view.kind === "ready" ? view.held.data.kinds : undefined;
	const maker = makes?.some((kind) => kinds?.[kind]?.implements === ModelProviderV5.name) === true;
	const [leaving, setLeaving] = useState<GlobalThing>();
	const [adding, setAdding] = useState(false);

	// A provider can be missing while it joins or if access is refused. Only an answered list can be empty.
	const summary = (provider: ThingId) => {
		if (offered.kind === "loading") return t("loadingModels");
		const count = models?.find((row) => row.provider === provider)?.models.length;
		if (count === undefined) return t("modelsUnavailable");
		return count === 0 ? t("noModels") : t("modelsCount", count);
	};
	return (
		<>
			<div className={rows.rows}>
				{providers.map((provider) => (
					<div className={rows.row} data-home-provider={provider.thing} key={provider.thing}>
						<span aria-hidden="true" className={rows.mark}>
							<Mark kind={provider.kind} name={provider.name} />
						</span>
						<span className={rows.key}>
							{provider.name}
							<span className={rows.detail}>{summary(provider.thing)}</span>
						</span>
						{move === undefined ? null : (
							<Button
								aria-label={t("disconnectProvider", provider.name)}
								className={rows.disconnect}
								density="compact"
								hierarchy="tertiary"
								onClick={() => setLeaving(provider)}
							>
								{t("disconnect")}
							</Button>
						)}
					</div>
				))}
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
			{leaving === undefined || move === undefined ? null : (
				<ConfirmSheet
					act={t("disconnect")}
					onClose={() => setLeaving(undefined)}
					onConfirm={(ctx) => move.removeThing({ thing: leaving.thing }, ctx)}
					text={t("disconnectNote")}
					title={t("disconnectTitle", leaving.name)}
				/>
			)}
		</>
	);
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
