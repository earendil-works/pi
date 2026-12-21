// A configurable model provider kind's Settings part (a built-in kind's, the compatible kind's), as the kit's rows: its
// models, their last refresh, Refresh models and Sign in again, one list; its prompt cache settings under their heading
// (shown where its models have prompt cache tiers); with Configure, its key and configuration under "Connection"
// (`config-sheets.tsx`). Refresh models, Sign in again and the prompt cache settings' changes only with Manage, never
// where the part is shown read-only; the configuration read only also for a kept provider (its file's). The status
// line says what the last request met resolving its key or a header. "Models 16 ›" with its sheet (`ModelsRow`) and
// "Models last refreshed" with Refresh models (`ModelsRefreshedRow`) are also any model provider kind's
// (`/v1/web/providers`).

import { CodeSnippet, Collapsible, CopyButton, Notice, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import {
	ActionRow,
	CloudSyncIcon,
	ErrorLine,
	RefreshIcon,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import type { ComponentType } from "react";
import { ConfigRows } from "./config-sheets.tsx";
import { type CompatibleKind, NO_CONFIG, type ProviderConfigView } from "./contract.ts";
import type { ModelsRefreshedRowProps, ModelsRowProps } from "./contract.web.ts";
import { KeyRow } from "./key-sheet.tsx";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { ConfiguredModelsRow } from "./model-sheet.tsx";
import { type BuiltInModelProvider, problemMessage } from "./own.ts";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";

/**
 * The Settings part shows the provider's models, when they were refreshed, Sign in again and Refresh (its provider's
 * name: the sign-in's), and its prompt cache settings.
 */
export const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache", "source"] as const;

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
				kept={kept !== null}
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
			? t("signInNeeded")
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
	kept,
}: {
	readonly flow: FlowName;
	readonly compatible: boolean;
	readonly thing: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["thing"];
	readonly held: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["held"];
	readonly readOnly: boolean;
	readonly writeOff: boolean;
	readonly kept: boolean;
}) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt: refreshed } = held.data;
	// The personal gateway's sign-in supplies the route; the server refuses address and model API edits.
	const route = compatible ? "compatible" : info.providerType === "radius" ? "fixed" : "built-in";
	const text = useMessageText();
	const action = useAction(held);
	const manage = writeOff ? undefined : held.can.manage;
	const config = useWatch(held.can.configure?.config);
	const configure = readOnly ? undefined : held.can.configure;
	const signIn = signInOf(held, writeOff, config, kept);
	// Its own action: a refresh out never makes Sign in again busy, nor the other way round.
	const refreshing = useAction(manage);
	// `none`: models without a live catalog: nothing refreshed, nothing to refresh.
	const refresh = refreshed.kind === "none" ? undefined : manage?.refreshModels;
	return (
		// No gaps: the lists' lines part the rows, the headings' room the groups.
		<div className={styles.settings} data-providers-settings="">
			<RowList>
				{held.can.configure === undefined ? (
					<ModelsRowView models={models.rows} providerName={info.providerName} />
				) : (
					<ConfiguredModelsRow
						change={configure}
						route={route}
						inspect={held.can.configure}
						models={models.rows}
						providerName={info.providerName}
					/>
				)}
				<ModelsRefreshedRowView
					refresh={
						refresh === undefined
							? undefined
							: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
					}
					refreshedAt={refreshed}
				/>
			</RowList>
			<ErrorLine text={refreshing.error} />
			{info.catalog.kind === "failed" ? (
				<Notice.Root semantic="negative" live={false} defaultOpen>
					<Notice.Icon />
					<Notice.Title>{text(info.catalog.message)}</Notice.Title>
					{info.catalog.details === "" ? null : (
						<Notice.Detail>
							<Collapsible.Root>
								<Collapsible.Trigger data-providers-catalog-problem>{t("details")}</Collapsible.Trigger>
								<Collapsible.Panel>
									<Stack align="start" gap="xxSmall">
										<CodeSnippet>{info.catalog.details}</CodeSnippet>
										<CopyButton
											aria-label={t("details")}
											copiedLabel={t("copied")}
											value={info.catalog.details}
										/>
									</Stack>
								</Collapsible.Panel>
							</Collapsible.Root>
						</Notice.Detail>
					)}
				</Notice.Root>
			) : null}
			{signIn === undefined ? null : (
				// Sign in again in place: its press is the row, its steps show under it. Keyed by the configuration's
				// revision: a change of it starts the sign-in over, for the address now (an attempt is for what was seen).
				<div className={styles.again} data-providers-sign-in-again="">
					<SignInForm
						flow={flow}
						Icon={RefreshIcon}
						key={signIn.revision}
						label={t("signInAgain")}
						name={info.providerName}
						onDone={(attempt) => void action.run((ctx) => signIn.run(attempt, ctx))}
						press="row"
					/>
					<ErrorLine text={action.error} />
				</div>
			)}
			<PromptCacheSettingsView promptCache={held.data.promptCache} provider={thing} set={manage?.setPromptCache} />
			{config === undefined ? null : (
				<ConfigRows
					route={route}
					config={config}
					configure={configure}
					keyRow={
						<KeyRow
							provider={thing}
							revision={configure === undefined ? undefined : config.revision}
							source={held.data.source}
						/>
					}
				/>
			)}
		</div>
	);
}

/** A sign-in the Settings part offers: what it calls with the finished attempt, and the revision it is for. */
type SettingsSignIn = {
	readonly revision: string;
	readonly run: (attempt: AttemptId, context: Context) => Promise<unknown>;
};

/**
 * The sign-in `held` offers here: at the configuration's revision the person sees (`config`; Sign in, offered once it is
 * read), else again on the default route (Manage's `signInAgain`, without Sign in); none while nothing is changed from here
 * (`writeOff`), while a file gives its key, or while a kept provider's entry isn't in force (no revision to sign in at).
 */
function signInOf(
	held: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["held"],
	writeOff: boolean,
	config: ProviderConfigView | undefined,
	kept: boolean,
): SettingsSignIn | undefined {
	if (writeOff) return undefined;
	const { source } = held.data;
	if (source.kind === "config-value" && source.where === "file") return undefined;
	const at = held.can.signIn?.signInAt;
	if (at !== undefined) {
		// Not before the configuration is read: the sign-in is for the address it shows.
		if (config === undefined || (kept && config.revision === NO_CONFIG)) return undefined;
		const revision = config.revision;
		return { revision, run: (attempt, context) => at({ attempt, revision }, context) };
	}
	const again = held.can.manage?.signInAgain;
	return again === undefined
		? undefined
		: { revision: NO_CONFIG, run: (attempt, context) => again({ attempt }, context) };
}

/** "Models last refreshed" and, for Manage, "Refresh models" under it: see `ModelsRefreshedRow`. */
export function ModelsRefreshedRowView({ refreshedAt, refresh }: ModelsRefreshedRowProps) {
	const { t } = useMessages(messages);
	if (refreshedAt.kind === "none") return null;
	return (
		<>
			<ValueRow
				data={{
					"data-providers-models-refreshed": refreshedAt.kind === "never" ? "never" : String(refreshedAt.at),
				}}
				label={t("modelsRefreshedLabel")}
				value={refreshedAt.kind === "never" ? t("notRefreshedYet") : t("refreshedAt", refreshedAt.at)}
			/>
			{refresh === undefined ? null : (
				<ActionRow
					data={{ "data-providers-refresh-models": "" }}
					disabled={refresh.pending}
					Icon={CloudSyncIcon}
					label={t("refreshModels")}
					onChoose={refresh.run}
				/>
			)}
		</>
	);
}

/** "Models 16 ›", opening the list in a sheet: see `ModelsRow`. */
export function ModelsRowView(props: ModelsRowProps) {
	return <ConfiguredModelsRow {...props} route="fixed" inspect={undefined} change={undefined} />;
}
