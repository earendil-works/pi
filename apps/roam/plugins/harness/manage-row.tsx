// The `manage` row (target §18): the last of a settings kind's switches, "Agents in here can change this", on unless
// `manage` is in the switches off. Make forms use a checkbox and live Settings use a switch; `ManageSetting` is the live
// row whole and `ManageDraft` the make form's, for a kind whose other rows are its own.

import type { Context } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	ErrorLine,
	type Owned,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { MANAGE, type ManageOff } from "./tool-switches.ts";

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

/** The `manage` switch of a Settings part's thing (`MANAGED`): shown with Read, flipped with Edit unless `readOnly`. */
export function ManageSetting({
	held,
	readOnly,
}: {
	readonly held: Owned & { readonly can: object };
	readonly readOnly: boolean;
}) {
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

/** The `manage` choice of a make form whose kind has `MANAGED`'s members, over the draft's switches off `off`. */
export function ManageDraft({
	off,
	blocked,
	onChange,
}: {
	readonly off: readonly string[];
	readonly blocked: boolean;
	readonly onChange: (off: ManageOff) => void;
}) {
	return (
		<RowList data={{ "data-manage": "" }}>
			<ManageRow off={off} onSwitch={blocked ? undefined : (on) => onChange(on ? [] : [MANAGE])} row={CheckRow} />
		</RowList>
	);
}
