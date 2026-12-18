// The subagent tools' switch (target §3, §18, §20 "Override here"): the kind's Settings part and its make form, one
// switch row each under the kind's note. One column, desktop and phone alike.

import { Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import {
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
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { SubagentToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the make form hands over. */
type Props = MakeProps<{ readonly enabled: boolean }>;

/**
 * The make form: the switch starting from the thing it overrides when given (Override here: a place keeping subagents
 * off keeps them off until switched), else on.
 */
export function SubagentToolsMake({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={true} /> : <FromThing {...props} thing={overrides} />;
}

/**
 * The make form starting from `thing`'s switch (the subagent tools it overrides), as `useOverriddenStart` keeps it: the
 * first read, also once it can't be read any more, or on where it can't be read from the start.
 */
function FromThing({ thing, ...props }: Props & { readonly thing: ThingId }) {
	const { start, source } = useOverriddenStart(
		SubagentToolsKind,
		props.workspace,
		thing,
		ENABLED,
		(data) => data.enabled,
		true,
	);
	return start === undefined ? null : <MakeForm {...props} source={source} start={start} />;
}

/** What the form starts from: the switch. */
const ENABLED = ["enabled"] as const;

/**
 * The make form over the switch `start`, each turn telling the frame; `source` says how the hold of the thing it
 * overrides stands now (`ready`, or `unavailable`: the form keeps its first read, or starts on), for a page test.
 */
function MakeForm({
	onState,
	prefill,
	start,
	source,
}: Props & { readonly start: boolean; readonly source?: OverriddenStart<unknown>["source"] }) {
	const [enabled, setEnabled] = useState(prefill?.enabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { enabled } }), [enabled]);
	return (
		<div data-subagents-override-source={source}>
			<Switch enabled={enabled} onSwitch={setEnabled} />
		</div>
	);
}

/**
 * The Settings part: the switch, shown to a reader (Read) and switched by a caller with Edit, unless the screen showing
 * it writes elsewhere (`readOnly`: shown from above). A lock from the files withholds Edit: then it is read only too.
 */
export function SubagentToolsSettings({ held, readOnly }: ThingSettingsProps<typeof SubagentToolsKind>) {
	const enabled = useWatch(held.can.read?.enabled);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (enabled === undefined) return null;
	return (
		<Stack aria-busy={action.pending} data-subagents-settings gap="xxSmall">
			<Switch
				enabled={enabled}
				onSwitch={
					edit === undefined || action.pending
						? undefined
						: (on) => action.run((ctx) => edit.set({ enabled: on }, ctx))
				}
			/>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** The kind's note and the switch row, on as `enabled` says; read-only without `onSwitch`. */
function Switch({
	enabled,
	onSwitch,
}: {
	readonly enabled: boolean;
	readonly onSwitch: ((on: boolean) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("toolsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-subagents-switch": "" }}
					label={t("switchLabel")}
					onChange={onSwitch}
				/>
			</RowList>
		</>
	);
}
