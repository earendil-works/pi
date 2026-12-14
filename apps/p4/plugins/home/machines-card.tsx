// The first start's Machines card (`MachinesCard`), between signing in to a model provider and the restore: where the
// owner's agents work. It lists the machines in Pi (This device, SSH hosts, Radius machines: every kind implementing
// the environments plugin's `MachineV1`), adds one through the add sheet narrowed to those kinds, and, while the Pi is
// not signed in to Radius, links to the Radius thing's Settings, where signing in brings the account's machines. For the
// owner while the Pi is new (the backup thing's `isNew`, as the restore card asks), so it goes with the restore once the
// Pi is in use.

import { Button, ButtonLink, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { type IdOf, idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { BackupKind } from "@earendil-works/p4/v1/backup";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { RadiusAccount } from "@earendil-works/p4/v1/radius";
import {
	AddThing,
	ErrorLine,
	RowList,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { useMachines } from "@earendil-works/p4/v1/web/environments";
import { useEffect, useState } from "react";
import { messages } from "./messages.ts";

/** What the card reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** What the card reads of the backup thing: nothing (its `isNew` is a call). */
const NO_READ = [] as const;

/** What the card reads of the Radius thing: the Pi's sign-in. */
const ACCOUNT = ["account"] as const;

/** The Settings face, as a link takes it. */
const SETTINGS = { kind: "settings" } as const;

/** The card, for Pi's owner while Pi is new; nothing for anyone else or while it loads. */
export function MachinesCard() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useWorkspace(owner ? PI_WORKSPACE : undefined, INFO);
	if (!owner || hold.kind !== "ready" || !hold.held.data.info.present) return null;
	return <WhileNew pi={hold.held.data.info.workspace} />;
}

/** The card for Pi `pi` while it is new (its backup thing's `isNew`, asked once per grant). */
function WhileNew({ pi }: { readonly pi: WorkspaceId }) {
	const listed = useThings(pi, { kind: BackupKind });
	const backup = listed.kind === "ready" ? listed.rows.map((row) => idOf(BackupKind, row)).find(Boolean) : undefined;
	const hold = useThing(BackupKind, pi, backup, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const manage = held?.can.manage;
	const { run } = useAction(held);
	const [isNew, setIsNew] = useState<boolean>();
	useEffect(() => {
		if (manage === undefined) return;
		void run((ctx) => manage.isNew({}, ctx)).then((asked) => {
			if (asked.kind === "done") setIsNew(asked.value);
		});
	}, [manage, run]);
	return isNew === true ? <Machines pi={pi} /> : null;
}

/** The card for the owner of Pi `pi`. */
function Machines({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const machines = useMachines(pi);
	const rows = machines.kind === "ready" ? machines.rows : undefined;
	const accounts = useThings(pi, { kind: RadiusAccount });
	const account =
		accounts.kind === "ready" ? accounts.rows.map((row) => idOf(RadiusAccount, row)).find(Boolean) : undefined;
	const [adding, setAdding] = useState(false);
	return (
		<Card data-home-machines="">
			<Stack gap="medium">
				<Stack gap="small">
					<Heading level={2} size={4}>
						{t("machinesTitle")}
					</Heading>
					<Text>{t("machinesWhy")}</Text>
				</Stack>
				{machines.kind === "failed" ? <ErrorLine text={machines.error} /> : null}
				{rows === undefined || rows.length === 0 ? null : (
					<RowList>
						{rows.map((machine) => (
							<ValueRow
								data={{ "data-home-machine": machine.machine }}
								key={machine.machine}
								label={machine.name}
								value={machine.status === "ready" ? t("machineReady") : t("machineUnavailable")}
							/>
						))}
					</RowList>
				)}
				<Stack align="start" direction="row" gap="small">
					<Button data-home-add-machine="" onClick={() => setAdding(true)}>
						{t("addMachine")}
					</Button>
					{account === undefined ? null : <RadiusMachines pi={pi} thing={account} />}
				</Stack>
			</Stack>
			{adding ? (
				<AddThing
					kind={MachineV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</Card>
	);
}

/** While the Pi is not signed in to Radius, the link to the Radius thing `thing`'s Settings, which brings its machines. */
function RadiusMachines({ pi, thing }: { readonly pi: WorkspaceId; readonly thing: IdOf<typeof RadiusAccount> }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(RadiusAccount, pi, thing, ACCOUNT);
	if (hold.kind !== "ready" || hold.held.data.account.status === "signedIn") return null;
	return (
		<ButtonLink
			data-home-radius-sign-in=""
			hierarchy="secondary"
			href={links.href({ kind: "thing", workspace: pi, thing }, SETTINGS)}
		>
			{t("radiusMachines")}
		</ButtonLink>
	);
}
