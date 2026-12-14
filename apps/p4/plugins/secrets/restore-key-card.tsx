// The owner's card on a restored Pi whose vault key is missing (`RestoreKey`, drawn on Home): while the vault's
// carry-over asks (`VaultRecovery.asking`), a field for the recovery key with "Restore logins" (`restoreKey`: a wrong
// key is refused, its words under the field, nothing written) and "I don't have it" (`withoutKey`). Either choice lets
// the carry-over go on, and the card goes as `asking` turns false. Nothing for anyone else.

import { Button, Card, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type Held, useAction, useHeld, useMe, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { VaultRecovery } from "./contract.ts";
import { messages } from "./messages.ts";

/** The card, for Pi's owner while a restore asks; nothing otherwise. */
export function RestoreKeyCard() {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else would be refused.
	const hold = useHeld(VaultRecovery, owner ? {} : undefined, ASKING);
	if (hold.kind !== "ready" || !hold.held.data.asking) return null;
	return <Ask held={hold.held} />;
}

/** What the card reads: whether a restore asks. */
const ASKING = ["asking"] as const;

/** The ask: the field and the two choices. */
function Ask({ held }: { readonly held: Held<typeof VaultRecovery, typeof ASKING> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [key, setKey] = useState("");
	return (
		<Card data-secrets-restore-key="">
			<Stack gap="medium">
				<Heading level={2} size={4}>
					{t("restoreKeyTitle")}
				</Heading>
				<Text>{t("restoreKeyWhy")}</Text>
				<Input
					aria-label={t("restoreKeyField")}
					autoComplete="off"
					data-secrets-restore-key-field=""
					onChange={(event) => setKey(event.currentTarget.value)}
					placeholder={t("restoreKeyField")}
					spellCheck={false}
					value={key}
				/>
				<Stack align="start" direction="row" gap="small">
					<Button
						data-secrets-restore-key-use=""
						disabled={action.pending || key.trim() === ""}
						onClick={() => action.run((ctx) => held.plain.restoreKey({ key }, ctx))}
					>
						{t("restoreKeyUse")}
					</Button>
					<Button
						data-secrets-restore-key-without=""
						disabled={action.pending}
						hierarchy="secondary"
						onClick={() => action.run((ctx) => held.plain.withoutKey({}, ctx))}
					>
						{t("restoreKeyWithout")}
					</Button>
				</Stack>
				<ErrorLine text={action.error} />
			</Stack>
		</Card>
	);
}
