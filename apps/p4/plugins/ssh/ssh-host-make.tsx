// The SSH host's Make step: the address form; Trust hands the address and the trusted host keys to the make. Pi's key,
// if chosen, is made with the host: its public key shows in Settings then.

import { type MakeProps, useMessages } from "@earendil-works/p4/v1/web";
import { AddressForm } from "./address-form.tsx";
import type { SshHostInput } from "./contract.ts";
import { messages } from "./messages.ts";

/** The make step: see the file's head. */
export function SshHostMake({ workspace, onReady }: MakeProps<SshHostInput>) {
	const { t } = useMessages(messages);
	return (
		<AddressForm
			initial={undefined}
			onSubmit={(address, hostKeys) => onReady({ address, hostKeys })}
			submitLabel={t("trust")}
			trusted={undefined}
			workspace={workspace}
		/>
	);
}
