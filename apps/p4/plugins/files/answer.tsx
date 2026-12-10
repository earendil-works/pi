// A call's answer as a part of the plugin's panes waits for it (`useAnswer`): under way, its value, or its failure,
// each answer shown only while its call stands; how the panes draw one (`Answered`: loading and failure as they draw
// them), what a path names (`Spot`), and a machine's `Files` as a pane holds them (`HeldPart`: its refusal said).

import { Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { FileEntry, Files } from "./contract.ts";
import styles from "./files.module.css";
import type { HeldFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";

/** A call's answer as the pane waits for it: under way, its value, or its failure. */
export type Answer<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "done"; readonly value: T }
	| { readonly kind: "failed"; readonly error: unknown };

const LOADING = { kind: "loading" } as const;

/**
 * The answer of `call` (made once per what it reads: a `useCallback`), asked again for a new `call`, each answer shown
 * only while its call stands (a later one aborts it). For what a pane shows, not for actions: those go through
 * `useAction`.
 */
export function useAnswer<T>(call: (context: Context) => Promise<T>): Answer<T> {
	const [answer, setAnswer] = useState<{ readonly call: typeof call; readonly answer: Answer<T> }>();
	useEffect(() => {
		const aborted = new AbortController();
		call(withAbortSignal(aborted.signal, BACKGROUND_CONTEXT)).then(
			(value) => aborted.signal.aborted || setAnswer({ call, answer: { kind: "done", value } }),
			(error: unknown) => aborted.signal.aborted || setAnswer({ call, answer: { kind: "failed", error } }),
		);
		return () => aborted.abort();
	}, [call]);
	return answer?.call === call ? answer.answer : LOADING;
}

/** `answer`'s value drawn by `children`; loading and failed as the pane draws them. */
export function Answered<T>({
	answer,
	children,
}: {
	readonly answer: Answer<T>;
	readonly children: (value: T) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	switch (answer.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "failed":
			return (
				<Text className={styles.error} data-files-failed="" role="alert">
					{errorText(answer.error)}
				</Text>
			);
		case "done":
			return children(answer.value);
	}
}

/** What `path` names on the machine (resolved through `info`), drawn by `children`; loading and failure as the pane's. */
export function Spot({
	files,
	path,
	children,
}: {
	readonly files: Reference<typeof Files>;
	readonly path: string;
	readonly children: (entry: FileEntry) => ReactNode;
}) {
	const info = useAnswer(useCallback((ctx: Context) => files.info({ path }, ctx), [files, path]));
	return <Answered answer={info}>{children}</Answered>;
}

/** `held`'s files drawn by `children`; loading and refused as the panes draw them. */
export function HeldPart({
	held,
	children,
}: {
	readonly held: HeldFiles;
	readonly children: (files: Reference<typeof Files>) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	switch (held.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "refused":
			return (
				<Text className={styles.error} data-files-refused="" role="alert">
					{errorText(held.error)}
				</Text>
			);
		case "ready":
			return children(held.files);
	}
}
