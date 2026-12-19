// The profile section of the person's own modal route: their name, typed in place where they may rename themself,
// their role (owner or person) and their groups, then the rows plugins add (`ProfileRows`: a linked account), as the
// modal route's rows. The name is saved as its field is left
// (or on Enter): only a changed name that isn't empty; an empty or unchanged one saves nothing and the field shows the
// name again. A refusal shows under the field, which keeps what was typed; Escape takes the edit back and stops there,
// so the next Escape closes the modal route.

import { Input } from "@earendil-works/elanor-react";
import { NAME_MAX, type Person, thingsMessages } from "@earendil-works/p4/v1";
import { ErrorLine, type Held, useAction, useMe, useMessages, usePerson, useRegistry } from "@earendil-works/p4/v1/web";
import { type PreferenceControlProps, ProfileRows } from "@earendil-works/p4/v1/web/preferences";
import { type KeyboardEvent, useId, useMemo, useState } from "react";
import styles from "./me-sections.module.css";
import { messages } from "./messages.ts";
import { SettingRow, SettingRows, SettingValueRow } from "./setting-row.tsx";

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
			<SettingRows>
				{rename === undefined ? (
					<SettingValueRow data={{ "data-me-name": "" }} label={t("name")} value={name} />
				) : (
					<SettingRow data={{ "data-me-name": "" }} label={t("name")}>
						{(named) => <NameField name={name} rename={rename} {...named} />}
					</SettingRow>
				)}
				<SettingValueRow
					data={{ "data-me-role": "" }}
					label={t("role")}
					value={me.owner ? t("owner") : t("member")}
				/>
				<SettingValueRow
					data={{ "data-me-groups": "" }}
					label={t("groups")}
					value={groups === undefined ? "" : groups.length === 0 ? t("noGroups") : groups.join(", ")}
				/>
				{added?.map(({ part, component: Row }) => (
					<Row key={part} />
				))}
			</SettingRows>
		</div>
	);
}

/**
 * The person's name in a field named by its row, saved as it is left (see the file's head); `rename` the tick giving
 * `renamePerson`.
 */
function NameField({
	name,
	rename,
	labelledBy,
	describedBy,
}: PreferenceControlProps & {
	readonly name: string;
	readonly rename: NonNullable<Held<typeof Person>["can"]["rename"]>;
}) {
	const { t } = useMessages(thingsMessages);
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
		// An input method's Enter confirms what is composed, never the name.
		if (event.key === "Enter" && !event.nativeEvent.isComposing) void save();
		if (event.key !== "Escape" || draft === undefined) return;
		const edited = draft !== name;
		setDraft(undefined);
		setRefused(undefined);
		// The innermost active thing takes Escape: an edit taken back stops it there, never also closing the modal route
		// (Base UI's dismissal listens on the document); the next Escape does.
		if (edited) event.stopPropagation();
	};
	const describers =
		refused === undefined ? describedBy : describedBy === undefined ? errorId : `${describedBy} ${errorId}`;
	return (
		<>
			<Input
				aria-describedby={describers}
				aria-invalid={refused !== undefined}
				aria-labelledby={labelledBy}
				autoComplete="off"
				data-me-name-field=""
				maxLength={NAME_MAX}
				onBlur={() => void save()}
				onKeyDown={onKeyDown}
				onValueChange={(next: string) => {
					setDraft(next);
					setRefused(undefined);
				}}
				value={draft ?? name}
			/>
			<div id={errorId}>
				<ErrorLine text={refused === undefined ? undefined : t("renameFailed", refused.why)} />
			</div>
		</>
	);
}
