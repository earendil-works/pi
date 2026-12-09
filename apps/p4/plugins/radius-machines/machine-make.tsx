// The Radius machine's make form, under the make step's frame (`MakeProps`), for owners (a machine connects with the
// owner's Radius sign-in; anyone else is told so, Make held): the owner's machines at Radius with their state (online,
// offline, last seen), refreshed every 10 seconds while the form shows, one picked (the frame's name follows the
// machine's until the person edits it, `suggestName`; Make held until one is picked); and "Add a machine": a new
// enrollment code with its expiry and the commands that install pi-env's agent with it (macOS and Linux, Windows), each
// with a copy button; the machine then shows in the list. One column, desktop and phone alike.

import { Button, CodeSnippet, CopyButton, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, formatTime } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type MakeState,
	useAction,
	useHeld,
	useLive,
	useMakeState,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import {
	type Enrollment,
	type ListedMachine,
	type Problem,
	type RadiusMachineInput,
	RadiusMachines,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { ProblemNotice, problemFrom } from "./problem-notice.tsx";

/** How often the list is asked again while the form shows (a machine just installed shows up). */
const REFRESH_MS = 10_000;

/** The form: see the file's head. */
export function RadiusMachineMake({ onState, suggestName }: MakeProps<RadiusMachineInput>) {
	const { t } = useMessages(messages);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const radius = useLive(useHeld(RadiusMachines, owner ? {} : undefined));
	const listing = useListing(radius);
	const action = useAction();
	const [picked, setPicked] = useState<ListedMachine | undefined>(undefined);
	const [enrollment, setEnrollment] = useState<Enrollment | undefined>(undefined);
	useMakeState(
		onState,
		(): MakeState<RadiusMachineInput> =>
			!owner
				? { kind: "missing", line: t("ownerOnly") }
				: picked === undefined
					? { kind: "missing", line: t("pickFirst") }
					: { kind: "ready", input: { server: picked.server } },
		[owner, picked, t],
	);
	if (!owner) {
		return (
			<Stack data-radius-make gap="medium">
				<Text data-radius-owner-only>{t("ownerOnly")}</Text>
			</Stack>
		);
	}
	const pick = (machine: ListedMachine) => {
		setPicked(machine);
		suggestName(machine.name ?? machine.server);
	};
	const enroll = () =>
		action.run(async (ctx) => {
			if (radius !== undefined) setEnrollment(await radius.enroll({}, ctx));
		});
	return (
		<Stack data-radius-make gap="medium">
			<Stack gap="small">
				<Heading level={4}>{t("machines")}</Heading>
				{listing.kind === "failed" ? <ProblemNotice problem={listing.problem} /> : null}
				{listing.kind === "listed" && listing.machines.length === 0 ? <Text>{t("noMachines")}</Text> : null}
				{listing.kind === "listed"
					? listing.machines.map((machine) => (
							<MachineRow
								key={machine.server}
								machine={machine}
								onPick={() => pick(machine)}
								picked={picked?.server === machine.server}
							/>
						))
					: null}
			</Stack>
			<Stack align="start" gap="small">
				<Button
					data-radius-enroll
					disabled={action.pending || radius === undefined}
					hierarchy="secondary"
					onClick={enroll}
				>
					{enrollment === undefined ? t("addMachine") : t("newCode")}
				</Button>
				{enrollment === undefined ? null : <EnrollmentShown enrollment={enrollment} />}
			</Stack>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** The owner's machines as last listed: before the first answer, listed, or why the last listing failed. */
type Listing =
	| { readonly kind: "reading" }
	| { readonly kind: "listed"; readonly machines: readonly ListedMachine[] }
	| { readonly kind: "failed"; readonly problem: Problem };

/** The owner's machines, asked at once and every `REFRESH_MS` while `radius` is held. */
function useListing(radius: { list(context: Context): Promise<readonly ListedMachine[]> } | undefined): Listing {
	const [listing, setListing] = useState<Listing>({ kind: "reading" });
	useEffect(() => {
		if (radius === undefined) return;
		let shown = true;
		const ask = () => {
			// Not under an action: a failure shows in the list's place.
			radius
				.list(BACKGROUND_CONTEXT)
				.then((machines) => {
					if (shown) setListing({ kind: "listed", machines });
				})
				.catch((error: unknown) => {
					if (shown) setListing({ kind: "failed", problem: problemFrom(error) });
				});
		};
		ask();
		const timer = setInterval(ask, REFRESH_MS);
		return () => {
			shown = false;
			clearInterval(timer);
		};
	}, [radius]);
	return listing;
}

/** One listed machine: its name, its state, and the button picking it. */
function MachineRow({
	machine,
	picked,
	onPick,
}: {
	readonly machine: ListedMachine;
	readonly picked: boolean;
	readonly onPick: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack align="start" data-radius-machine={machine.server} gap="xxSmall">
			<Text>
				<strong>{machine.name ?? machine.server}</strong> ·{" "}
				<span data-radius-status={machine.status}>{t(machine.status)}</span>
				{machine.status === "online" ? "" : ` · ${t("lastSeen", formatTime(machine.lastSeenAt))}`}
			</Text>
			<Button data-radius-pick hierarchy={picked ? "primary" : "tertiary"} onClick={onPick}>
				{picked ? t("picked") : t("pick")}
			</Button>
		</Stack>
	);
}

/** A new enrollment code: its expiry, and the install commands with copy buttons. */
function EnrollmentShown({ enrollment }: { readonly enrollment: Enrollment }) {
	const { t } = useMessages(messages);
	const commands = [
		{ label: t("shell"), command: enrollment.install.sh, data: "sh" },
		{ label: t("powershell"), command: enrollment.install.ps1, data: "ps1" },
	];
	return (
		<Stack data-radius-enrollment gap="small">
			<Text>{t("addHint")}</Text>
			<Text>{t("expires", formatTime(enrollment.expiresAt))}</Text>
			{commands.map(({ label, command, data }) => (
				<Stack align="start" data-radius-install={data} gap="xxSmall" key={data}>
					<Text>{label}</Text>
					<CodeSnippet>{command}</CodeSnippet>
					<CopyButton aria-label={label} copiedLabel={t("copied")} value={command} />
				</Stack>
			))}
		</Stack>
	);
}
