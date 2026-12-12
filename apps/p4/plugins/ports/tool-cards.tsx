// The transcript's cards of the agents' port forward tools: "Forwarded port 5173", "Listed port forwards", "Closed
// port 5173"; open's and list's results show the forwards with Open and Copy link (and the public address while
// public). Open is `standalone`: a script's open is a row of its own after the script. What a card shows is looked up
// as the reader, live: a settled script keeps only its calls' arguments, so the forwards come from the session's
// machines (`useMachines`), each machine's forwards (`ForwardsOn`) through the port forwards thing in effect there,
// open's the one of its port the session's agents opened; one closed since shows no more.

import { CopyButton, Link, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { useHeld, useLive, useMessages, useThings, useWatch } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { CardCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { type Forward, ForwardsOn, type PortsId, PortsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./tool-cards.module.css";
import { CLOSE_TOOL, LIST_TOOL, OPEN_TOOL } from "./tool-names.ts";

/** The three tools' cards, by installed name. */
export const PORT_CARDS: readonly { readonly tool: string; readonly card: ToolCard }[] = [
	{
		tool: OPEN_TOOL,
		card: {
			describe: (call) => ({
				label: { kind: "tool", verb: messages.message("cardForwarded"), object: portOf(call) },
			}),
			running: (call) => ({ kind: "tool", verb: messages.message("cardForwarding"), object: portOf(call) }),
			summary: (count) => ({ message: messages.message("cardRuns", count), count }),
			hasResult: (call) => (call.status === "done" ? "after" : false),
			Result: ({ call }) => <Forwards call={call} port={portArgument(call)} />,
			CallDetail: ({ call }) => (call.status === "done" ? <Forwards call={call} port={portArgument(call)} /> : null),
			standalone: true,
		},
	},
	{
		tool: LIST_TOOL,
		card: {
			describe: () => ({ label: { kind: "tool", verb: messages.message("cardListed"), object: undefined } }),
			running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
			hasResult: (call) => (call.status === "done" ? "after" : false),
			Result: ({ call }) => <Forwards call={call} port={undefined} />,
		},
	},
	{
		tool: CLOSE_TOOL,
		card: {
			describe: (call) => ({ label: { kind: "tool", verb: messages.message("cardClosed"), object: portOf(call) } }),
			running: (call) => ({ kind: "tool", verb: messages.message("cardClosing"), object: portOf(call) }),
		},
	},
];

/** A call's `port` argument (the model's arguments: a trust boundary), `undefined` when cut or none. */
function portArgument(call: CardCall): number | undefined {
	if (call.args.kind !== "object") return undefined;
	const port = call.args.value.port;
	return typeof port === "number" && Number.isInteger(port) ? port : undefined;
}

/** "port 5173", from a call's arguments. */
function portOf(call: CardCall): string | undefined {
	const port = portArgument(call);
	return port === undefined ? undefined : `port ${port}`;
}

/**
 * The forwards a call shows, looked up as the reader (see the file's head): `port`'s the session's agents opened, or
 * every forward of the session's machines.
 */
function Forwards({ call, port }: { readonly call: CardCall; readonly port: number | undefined }) {
	const machines = useMachines(call.session);
	const listed = useThings(call.session, { kind: PortsKind });
	const row = listed.kind === "ready" ? listed.rows.find((each) => idOf(PortsKind, each) !== undefined) : undefined;
	const forwards = row === undefined ? undefined : idOf(PortsKind, row);
	if (machines === undefined || forwards === undefined) return null;
	return (
		<Stack align="stretch" className={styles.forwards} data-ports-card={port ?? "list"} gap="xxSmall">
			{machines.map((machine) => (
				<MachineForwards
					forwards={forwards}
					key={machine.machine}
					machine={machine.machine}
					port={port}
					session={call.session}
				/>
			))}
		</Stack>
	);
}

/** One machine's forwards a card shows (see `Forwards`). */
function MachineForwards({
	session,
	forwards,
	machine,
	port,
}: {
	readonly session: WorkspaceId;
	readonly forwards: PortsId;
	readonly machine: MachineId;
	readonly port: number | undefined;
}) {
	const state = useWatch(useLive(useHeld(ForwardsOn, { workspace: session, forwards, machine }))?.machine);
	if (state === undefined) return null;
	const shown =
		port === undefined
			? state.forwards
			: state.forwards.filter(
					(row) => row.port === port && row.opened?.kind === "agent" && row.opened.session === session,
				);
	return (
		<>
			{shown.map((row) => (
				<ForwardLine key={row.forward} row={row} />
			))}
		</>
	);
}

/** A forward's line: its name and port, Open and Copy link, and its public address's while public. */
function ForwardLine({ row }: { readonly row: Forward }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="center" className={styles.line} data-ports-card-forward={row.forward} direction="row" gap="small">
			<Text className={styles.name}>
				{row.name === "" ? t("portOf", row.port) : `${row.name} · ${t("portOf", row.port)}`}
			</Text>
			{row.url === null ? (
				<Text className={styles.none}>{t("noAddress")}</Text>
			) : (
				<>
					<Link data-ports-card-open="" href={row.url} rel="noopener noreferrer" target="_blank">
						{t("open")}
					</Link>
					<CopyButton aria-label={t("copyLink")} copiedLabel={t("copied")} value={row.url}>
						{t("copyLink")}
					</CopyButton>
				</>
			)}
			{row.publicUrl === null ? null : (
				<CopyButton aria-label={t("copyPublicLink")} copiedLabel={t("copied")} value={row.publicUrl}>
					{t("copyPublicLink")}
				</CopyButton>
			)}
		</Stack>
	);
}
