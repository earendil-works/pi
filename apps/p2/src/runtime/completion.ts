// `@` and Tab file completion text handling, shared by the TUI provider and the web composers (p2-tui-port.md section
// 8.4). Pure copies of pi-tui autocomplete.ts helpers (token boundaries, quoting, `@`/path prefix extraction,
// completion insertion, forced-Tab gating) without its filesystem and `fd` parts: suggestions come from the session's
// `FileIndex`. Completion is cwd-relative only: `~`, absolute and `..` prefixes complete nothing (section 8.2).

const cjkBreak =
	/[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\p{Script_Extensions=Bopomofo}]/u;
const cjkPunctuation = new RegExp(`(?:(?=\\p{Punctuation})${cjkBreak.source}|[，．：；！？（）［］｛｝“”‘’…—])`, "u");
const separator = new RegExp(`(?:\\s|${cjkPunctuation.source})`, "u");
const boundary = new RegExp(`(?:^|${separator.source})`, "u");
const tokenStart = new RegExp(`${boundary.source}$`, "u");
const PATH_DELIMITERS = new Set([" ", "\t", '"', "'", "="]);
// Opening wrappers that may precede a path in prose, mapped to their closing counterpart.
const PATH_WRAPPERS: Record<string, string> = { "(": ")", "[": "]", "{": "}", "<": ">", "`": "`" };

export type CompletionItem = {
	value: string;
	label: string;
	description?: string;
	/** UTF-16 offsets of the characters the query matched, in `label` and in `description` (the web highlights them). */
	labelMarks?: readonly number[];
	descriptionMarks?: readonly number[];
	/**
	 * pi-tui `AutocompleteItem.trigger`: leading characters of `value` that only opened the completion (the `@` of a file
	 * item). The editor keeps them out of the text (`removeTrigger`) and puts them back for completion only
	 * (`withRemovedTrigger`): models copy a leading `@` into tool paths (pi #12758).
	 */
	trigger?: string;
};

/**
 * Chat mode's agent mention as a whole token (plugins/chat-mode/contract.ts `mentionPattern`): `@pi`, or the agent's
 * name in the conversation. Never completed as a file.
 */
export const isMentionToken = (at: string, name = "Pi"): boolean => at.toLowerCase() === `@${name.toLowerCase()}`;

/** The mention offered first while chat mode is on (`name`: the agent's name there), when the typed prefix starts it. */
export function mentionItems(rawPrefix: string, name: string | undefined): CompletionItem[] {
	if (!name) return [];
	const token = name.toLowerCase();
	return token.startsWith(rawPrefix.toLowerCase())
		? [{ value: `@${token}`, label: `@${token}`, description: `mention ${name}` }]
		: [];
}

function findLastDelimiter(text: string): number {
	let last = -1;
	let index = 0;
	for (const character of text) {
		index += character.length;
		if (PATH_DELIMITERS.has(character) || separator.test(character)) last = index - 1;
	}
	return last;
}

// "(~/Dev" -> "~/Dev", "`src/ma" -> "src/ma"; a wrapper whose closer is in the token stays ("app/[slug]/pa").
function stripLeadingWrappers(token: string): string {
	let result = token;
	while (result.length > 0) {
		const closer = PATH_WRAPPERS[result[0]!];
		if (!closer || result.includes(closer, 1)) break;
		result = result.slice(1);
	}
	return result;
}

function findUnclosedQuoteStart(text: string): number | null {
	let inQuotes = false;
	let start = -1;
	for (let i = 0; i < text.length; i += 1) {
		if (text[i] === '"') {
			inQuotes = !inQuotes;
			if (inQuotes) start = i;
		}
	}
	return inQuotes ? start : null;
}

function isTokenStart(text: string, index: number): boolean {
	let start = index;
	while (start > 0 && PATH_WRAPPERS[text[start - 1]!]) start -= 1;
	return PATH_DELIMITERS.has(text[start - 1] ?? "") || tokenStart.test(text.slice(0, start));
}

function extractQuotedPrefix(text: string): string | null {
	const quoteStart = findUnclosedQuoteStart(text);
	if (quoteStart === null) return null;
	if (quoteStart > 0 && text[quoteStart - 1] === "@") {
		if (!isTokenStart(text, quoteStart - 1)) return null;
		return text.slice(quoteStart - 1);
	}
	if (!isTokenStart(text, quoteStart)) return null;
	return text.slice(quoteStart);
}

export function parsePathPrefix(prefix: string): { rawPrefix: string; isAtPrefix: boolean; isQuotedPrefix: boolean } {
	if (prefix.startsWith('@"')) return { rawPrefix: prefix.slice(2), isAtPrefix: true, isQuotedPrefix: true };
	if (prefix.startsWith('"')) return { rawPrefix: prefix.slice(1), isAtPrefix: false, isQuotedPrefix: true };
	if (prefix.startsWith("@")) return { rawPrefix: prefix.slice(1), isAtPrefix: true, isQuotedPrefix: false };
	return { rawPrefix: prefix, isAtPrefix: false, isQuotedPrefix: false };
}

export function buildCompletionValue(
	path: string,
	options: { isDirectory: boolean; isAtPrefix: boolean; isQuotedPrefix: boolean },
): string {
	const prefix = options.isAtPrefix ? "@" : "";
	// Without its `@` (the editor removes the trigger), a path starting a message must not read as a shell command
	// (`!cmd` in the TUI): pi-tui writes `!date` as `./!date`. Completion is cwd-relative, so no `/` paths come here.
	const text = options.isAtPrefix && path.startsWith("!") ? `./${path}` : path;
	const needsQuotes = options.isQuotedPrefix || separator.test(text);
	if (!needsQuotes) return `${prefix}${text}`;
	return `${prefix}"${text}"`;
}

/** The `@` token before the cursor (`@src/ma`, `@"my file`), or null. */
export function extractAtPrefix(text: string): string | null {
	const quoted = extractQuotedPrefix(text);
	if (quoted?.startsWith('@"')) return quoted;
	const last = findLastDelimiter(text);
	const token = stripLeadingWrappers(last === -1 ? text : text.slice(last + 1));
	return token.startsWith("@") ? token : null;
}

/** A path-like token before the cursor; with `force` (Tab) any token, else only path-looking ones. */
export function extractPathPrefix(text: string, force = false): string | null {
	const quoted = extractQuotedPrefix(text);
	if (quoted) return quoted;
	const last = findLastDelimiter(text);
	const prefix = stripLeadingWrappers(last === -1 ? text : text.slice(last + 1));
	if (force) return prefix;
	if (prefix.includes("/") || prefix.startsWith(".") || prefix.startsWith("~/")) return prefix;
	if (prefix === "" && text !== "" && tokenStart.test(text)) return prefix;
	return null;
}

/** pi-tui: forced Tab completes files unless a slash command name is being typed. */
export function shouldTriggerFileCompletion(textBeforeCursor: string): boolean {
	const trimmed = textBeforeCursor.trim();
	return !(trimmed.startsWith("/") && !trimmed.includes(" "));
}

/** Paths that leave the session directory complete nothing (cwd-relative only). */
export function outOfScope(rawPrefix: string): boolean {
	return /^(?:\/|~|\.\.(?:\/|$))/.test(rawPrefix);
}

/**
 * Items for `@` completion (pi's `getFuzzyFileSuggestions` labels: the name, the path as description), with the
 * search's matched characters in both.
 */
export function atItems(
	results: readonly { path: string; dir: boolean; marks?: readonly number[] }[],
	options: { isQuotedPrefix: boolean },
): CompletionItem[] {
	return results.map(({ path, dir, marks }) => {
		const start = path.lastIndexOf("/") + 1;
		return {
			value: buildCompletionValue(dir ? `${path}/` : path, {
				isDirectory: dir,
				isAtPrefix: true,
				isQuotedPrefix: options.isQuotedPrefix,
			}),
			label: path.slice(start) + (dir ? "/" : ""),
			description: path,
			trigger: "@",
			...(marks?.length
				? {
						labelMarks: marks.filter((mark) => mark >= start).map((mark) => mark - start),
						descriptionMarks: marks,
					}
				: {}),
		};
	});
}

/**
 * Tab path completion over one directory's entries (pi-tui `getFileSuggestions`, cwd-relative): `dir` is the listed
 * directory ("" for the root), `name` the typed part of the last segment. Directories first, then names.
 */
export function pathCompletion(rawPrefix: string): { dir: string; name: string; display: string } {
	const slash = rawPrefix.lastIndexOf("/");
	const display = slash === -1 ? (rawPrefix.startsWith("./") ? "./" : "") : rawPrefix.slice(0, slash + 1);
	const dir = display.replace(/^\.\//, "").replace(/\/+$/, "");
	return { dir, name: slash === -1 ? rawPrefix : rawPrefix.slice(slash + 1), display };
}

export function pathItems(
	entries: readonly { name: string; dir: boolean }[],
	rawPrefix: string,
	options: { isAtPrefix: boolean; isQuotedPrefix: boolean },
): CompletionItem[] {
	const { name, display } = pathCompletion(rawPrefix);
	const lower = name.toLowerCase();
	return entries
		.filter((entry) => entry.name.toLowerCase().startsWith(lower))
		.toSorted((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
		.map((entry) => ({
			value: buildCompletionValue(`${display}${entry.name}${entry.dir ? "/" : ""}`, {
				isDirectory: entry.dir,
				isAtPrefix: options.isAtPrefix,
				isQuotedPrefix: options.isQuotedPrefix,
			}),
			label: entry.name + (entry.dir ? "/" : ""),
			...(options.isAtPrefix && { trigger: "@" }),
		}));
}

/**
 * Where an applied item's `trigger` was removed (pi-tui Editor's `RemovedTrigger`, over the whole text): the `trigger`,
 * its offset `at`, the text `before` it and the token `inserted` there.
 */
export type RemovedTrigger = { trigger: string; at: number; before: string; inserted: string };

// The text from a removed trigger to the caret while completion continues: an unquoted path or an open quoted one.
const removedTriggerToken = new RegExp(`^(?:"[^"]*|(?:(?!${separator.source}).)*)$`, "u");

/**
 * The text and caret completion sees: with the removed trigger back in place while the caret is still in its token,
 * else `text` itself and no trigger (it is forgotten once the token changed).
 */
export function withRemovedTrigger(
	text: string,
	cursor: number,
	removed: RemovedTrigger | undefined,
): { text: string; cursor: number; removed: RemovedTrigger | undefined } {
	if (!removed) return { text, cursor, removed };
	const token = text.slice(removed.at, cursor);
	if (
		cursor < removed.at ||
		!text.startsWith(removed.before) ||
		!token.startsWith(removed.inserted) ||
		!removedTriggerToken.test(token)
	) {
		return { text, cursor, removed: undefined };
	}
	return {
		text: removed.before + removed.trigger + text.slice(removed.at),
		cursor: cursor + removed.trigger.length,
		removed,
	};
}

/**
 * After `applyFileCompletion` replaced the token at `start` of the text `withRemovedTrigger` gave (pi-tui Editor's
 * `insertCompletion`): removes the trigger that view put back (`shown`) when it is still before `start` (the item
 * replaced less than the whole token), and the item's own `trigger`, returning where the latter was so completion
 * continues in the inserted token.
 */
export function removeTriggers(
	text: string,
	cursor: number,
	start: number,
	item: CompletionItem,
	shown: RemovedTrigger | undefined,
): { text: string; cursor: number; removed: RemovedTrigger | undefined } {
	let at = start;
	if (shown && shown.at < at) {
		text = text.slice(0, shown.at) + text.slice(shown.at + shown.trigger.length);
		at -= shown.trigger.length;
		cursor -= shown.trigger.length;
	}
	const trigger = item.trigger;
	if (!trigger || !item.value.startsWith(trigger) || !text.startsWith(trigger, at) || cursor < at + trigger.length) {
		return { text, cursor, removed: undefined };
	}
	text = text.slice(0, at) + text.slice(at + trigger.length);
	cursor -= trigger.length;
	return {
		text,
		cursor,
		// Without the space after a file, so a backspace back into it continues the completion.
		removed: {
			trigger,
			at,
			before: text.slice(0, at),
			inserted: text.slice(at, Math.min(cursor, at + item.value.length - trigger.length)),
		},
	};
}

/**
 * pi-tui `applyCompletion` for file items: replaces `prefix` before the cursor with the item's value; files get a
 * trailing space after `@` items, directories none (completion continues), a closing quote is not doubled.
 */
export function applyFileCompletion(
	line: string,
	cursorCol: number,
	item: CompletionItem,
	prefix: string,
): { line: string; cursorCol: number } {
	const before = line.slice(0, cursorCol - prefix.length);
	const after = line.slice(cursorCol);
	const quoted = prefix.startsWith('"') || prefix.startsWith('@"');
	const rest = quoted && item.value.endsWith('"') && after.startsWith('"') ? after.slice(1) : after;
	const isDirectory = item.label.endsWith("/");
	const suffix = prefix.startsWith("@") && !isDirectory ? " " : "";
	const offset = isDirectory && item.value.endsWith('"') ? item.value.length - 1 : item.value.length;
	return { line: `${before}${item.value}${suffix}${rest}`, cursorCol: before.length + offset + suffix.length };
}
