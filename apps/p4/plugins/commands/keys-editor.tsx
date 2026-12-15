// The keys editor (target §21, "Commands and keys"): every declared command (`Commands`), with keys or without, its
// title, its plugin's title, its keys in effect on this device as key caps with where each comes from (`bindingsOf`
// over `KeyRules`: Default, From this Pi, Yours), the keys the person removed, and the problems of a change skipped; a
// table on a desktop, rows on a phone (`command-list.tsx`). The search reads a command's title and its plugin's, or,
// switched to "Press keys", a key pressed or typed by name (`key-recorder.tsx`); to an owner, how the Pi's file stands
// (broken, or entries skipped: `usePiKeysFile`); opened for one command (the menu's
// "Change keys…") it shows that command alone until Show all. The person's entries (the preference `pi.commands.keys`)
// change through `CommandKeys` and the file tools (`keys-json.tsx`), each write computed from the newest value at the
// write.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, parseKey, pluginPathOf } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	KeyIcon,
	RowNote,
	SearchField,
	useMe,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { appleDevice, bindingsOf, type DeclaredCommands, KeyRules, PluginTitles } from "@earendil-works/p4/v1/web/kit";
import { usePreference } from "@earendil-works/p4/v1/web/preferences";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeysWrite } from "./command-keys.tsx";
import { CommandList, CommandTable } from "./command-list.tsx";
import { type EditorSearch, editorRows, pressOf, rowMatches } from "./editor-rows.ts";
import type { KeyEntries } from "./key-entries.ts";
import { useDeclaredCommands, useRules } from "./key-layers.ts";
import { recordingKeyDown } from "./key-recorder.tsx";
import styles from "./keys-editor.module.css";
import { KeysJson } from "./keys-json.tsx";
import { messages } from "./messages.ts";
import { Keys } from "./own.ts";
import { usePiKeysFile } from "./pi-keys-file.ts";
import { EMPTY_RECORDING, type Recording } from "./recording.ts";

/** The search as the person set it: words, or a key pressed or typed by name, or one command alone. */
type Search =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "keys"; readonly recording: Recording }
	| { readonly kind: "command"; readonly command: string };

/** The keys editor; `only`: opened for that command alone (Show all shows every one). */
export function KeysEditor({ only }: { readonly only?: string | undefined }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const commands = useDeclaredCommands();
	const rules = useRegistry(KeyRules);
	const [apple] = useState(appleDevice);
	const [entries, setEntries] = usePreference(Keys);
	const bindings = bindingsOf(commands, useRules(rules, entries), apple);
	const titles = useTitles(commands);
	const rows = useMemo(() => editorRows(commands, bindings, entries, titles), [commands, bindings, entries, titles]);
	const [search, setSearch] = useState<Search>(() =>
		only === undefined ? WORDS : { kind: "command", command: only },
	);
	const query = useMemo(() => queryOf(search, apple), [search, apple]);
	const shown = useMemo(() => rows.filter((row) => rowMatches(row, query)), [rows, query]);
	const write = useKeysWrite(entries, setEntries);
	const List = narrow ? CommandList : CommandTable;
	return (
		<div className={styles.editor} data-keys-editor="">
			{search.kind === "command" ? (
				<RowNote
					data={{ "data-keys-only": search.command }}
					end={
						<Button
							className={styles.touch}
							data-keys-show-all=""
							hierarchy="tertiary"
							onClick={() => setSearch(WORDS)}
						>
							{t("editorShowAll")}
						</Button>
					}
				>
					{t("editorOnly", titles.command(search.command))}
				</RowNote>
			) : (
				<SearchRow apple={apple} onSearch={setSearch} search={search} />
			)}
			<PiFileNote titleOf={titles.command} />
			{shown.length === 0 ? <RowNote>{t("editorNoMatch")}</RowNote> : null}
			<List apple={apple} owner={owner} rows={shown} titleOf={titles.command} write={write} />
			<KeysJson apple={apple} entries={entries} titleOf={titles.command} write={write} />
		</div>
	);
}

const WORDS: Search = { kind: "words", text: "" };

/**
 * How the Pi's `keybindings.json` stands, to an owner (`usePiKeysFile`: nothing for anyone else): broken (its error,
 * and whether its last good content is in effect), or read with entries skipped (each command and why).
 */
function PiFileNote({ titleOf }: { readonly titleOf: (command: string) => string }) {
	const { t } = useMessages(messages);
	const file = usePiKeysFile();
	if (file.kind === "none") return null;
	const { path, status } = file;
	switch (status.kind) {
		case "reading":
		case "missing":
			return null;
		case "broken":
			return (
				<ErrorLine
					text={
						status.lastGood
							? t("editorPiBroken", path, status.error)
							: t("editorPiBrokenNone", path, status.error)
					}
				/>
			);
		case "read":
			return Object.entries(status.skipped).map(([command, reason]) => (
				<ErrorLine key={command} text={t("editorPiSkipped", path, titleOf(command), reason)} />
			));
	}
}

/** What the rows are filtered by, from the search; a key as this device (`apple`) presses it. */
function queryOf(search: Search, apple: boolean): EditorSearch {
	switch (search.kind) {
		case "words":
			return search.text.trim() === "" ? { kind: "all" } : { kind: "text", text: search.text };
		case "keys": {
			const parsed = search.recording.text.trim() === "" ? undefined : parseKey(search.recording.text);
			return parsed?.kind === "key" ? { kind: "press", press: pressOf(parsed.steps, apple) } : { kind: "all" };
		}
		case "command":
			return search;
	}
}

/** The search field and its switch to "Press keys", where a press in the field (or a key's name) is the key searched. */
function SearchRow({
	search,
	onSearch,
	apple,
}: {
	readonly search: Search;
	readonly onSearch: (search: Search) => void;
	readonly apple: boolean;
}) {
	const { t } = useMessages(messages);
	const field = useRef<HTMLDivElement>(null);
	const byKeys = search.kind === "keys";
	const recording = search.kind === "keys" ? search.recording : EMPTY_RECORDING;
	const toggle = () => {
		onSearch(byKeys ? WORDS : { kind: "keys", recording: EMPTY_RECORDING });
		field.current?.querySelector("input")?.focus();
	};
	return (
		<div className={styles.search}>
			<div
				className={styles.field}
				onKeyDownCapture={
					byKeys
						? recordingKeyDown({
								recording,
								onRecording: (next) => onSearch({ kind: "keys", recording: next }),
								onCommit: () => {},
								onCancel: () => onSearch(WORDS),
								apple,
							})
						: undefined
				}
				ref={field}
			>
				<SearchField
					autoFocus={false}
					data={{ "data-keys-search": byKeys ? "keys" : "words" }}
					onChange={(text) =>
						onSearch(byKeys ? { kind: "keys", recording: { text, first: undefined } } : { kind: "words", text })
					}
					placeholder={byKeys ? t("editorPressKeys") : t("editorSearch")}
					value={search.kind === "words" ? search.text : recording.text}
				/>
			</div>
			<IconButton
				aria-label={t("editorByKeys")}
				aria-pressed={byKeys}
				className={styles.touch}
				data-keys-by-keys=""
				density="default"
				onClick={toggle}
			>
				<KeyIcon />
			</IconButton>
		</div>
	);
}

/** A command's title and its plugin's, for the rows: one object while the registries and the language stay. */
function useTitles(commands: DeclaredCommands) {
	const text = useMessageText();
	const titles = useRegistry(PluginTitles);
	return useMemo(
		() => ({
			command: (command: string) => {
				const declared = commands.get(command)?.value;
				return declared === undefined ? command : text(declared.title);
			},
			plugin: (command: string) => {
				// The plugin that declared it, by its folder (the registry row's), titled where it gives itself a title.
				const declared = commands.get(command);
				if (declared === undefined) return command;
				const title = titles?.byPath.get(pluginPathOf(declared))?.title;
				return title === undefined ? declared.plugin : text(title);
			},
		}),
		[commands, titles, text],
	);
}

/**
 * The write of the person's entries, for every control of the editor. The preference is written whole
 * (`MyPreferences.set`): it is one person's own value, which only they change. Writes go one at a time, in order,
 * each applying its change to what the one before it wrote (or, with none out, to the newest value the page has), so
 * two quick changes (× on one key, then on another while the first is out) both stay; two of the person's own tabs
 * writing at once are the one race left, the later write winning.
 */
function useKeysWrite(entries: KeyEntries, set: (value: KeyEntries, ctx: Context) => Promise<void>): KeysWrite {
	const latest = useRef(entries);
	// The value the last write sent, until the preference answers with a value of its own (then that is the newest).
	const written = useRef<KeyEntries | undefined>(undefined);
	// The writes in order: each waits for the one before it, then applies its change to what that one wrote.
	const queue = useRef<Promise<unknown>>(Promise.resolve());
	useLayoutEffect(() => {
		latest.current = entries;
		written.current = undefined;
	}, [entries]);
	return useCallback(
		(change, ctx) => {
			const turn = queue.current.then(async () => {
				const next = change(written.current ?? latest.current);
				await set(next, ctx);
				written.current = next;
			});
			// A refused write leaves the next to start from what was there: it never builds on a value not stored.
			queue.current = turn.catch(() => {
				written.current = undefined;
			});
			return turn;
		},
		[set],
	);
}
