// The transcript's cards of the agents' port forward tools: a forward opened is a row of its own, its item card (Elanor's
// `FileCard`, as a shown thing's); a list and a close stay in their run's line. What a card shows is looked up as the
// reader, live: a settled script keeps only its calls' arguments. A forward closed since shows as closed from the
// call's arguments (its address is gone with it), so the open's row never stands empty.

import { CopyButton, FileCard, IconButton, Stack, Tooltip } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, LanIcon, OpenInNewIcon, useHeldEach, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import type { CardCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { Fragment, useMemo } from "react";
import { type Forward, ForwardsOn, PortsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./tool-cards.module.css";
import { CLOSE_TOOL, LIST_TOOL, OPEN_TOOL } from "./tool-names.ts";

/** The three tools' cards, by installed name. */
export const PORT_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{
		tool: OPEN_TOOL,
		card: {
			describe: (call) => portLabel(call, "cardForwarded", "cardForwardedNothing"),
			running: (call) => portLabel(call, "cardForwarding", "cardForwardingNothing"),
			summary: (count, place) => ({ message: messages.message("cardRuns", count, place), count }),
			callDetail: ({ call }) => (call.status === "done" ? <Forwards call={call} port={portArgument(call)} /> : null),
			standalone: true,
			item: ({ call }) => (call.status === "done" ? <Forwards call={call} port={portArgument(call)} /> : null),
		},
	},
	{
		tool: LIST_TOOL,
		card: {
			describe: () => ({ kind: "tool", verb: messages.message("cardListed") }),
			running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
		},
	},
	{
		tool: CLOSE_TOOL,
		card: {
			describe: (call) => portLabel(call, "cardClosed", "cardClosedNothing"),
			running: (call) => portLabel(call, "cardClosing", "cardClosingNothing"),
		},
	},
];

/** A call's `port` argument (the model's arguments: a trust boundary), `undefined` when cut or none. */
function portArgument(call: CardCall): number | undefined {
	if (call.args.kind !== "object") return undefined;
	const port = call.args.value.port;
	return typeof port === "number" && Number.isInteger(port) ? port : undefined;
}

/** A call's `name` argument (the model's arguments: a trust boundary), `""` when cut or none. */
function nameArgument(call: CardCall): string {
	if (call.args.kind !== "object") return "";
	const name = call.args.value.name;
	return typeof name === "string" ? name : "";
}

/**
 * A call's label: `verb` placing its port ("Forwarded port 5173", the number its object), `unnamed` for a call whose
 * arguments name none.
 */
function portLabel(
	call: CardCall,
	verb: "cardForwarded" | "cardForwarding" | "cardClosed" | "cardClosing",
	unnamed: "cardForwardedNothing" | "cardForwardingNothing" | "cardClosedNothing" | "cardClosingNothing",
): Label {
	const port = portArgument(call);
	if (port === undefined) return { kind: "tool", verb: messages.message(unnamed) };
	const object = String(port);
	return { kind: "tool", verb: messages.message(verb, object), object };
}

/**
 * The forwards a call shows, looked up as the reader (see the file's head): `port`'s the session's agents opened, or
 * every forward of the session's machines. Open's (`port` given) shows as closed once every machine answered without
 * it; a machine whose forwards can't be read says why.
 */
function Forwards({ call, port }: { readonly call: CardCall; readonly port: number | undefined }) {
	const machines = useMachines(call.session);
	const listed = useThings(call.session, { kind: PortsKind });
	const row = listed.kind === "ready" ? listed.rows.find((each) => idOf(PortsKind, each) !== undefined) : undefined;
	const forwards = row === undefined ? undefined : idOf(PortsKind, row);
	const rows = machines.kind === "ready" ? machines.rows : undefined;
	const params = useMemo(
		() =>
			rows === undefined || forwards === undefined
				? NO_PARAMS
				: rows.map((machine) => ({ workspace: call.session, forwards, machine: machine.machine })),
		[rows, forwards, call.session],
	);
	const holds = useHeldEach(ForwardsOn, params, FORWARDS);
	if (machines.kind === "failed") return <ErrorLine text={machines.error} />;
	if (machines.kind !== "ready" || forwards === undefined) return null;
	const shown = holds.map((hold) =>
		hold.kind === "ready" ? shownOf(hold.held.data.forwards.rows, port, call.session) : undefined,
	);
	const failed = holds.find((hold) => hold.kind === "failed");
	const closed = port !== undefined && shown.every((lines) => lines?.length === 0) ? port : undefined;
	return (
		<Stack align="stretch" className={styles.forwards} data-ports-card={port ?? "list"} gap="xxSmall">
			{shown.map((lines, at) => (
				<Fragment key={params[at]!.machine}>
					{lines?.map((forward) => (
						<ForwardLine key={forward.forward} row={forward} />
					))}
				</Fragment>
			))}
			{failed?.kind === "failed" ? <ErrorLine text={failed.error} /> : null}
			{closed === undefined ? null : <ClosedLine name={nameArgument(call)} port={closed} />}
		</Stack>
	);
}

/** No machines' forwards to hold. */
const NO_PARAMS: readonly never[] = [];

/** What a card reads of a machine's forwards. */
const FORWARDS = ["forwards"] as const;

/** Of a machine's forwards `rows`, those a card shows: `port`'s the agents of `session` opened, or all of them. */
function shownOf(rows: readonly Forward[], port: number | undefined, session: WorkspaceId): readonly Forward[] {
	if (port === undefined) return rows;
	return rows.filter((row) => row.port === port && row.opened?.kind === "agent" && row.opened.session === session);
}

/** Open's forward once it is gone: its name and port from the call's arguments, and "Closed". */
function ClosedLine({ name, port }: { readonly name: string; readonly port: number }) {
	const { t } = useMessages(messages);
	return (
		<FileCard.Root className={styles.card} data-ports-card-closed="">
			<FileCard.Icon>
				<LanIcon />
			</FileCard.Icon>
			<FileCard.Title>{name === "" ? t("portOf", port) : `${name} · ${t("portOf", port)}`}</FileCard.Title>
			<FileCard.Description>{t("forwardClosed")}</FileCard.Description>
		</FileCard.Root>
	);
}

/**
 * A forward's item card: its name and port, its address (else that none is known yet), Open and Copy link, and its
 * public address's Copy while public.
 */
function ForwardLine({ row }: { readonly row: Forward }) {
	const { t } = useMessages(messages);
	const label = t("openInNewTab");
	return (
		<FileCard.Root className={styles.card} data-ports-card-forward={row.forward}>
			<FileCard.Icon>
				<LanIcon />
			</FileCard.Icon>
			{/* With an address, a press anywhere on the card opens it, as on a shown thing's card. */}
			<FileCard.Title
				render={row.url === null ? undefined : <button onClick={() => openForward(row.url)} type="button" />}
			>
				{row.name === "" ? t("portOf", row.port) : `${row.name} · ${t("portOf", row.port)}`}
			</FileCard.Title>
			<FileCard.Description className={styles.address} data-ports-card-address="">
				{row.url === null ? t("noAddress") : t("itemForwarded", new URL(row.url).host)}
			</FileCard.Description>
			{row.url === null ? null : (
				<FileCard.Actions className={styles.actions}>
					<Tooltip.Root>
						<Tooltip.Trigger
							render={
								<IconButton
									aria-label={label}
									data-ports-card-open={row.url}
									hierarchy="tertiary"
									onClick={() => openForward(row.url)}
								>
									<OpenInNewIcon />
								</IconButton>
							}
						/>
						<Tooltip.Portal>
							<Tooltip.Positioner>
								<Tooltip.Popup>{label}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
					<CopyButton
						aria-label={t("copyLink")}
						copiedLabel={t("copied")}
						errorLabel={t("copyFailed")}
						value={row.url}
					/>
					{row.publicUrl === null ? null : (
						<CopyButton
							className={styles.copyPublic}
							copiedLabel={t("copied")}
							density="compact"
							errorLabel={t("copyFailed")}
							hierarchy="tertiary"
							title={t("copyPublicLink")}
							value={row.publicUrl}
						>
							{t("copyPublicLink")}
						</CopyButton>
					)}
				</FileCard.Actions>
			)}
		</FileCard.Root>
	);
}

/** Opens a forward's address in a new tab, apart from this page. */
function openForward(url: string | null): void {
	if (url !== null) window.open(url, "_blank", "noopener,noreferrer");
}
