// The SSH host's Make step: the address form; Trust hands the address and the trusted host keys to the make. Pi's key,
// if chosen, is made with the host: its public key shows in Settings then.

import { type MakeProps, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import { AddressForm } from "./address-form.tsx";
import type { SshHostInput } from "./contract.ts";
import { messages } from "./messages.ts";

/** The make step: see the file's head. */
export function SshHostMake({ workspace, onState }: MakeProps<SshHostInput>) {
	const { t } = useMessages(messages);
	// biome-ignore lint/correctness/useExhaustiveDependencies: held until Trust, once at the mount.
	useEffect(() => onState({ kind: "missing", line: t("trustFirst") }), []);
	return (
		<AddressForm
			initial={undefined}
			onSubmit={(address, hostKeys) => onState({ kind: "ready", input: { address, hostKeys } })}
			submitLabel={t("trust")}
			trusted={undefined}
			workspace={workspace}
		/>
	);
}
