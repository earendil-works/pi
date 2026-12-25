// The subagent tools' switches (target §3, §18, §20 "Override here"): the kind's Settings part and its make form, each
// the kind's note over the `subagent` tool's row and Agents in here can change this (`manage`, the harness's row). A flip
// switches its switch alone. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import { MANAGE } from "@earendil-works/pi-roam/v1/harness";
import {
	type Action,
	CheckRow,
	ErrorLine,
	type MakeProps,
	type OverriddenStart,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { ManageRow } from "@earendil-works/pi-roam/v1/web/harness";
import { useState } from "react";
import { SubagentToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The switches: the `subagent` tool's, and the switches off besides it (`manage` while off). */
type Switches = { readonly enabled: boolean; readonly disabled: readonly (typeof MANAGE)[] };

/** What the make form hands over. */
type Props = MakeProps<{ readonly enabled: boolean; readonly disabled: (typeof MANAGE)[] }>;

/** The switches of a thing never switched: all on. */
const ALL_ON: Switches = { enabled: true, disabled: [] };

/**
 * The make form: the switches starting from the thing it overrides when given (Override here: a place keeping subagents
 * off keeps them off until switched), else all on.
 */
export function SubagentToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={ALL_ON} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switches (the subagent tools it overrides), as `useOverriddenStart` keeps them:
 * the first read, also once they can't be read any more, or all on where they can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		SubagentToolsKind,
		props.workspace,
		thing,
		SWITCHES,
		(data): Switches => ({ enabled: data.enabled, disabled: data.disabled }),
		ALL_ON,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} start={start} />;
}

/** What the form starts from: the switches. */
const SWITCHES = ["enabled", "disabled"] as const;

/**
 * The make form over the switches `start` (a Make request's suggestion first), each turn telling the frame; `source`
 * says how the hold of the thing it overrides stands now (`ready`, or `unavailable`: the form keeps its first read, or
 * starts all on), for a page test.
 */
function MakeForm({
	blocked,
	onState,
	prefill,
	start,
	source,
}: Props & { readonly start: Switches; readonly source?: OverriddenStart<unknown>["source"] }) {
	const [enabled, setEnabled] = useState(prefill?.enabled ?? start.enabled);
	const [off, setOff] = useState<readonly (typeof MANAGE)[]>(prefill?.disabled ?? start.disabled);
	useMakeState(onState, () => ({ kind: "ready", input: { enabled, disabled: [...off] } }), [enabled, off]);
	return (
		<div data-subagents-override-source={source}>
			<Switch
				enabled={enabled}
				off={off}
				onManage={blocked ? undefined : (on) => setOff(on ? [] : [MANAGE])}
				onSwitch={blocked ? undefined : setEnabled}
				row={CheckRow}
			/>
		</div>
	);
}

/**
 * The Settings part: the switches, shown to a reader (Read) and switched by a caller with Edit, unless the screen
 * showing them writes elsewhere (`readOnly`: shown from above). A lock from the files withholds Edit: then they are
 * read only too.
 */
export function SubagentToolsSettings({ held, readOnly }: ThingSettingsProps<typeof SubagentToolsKind>) {
	const enabled = useWatch(held.can.read?.enabled);
	const off = useWatch(held.can.read?.disabled);
	const edit = readOnly ? undefined : held.can.edit;
	const start = useAction(held);
	const manage = useAction(held);
	if (enabled === undefined || off === undefined) return null;
	return (
		<Stack aria-busy={start.pending || manage.pending} data-subagents-settings gap="xxSmall">
			<Switch
				enabled={enabled}
				off={off}
				start={start}
				manageError={manage.error}
				onManage={
					edit === undefined || manage.pending
						? undefined
						: (on) => manage.run((ctx) => edit.switchTool({ tool: MANAGE, on }, ctx))
				}
				onSwitch={edit === undefined ? undefined : (on) => start.run((ctx) => edit.set({ enabled: on }, ctx))}
			/>
		</Stack>
	);
}

/**
 * The kind's note, the switch row (on as `enabled` says) and the `manage` row (on unless in `off`); each read-only
 * without its handler.
 */
function Switch({
	enabled,
	start,
	manageError,
	off,
	onSwitch,
	onManage,
	row: Row = SwitchRow,
}: {
	readonly enabled: boolean;
	readonly start?: Action;
	readonly manageError?: string;
	readonly off: readonly string[];
	readonly onSwitch: ((on: boolean) => void) | undefined;
	readonly onManage: ((on: boolean) => void) | undefined;
	readonly row?: typeof CheckRow;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<Row
					checked={enabled}
					disabled={start?.pending}
					data={{ "data-subagents-switch": "" }}
					label={t("switchLabel")}
					onChange={onSwitch}
				/>
				{start?.error === undefined ? null : (
					<li>
						<ErrorLine text={start.error} />
					</li>
				)}
				<ManageRow row={Row} off={off} onSwitch={onManage} />
				{manageError === undefined ? null : (
					<li>
						<ErrorLine text={manageError} />
					</li>
				)}
			</RowList>
		</>
	);
}
