// A configurable model provider kind's Settings part (a built-in kind's, the compatible kind's): its models, their
// last refresh, its status, Refresh, Sign in again, its prompt cache settings (shown where its models have prompt cache
// tiers) and, with Configure, its configuration (`config-sheets.tsx`). Refresh, Sign in again and the prompt cache
// settings' changes only with Manage, never where the part is shown read-only; the configuration read only also for a
// kept provider (its file's). The status line says what the last request met resolving its key or a header. "Models 16 ›" with its sheet
// (`ModelsRow`) and "Models last refreshed" with Refresh (`ModelsRefreshedRow`) are also any model provider kind's
// (`/v1/web/providers`).

import { Button, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import {
	ErrorLine,
	RefreshIcon,
	RowList,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { type ComponentType, useMemo, useState } from "react";
import { ConfigRows } from "./config-sheets.tsx";
import { type CompatibleKind, type ModelInfo, problemMessage } from "./contract.ts";
import type { ModelsRefreshedRowProps, ModelsRowProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import type { BuiltInModelProvider } from "./own.ts";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";
import { modelSearch } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/**
 * The Settings part shows the provider's models, when they were refreshed, Sign in again and Refresh (its provider's
 * name: the sign-in's), and its prompt cache settings.
 */
export const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache"] as const;

/** The status line shows its sign-in status and how it signed in, and the last request's problem. */
export const STATUS_READ = ["info", "problem"] as const;

/** A configurable model provider kind: a built-in kind, or the compatible kind. */
type ConfigurableKind = BuiltInModelProvider | typeof CompatibleKind;

/** The Settings part of the configurable kind whose flow is `flow` (its kind's name); `compatible`: the compatible kind. */
export function modelProviderSettings(
	flow: FlowName,
	compatible: boolean,
): ComponentType<ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>> {
	return function Settings({ thing, held, readOnly, kept }) {
		return (
			<ModelProviderSettings
				compatible={compatible}
				flow={flow}
				held={held}
				readOnly={readOnly || kept !== null}
				thing={thing}
				writeOff={readOnly}
			/>
		);
	};
}

/**
 * The status line under a model provider's name: signed in and how, or that it needs signing in again; under it what
 * the last request met resolving its key or a header.
 */
export function ModelProviderStatus({ held }: ThingSettingsProps<ConfigurableKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { info, problem } = held.data;
	const status =
		info.status === "signInAgain"
			? t("signInAgain")
			: t("signedInHow", t(info.method === "oauth" ? "methodSubscription" : "methodApiKey"));
	return (
		<Stack gap="xxSmall">
			<Text data-providers-status={info.status}>
				<span className={styles.dot} data-ok={info.status === "signedIn" ? "" : undefined} />
				{status}
			</Text>
			{problem === null ? null : (
				<Text className={styles.error} data-providers-problem={problem.kind}>
					{text(problemMessage(problem))}
				</Text>
			)}
		</Stack>
	);
}

/**
 * The Settings part: see the file's head. `readOnly`: its configuration shown only (a kept provider's, or the part
 * shown read only); `writeOff`: nothing changed from here at all (the part shown read only).
 */
function ModelProviderSettings({
	flow,
	compatible,
	thing,
	held,
	readOnly,
	writeOff,
}: {
	readonly flow: FlowName;
	readonly compatible: boolean;
	readonly thing: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["thing"];
	readonly held: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["held"];
	readonly readOnly: boolean;
	readonly writeOff: boolean;
}) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt: refreshed } = held.data;
	const text = useMessageText();
	const action = useAction(held);
	const manage = writeOff ? undefined : held.can.manage;
	const config = useWatch(held.can.configure?.config);
	const configure = readOnly ? undefined : held.can.configure;
	const again = manage?.signInAgain;
	// Its own action: a refresh out never makes Sign in again busy, nor the other way round.
	const refreshing = useAction(manage);
	// `none`: models without a live catalog: nothing refreshed, nothing to refresh.
	const refresh = refreshed.kind === "none" ? undefined : manage?.refreshModels;
	return (
		<Stack data-providers-settings gap="xxSmall">
			<RowList>
				<ModelsRowView models={models.rows} providerName={info.providerName} />
				<ModelsRefreshedRowView
					refresh={
						refresh === undefined
							? undefined
							: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
					}
					refreshedAt={refreshed}
				/>
			</RowList>
			{again === undefined ? null : (
				// Sign in again in place: its press is the row, its steps show under it.
				<div data-providers-sign-in-again="">
					<SignInForm
						flow={flow}
						Icon={RefreshIcon}
						label={t("signInAgain")}
						name={info.providerName}
						onDone={(attempt) => void action.run((ctx) => again({ attempt }, ctx))}
						press="row"
					/>
					<ErrorLine text={action.error} />
				</div>
			)}
			{info.catalog.kind === "failed" ? <ErrorLine text={text(info.catalog.message)} /> : null}
			<PromptCacheSettingsView promptCache={held.data.promptCache} provider={thing} set={manage?.setPromptCache} />
			<ErrorLine text={refreshing.error} />
			{config === undefined ? null : <ConfigRows compatible={compatible} config={config} configure={configure} />}
		</Stack>
	);
}

/** "Models last refreshed" with Refresh beside it: see `ModelsRefreshedRow`. */
export function ModelsRefreshedRowView({ refreshedAt, refresh }: ModelsRefreshedRowProps) {
	const { t } = useMessages(messages);
	if (refreshedAt.kind === "none") return null;
	return (
		// The time and, for Manage, the Refresh beside it: one row.
		<ValueRow
			control={
				<>
					<span className={styles.refreshed}>
						{refreshedAt.kind === "never" ? t("notRefreshedYet") : t("refreshedAt", refreshedAt.at)}
					</span>
					{refresh === undefined ? null : (
						<Button
							data-providers-refresh-models=""
							disabled={refresh.pending}
							hierarchy="secondary"
							onClick={refresh.run}
						>
							{t("refreshModels")}
						</Button>
					)}
				</>
			}
			data={{
				"data-providers-models-refreshed": refreshedAt.kind === "never" ? "never" : String(refreshedAt.at),
			}}
			label={t("modelsRefreshedLabel")}
		/>
	);
}

/** "Models 16 ›", opening the list in a sheet: see `ModelsRow`. */
export function ModelsRowView({ models, providerName }: ModelsRowProps) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<ValueRow
				data={{ "data-providers-models-open": "" }}
				label={t("models")}
				onChoose={() => sheet.open(MODELS_SHEET)}
				value={String(models.length)}
			/>
			{sheet.isOpen(MODELS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("models")}>
					<ModelList models={models} providerName={providerName} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The account's models, searched by name when the list is long; each a row. */
function ModelList({ models, providerName }: { readonly models: readonly ModelInfo[]; readonly providerName: string }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	// Each model's words folded once per list, not once per keystroke.
	const search = useMemo(() => modelSearch(models, providerName), [models, providerName]);
	const shown = useMemo(() => search.filter(query), [search, query]);
	return (
		<Stack gap="small">
			{models.length >= SEARCH_FROM ? (
				<Search
					aria-label={t("search")}
					onChange={(event) => setQuery(event.currentTarget.value)}
					placeholder={t("search")}
					value={query}
				/>
			) : null}
			{models.length === 0 ? <Text>{t("noModels")}</Text> : null}
			{models.length > 0 && shown.length === 0 ? <Text>{t("noneFound")}</Text> : null}
			<RowList>
				{shown.map(({ model, name }) => (
					<ValueRow data={{ "data-providers-model": model }} key={model} label={name} />
				))}
			</RowList>
		</Stack>
	);
}
