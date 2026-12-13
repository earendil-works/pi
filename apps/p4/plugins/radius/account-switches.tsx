// What the Pi adds on sign-in: the linked model provider and the MCP server. Only the owner turns either switch.

import { ErrorLine, RowHeading, RowList, SwitchRow, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { HeldAccount, Managed } from "./account-settings.tsx";
import { messages } from "./messages.ts";

/** The two independent switches in Global → Radius. */
export function AccountSwitches({
	held,
	manage,
	owner,
}: {
	readonly held: HeldAccount;
	readonly manage: Managed;
	readonly owner: boolean;
}) {
	const { t } = useMessages(messages);
	const models = useWatch(manage.models);
	const tools = useWatch(manage.tools);
	const setModels = useAction(held);
	const setTools = useAction(held);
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
					onChange={owner ? (on) => setModels.run((ctx) => manage.setModels({ on }, ctx)) : undefined}
				/>
				<SwitchRow
					checked={tools}
					data={{ "data-radius-tools": "" }}
					description={t("toolsHint")}
					disabled={setTools.pending}
					label={t("toolsSwitch")}
					onChange={owner ? (on) => setTools.run((ctx) => manage.setTools({ on }, ctx)) : undefined}
				/>
			</RowList>
			<ErrorLine text={setModels.error} />
			<ErrorLine text={setTools.error} />
		</>
	);
}
