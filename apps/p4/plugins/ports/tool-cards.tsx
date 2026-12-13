// The transcript's cards of the agents' port forward tools: "Forwarded port 5173", "Listed port forwards", "Closed
// port 5173"; open's and list's results show the forwards with Open and Copy link (and the public address while
// public). Open is `standalone`: a script's open is a row of its own after the script. What a card shows is looked up
// as the reader, live: a settled script keeps only its calls' arguments, so the forwards come from the session's
// machines (`useMachines`), each machine's forwards (`ForwardsOn`) through the port forwards thing in effect there,
// open's the one of its port the session's agents opened; one closed since shows as closed, from the call's arguments
// (its name and port: its address is gone with it), so the open's row never stands empty.

import { CopyButton, Link, Stack, Text } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { useHeld, useMessages, useThings } from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import type { CardCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useState } from "react";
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
			result: ({ call }) => <Forwards call={call} port={portArgument(call)} />,
			callDetail: ({ call }) => (call.status === "done" ? <Forwards call={call} port={portArgument(call)} /> : null),
			standalone: true,
		},
	},
	{
		tool: LIST_TOOL,
		card: {
			describe: () => ({ label: { kind: "tool", verb: messages.message("cardListed"), object: undefined } }),
			running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
			hasResult: (call) => (call.status === "done" ? "after" : false),
			result: ({ call }) => <Forwards call={call} port={undefined} />,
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

/** A call's `name` argument (the model's arguments: a trust boundary), `""` when cut or none. */
function nameArgument(call: CardCall): string {
	if (call.args.kind !== "object") return "";
	const name = call.args.value.name;
	return typeof name === "string" ? name : "";
}

/** "port 5173", from a call's arguments. */
function portOf(call: CardCall): string | undefined {
	const port = portArgument(call);
	return port === undefined ? undefined : `port ${port}`;
}

/**
 * The forwards a call shows, looked up as the reader (see the file's head): `port`'s the session's agents opened, or
 * every forward of the session's machines. Open's (`port` given) shows as closed once every machine answered without
 * it.
 */
function Forwards({ call, port }: { readonly call: CardCall; readonly port: number | undefined }) {
	const machines = useMachines(call.session);
	const listed = useThings(call.session, { kind: PortsKind });
	const row = listed.kind === "ready" ? listed.rows.find((each) => idOf(PortsKind, each) !== undefined) : undefined;
	const forwards = row === undefined ? undefined : idOf(PortsKind, row);
	// How many lines each machine shows, once its forwards answered.
	const [counts, setCounts] = useState<ReadonlyMap<MachineId, number>>(() => new Map());
	const counted = useCallback(
		(machine: MachineId, count: number) =>
			setCounts((before) => (before.get(machine) === count ? before : new Map(before).set(machine, count))),
		[],
	);
	if (machines === undefined || forwards === undefined) return null;
	const closed =
		port !== undefined && machines.every((machine) => counts.get(machine.machine) === 0) ? port : undefined;
	return (
		<Stack align="stretch" className={styles.forwards} data-ports-card={port ?? "list"} gap="xxSmall">
			{machines.map((machine) => (
				<MachineForwards
					counted={counted}
					forwards={forwards}
					key={machine.machine}
					machine={machine.machine}
					port={port}
					session={call.session}
				/>
			))}
			{closed === undefined ? null : <ClosedLine name={nameArgument(call)} port={closed} />}
		</Stack>
	);
}

/** One machine's forwards a card shows (see `Forwards`), telling `counted` how many once they answered. */
function MachineForwards({
	session,
	forwards,
	machine,
	port,
	counted,
}: {
	readonly session: WorkspaceId;
	readonly forwards: PortsId;
	readonly machine: MachineId;
	readonly port: number | undefined;
	readonly counted: (machine: MachineId, count: number) => void;
}) {
	const forwardsOn = useHeld(ForwardsOn, { workspace: session, forwards, machine }, MACHINE);
	const state = forwardsOn.kind === "ready" ? forwardsOn.held.data.machine : undefined;
	const shown =
		state === undefined || port === undefined
			? state?.forwards
			: state.forwards.filter(
					(row) => row.port === port && row.opened?.kind === "agent" && row.opened.session === session,
				);
	const count = shown?.length;
	useEffect(() => {
		if (count !== undefined) counted(machine, count);
	}, [counted, machine, count]);
	if (shown === undefined) return null;
	return (
		<>
			{shown.map((row) => (
				<ForwardLine key={row.forward} row={row} />
			))}
		</>
	);
}

/** What a card reads of a machine's forwards. */
const MACHINE = ["machine"] as const;

/** Open's forward once it is gone: its name and port from the call's arguments, and "Closed". */
function ClosedLine({ name, port }: { readonly name: string; readonly port: number }) {
	const { t } = useMessages(messages);
	return (
		<Stack align="center" className={styles.line} data-ports-card-closed="" direction="row" gap="small">
			<Text className={styles.name}>{name === "" ? t("portOf", port) : `${name} · ${t("portOf", port)}`}</Text>
			<Text className={styles.none}>{t("forwardClosed")}</Text>
		</Stack>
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
