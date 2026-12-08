// A model provider's Settings part (each built-in kind's, on its Settings face): its models, "Models 16 ›" opening the
// list in a sheet (with a search field when the list is long), and, with Manage, Sign in again: the sign-in form in a
// sheet, its finished attempt handed to `signInAgain`; and its status line under the name (`modelProviderStatus`:
// "Signed in · subscription", or that it needs signing in again). Readers without Manage, and every reader where the
// part is shown read-only, see the same without Sign in again.

import { Search, Stack, Text } from "@earendil-works/elanor-react";
import {
	ActionRow,
	RefreshIcon,
	RowList,
	SheetFrame,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useSheet,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import type { BuiltInModelProvider, FlowName, ModelInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { filteredModels } from "./search.ts";
import { SignInForm } from "./sign-in-form.tsx";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The sheet of Sign in again. */
const SIGN_IN_SHEET = "sign-in-again";

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/** The Settings part of the model provider kind whose flow is `flow` (its kind's name). */
export function modelProviderSettings(flow: FlowName): ComponentType<ThingSettingsProps<BuiltInModelProvider>> {
	return function Settings({ ref, readOnly }) {
		return <ModelProviderSettings flow={flow} readOnly={readOnly} ref={ref} />;
	};
}

/** The status line under a model provider's name: signed in and how, or that it needs signing in again. */
export function ModelProviderStatus({ ref }: ThingSettingsProps<BuiltInModelProvider>) {
	const { t } = useMessages(messages);
	const info = useWatch(ref.info);
	if (info === undefined) return null;
	const how = t(info.method === "oauth" ? "methodSubscription" : "methodApiKey");
	return (
		<Text data-providers-status={info.status}>
			<span className={styles.dot} data-ok={info.status === "signedIn" ? "" : undefined} />
			{info.status === "signedIn" ? t("signedInHow", how) : t(info.status)}
		</Text>
	);
}

/** The Settings part: see the file's head. */
function ModelProviderSettings({
	flow,
	ref,
	readOnly,
}: {
	readonly flow: FlowName;
	readonly ref: ThingSettingsProps<BuiltInModelProvider>["ref"];
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const info = useWatch(ref.info);
	const sheet = useSheet();
	const action = useAction();
	const again = readOnly ? undefined : ref.signInAgain;
	// A reference's plain state has its value once held: `undefined` only before the first frame.
	if (info === undefined) return null;
	return (
		<Stack data-providers-settings gap="xxSmall">
			<RowList>
				<ValueRow
					data={{ "data-providers-models-open": "" }}
					label={t("models")}
					onChoose={() => sheet.open(MODELS_SHEET)}
					value={String(info.models.length)}
				/>
				{again === undefined ? null : (
					<ActionRow
						data={{ "data-providers-sign-in-again": "" }}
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
						onDone={(attempt) =>
							action.run(async (ctx) => {
								await again({ attempt }, ctx);
								sheet.close();
							})
						}
						providerName={info.providerName}
					/>
				</SheetFrame>
			) : null}
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</Stack>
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
