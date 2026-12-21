// What the Pi adds on sign-in: Radius's models and the MCP server. Only the owner turns either switch, and neither one a
// lock from the config files fixes (`fixed`).

import {
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { Managed } from "./account-settings.tsx";
import type { AccountSwitch } from "./contract.ts";
import { messages } from "./messages.ts";

/** The two independent switches in Global → Radius. */
export function AccountSwitches({
	manage,
	owner,
	fixed,
}: {
	readonly manage: Managed;
	readonly owner: boolean;
	readonly fixed: (field: AccountSwitch) => boolean;
}) {
	const { t } = useMessages(messages);
	const models = useWatch(manage.models);
	const tools = useWatch(manage.tools);
	const setModels = useAction(manage);
	const setTools = useAction(manage);
	if (models === undefined || tools === undefined) return null;
	return (
		<>
			<RowHeading>{t("modelsAndTools")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={models}
					data={{ "data-radius-models": "" }}
					description={t("modelsHint")}
					disabled={setModels.pending}
					label={t("modelsSwitch")}
					onChange={
						owner && !fixed("models") ? (on) => setModels.run((ctx) => manage.setModels({ on }, ctx)) : undefined
					}
				/>
			</RowList>
			<ErrorLine text={setModels.error} />
			<RowList>
				<SwitchRow
					checked={tools}
					data={{ "data-radius-tools": "" }}
					description={t("toolsHint")}
					disabled={setTools.pending}
					label={t("toolsSwitch")}
					onChange={
						owner && !fixed("tools") ? (on) => setTools.run((ctx) => manage.setTools({ on }, ctx)) : undefined
					}
				/>
			</RowList>
			<ErrorLine text={setTools.error} />
			<RowNote>{t("integrationHint")}</RowNote>
		</>
	);
}
