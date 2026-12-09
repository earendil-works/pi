// The Radius model provider's Settings part: what it is (a model provider whose models come through this Pi's Radius
// sign-in, with no sign-in of its own), whether that sign-in works now, how many models it offers, and a way to the
// sign-in itself (the Radius thing's Settings, which comes down from Pi). For everyone let in on it: it shows only
// what its plain `info` says.

import {
	ActionRow,
	RowHeading,
	RowList,
	type ThingSettingsProps,
	useMessages,
	useThings,
	useViewHost,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { RadiusAccount, type RadiusModelProvider } from "./contract.ts";
import { messages } from "./messages.ts";

/** The Settings face, as a view host takes it. */
const SETTINGS = { kind: "settings" } as const;

/** The Settings part: see the file's head. */
export function RadiusModelProviderSettings({ workspace, ref }: ThingSettingsProps<typeof RadiusModelProvider>) {
	const { t } = useMessages(messages);
	const info = useWatch(ref.info);
	const accounts = useThings(workspace, { kind: RadiusAccount });
	const host = useViewHost();
	if (info === undefined) return null;
	const account = accounts.kind === "ready" ? accounts.rows[0] : undefined;
	return (
		<>
			<RowHeading>{t("modelProviderHeading")}</RowHeading>
			<RowList data={{ "data-radius-model-provider": info.status }}>
				<ValueRow label={t("modelProviderWhatLabel")} value={t("modelProviderWhat")} />
				<ValueRow
					label={t("modelProviderSignIn")}
					value={info.status === "signedIn" ? t("modelProviderConnected") : t("modelProviderNotConnected")}
				/>
				<ValueRow label={t("modelProviderModels")} value={String(info.models.length)} />
				{account === undefined ? null : (
					<ActionRow
						data={{ "data-radius-open-sign-in": "" }}
						label={t("modelProviderOpenSignIn")}
						onChoose={() => host.openTarget({ kind: "thing", workspace, thing: account.thing }, SETTINGS)}
					/>
				)}
			</RowList>
		</>
	);
}
