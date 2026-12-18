// The `manage` switch's row (target §18): the last row of every agent tools kind's switches, "Agents pick their own
// tools", on unless `manage` is in the switches off. Each kind's page puts it inside its own switches' `RowList`.

import { SwitchRow, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { MANAGE } from "./tool-switches.ts";

/** The `manage` row over the switches off `off`; read-only without `onSwitch` (`data-switch="manage"`). */
export function ManageRow({
	off,
	onSwitch,
}: {
	readonly off: readonly string[];
	readonly onSwitch: ((on: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<SwitchRow
			checked={!off.includes(MANAGE)}
			data={{ "data-switch": MANAGE }}
			description={t("switchesManageLine")}
			label={t("switchesManage")}
			onChange={onSwitch}
		/>
	);
}
