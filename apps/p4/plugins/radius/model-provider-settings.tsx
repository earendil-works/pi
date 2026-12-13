// The Radius model provider's Settings face, laid out as every model provider's: its status line under the name
// (signed in through this Pi's Radius sign-in, or that the Pi isn't signed in), "Models 40 ›" opening the list in a
// sheet (with a search field when the list is long), and "Open the Radius sign-in" (the Radius thing's Settings, which
// comes down from Pi), where signing in happens: the provider has no sign-in of its own. For everyone let in on it: it
// shows only what its plain `info` says.

import { Search, Stack, Text } from "@earendil-works/elanor-react";
import type { ModelInfo } from "@earendil-works/p4/v1/providers";
import {
	ActionRow,
	RowList,
	SheetFrame,
	type ThingSettingsProps,
	useLinks,
	useMessages,
	useSheet,
	useThings,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { RadiusAccount, type RadiusModelProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";

/** The Radius thing's Settings face, where its link goes. */
const SETTINGS = { kind: "settings" } as const;

/** What the status line and the Settings part read of the provider: its plain `info`. */
export const PROVIDER_READ = ["info"] as const;

/** The models' list's sheet. */
const MODELS_SHEET = "models";

/** From how many models on the list offers a search field. */
const SEARCH_FROM = 12;

/** The status line under the provider's name: signed in through the Pi's Radius sign-in, or not signed in. */
export function RadiusModelProviderStatus({
	held,
}: ThingSettingsProps<typeof RadiusModelProvider, typeof PROVIDER_READ>) {
	const { t } = useMessages(messages);
	const { info } = held.data;
	const ok = info.status === "signedIn";
	return (
		<Text data-radius-model-provider={info.status}>
			<span className={styles.dot} data-ok={ok ? "" : undefined} />
			{ok ? t("modelProviderConnected") : t("modelProviderNotConnected")}
		</Text>
	);
}

/** The Settings part: see the file's head. */
export function RadiusModelProviderSettings({
	workspace,
	held,
}: ThingSettingsProps<typeof RadiusModelProvider, typeof PROVIDER_READ>) {
	const { t } = useMessages(messages);
	const { info } = held.data;
	const accounts = useThings(workspace, { kind: RadiusAccount });
	const links = useLinks();
	const sheet = useSheet();
	const account = accounts.kind === "ready" ? accounts.rows[0] : undefined;
	return (
		<>
			<RowList>
				<ValueRow
					data={{ "data-radius-models-open": "" }}
					label={t("modelProviderModels")}
					onChoose={() => sheet.open(MODELS_SHEET)}
					value={String(info.models.length)}
				/>
				{account === undefined ? null : (
					<ActionRow
						data={{ "data-radius-open-sign-in": "" }}
						label={t("modelProviderOpenSignIn")}
						href={links.href({ kind: "thing", workspace, thing: account.thing }, SETTINGS)}
					/>
				)}
			</RowList>
			{sheet.isOpen(MODELS_SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("modelProviderModels")}>
					<ModelList models={info.models} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The provider's models, searched by name when the list is long; each a row. */
function ModelList({ models }: { readonly models: readonly ModelInfo[] }) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const words = query
		.toLowerCase()
		.split(/\s+/)
		.filter((word) => word !== "");
	const shown = models.filter(({ model, name }) =>
		words.every((word) => name.toLowerCase().includes(word) || model.toLowerCase().includes(word)),
	);
	return (
		<Stack gap="small">
			{models.length >= SEARCH_FROM ? (
				<Search
					aria-label={t("modelProviderSearch")}
					onChange={(event) => setQuery(event.currentTarget.value)}
					placeholder={t("modelProviderSearch")}
					value={query}
				/>
			) : null}
			{models.length > 0 && shown.length === 0 ? <Text>{t("modelProviderNoneFound")}</Text> : null}
			<RowList>
				{shown.map(({ model, name }) => (
					<ValueRow data={{ "data-radius-model": model }} key={model} label={name} />
				))}
			</RowList>
		</Stack>
	);
}
