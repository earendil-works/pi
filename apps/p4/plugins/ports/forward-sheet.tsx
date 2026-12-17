// A forward's sheet, opened from its row in the port forwards' Settings: a bottom sheet on a phone, a small modal on a
// desktop, Back closing it.

import { CopyButton, Link, Stack } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import {
	ActionRow,
	ErrorLine,
	RowList,
	RowSheet,
	SettingsEthernetIcon,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import type { Forward } from "./contract.ts";
import type { Managed } from "./forwards-settings.tsx";
import { OpenedBy } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";

/** The sheet of forward `row` on `machine`; `manage` an owner's, else nothing to change. */
export function ForwardSheet({
	row,
	machine,
	manage,
	onClose,
}: {
	readonly row: Forward;
	readonly machine: MachineId;
	readonly manage: Managed | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<RowSheet
			data={{ "data-ports-sheet": row.forward }}
			Icon={SettingsEthernetIcon}
			line={t("portOf", row.port)}
			onClose={onClose}
			title={row.name === "" ? t("portOf", row.port) : row.name}
		>
			{({ close }) => <ForwardSettings machine={machine} manage={manage} onClosed={close} row={row} />}
		</RowSheet>
	);
}

/** The controls shared by the standalone forward detail and the place Settings sheet. */
export function ForwardSettings({
	row,
	machine,
	manage,
	onClosed,
}: {
	readonly row: Forward;
	readonly machine: MachineId;
	readonly manage: Managed | undefined;
	readonly onClosed: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(manage);
	const { forward } = row;
	return (
		<>
			<RowList>
				<Address label={t("address")} url={row.url} which="owner" />
				{row.public ? <Address label={t("publicAddress")} url={row.publicUrl} which="public" /> : null}
				<ValueRow label={<OpenedBy opened={row.opened} />} value="" />
				<SwitchRow
					checked={row.public}
					data={{ "data-ports-public-switch": forward }}
					description={t("publicHint")}
					disabled={action.pending}
					label={t("publicLabel")}
					onChange={
						manage === undefined
							? undefined
							: (on) => action.run((ctx) => manage.setPublic({ machine, forward, public: on }, ctx))
					}
				/>
				{manage === undefined ? null : (
					<ActionRow
						danger
						data={{ "data-ports-close": forward }}
						disabled={action.pending}
						label={t("closeForward")}
						onChoose={async () => {
							const closed = await action.run((ctx) => manage.close({ machine, forward }, ctx));
							if (closed.kind === "done") onClosed();
						}}
					/>
				)}
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/** An address's row: Open and Copy link, or that it isn't known yet. */
function Address({
	label,
	url,
	which,
}: {
	readonly label: string;
	readonly url: string | null;
	readonly which: "owner" | "public";
}) {
	const { t } = useMessages(messages);
	if (url === null) return <ValueRow data={{ "data-ports-no-address": which }} label={label} value={t("noAddress")} />;
	return (
		<ValueRow
			control={
				<Stack align="center" direction="row" gap="small">
					<Link data-ports-open={which} href={url} rel="noopener noreferrer" target="_blank">
						{t("open")}
					</Link>
					<CopyButton aria-label={t("copyLink")} copiedLabel={t("copied")} data-ports-copy={which} value={url}>
						{t("copyLink")}
					</CopyButton>
				</Stack>
			}
			label={label}
		/>
	);
}
