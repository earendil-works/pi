// The profile section of the person's own modal route: their name, typed in place where they may rename themself,
// their role (owner or person) and their groups, then the rows plugins add (`ProfileRows`: a linked account), as the
// kit's rows, as on a Settings face. The name is saved as its field is left
// (or on Enter): only a changed name that isn't empty; an empty or unchanged one saves nothing and the field shows the
// name again. While a name is on its way the field is read only and keeps it (Escape takes nothing back then). A
// refusal shows under the field, which keeps what was typed; Escape takes the edit back and stops there, so the next
// Escape closes the modal route.

import { Input } from "@earendil-works/elanor-react";
import { NAME_MAX, type Person, thingsMessages } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type Held,
	RowList,
	useAction,
	useMe,
	useMessages,
	usePerson,
	useRegistry,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ProfileRows } from "@earendil-works/pi-roam/v1/web/preferences";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import styles from "./me-sections.module.css";
import { messages } from "./messages.ts";

/** What the profile's hold reads: the person's info and groups (the first answer carries them). */
const PROFILE = ["info", "groups"] as const;

/** The person's profile as rows: their name, their role, their groups and the plugins' rows (see the file's head). */
export function Profile() {
	const { t } = useMessages(messages);
	const me = useMe();
	const added = useRegistry(ProfileRows);
	const hold = usePerson(me?.kind === "person" ? me.person : undefined, PROFILE);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rename = held?.can.rename;
	const rows = held?.data.groups.rows;
	// Each group's name once (by the group): a person may be in one group more than one way.
	const groups = useMemo(
		() => (rows === undefined ? undefined : [...new Map(rows.map((row) => [row.group, row.name])).values()]),
		[rows],
	);
	if (me?.kind !== "person") return null;
	const name = held?.data.info.name ?? me.name;
	return (
		<div className={styles.body} data-me-profile="">
			<ErrorLine text={hold.kind === "failed" ? hold.error : undefined} />
			<RowList>
				{rename === undefined ? (
					<ValueRow data={{ "data-me-name": "" }} label={t("name")} value={name} />
				) : (
					<NameRow name={name} rename={rename} />
				)}
				<ValueRow data={{ "data-me-role": "" }} label={t("role")} value={me.owner ? t("owner") : t("member")} />
				<ValueRow
					data={{ "data-me-groups": "" }}
					label={t("groups")}
					value={groups === undefined ? "" : t("groupNames", groups)}
				/>
				{added?.map(({ part, component: Row }) => (
					<Row key={part} />
				))}
			</RowList>
		</div>
	);
}

/**
 * The person's name in a field at its row's end, named as the row, saved as it is left (see the file's head); a refusal
 * under the row; `rename` the tick giving `renamePerson`.
 */
function NameRow({
	name,
	rename,
}: {
	readonly name: string;
	readonly rename: NonNullable<Held<typeof Person>["can"]["rename"]>;
}) {
	const { t } = useMessages(thingsMessages);
	const own = useMessages(messages).t;
	const action = useAction(rename);
	// What is typed; `undefined` while the field shows the name.
	const [draft, setDraft] = useState<string | undefined>(undefined);
	// The name refused last and why, shown until the field changes; it is not sent again as it stands.
	const [refused, setRefused] = useState<{ readonly name: string; readonly why: string } | undefined>(undefined);
	const errorId = useId();
	const save = async () => {
		if (draft === undefined || action.pending) return;
		const next = draft.trim();
		if (next === "" || next === name) {
			setDraft(undefined);
			return;
		}
		if (next === refused?.name) return;
		const saved = await action.run((ctx) => rename.renamePerson({ name: next }, ctx));
		if (saved.kind === "failed") setRefused({ name: next, why: saved.error });
		// The field shows the name again, unless the person typed on meanwhile.
		if (saved.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const { isComposing, keyCode } = event.nativeEvent;
		// An input method's Enter or Escape confirms or cancels what is composed, never the name.
		if (isComposing || keyCode === 229) return;
		if (event.key === "Enter") void save();
		if (event.key !== "Escape" || draft === undefined) return;
		// A name on its way can't be taken back: the field keeps it until the answer, and Escape stops here.
		if (action.pending) {
			event.stopPropagation();
			return;
		}
		const edited = draft !== name;
		setDraft(undefined);
		setRefused(undefined);
		// The innermost active thing takes Escape: an edit taken back stops it there, never also closing the modal route
		// (Base UI's dismissal listens on the document); the next Escape does.
		if (edited) event.stopPropagation();
	};
	return (
		<>
			<ValueRow
				control={
					<Input
						aria-describedby={refused === undefined ? undefined : errorId}
						aria-invalid={refused !== undefined}
						aria-label={own("name")}
						autoComplete="off"
						className={styles.nameField}
						data-me-name-field=""
						maxLength={NAME_MAX}
						onBlur={() => void save()}
						onKeyDown={onKeyDown}
						onValueChange={(next: string) => {
							setDraft(next);
							setRefused(undefined);
						}}
						// While a name is on its way: what is typed then would be left unsaved.
						readOnly={action.pending}
						value={draft ?? name}
					/>
				}
				data={{ "data-me-name": "" }}
				label={own("name")}
			/>
			{refused === undefined ? null : (
				<li className={styles.failure} id={errorId}>
					<ErrorLine text={t("renameFailed", refused.why)} />
				</li>
			)}
		</>
	);
}
