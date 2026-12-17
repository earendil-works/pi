// The active model and thinking level of the session's main conversation.

import type { SessionId } from "@earendil-works/p4/v1";
import { messages as providerMessages } from "@earendil-works/p4/v1/providers";
import { ConversationChoice } from "@earendil-works/p4/v1/sessions";
import { ErrorLine, RowList, RowNote, SmartToyIcon, useHeld, useMessages, ValueRow } from "@earendil-works/p4/v1/web";
import { ModelPicker, useModelNotice, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { type ModelSetter, useModelChoice } from "@earendil-works/p4/v1/web/transcript";
import { useMemo } from "react";
import { LoadoutHeader } from "./loadout-header.tsx";
import { messages } from "./messages.ts";

/** Opens the session's model screen and names its current model. */
export function ModelSettingsRow({ session, onOpen }: { readonly session: SessionId; readonly onOpen: () => void }) {
	const { t } = useMessages(providerMessages);
	const { saved, models } = useSettingsModel(session);
	const named = models
		?.find((row) => row.provider === saved?.provider)
		?.models.find(({ model }) => model === saved?.model);
	const name = named?.name ?? saved?.model;
	return (
		<ValueRow
			data={{ "data-loadout-model": "" }}
			Icon={SmartToyIcon}
			label={t("model")}
			onChoose={onOpen}
			value={
				saved === null
					? t("noModel")
					: saved === undefined || named?.reasoning === false
						? name
						: `${name} · ${saved.thinking}`
			}
		/>
	);
}

/** Uses the composer's model and thinking controls to configure the session's main conversation. */
export function ModelSettingsScreen({
	session,
	backLabel,
	onBack,
}: {
	readonly session: SessionId;
	readonly backLabel: string;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: providers } = useMessages(providerMessages);
	const { agent, held, main, offered, saved, models } = useSettingsModel(session);
	const configure = agent.kind === "ready" ? agent.held.can.configure : undefined;
	const set = useMemo<ModelSetter | undefined>(
		() =>
			configure === undefined || main == null
				? undefined
				: (model, ctx) => configure.setModel({ conversation: main, model }, ctx),
		[configure, main],
	);
	const { chosen, choose, notice } = useModelChoice(saved, set, models);
	const unoffered = useModelNotice(models, chosen);
	const failed = agent.kind === "failed" ? agent.error : held.kind === "failed" ? held.error : undefined;
	const unavailable = agent.kind === "unavailable" ? agent : held.kind === "unavailable" ? held : undefined;
	return (
		<>
			<LoadoutHeader
				Icon={SmartToyIcon}
				backLabel={backLabel}
				onBack={onBack}
				subtitle={t("settingsModelNote")}
				title={providers("model")}
			/>
			{failed !== undefined ? (
				<ErrorLine text={failed} />
			) : unavailable !== undefined ? (
				<RowNote>{unavailable.why ?? t("notAvailable")}</RowNote>
			) : chosen === undefined || offered.kind === "loading" ? (
				<RowNote>{t("loading")}</RowNote>
			) : (
				<>
					{offered.kind === "failed" ? <ErrorLine text={offered.error} /> : null}
					{offered.kind === "unavailable" ? <RowNote>{offered.why}</RowNote> : null}
					{unoffered === undefined ? null : <RowNote>{unoffered}</RowNote>}
					<RowList data={{ "data-loadout-model-detail": "" }}>
						{models === undefined ||
						(set === undefined && chosen === null && models.every((row) => row.models.length === 0)) ? (
							<ValueRow label={providers("model")} value={chosen?.model ?? providers("noModel")} />
						) : (
							<ModelPicker
								models={models}
								onChange={set === undefined ? undefined : choose}
								value={chosen}
								variant="rows"
							/>
						)}
					</RowList>
					<ErrorLine text={notice?.text} />
				</>
			)}
		</>
	);
}

/** Reads the conversation currently named main, the same model the composer sees. */
function useSettingsModel(session: SessionId) {
	const agent = useSessionAgent(session, ["main"] as const);
	const main = agent.kind === "ready" ? agent.held.data.main : undefined;
	const held = useHeld(ConversationChoice, main == null ? undefined : { session, conversation: main }, [
		"model",
	] as const);
	const offered = useSessionModels(session, "own");
	return {
		agent,
		held,
		main,
		offered,
		saved: held.kind === "ready" ? held.held.data.model : undefined,
		models: offered.kind === "ready" ? offered.rows : undefined,
	};
}
