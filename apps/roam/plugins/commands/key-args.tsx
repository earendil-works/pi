// The args of a key being added in the keys editor (target §21, "Commands and keys"): for a command whose handler takes
// args (`KeyArgs`), the field under the recorded key that says what the new key hands it. A command whose defaults hand
// args picks one of theirs (Go to tab's 1 to 9), and none where the schema takes none (the command then asks, as from
// the menu); any other takes JSON, checked by the command's schema. The draft is text, read when the key is added.

import { checkValue, type JsonValue } from "@earendil-works/pi-roam/v1";
import { InputRow, PickRow, RowList, useMessages } from "@earendil-works/pi-roam/v1/web";
import { argsText, type KeyArgs } from "./editor-rows.ts";
import { messages } from "./messages.ts";

/** The args a draft reads as: none, a value, none where the command needs some, or why it isn't one. */
export type ReadArgs =
	| { readonly kind: "none" }
	| { readonly kind: "args"; readonly value: JsonValue }
	| { readonly kind: "needed" }
	| { readonly kind: "invalid"; readonly reason: string };

/** The draft a new key starts with: the first value offered, or nothing typed. */
export function firstDraft(args: KeyArgs): string {
	return args.kind === "choice" ? "0" : "";
}

/** The field of a new key's args (see the file's head); nothing for a command without args. */
export function ArgsField({
	args,
	draft,
	onDraft,
}: {
	readonly args: KeyArgs;
	readonly draft: string;
	readonly onDraft: (draft: string) => void;
}) {
	const { t } = useMessages(messages);
	switch (args.kind) {
		case "none":
			return null;
		case "choice":
			return (
				<RowList>
					<PickRow
						data={{ "data-key-args": "" }}
						label={t("editorArgs")}
						onPick={onDraft}
						options={[
							...args.values.map((value, at) => ({ value: String(at), label: argsText(value) })),
							...(args.optional ? [{ value: "", label: t("editorArgsNone") }] : []),
						]}
						value={draft}
					/>
				</RowList>
			);
		case "typed":
			return (
				<RowList>
					<InputRow
						data={{ "data-key-args": "" }}
						description={args.optional ? t("editorArgsJsonOptional") : t("editorArgsJson")}
						label={t("editorArgs")}
						onChange={onDraft}
						value={draft}
					/>
				</RowList>
			);
	}
}

/** What `draft` hands the command (`args`): its value checked, or why it can't. */
export function readArgs(args: KeyArgs, draft: string): ReadArgs {
	switch (args.kind) {
		case "none":
			return NO_ARGS;
		case "choice": {
			const value = draft === "" ? undefined : args.values[Number(draft)];
			return value === undefined ? NO_ARGS : { kind: "args", value };
		}
		case "typed": {
			if (draft.trim() === "") return args.optional ? NO_ARGS : NEEDED;
			let value: JsonValue;
			try {
				// Typed by the person: a trust boundary, checked by the command's schema below.
				value = JSON.parse(draft) as JsonValue;
			} catch (error) {
				return { kind: "invalid", reason: error instanceof Error ? error.message : String(error) };
			}
			const refusal = checkValue(args.schema, value);
			return refusal === undefined ? { kind: "args", value } : { kind: "invalid", reason: refusal };
		}
	}
}

const NO_ARGS: ReadArgs = { kind: "none" };
const NEEDED: ReadArgs = { kind: "needed" };
