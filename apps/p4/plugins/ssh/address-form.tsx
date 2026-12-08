// The SSH host's address form, for its Make step and its Settings part: host, user, port and the key (one Pi makes, or
// this machine's SSH setup with an optional identity file), and the host-key step: Check the host key reads the keys
// the host presents (`SshHostKeyScan`), shows their fingerprints for the person to compare, and Trust hands the address
// and those keys on (`onSubmit`). Changing the host or port after a check drops what it found. Where the host and port
// stay as they were (`trusted`), the form submits without a check, its keys empty (the trusted ones stay). One column,
// desktop and phone alike.

import { Button, Field, Input, SegmentedControl, Stack, Text } from "@earendil-works/elanor-react";
import type { Context, Static, WorkspaceId } from "@earendil-works/p4/v1";
import { useAction, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { type SshAddress, SshHostKeyScan, type SshHostKeys } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the form gets: where it scans, the address it starts from, and where a finished address goes. */
export type AddressFormProps = {
	readonly workspace: WorkspaceId;
	readonly initial: SshAddress | undefined;
	/** The host and port whose keys are trusted already (Settings): the same ones submit without a check. */
	readonly trusted: Pick<SshAddress, "host" | "port"> | undefined;
	readonly submitLabel: string;
	readonly onSubmit: (
		address: SshAddress,
		hostKeys: Static<typeof SshHostKeys>,
		context: Context,
	) => Promise<void> | void;
};

/** What a check found, for the host and port it checked. */
type Scanned = {
	readonly host: string;
	readonly port: number | undefined;
	readonly keys: Static<typeof SshHostKeys>;
	readonly fingerprints: readonly string[];
};

/** The form: see the file's head. */
export function AddressForm({ workspace, initial, trusted, submitLabel, onSubmit }: AddressFormProps) {
	const { t } = useMessages(messages);
	const scanner = useHeld(SshHostKeyScan, { workspace });
	const action = useAction();
	const [host, setHost] = useState(initial?.host ?? "");
	const [user, setUser] = useState(initial?.user ?? "");
	const [port, setPort] = useState(initial?.port === undefined ? "" : String(initial.port));
	const [keyKind, setKeyKind] = useState<SshAddress["key"]["kind"]>(initial?.key.kind ?? "managed");
	const [identityFile, setIdentityFile] = useState(
		initial?.key.kind === "system" ? (initial.key.identityFile ?? "") : "",
	);
	const [scanned, setScanned] = useState<Scanned | undefined>(undefined);
	const portNumber = port.trim() === "" ? undefined : Number(port);
	const address: SshAddress = {
		host: host.trim(),
		...(user.trim() === "" ? {} : { user: user.trim() }),
		...(portNumber === undefined ? {} : { port: portNumber }),
		key:
			keyKind === "managed"
				? { kind: "managed" }
				: identityFile.trim() === ""
					? { kind: "system" }
					: { kind: "system", identityFile: identityFile.trim() },
	};
	const sameAs = (other: { readonly host: string; readonly port?: number | undefined } | undefined) =>
		other !== undefined && other.host === address.host && other.port === address.port;
	const checked = sameAs(scanned) ? scanned : undefined;
	const keepsTrust = sameAs(trusted);
	const scan = () =>
		action.run(async (ctx) => {
			if (scanner === undefined) return;
			const { host: name, user: login, port: at } = address;
			const found = await scanner.scan(
				{ host: name, ...(login === undefined ? {} : { user: login }), ...(at === undefined ? {} : { port: at }) },
				ctx,
			);
			setScanned({ host: name, port: at, keys: found.keys, fingerprints: found.fingerprints });
		});
	return (
		<Stack data-ssh-address gap="small">
			<Field.Root>
				<Field.Label>{t("host")}</Field.Label>
				<Input autoComplete="off" data-ssh-host onValueChange={(value: string) => setHost(value)} value={host} />
				<Field.Description>{t("hostHint")}</Field.Description>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("user")}</Field.Label>
				<Input autoComplete="off" data-ssh-user onValueChange={(value: string) => setUser(value)} value={user} />
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("port")}</Field.Label>
				<Input
					data-ssh-port
					inputMode="numeric"
					onValueChange={(value: string) => setPort(value)}
					placeholder="22"
					value={port}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("key")}</Field.Label>
				<SegmentedControl.Root
					data-ssh-key
					onValueChange={(values: string[]) => setKeyKind(values[0] === "system" ? "system" : "managed")}
					value={[keyKind]}
				>
					<SegmentedControl.Item data-ssh-key-item="managed" value="managed">
						{t("keyManaged")}
					</SegmentedControl.Item>
					<SegmentedControl.Item data-ssh-key-item="system" value="system">
						{t("keySystem")}
					</SegmentedControl.Item>
				</SegmentedControl.Root>
			</Field.Root>
			{keyKind === "system" ? (
				<Field.Root>
					<Field.Label>{t("identityFile")}</Field.Label>
					<Input
						autoComplete="off"
						data-ssh-identity-file
						onValueChange={(value: string) => setIdentityFile(value)}
						value={identityFile}
					/>
					<Field.Description>{t("identityFileHint")}</Field.Description>
				</Field.Root>
			) : null}
			{checked === undefined ? null : (
				<Stack data-ssh-fingerprints gap="xxSmall">
					<Text>{t("fingerprints")}</Text>
					{checked.fingerprints.map((line) => (
						<Text key={line}>
							<code>{line}</code>
						</Text>
					))}
				</Stack>
			)}
			<Stack direction="row" gap="small">
				{keepsTrust || checked !== undefined ? (
					<Button
						data-ssh-submit
						disabled={address.host === "" || action.pending}
						hierarchy="primary"
						onClick={() => action.run(async (ctx) => onSubmit(address, checked?.keys ?? [], ctx))}
					>
						{checked === undefined ? submitLabel : t("trust")}
					</Button>
				) : null}
				<Button
					data-ssh-scan
					disabled={address.host === "" || scanner === undefined || action.pending}
					hierarchy={keepsTrust || checked !== undefined ? "secondary" : "primary"}
					onClick={scan}
				>
					{action.pending ? t("scanning") : t("scan")}
				</Button>
			</Stack>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
