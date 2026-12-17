// A configurable model provider kind's Settings part (a built-in kind's, the compatible kind's): its models, their
// last refresh, its status, Refresh, Sign in again, its prompt cache settings (shown where its models have prompt cache
// tiers) and, with Configure, its configuration (`config-sheets.tsx`). Refresh, Sign in again and the prompt cache
// settings' changes only with Manage, never where the part is shown read-only; the configuration read only also for a
// kept provider (its file's). The status line says what the last request met resolving its key or a header. "Models 16 ›" with its sheet
// (`ModelsRow`) and "Models last refreshed" with Refresh (`ModelsRefreshedRow`) are also any model provider kind's
// (`/v1/web/providers`).

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { type AttemptId, type FlowName, flowOf } from "@earendil-works/p4/v1/auth";
import {
	ErrorLine,
	RefreshIcon,
	RowList,
	RowNote,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useSheet,
	useThing,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import type { ComponentType } from "react";
import { ConfigRows } from "./config-sheets.tsx";
import {
	CompatibleKind,
	type KeyProblem,
	type ModelProviderInfo,
	NO_CONFIG,
	type ProviderConfigView,
} from "./contract.ts";
import type {
	ConfigurableProviderKind,
	ModelProviderPanePage,
	ModelProviderPaneProps,
	ModelProviderSection,
	ModelsRefreshedRowProps,
	ModelsRowProps,
} from "./contract.web.ts";
import { KeyRow } from "./key-sheet.tsx";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { ConfiguredModelsRow, ModelList } from "./model-sheet.tsx";
import { problemMessage } from "./own.ts";
import { PromptCacheSettingsView, usePromptCacheTiers } from "./prompt-cache-settings.tsx";

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/**
 * The Settings part shows the provider's models, when they were refreshed, Sign in again and Refresh (its provider's
 * name: the sign-in's), and its prompt cache settings.
 */
export const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache", "source"] as const;

/** The status line shows its sign-in status and how it signed in, and the last request's problem. */
export const STATUS_READ = ["info", "problem"] as const;
const PANE_READ = [...SETTINGS_READ, "problem"] as const;

/** A configurable model provider kind: a built-in kind, or the compatible kind. */
type ConfigurableKind = ConfigurableProviderKind;

/** A provider's own settings in a host with separate page routes for its sections. */
export function ModelProviderPaneView(props: ModelProviderPaneProps) {
	const { t } = useMessages(messages);
	const { kind, workspace, thing, readOnly, kept } = props;
	const hold = useThing<ConfigurableProviderKind, typeof PANE_READ>(kind, workspace, thing, PANE_READ);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return null;
	if (hold.kind !== "ready") return <RowNote>{t("notAvailable")}</RowNote>;
	return (
		<ModelProviderSettings
			compatible={kind.name === CompatibleKind.name}
			flow={flowOf(kind)}
			held={hold.held}
			kept={kept}
			pane={props}
			problem={hold.held.data.problem}
			readOnly={readOnly || kept}
			thing={thing}
			writeOff={readOnly}
		/>
	);
}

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
	kept,
	pane,
	problem,
}: {
	readonly flow: FlowName;
	readonly compatible: boolean;
	readonly thing: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["thing"];
	readonly held: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["held"];
	readonly readOnly: boolean;
	readonly writeOff: boolean;
	readonly kept: boolean;
	readonly pane?: ModelProviderPanePage;
	readonly problem?: KeyProblem | null;
}) {
	const { t } = useMessages(messages);
	const { info, models, modelsRefreshedAt: refreshed, promptCache, source } = held.data;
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
	if (pane?.section === "overview") {
		return (
			<ProviderOverview
				onSection={pane.onSection}
				count={models.rows.length}
				hasConfiguration={config !== undefined}
				info={info}
				problem={problem}
				thing={thing}
			/>
		);
	}
	const modelList =
		held.can.configure === undefined ? (
			pane?.section === "models" ? (
				<ModelList models={models.rows} providerName={info.providerName} />
			) : (
				<ModelsRowView models={models.rows} providerName={info.providerName} />
			)
		) : (
			<ConfiguredModelsRow
				change={configure}
				compatible={compatible}
				inPage={pane?.section === "models"}
				inspect={held.can.configure}
				models={models.rows}
				providerName={info.providerName}
			/>
		);
	const refreshedRow = (
		<ModelsRefreshedRowView
			refresh={
				refresh === undefined
					? undefined
					: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
			}
			refreshedAt={refreshed}
		/>
	);
	const signInForm =
		signIn === undefined ? null : (
			// Keyed by the configuration's revision, so every attempt is for the address seen when it began.
			<div data-providers-sign-in-again="">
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
		);
	const keyRow =
		config === undefined ? null : (
			<RowList>
				<KeyRow provider={thing} revision={configure === undefined ? undefined : config.revision} source={source} />
			</RowList>
		);
	const configRows =
		config === undefined ? null : <ConfigRows compatible={compatible} config={config} configure={configure} />;
	const cache = <PromptCacheSettingsView promptCache={promptCache} provider={thing} set={manage?.setPromptCache} />;
	const catalogError = info.catalog.kind === "failed" ? <ErrorLine text={text(info.catalog.message)} /> : null;
	if (pane?.section === "models") {
		return (
			<Stack gap="small">
				{refreshed.kind === "none" ? null : <RowList>{refreshedRow}</RowList>}
				{catalogError}
				<ErrorLine text={refreshing.error} />
				{modelList}
			</Stack>
		);
	}
	if (pane?.section === "account")
		return (
			<>
				{keyRow}
				{signInForm}
			</>
		);
	if (pane?.section === "advanced")
		return (
			<>
				{cache}
				{configRows}
			</>
		);
	return (
		<Stack data-providers-settings gap="xxSmall">
			<RowList>
				{modelList}
				{refreshedRow}
			</RowList>
			{signInForm}
			{catalogError}
			{cache}
			<ErrorLine text={refreshing.error} />
			{keyRow}
			{configRows}
		</Stack>
	);
}

/** The provider's short overview: the model count, account method, and link to any advanced controls. */
function ProviderOverview({
	onSection,
	count,
	hasConfiguration,
	info,
	problem,
	thing,
}: {
	readonly onSection: (section: ModelProviderSection) => void;
	readonly count: number;
	readonly hasConfiguration: boolean;
	readonly info: ModelProviderInfo;
	readonly problem: KeyProblem | null | undefined;
	readonly thing: ThingSettingsProps<ConfigurableKind, typeof SETTINGS_READ>["thing"];
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const tiers = usePromptCacheTiers(thing);
	return (
		<>
			{problem == null ? null : <ErrorLine text={text(problemMessage(problem))} />}
			{info.catalog.kind === "failed" ? <ErrorLine text={text(info.catalog.message)} /> : null}
			<RowList data={{ "data-providers-overview": "" }}>
				<ValueRow
					data={{ "data-providers-section": "models" }}
					label={t("models")}
					onChoose={() => onSection("models")}
					value={String(count)}
				/>
				<ValueRow
					data={{ "data-providers-section": "account" }}
					label={t("providerAccount")}
					onChoose={() => onSection("account")}
					value={t(
						info.status === "signInAgain"
							? "signInAgain"
							: info.method === "oauth"
								? "methodSubscription"
								: "methodApiKey",
					)}
				/>
				{hasConfiguration || (tiers?.length ?? 0) > 0 ? (
					<ValueRow
						data={{ "data-providers-section": "advanced" }}
						label={t("providerAdvanced")}
						onChoose={() => onSection("advanced")}
					/>
				) : null}
			</RowList>
		</>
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
