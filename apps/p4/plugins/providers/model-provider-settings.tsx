// A model provider's Settings part (each built-in kind's, in the generic Settings view): its provider, whether it is
// signed in, its account's models (with a search field when the list is long), and, with Manage, Sign in again: the
// sign-in form in a sheet, its finished attempt handed to `signInAgain`. Readers without Manage, and every reader where
// the part is shown read-only, see the same without the button.

import { Button, KeyValue, List, Search, Stack, Text } from "@earendil-works/elanor-react";
import type { FlowName } from "@earendil-works/p4/v1";
import {
	SheetFrame,
	SignInForm,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useSheet,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useState } from "react";
import type { BuiltInModelProvider, ModelInfo } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./model-provider-settings.module.css";
import { filteredModels } from "./search.ts";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The sheet of Sign in again. */
const SIGN_IN_SHEET = "sign-in-again";

/** The Settings part of the model provider kind whose flow is `flow` (its kind's name). */
export function modelProviderSettings(flow: FlowName): ComponentType<ThingSettingsProps<BuiltInModelProvider>> {
	return function Settings({ ref, readOnly }) {
		return <ModelProviderSettings flow={flow} readOnly={readOnly} ref={ref} />;
	};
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
		<Stack align="stretch" data-providers-settings gap="small">
			<KeyValue.Inline>
				<KeyValue.Key>{t("provider")}</KeyValue.Key>
				<KeyValue.Value>{info.providerName}</KeyValue.Value>
			</KeyValue.Inline>
			<KeyValue.Inline>
				<KeyValue.Key>{t("status")}</KeyValue.Key>
				<KeyValue.Value data-providers-status={info.status}>{t(info.status)}</KeyValue.Value>
			</KeyValue.Inline>
			<ModelList models={info.models} providerName={info.providerName} />
			{again === undefined ? null : (
				<Stack align="start">
					<Button data-providers-sign-in-again hierarchy="secondary" onClick={() => sheet.open(SIGN_IN_SHEET)}>
						{t("signInAgain")}
					</Button>
				</Stack>
			)}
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
						serviceName={info.providerName}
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

/** The account's models, searched by name when the list is long. */
function ModelList({ models, providerName }: { readonly models: readonly ModelInfo[]; readonly providerName: string }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const shown = filteredModels(models, providerName, query);
	return (
		<Stack gap="xSmall">
			<Text className={styles.heading}>{t("models")}</Text>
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
			<List.Root className={styles.models}>
				{shown.map(({ model, name }) => (
					<List.Item data-providers-model={model} key={model}>
						{name}
					</List.Item>
				))}
			</List.Root>
		</Stack>
	);
}
