// Session-local controls for an inherited setting that has a single active thing.

import { Button } from "@earendil-works/elanor-react";
import { type KindName, mayMake, type SessionId } from "@earendil-works/p4/v1";
import { messages as thingsMessages } from "@earendil-works/p4/v1/things";
import {
	ActionRow,
	ConfirmPopover,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useFilePolicy,
	useLocate,
	useManagedThings,
	useMessages,
	useNames,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

const MAKES = ["makes"] as const;

/** Enables or disables the inherited thing here, or manages a local override from this session. */
export function SessionOverrideSettings({
	session,
	setting,
	label,
	disabledNote,
	onMake,
}: {
	readonly session: SessionId;
	readonly setting: { readonly name: KindName };
	readonly label: string;
	readonly disabledNote: string;
	readonly onMake: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: things } = useMessages(thingsMessages);
	const names = useNames();
	const rows = useManagedThings(session, { kind: { kind: "thing", name: setting.name } });
	const located = useLocate({ kind: "workspace", workspace: session });
	const at = useWorkspace(session, MAKES);
	const policy = useFilePolicy(setting.name);
	const hide = at.kind === "ready" ? at.held.can.hide : undefined;
	const move = at.kind === "ready" ? at.held.can.move : undefined;
	const allowsMake = at.kind === "ready" && mayMake(at.held.data.makes, setting);
	const action = useAction(hide);
	if (rows.kind === "failed") return <ErrorLine text={rows.error} />;
	if (rows.kind !== "ready") return <RowNote>{t(rows.kind === "loading" ? "loading" : "notAvailable")}</RowNote>;
	// An agents-only setting is still manageable by a person whose row is bare (`letIn: false`).
	const mine = rows.rows.find((row) => row.from === null);
	const inherited = rows.rows.findLast((row) => row.from !== null);
	const row = mine ?? inherited;
	const source =
		located.kind === "ready" && row?.from !== null
			? located.path.find((part) => part.workspace === row?.from)
			: undefined;
	const editable =
		row !== undefined &&
		row.from !== null &&
		row.available &&
		row.blocked === null &&
		policy !== "loading" &&
		!(policy?.seed === row.thing && policy.lock !== null) &&
		hide !== undefined;
	return (
		<>
			{row === undefined ? (
				<RowNote>{things("noneApplies")}</RowNote>
			) : (
				<section>
					<RowHeading>
						{row.from === null
							? t("loadoutFromHere")
							: source === undefined
								? t("loadoutInherited")
								: t("loadoutFrom", names.place(source.kind, source.name))}
					</RowHeading>
					<RowList>
						<SwitchRow
							checked={row.available && row.blocked === null && !row.hidden}
							data={{ "data-loadout-override-switch": setting.name }}
							description={
								row.hidden
									? disabledNote
									: !row.available || row.blocked !== null
										? t("notAvailable")
										: undefined
							}
							disabled={action.pending}
							label={label}
							onChange={
								editable
									? (shown) => void action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
									: undefined
							}
						/>
					</RowList>
				</section>
			)}
			{mine === undefined && allowsMake ? (
				<RowList>
					<ActionRow
						label={things(row !== undefined && !row.hidden ? "overrideHere" : "makeOneHere")}
						onChoose={onMake}
					/>
				</RowList>
			) : null}
			{mine !== undefined && !mine.fixed && mine.kept === null && move !== undefined ? (
				<div>
					<ConfirmPopover
						act={t("loadoutUseInherited")}
						onConfirm={async (ctx) => {
							await move.removeThing({ thing: mine.thing }, ctx);
						}}
						text={things("confirmDelete", mine.name)}
						title={t("loadoutUseInherited")}
						trigger={
							<Button density="compact" hierarchy="tertiary">
								{t("loadoutUseInherited")}
							</Button>
						}
					/>
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}
