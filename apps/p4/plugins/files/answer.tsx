// What the plugin's panes show while they wait or can't: what a path names (`Spot`: `FileShown`, followed, so an upload
// landing on it shows; its failure with Retry), a failure in the panes' words (`Failure`), and a machine's `Files` as a
// pane holds them (`HeldPart`: why it can't, said).

import { Button, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import {
	type Held,
	type Hold,
	NotAvailable,
	type Read,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { type FileEntry, FileShown, type Files } from "./contract.ts";
import { useFailureText } from "./failure-text.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";

/** What it reads of a shown path: what it names. */
const ENTRY = ["entry"] as const;

/**
 * What `path` names on `machine` from `workspace` (`FileShown`, links resolved, followed: an upload landing on it
 * shows), drawn by `children`; loading as the pane's, and a failure in its words with Retry.
 */
export function Spot({
	workspace,
	machine,
	path,
	children,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly path: string;
	readonly children: (entry: FileEntry) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const failureText = useFailureText();
	const hold = useHeld(FileShown, { workspace, machine, path }, ENTRY);
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "unavailable":
			return <Unavailable why={hold.why} />;
		case "failed":
			return <Failure text={hold.error} />;
		case "ready": {
			const shown = hold.held.data.entry;
			if (shown.kind === "found") return children(shown.entry);
			const { refresh } = hold.held.plain;
			return (
				<Failure
					onRetry={() => void action.run((ctx) => refresh({}, ctx))}
					pending={action.pending}
					text={action.error ?? failureText(shown)}
				/>
			);
		}
	}
}

/** A failure in the pane's words, with Retry where reading again may help (`onRetry`). */
export function Failure({
	text,
	onRetry,
	pending = false,
}: {
	readonly text: string | undefined;
	readonly onRetry?: () => void;
	readonly pending?: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.note}>
			<Text className={styles.error} data-files-failed="" role="alert">
				{text}
			</Text>
			{onRetry === undefined ? null : (
				<Button data-files-retry="" density="compact" disabled={pending} hierarchy="secondary" onClick={onRetry}>
					{t("retry")}
				</Button>
			)}
		</div>
	);
}

/**
 * `hold`'s files drawn by `children`; loading as the panes draw it, unavailable (no Use on the machine) in the host's
 * words, else as the page says it, and a failure in its words.
 */
export function HeldPart<const R extends Read<typeof Files>>({
	hold,
	children,
}: {
	readonly hold: Hold<typeof Files, R>;
	readonly children: (held: Held<typeof Files, R>) => ReactNode;
}) {
	const { t } = useMessages(messages);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "unavailable":
			return (
				<div data-files-refused="">
					<Unavailable why={hold.why} />
				</div>
			);
		case "failed":
			return (
				<Text className={styles.error} data-files-refused="" role="alert">
					{hold.error}
				</Text>
			);
		case "ready":
			return children(hold.held);
	}
}

/** Why a hold is unavailable: the host's words where it gave some, else the page's "Not available". */
export function Unavailable({ why }: { readonly why: string | undefined }) {
	if (why === undefined) return <NotAvailable />;
	return (
		<Text className={styles.error} role="alert">
			{why}
		</Text>
	);
}
