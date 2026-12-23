// A forward's sheet, opened from its row in the port forwards' Settings: a bottom sheet on a phone, a small modal on a
// desktop, Back closing it.

import { Button, CopyButton, Link, ProgressiveDisclosure, Stack } from "@earendil-works/elanor-react";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import {
	type Action,
	ActionRow,
	ErrorLine,
	RowList,
	RowNote,
	RowSheet,
	SettingsEthernetIcon,
	SwitchRow,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useHostSupport, useShare } from "@earendil-works/pi-roam/v1/web/host-bridge";
import type { RefObject } from "react";
import type { Forward } from "./contract.ts";
import type { Managed } from "./forwards-settings.tsx";
import { OpenedBy } from "./forwards-settings.tsx";
import { messages } from "./messages.ts";

type Detail = {
	readonly row: Forward;
	readonly section: RefObject<HTMLElement | null>;
	readonly machine: MachineId;
	readonly manage: Managed | undefined;
};

/** Inside a phone's Session Settings drawer, expand the details in place instead of stacking another drawer. */
export function ForwardDisclosure(props: Detail) {
	const { t } = useMessages(messages);
	// Folding the panel must not reset an outstanding write or lose its refusal.
	const action = useAction(props.manage);
	const { row } = props;
	const title = row.name === "" ? t("portOf", row.port) : row.name;
	return (
		<ProgressiveDisclosure.Root>
			<RowList>
				<ValueRow
					label={title}
					description={
						row.name === ""
							? row.public
								? t("publicShort")
								: undefined
							: row.public
								? t("portPublic", row.port)
								: t("portOf", row.port)
					}
					control={
						<ProgressiveDisclosure.Trigger
							data-ports-forward={row.forward}
							aria-label={t("detailsOf", title)}
							render={<Button hierarchy="tertiary" />}
						>
							{t("details")}
						</ProgressiveDisclosure.Trigger>
					}
				/>
			</RowList>
			<ProgressiveDisclosure.Panel data-ports-inline={row.forward}>
				<ForwardDetails {...props} action={action} />
			</ProgressiveDisclosure.Panel>
		</ProgressiveDisclosure.Root>
	);
}

/** The machine stays visible in the detail, also for an unnamed port. */
export function ForwardSheet({
	name,
	onClose,
	...props
}: Detail & { readonly name: string; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { row } = props;
	const action = useAction(props.manage);
	return (
		<RowSheet
			data={{ "data-ports-sheet": row.forward }}
			Icon={SettingsEthernetIcon}
			line={row.name === "" ? name : `${name} · ${t("portOf", row.port)}`}
			onClose={onClose}
			title={row.name === "" ? t("portOf", row.port) : row.name}
		>
			{({ close }) => <ForwardDetails {...props} action={action} close={close} />}
		</RowSheet>
	);
}

function ForwardDetails({
	row,
	machine,
	manage,
	section,
	action,
	close,
}: Detail & { readonly action: Action; readonly close?: () => void }) {
	const { t } = useMessages(messages);
	const { forward } = row;
	return (
		<Stack align="stretch" gap="xxSmall">
			<RowNote>
				<OpenedBy opened={row.opened} />
			</RowNote>
			<RowList>
				<Address label={t("address")} url={row.url} which="owner" />
				{row.public ? <Address label={t("publicAddress")} url={row.publicUrl} which="public" /> : null}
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
							if (closed.kind !== "done") return;
							close?.();
							// The opener goes with the forward. Let the sheet return focus first and never replace a new choice.
							requestAnimationFrame(() => {
								const group = section.current;
								if (group === null) return;
								const { activeElement, body } = document;
								// The page frame can focus its own main outside the coding app's main.
								const onMain = activeElement?.matches("main") && activeElement.contains(group);
								if (activeElement !== body && !onMain) return;
								group.querySelector<HTMLElement>("[data-ports-forward], [data-ports-forward-port]")?.focus();
							});
						}}
					/>
				)}
			</RowList>
			<ErrorLine text={action.error} />
			{manage === undefined ? null : <RowNote>{t("closeHint")}</RowNote>}
		</Stack>
	);
}

/** An address's row: Open and Copy link (in a phone app its share sheet, which copies too), or that it isn't known yet. */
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
	const share = useShare();
	const shares = useHostSupport("share") === "native";
	if (url === null) return <ValueRow data={{ "data-ports-no-address": which }} label={label} value={t("noAddress")} />;
	return (
		<ValueRow
			control={
				<Stack align="center" direction="row" gap="small">
					<Link data-ports-open={which} href={url} rel="noopener noreferrer" target="_blank">
						{t("open")}
					</Link>
					{shares ? (
						<Button data-ports-share={which} hierarchy="tertiary" onClick={() => void share({ url })}>
							{t("shareLink")}
						</Button>
					) : (
						<CopyButton
							aria-label={t("copyLink")}
							copiedLabel={t("copied")}
							errorLabel={t("copyFailed")}
							data-ports-copy={which}
							value={url}
						>
							{t("copyLink")}
						</CopyButton>
					)}
				</Stack>
			}
			label={label}
		/>
	);
}
