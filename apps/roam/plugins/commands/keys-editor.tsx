// The keys editor (target §21, "Commands and keys"), drawn in its own section of the person's settings
// (`keys-section.tsx`): every declared command (`Commands`), with keys or without, under its plugin's title, by title;
// its keys in effect on this device as key caps with where each comes from (`bindingsOf` over `KeyRules`: Default, From
// device policy, From this Pi, Yours), the keys the person removed, and the problems of a change skipped; on a desktop
// a command a row of four columns (its title over two, its keys over two), on a phone a row a tap opens in its sheet
// (`command-list.tsx`). Above the commands, kept at the top as they scroll: the search, reading a command's title and
// its plugin's or, switched to "Press keys", a key pressed or typed by name (`key-recorder.tsx`), and the file tools'
// menu (`keys-json.tsx`); under it what the person changed (how many commands, how many changes skipped) and, to an
// owner, how the keybindings.json files stand (one unreadable, or entries skipped: `usePiKeysFile`). Opened for one
// command (the menu's "Change keys…") it shows that command alone until Show all. The person's entries (the preference
// `pi.commands.keys`) change through `CommandKeys` and the file tools, each write computed from the newest value at the
// write.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, type PluginName, parseKey } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyboardIcon,
	RowNote,
	SearchField,
	useMe,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
	appleDevice,
	bindingsOf,
	type DeclaredCommands,
	KeyRules,
	usePluginInfo,
} from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeysWrite } from "./command-keys.tsx";
import { CommandGrid, CommandList } from "./command-list.tsx";
import { type EditorSearch, editorGroups, editorRows, pressOf, rowMatches } from "./editor-rows.ts";
import type { KeyEntries } from "./key-entries.ts";
import { useDeclaredCommands, useRules } from "./key-layers.ts";
import { recordingKeyDown } from "./key-recorder.tsx";
import styles from "./keys-editor.module.css";
import { KeysJson } from "./keys-json.tsx";
import { messages } from "./messages.ts";
import { Keys, type KeysLayerStatus } from "./own.ts";
import { usePiKeysFile } from "./pi-keys-file.ts";
import { EMPTY_RECORDING, type Recording } from "./recording.ts";

/** The search as the person set it: words, or a key pressed or typed by name. */
type Search =
	| { readonly kind: "words"; readonly text: string }
	| { readonly kind: "keys"; readonly recording: Recording };

/** The keys editor; `only`: that command alone, until Show all (`onShowAll`). */
export function KeysEditor({ only, onShowAll }: { readonly only: string | undefined; readonly onShowAll: () => void }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const commands = useDeclaredCommands();
	const rules = useRegistry(KeyRules);
	const [apple] = useState(appleDevice);
	const [entries, setEntries] = usePreference(Keys);
	const bindings = bindingsOf(commands, useRules(rules, entries), apple);
	const titles = useTitles(commands, only);
	const rows = useMemo(() => editorRows(commands, bindings, entries, titles), [commands, bindings, entries, titles]);
	const [search, setSearch] = useState<Search>(WORDS);
	const query = useMemo(
		(): EditorSearch => (only === undefined ? queryOf(search, apple) : { kind: "command", command: only }),
		[only, search, apple],
	);
	const groups = useMemo(
		() =>
			editorGroups(
				rows.filter((row) => rowMatches(row, query)),
				t("editorUnknownGroup"),
			),
		[rows, query, t],
	);
	const write = useKeysWrite(entries, setEntries);
	const changed = Object.keys(entries).length;
	const skipped = bindings.problems.filter((problem) => problem.layer === "person").length;
	const List = narrow ? CommandList : CommandGrid;
	return (
		<div className={styles.editor} data-keys-editor="">
			<div className={styles.bar}>
				{only === undefined ? (
					<SearchRow apple={apple} onSearch={setSearch} search={search} />
				) : (
					<RowNote
						data={{ "data-keys-only": only }}
						end={
							<Button className={styles.touch} data-keys-show-all="" hierarchy="tertiary" onClick={onShowAll}>
								{t("editorShowAll")}
							</Button>
						}
					>
						{t("editorOnly", titles.command(only))}
					</RowNote>
				)}
				<KeysJson apple={apple} entries={entries} titleOf={titles.command} write={write} />
			</div>
			{changed === 0 && skipped === 0 ? null : (
				<RowNote data={{ "data-keys-summary": "" }}>
					{[
						changed === 0 ? undefined : t("editorSummary", changed),
						skipped === 0 ? undefined : t("editorSkipped", skipped),
					]
						.filter((part) => part !== undefined)
						.join(" · ")}
				</RowNote>
			)}
			<PiFileNote titleOf={titles.command} />
			{titles.known ? (
				<>
					{groups.length === 0 ? <RowNote>{t("editorNoMatch")}</RowNote> : null}
					<List apple={apple} groups={groups} owner={owner} titleOf={titles.command} write={write} />
				</>
			) : null}
		</div>
	);
}

const WORDS: Search = { kind: "words", text: "" };

/**
 * How the device policy's and the Pi's `keybindings.json` stand, to an owner (`usePiKeysFile`: nothing for anyone
 * else): a layer that can't be read (its problems, and whether its last good keys apply), or entries skipped (each
 * command and why).
 */
function PiFileNote({ titleOf }: { readonly titleOf: (command: string) => string }) {
	const file = usePiKeysFile();
	if (file.kind === "none") return null;
	return (
		<>
			<LayerNote layer={file.admin} titleOf={titleOf} />
			<LayerNote layer={file.pi} titleOf={titleOf} />
		</>
	);
}

/** How one layer of the file stands (see `PiFileNote`). */
function LayerNote({
	layer,
	titleOf,
}: {
	readonly layer: KeysLayerStatus;
	readonly titleOf: (command: string) => string;
}) {
	const { t } = useMessages(messages);
	switch (layer.kind) {
		case "absent":
			return null;
		case "unreadable": {
			const path = layer.paths.join(", ");
			const problems = layer.problems.join("; ");
			return (
				<ErrorLine
					text={layer.held ? t("editorFileHeld", path, problems) : t("editorFileUnread", path, problems)}
				/>
			);
		}
		case "read":
			return [
				// An edit that can't be used, its last good keys still in effect: the common case after a bad save.
				...(layer.kept ? [<ErrorLine key="kept" text={t("editorFileKept", layer.paths.join(", "))} />] : []),
				...Object.entries(layer.skipped).map(([command, reason]) => (
					<ErrorLine key={command} text={t("editorPiSkipped", layer.paths.join(", "), titleOf(command), reason)} />
				)),
			];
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
				<KeyboardIcon />
			</IconButton>
		</div>
	);
}

/**
 * A command's title and its plugin's, for the rows: one object while the commands, the plugins' titles and the language
 * stay. A command's plugin is the one whose maker made its id (`<plugin>.<short>`), titled by its manifest (held once
 * for each plugin with commands), by its name when it has none; `known` once every title answered (the groups are
 * sorted by them, so the list draws then: no row moves under a pointer). With `only` (one command shown) just its
 * plugin's title is held; the whole editor holds every plugin's, which its search matches.
 */
function useTitles(commands: DeclaredCommands, only: string | undefined) {
	const text = useMessageText();
	const names = useMemo(
		() =>
			only === undefined ? [...new Set([...commands.keys()].map(pluginOfCommand))].sort() : [pluginOfCommand(only)],
		[commands, only],
	);
	const plugins = usePluginInfo(names);
	return useMemo(
		() => ({
			command: (command: string) => {
				const declared = commands.get(command)?.value;
				return declared === undefined ? command : text(declared.title);
			},
			plugin: (command: string) => {
				const name = pluginOfCommand(command);
				return plugins?.get(name)?.title ?? name;
			},
			owner: pluginOfCommand,
			known: plugins !== undefined,
		}),
		[commands, plugins, text],
	);
}

/** The plugin whose maker made command id `command`: the id without its short name. */
function pluginOfCommand(command: string): PluginName {
	// A command's id is its plugin's maker's (`<plugin>.<short>`, a short name holding no dot).
	return command.slice(0, command.lastIndexOf(".")) as PluginName;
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
