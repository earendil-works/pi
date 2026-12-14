// A model provider's Settings part (each built-in kind's, on its Settings face): its models, "Models 16 ›" opening the
// list in a sheet (with a search field when the list is long), and, with Manage, Sign in again: the sign-in form in a
// sheet, its finished attempt handed to `signInAgain`; and its status line under the name (`modelProviderStatus`:
// "Signed in · subscription", "Signed in · From environment variable OPENAI_API_KEY", with "· changes aren't picked up
// until Pi restarts" while the server can't follow that variable, or that it needs signing in again). Readers without
// Manage, and every reader where the part is shown read-only, see the same without Sign in again. A linked Radius
// provider sends the reader to Global → Radius instead if they can open it.

import { Search, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import type { FlowName } from "@earendil-works/p4/v1/auth";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	ActionRow,
	ErrorLine,
	RefreshIcon,
	RowList,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	useSheet,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { SignInForm } from "@earendil-works/p4/v1/web/auth";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type ComponentType, useState } from "react";
import type { ModelInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import type { BuiltInModelProvider } from "./own.ts";
import { filteredModels } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The sheet of Sign in again. */
const SIGN_IN_SHEET = "sign-in-again";

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/** Settings and status both show the provider's models or sign-in status and where its sign-in comes from. */
export const SETTINGS_READ = ["info", "source"] as const;

/** The Settings part of the model provider kind whose flow is `flow` (its kind's name). */
export function modelProviderSettings(
	flow: FlowName,
): ComponentType<ThingSettingsProps<BuiltInModelProvider, typeof SETTINGS_READ>> {
	return function Settings({ held, readOnly }) {
		return <ModelProviderSettings flow={flow} held={held} readOnly={readOnly} />;
	};
}

/**
 * The status line under a model provider's name: signed in and how (from an environment variable, its name: what it
 * holds may be any long-lived token; and that its changes aren't picked up while the server doesn't follow it), or
 * that it needs signing in again.
 */
export function ModelProviderStatus({ held }: ThingSettingsProps<BuiltInModelProvider, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { info, source } = held.data;
	let status: string;
	if (source.kind === "radius") {
		status = t(info.status === "signedIn" ? "linkedRadiusStatus" : "linkedRadiusNeedsSignIn");
	} else if (info.status === "signInAgain") {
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
}: {
	readonly flow: FlowName;
	readonly held: ThingSettingsProps<BuiltInModelProvider, typeof SETTINGS_READ>["held"];
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const { info, source } = held.data;
	const sheet = useSheet();
	const action = useAction(held);
	const again = readOnly || source.kind === "radius" ? undefined : held.can.manage?.signInAgain;
	return (
		<Stack data-providers-settings gap="xxSmall">
			<RowList>
				<ValueRow
					data={{ ...PANE_OPENS, "data-providers-models-open": "" }}
					label={t("models")}
					onChoose={() => sheet.open(MODELS_SHEET)}
					value={String(info.models.length)}
				/>
				{source.kind === "radius" ? <GlobalRadius /> : null}
				{again === undefined ? null : (
					<ActionRow
						data={{ ...PANE_OPENS, "data-providers-sign-in-again": "" }}
						Icon={RefreshIcon}
						label={t("signInAgain")}
						onChoose={() => sheet.open(SIGN_IN_SHEET)}
					/>
				)}
			</RowList>
			{sheet.isOpen(MODELS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("models")}>
					<ModelList models={info.models} providerName={info.providerName} />
				</SheetFrame>
			) : null}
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
		</Stack>
	);
}

/** A provider may be inherited where the reader isn't even present in Global. */
function GlobalRadius() {
	const hold = useWorkspace(PI_WORKSPACE, ["info"]);
	const info = hold.kind === "ready" ? hold.held.data.info : undefined;
	return info?.present === true ? <OpenRadius pi={info.workspace} /> : null;
}

/** The list includes the one Radius account only for readers let in on it. */
function OpenRadius({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const accounts = useThings(pi, { kind: RadiusAccount });
	const account = accounts.kind === "ready" ? accounts.rows[0] : undefined;
	return account === undefined ? null : (
		<ValueRow
			data={{ "data-providers-open-radius": "" }}
			label={t("openRadius")}
			href={links.href({ kind: "thing", workspace: pi, thing: account.thing }, { kind: "settings" })}
		/>
	);
}

/** The account's models, searched by name when the list is long; each a row. */
function ModelList({ models, providerName }: { readonly models: readonly ModelInfo[]; readonly providerName: string }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const shown = filteredModels(models, providerName, query);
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
