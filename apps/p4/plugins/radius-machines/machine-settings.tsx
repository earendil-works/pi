// The Radius machine's Settings part, for Edit (where the part isn't read-only): a status line (Ready or Unavailable,
// the keeper's) with the last connection problem and its details (whatever the status: a channel refused after the
// first connection counts too), then the machine: its name and Radius id, and for an owner its state at
// Radius now (online, offline, last seen, or no longer listed) and "Remove from Radius" (confirmed: Radius forgets the
// machine and disconnects its agent; this thing stays). A person below Editor sees nothing here: all of it is Edit's.
// One column, desktop and phone alike.

import { Button, Heading, KeyValue, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, formatTime, withTicks } from "@earendil-works/p4/v1";
import {
	type ThingSettingsProps,
	useAction,
	useHeld,
	useLive,
	useMe,
	useMessages,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { type ListedMachine, type RadiusMachine, RadiusMachines } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProblemNotice } from "./problem-notice.tsx";

/** The Settings part: see the file's head. */
export function RadiusMachineSettings({ ref, readOnly }: ThingSettingsProps<typeof RadiusMachine>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const machine = useWatch(edit?.machine);
	const problem = useWatch(edit?.problem);
	const status = useWatch(edit?.status);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	if (edit === undefined || machine === undefined) return null;
	return (
		<Stack data-radius-settings gap="large">
			<Stack align="start" gap="xSmall">
				<Text data-radius-machine-status={status}>
					{t("status")}: {status === "ready" ? t("ready") : t("unavailable")}
				</Text>
				{status !== "ready" && problem !== null && problem !== undefined ? (
					<ProblemNotice problem={problem} />
				) : null}
			</Stack>
			<Stack gap="small">
				<Heading level={4}>{t("machine")}</Heading>
				<KeyValue.Inline>
					<KeyValue.Key>{t("machine")}</KeyValue.Key>
					<KeyValue.Value data-radius-name>{machine.name}</KeyValue.Value>
				</KeyValue.Inline>
				<KeyValue.Inline>
					<KeyValue.Key>{t("machineId")}</KeyValue.Key>
					<KeyValue.Value>
						<code data-radius-server>{machine.server}</code>
					</KeyValue.Value>
				</KeyValue.Inline>
				{owner ? <AtRadius server={machine.server} /> : null}
			</Stack>
		</Stack>
	);
}

/** For an owner: the machine's state at Radius now, and Remove from Radius. */
function AtRadius({ server }: { readonly server: string }) {
	const { t } = useMessages(messages);
	const radius = useLive(useHeld(RadiusMachines, {}));
	const action = useAction();
	const [listed, setListed] = useState<ListedMachine | "gone" | undefined>(undefined);
	const [confirming, setConfirming] = useState(false);
	const [removed, setRemoved] = useState(false);
	useEffect(() => {
		if (radius === undefined) return;
		let shown = true;
		// Asked once, not under an action: a failure shows nothing here (the status line says what connecting found).
		radius
			.list(BACKGROUND_CONTEXT)
			.then((machines) => {
				if (shown) setListed(machines.find((one) => one.server === server) ?? "gone");
			})
			.catch(() => {});
		return () => {
			shown = false;
		};
	}, [radius, server]);
	const remove = () =>
		action.run(async (ctx) => {
			if (radius === undefined) return;
			await radius.remove({ server }, ctx);
			setConfirming(false);
			setRemoved(true);
			setListed("gone");
		});
	return (
		<Stack align="start" gap="small">
			{listed === undefined ? null : (
				<KeyValue.Inline>
					<KeyValue.Key>{t("atRadius")}</KeyValue.Key>
					<KeyValue.Value data-radius-at={listed === "gone" ? "gone" : listed.status}>
						{listed === "gone"
							? t("gone")
							: listed.status === "online"
								? t("online")
								: `${t(listed.status)} · ${t("lastSeen", formatTime(listed.lastSeenAt))}`}
					</KeyValue.Value>
				</KeyValue.Inline>
			)}
			{removed ? <Text data-radius-removed>{t("removed")}</Text> : null}
			{listed === "gone" ? null : confirming ? (
				<Stack align="start" gap="xSmall">
					<Text>{t("removeHint")}</Text>
					<Stack direction="row" gap="small" wrap="wrap">
						<Button data-radius-remove-confirm disabled={action.pending} onClick={remove} semantic="negative">
							{t("removeConfirm")}
						</Button>
						<Button data-radius-remove-cancel hierarchy="tertiary" onClick={() => setConfirming(false)}>
							{t("cancel")}
						</Button>
					</Stack>
				</Stack>
			) : (
				<Button data-radius-remove hierarchy="secondary" onClick={() => setConfirming(true)} semantic="negative">
					{t("remove")}
				</Button>
			)}
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
