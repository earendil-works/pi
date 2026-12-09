// The two small dialogs the rail's menu and the settings sheet open, each a sheet (`useDialog`: Back closes it first; a
// modal on a desktop, a drawer on a phone, `SheetFrame`): a name to give (Rename) and a confirm. Each ends with its
// caller's call; a refusal shows as the server words it, the sheet staying open.

import { Button, Field, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { SheetFrame, useAction, useDialog, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";

/** Rename: a field with the name, Save; the sheet closes once the rename is done. */
export function NameDialog({
	initial,
	onSave,
	onClose,
}: {
	readonly initial: string;
	readonly onSave: (name: string, ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	const [draft, setDraft] = useState(initial);
	if (!open) return null;
	const name = draft.trim();
	return (
		<SheetFrame onClose={sheet.close} title={t("rename")}>
			<form
				className={styles.dialog}
				data-coding-rename=""
				onSubmit={(event) => {
					event.preventDefault();
					if (name === "") return;
					action.run(async (ctx) => {
						await onSave(name, ctx);
						sheet.close();
					});
				}}
			>
				<Field.Root>
					<Field.Label>{t("name")}</Field.Label>
					<Input data-coding-name="" maxLength={200} onValueChange={setDraft} value={draft} />
				</Field.Root>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				<Stack direction="row" gap="small">
					<Button
						className={styles.touch}
						data-coding-save=""
						disabled={action.pending || name === ""}
						type="submit"
					>
						{t("save")}
					</Button>
					<Button className={styles.touch} hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</form>
		</SheetFrame>
	);
}

/**
 * A confirm (Remove, Use the one above again): `text`, what goes in words (no counts), then `confirm` and Cancel; the
 * sheet closes once `onConfirm` is done; a refusal shows as the server words it.
 */
export function ConfirmDialog({
	title,
	text,
	confirm,
	onConfirm,
	onClose,
}: {
	readonly title: string;
	readonly text: ReactNode;
	readonly confirm: string;
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const { sheet, open } = useDialog(onClose);
	const action = useAction();
	if (!open) return null;
	return (
		<SheetFrame onClose={sheet.close} title={title}>
			<Stack data-coding-confirm="" gap="medium">
				<div>{text}</div>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				<Stack direction="row" gap="small">
					<Button
						className={styles.touch}
						data-coding-confirm-yes=""
						disabled={action.pending}
						onClick={() =>
							action.run(async (ctx) => {
								await onConfirm(ctx);
								sheet.close();
							})
						}
						semantic="negative"
					>
						{confirm}
					</Button>
					<Button className={styles.touch} hierarchy="secondary" onClick={sheet.close}>
						{t("cancel")}
					</Button>
				</Stack>
			</Stack>
		</SheetFrame>
	);
}
