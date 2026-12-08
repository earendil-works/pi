// The SSH host's Settings part: for Edit (where the part isn't read-only), the address form filled from the host's
// address, saving through `setAddress`, and the public key of Pi's key with its copy button, for the host's
// `authorized_keys`. A person below Editor (Use only) sees nothing here: the address is Edit's.

import { CopyButton, Field, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingSettingsProps, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { AddressForm } from "./address-form.tsx";
import type { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";

/** The Settings part: see the file's head. */
export function SshHostSettings({ workspace, thing, ref, readOnly }: ThingSettingsProps<typeof SshHost>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const address = useWatch(edit?.address);
	const publicKey = useWatch(edit?.publicKey);
	// Each save starts the form over from the saved address.
	const [saves, setSaves] = useState(0);
	if (edit === undefined || address === undefined || publicKey === undefined) return null;
	return (
		// Keyed by the thing: a host that shows another thing in the same place gets a new form, never this one's draft.
		<Stack data-ssh-settings gap="medium" key={thing}>
			{address.key.kind !== "managed" ? null : publicKey === "" ? (
				<Text>{t("publicKeyLater")}</Text>
			) : (
				<Field.Root>
					<Field.Label>{t("publicKey")}</Field.Label>
					<Stack align="center" direction="row" gap="xSmall">
						<Text data-ssh-public-key>
							<code>{publicKey}</code>
						</Text>
						<CopyButton aria-label={t("publicKey")} copiedLabel={t("copied")} value={publicKey} />
					</Stack>
					<Field.Description>{t("publicKeyHint")}</Field.Description>
				</Field.Root>
			)}
			<AddressForm
				initial={address}
				key={saves}
				onSubmit={async (next, hostKeys, ctx) => {
					await edit.setAddress({ address: next, hostKeys }, ctx);
					setSaves((count) => count + 1);
				}}
				submitLabel={t("save")}
				trusted={address}
				workspace={workspace}
			/>
		</Stack>
	);
}
