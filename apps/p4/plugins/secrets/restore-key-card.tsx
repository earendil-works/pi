// The owner's card on a restored Pi whose vault key is missing (`RestoreKey`, drawn on Home): while the vault's
// carry-over asks (`VaultRecovery.asking`, still true while a typed key is checked, so the form and the typed key stay),
// a field for the recovery key with "Restore logins" (`restoreKey`: a wrong key is refused, its words under the field,
// nothing written) and "I don't have it", which asks first (`ConfirmSheet`, danger: the old logins are dropped) and
// then calls `withoutKey`. A backup taken during a migration asks for its source vault's key too (`partly`: one line
// says so). Either choice lets the carry-over go on, and the card goes as `asking` turns false. Nothing for anyone
// else.

import { Button, Card, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import { ConfirmSheet, ErrorLine, type Held, useAction, useHeld, useMe, useMessages } from "@earendil-works/p4/v1/web";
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

/** What the card reads: whether a restore asks, and whether only a migration's source vault's key is still missing. */
const ASKING = ["asking", "partly"] as const;

/** The ask: the field, the two choices, and the question before going on without the key. */
function Ask({ held }: { readonly held: Held<typeof VaultRecovery, typeof ASKING> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [key, setKey] = useState("");
	const [confirming, setConfirming] = useState(false);
	const { partly } = held.data;
	return (
		<Card data-secrets-restore-key="">
			<Stack gap="medium">
				<Heading level={2} size={4}>
					{t("restoreKeyTitle")}
				</Heading>
				<Text>{t(partly ? "restoreKeyPartly" : "restoreKeyWhy")}</Text>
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
						onClick={() =>
							action.run(async (ctx) => {
								await held.plain.restoreKey({ key }, ctx);
								// Taken: a migration's source vault's key may be asked for next, in the same field.
								setKey("");
							})
						}
					>
						{t("restoreKeyUse")}
					</Button>
					<Button
						data-secrets-restore-key-without=""
						disabled={action.pending}
						hierarchy="secondary"
						onClick={() => setConfirming(true)}
					>
						{t("restoreKeyWithout")}
					</Button>
				</Stack>
				<ErrorLine text={action.error} />
			</Stack>
			{confirming ? (
				<ConfirmSheet
					act={t("withoutKeyAct")}
					data={{ "data-secrets-restore-key-confirm": "" }}
					onClose={() => setConfirming(false)}
					onConfirm={(ctx) => held.plain.withoutKey({}, ctx)}
					text={t(partly ? "withoutKeyPartlyText" : "withoutKeyText")}
					title={t("withoutKeyTitle")}
				/>
			) : null}
		</Card>
	);
}
