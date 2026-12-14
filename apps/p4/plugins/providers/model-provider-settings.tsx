// A built-in model provider kind's Settings part: its models, their last refresh, its status, Refresh, Sign in again.
// Refresh and Sign in again only with Manage, never where the part is shown read-only. "Models 16 ›" with its sheet
// (`ModelsRow`) is also any model provider kind's (`/v1/web/providers`).

import { Button, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import {
	ActionRow,
	ErrorLine,
	RefreshIcon,
	RowList,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { type ComponentType, type ReactNode, useMemo, useState } from "react";
import type { ModelInfo } from "./contract.ts";
import type { ModelsRowProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import type { BuiltInModelProvider } from "./own.ts";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";
import { modelSearch } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The sheet of Sign in again. */
const SIGN_IN_SHEET = "sign-in-again";

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/**
 * The Settings part shows the provider's models, when they were refreshed, Sign in again and Refresh (its provider's
 * name: the sheet's).
 */
export const SETTINGS_READ = ["info", "models", "modelsRefreshedAt"] as const;

/** A provider whose models have prompt cache tiers: its Settings part also shows its prompt cache settings. */
export const CACHED_SETTINGS_READ = [...SETTINGS_READ, "promptCache"] as const;

/** The status line shows its sign-in status and where its sign-in comes from. */
export const STATUS_READ = ["info", "source"] as const;

/** The Settings part of the model provider kind whose flow is `flow` (its kind's name). */
export function modelProviderSettings(
	flow: FlowName,
): ComponentType<ThingSettingsProps<BuiltInModelProvider, typeof SETTINGS_READ>> {
	return function Settings({ held, readOnly }) {
		return <ModelProviderSettings flow={flow} held={held} readOnly={readOnly} />;
	};
}

/** The Settings part of a kind whose models have prompt cache tiers (flow `flow`): also its prompt cache settings. */
export function cachedProviderSettings(
	flow: FlowName,
): ComponentType<ThingSettingsProps<BuiltInModelProvider, typeof CACHED_SETTINGS_READ>> {
	return function Settings({ held, readOnly }) {
		return (
			<ModelProviderSettings flow={flow} held={held} readOnly={readOnly}>
				<PromptCacheSettingsView
					promptCache={held.data.promptCache}
					set={readOnly ? undefined : held.can.manage?.setPromptCache}
				/>
			</ModelProviderSettings>
		);
	};
}

/**
 * The status line under a model provider's name: signed in and how (from an environment variable, its name: what it
 * holds may be any long-lived token; and that its changes aren't picked up while the server doesn't follow it), or
 * that it needs signing in again.
 */
export function ModelProviderStatus({ held }: ThingSettingsProps<BuiltInModelProvider, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const { info, source } = held.data;
	let status: string;
	if (info.status === "signInAgain") {
		status = t("signInAgain");
	} else {
		const how =
			source.kind === "env"
				? t(source.followed ? "fromVariable" : "fromVariableNotFollowed", source.variable)
				: t(info.method === "oauth" ? "methodSubscription" : "methodApiKey");
		status = t("signedInHow", how);
	}
	return (
		<Text
			data-providers-followed={source.kind === "env" ? String(source.followed) : undefined}
			data-providers-source={source.kind}
			data-providers-status={info.status}
		>
			<span className={styles.dot} data-ok={info.status === "signedIn" ? "" : undefined} />
			{status}
		</Text>
	);
}

/** The Settings part: see the file's head. */
function ModelProviderSettings({
	flow,
	held,
	readOnly,
	children,
}: {
	readonly flow: FlowName;
	readonly held: ThingSettingsProps<BuiltInModelProvider, typeof SETTINGS_READ>["held"];
	readonly readOnly: boolean;
	/** What it shows under its rows (a provider's prompt cache settings). */
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt: refreshed } = held.data;
	const text = useMessageText();
	const sheet = useSheet();
	const action = useAction(held);
	const manage = readOnly ? undefined : held.can.manage;
	const again = manage?.signInAgain;
	// Its own action: a refresh out never makes Sign in again busy, nor the other way round.
	const refreshing = useAction(manage);
	// `none`: models without a live catalog (Radius's, say): nothing refreshed, nothing to refresh.
	const refresh = refreshed.kind === "none" ? undefined : manage?.refreshModels;
	return (
		<Stack data-providers-settings gap="xxSmall">
			<RowList>
				<ModelsRowView models={models.rows} providerName={info.providerName} />
				{refreshed.kind === "none" ? null : (
					// The time and, for Manage, the Refresh beside it: one row.
					<ValueRow
						control={
							<>
								<span className={styles.refreshed}>
									{refreshed.kind === "never" ? t("notRefreshedYet") : t("refreshedAt", refreshed.at)}
								</span>
								{refresh === undefined ? null : (
									<Button
										data-providers-refresh-models=""
										disabled={refreshing.pending}
										hierarchy="secondary"
										onClick={() => void refreshing.run((ctx) => refresh({}, ctx))}
									>
										{t("refreshModels")}
									</Button>
								)}
							</>
						}
						data={{
							"data-providers-models-refreshed": refreshed.kind === "never" ? "never" : String(refreshed.at),
						}}
						label={t("modelsRefreshedLabel")}
					/>
				)}
				{again === undefined ? null : (
					<ActionRow
						data={{ "data-providers-sign-in-again": "" }}
						Icon={RefreshIcon}
						label={t("signInAgain")}
						onChoose={() => sheet.open(SIGN_IN_SHEET)}
					/>
				)}
			</RowList>
			{info.catalog.kind === "failed" ? <ErrorLine text={text(info.catalog.message)} /> : null}
			{children}
			{again !== undefined && sheet.isOpen(SIGN_IN_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("signInAgain")}>
					<SignInForm
						flow={flow}
						onDone={async (attempt) => {
							const signed = await action.run((ctx) => again({ attempt }, ctx));
							// Closed already (Back, the close button): nothing more to close.
							if (signed.kind === "done" && sheet.isOpen(SIGN_IN_SHEET)) sheet.close();
						}}
						name={info.providerName}
					/>
					<ErrorLine text={action.error} />
				</SheetFrame>
			) : null}
			<ErrorLine text={refreshing.error} />
		</Stack>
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
