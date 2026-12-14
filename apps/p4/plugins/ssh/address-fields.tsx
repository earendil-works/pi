// The SSH host's address fields, in the order a person thinks of them: Host, Port (empty: 22), User. For an owner,
// Host suggests the aliases of this machine's `~/.ssh/config` (`SshConfigHosts`, owners only), and picking one fills
// in its port and user. Shared by the Make form and Settings' Connection section.

import { Field, Input, Stack } from "@earendil-works/elanor-react";
import { useAction, useHeld, useMe, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { messages } from "./messages.ts";
import { SshConfigHosts } from "./own.ts";

/** The address as the fields hold it: text, the port's too (empty: the default). */
export type AddressDraft = { readonly host: string; readonly port: string; readonly user: string };

/** An address as typed, before it is checked. */
export const NO_ADDRESS: AddressDraft = { host: "", port: "", user: "" };

/** The address `draft` gives (`undefined` while its host is empty or its port no port). */
export function addressOf(
	draft: AddressDraft,
): { readonly host: string; readonly port?: number; readonly user?: string } | undefined {
	const host = draft.host.trim();
	const port = draft.port.trim() === "" ? undefined : Number(draft.port.trim());
	if (host === "" || (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65_536))) return undefined;
	const user = draft.user.trim();
	return { host, ...(port === undefined ? {} : { port }), ...(user === "" ? {} : { user }) };
}

/** The fields: see the file's head. `onSettled` runs when Host or Port lose focus (the host-key check comes up). */
export function AddressFields({
	value,
	onChange,
	onSettled,
	disabled,
}: {
	readonly value: AddressDraft;
	readonly onChange: (next: AddressDraft) => void;
	readonly onSettled?: () => void;
	readonly disabled?: boolean;
}) {
	const { t } = useMessages(messages);
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const aliases = useAliases(owner);
	const list = useId();
	const pick = (host: string) => {
		const alias = aliases.find((one) => one.alias === host);
		if (alias === undefined) onChange({ ...value, host });
		else
			onChange({
				host,
				port: alias.port === undefined || alias.port === 22 ? "" : String(alias.port),
				user: alias.user ?? value.user,
			});
	};
	return (
		<Stack data-ssh-address gap="small">
			<Field.Root>
				<Field.Label>{t("host")}</Field.Label>
				<Input
					autoComplete="off"
					data-ssh-host
					disabled={disabled}
					list={aliases.length === 0 ? undefined : list}
					onBlur={onSettled}
					onValueChange={(next: string) => pick(next)}
					value={value.host}
				/>
				{aliases.length === 0 ? null : (
					<datalist id={list}>
						{aliases.map(({ alias }) => (
							<option key={alias} value={alias} />
						))}
					</datalist>
				)}
				<Field.Description>{owner ? t("hostHintOwner") : t("hostHint")}</Field.Description>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("port")}</Field.Label>
				<Input
					data-ssh-port
					disabled={disabled}
					inputMode="numeric"
					onBlur={onSettled}
					onValueChange={(next: string) => onChange({ ...value, port: next })}
					placeholder="22"
					value={value.port}
				/>
			</Field.Root>
			<Field.Root>
				<Field.Label>{t("user")}</Field.Label>
				<Input
					autoComplete="off"
					data-ssh-user
					disabled={disabled}
					onValueChange={(next: string) => onChange({ ...value, user: next })}
					value={value.user}
				/>
			</Field.Root>
		</Stack>
	);
}

/**
 * The owner's ssh aliases, asked once per hold of them; none for anyone else (the object admits owners only), and none
 * once the hold is gone (no longer an owner): what an answer found shows only while its hold is the one held.
 */
function useAliases(owner: boolean): readonly Alias[] {
	const hold = useHeld(SshConfigHosts, owner ? {} : undefined, NO_READ);
	const hosts = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const [found, setFound] = useState<{ readonly of: object; readonly aliases: readonly Alias[] } | undefined>(
		undefined,
	);
	// The run of the language now: the aliases are asked again for other hosts only.
	const list = useEffectEvent((from: NonNullable<typeof hosts>) => action.overlap((ctx) => from.list(ctx)));
	useEffect(() => {
		if (hosts === undefined) return;
		let shown = true;
		// Asked once: a failure leaves no suggestions, nothing to report.
		void list(hosts).then((answer) => {
			if (shown && answer.kind === "done") setFound({ of: hosts, aliases: answer.value });
		});
		return () => {
			shown = false;
		};
	}, [hosts]);
	return hosts !== undefined && found?.of === hosts ? found.aliases : NO_ALIASES;
}

/** An alias of the owner's ssh configuration, with the port and user it gives. */
type Alias = { readonly alias: string; readonly port?: number; readonly user?: string };

const NO_ALIASES: readonly Alias[] = [];

/** The aliases are asked for, not read. */
const NO_READ = [] as const;
