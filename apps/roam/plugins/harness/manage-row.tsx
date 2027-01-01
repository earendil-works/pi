// The `manage` row (target §18): the last of a settings kind's switches, "Agents in here can change this", on unless
// `manage` is in the switches off. Make forms use a checkbox and live Settings use a switch; `ManageSetting` is the live
// row whole and `ManageDraft` the make form's, for a kind whose other rows are its own.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { type ManageDraftProps, ManageRow, type ManageRowProps, type ManageSettingProps } from "./row-tokens.ts";
import { MANAGE } from "./tool-switches.ts";

/** `ManageRow` drawn. */
export function ManageRowView({ off, onSwitch, row: Row = SwitchRow }: ManageRowProps) {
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

/** `ManageSetting` drawn. */
export function ManageSettingView({ held, readOnly }: ManageSettingProps) {
	// A kind with `MANAGED`'s members gives `disabled` with Read and `switchTool` with Edit, which TypeScript can't
	// follow through any kind's hold.
	const can = held.can as {
		readonly read?: { readonly disabled: Parameters<typeof useWatch<readonly string[]>>[0] };
		readonly edit?: { switchTool(args: { tool: string; on: boolean }, ctx: Context): Promise<unknown> };
	};
	const off = useWatch(can.read?.disabled);
	const action = useAction(held);
	const edit = readOnly || action.pending ? undefined : can.edit;
	if (off === undefined) return null;
	return (
		<RowList data={{ "data-manage": "" }}>
			<ManageRow
				off={off}
				onSwitch={
					edit === undefined ? undefined : (on) => action.run((ctx) => edit.switchTool({ tool: MANAGE, on }, ctx))
				}
			/>
			{action.error === undefined ? null : (
				<li>
					<ErrorLine text={action.error} />
				</li>
			)}
		</RowList>
	);
}

/** `ManageDraft` drawn. */
export function ManageDraftView({ off, blocked, onChange }: ManageDraftProps) {
	return (
		<RowList data={{ "data-manage": "" }}>
			<ManageRow off={off} onSwitch={blocked ? undefined : (on) => onChange(on ? [] : [MANAGE])} row={CheckRow} />
		</RowList>
	);
}
