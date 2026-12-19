// The `manage` row (target §18): the last row of every agent tools kind's controls, "Agents pick their own tools", on
// unless `manage` is in the switches off. Make forms use a checkbox and live Settings use a switch.

import { type CheckRow, SwitchRow, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { MANAGE } from "./tool-switches.ts";

/** The `manage` row over the switches off `off`; read-only without `onSwitch` (`data-switch="manage"`). */
export function ManageRow({
	off,
	onSwitch,
	row: Row = SwitchRow,
}: {
	readonly off: readonly string[];
	readonly onSwitch: ((on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow | typeof SwitchRow;
}) {
	const { t } = useMessages(messages);
	return (
		<Row
			checked={!off.includes(MANAGE)}
			data={{ "data-switch": MANAGE }}
			description={t("switchesManageLine")}
			label={t("switchesManage")}
			onChange={onSwitch}
		/>
	);
}
