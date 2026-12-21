// The OS policy stores that carry a device policy's `pi.json` (key `Policy`, the same JSON): macOS's managed
// preferences (a plist root writes, read as a file source and converted by `plutil` from its checked bytes on stdin,
// never by path) and Windows' registry (`HKLM\SOFTWARE\Policies\Pi`, value `Policy`, a REG_SZ, read by PowerShell at
// its absolute path). Each program runs at most `STORE_MS`; any failure is unreadable, no program's text is shown.

import { join } from "node:path";
import type { ConfigIo } from "./walk.ts";

/** What a store holds for `Policy`: its text, none (positively: the store has no such value), or why it can't be read. */
export type StorePolicy =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "absent" }
	| { readonly kind: "unreadable"; readonly text: string };

/** How long a store's program may run. */
const STORE_MS = 10_000;

/** The `Policy` of the managed preferences whose plist bytes are `plist` (already walked, judged and read). */
export async function managedPolicy(plist: Uint8Array, io: ConfigIo): Promise<StorePolicy> {
	const converted = await io.run("/usr/bin/plutil", ["-convert", "xml1", "-o", "-", "-"], plist, STORE_MS);
	if (converted.code !== 0) return { kind: "unreadable", text: "the managed preferences don't parse" };
	const top = plistTopLevel(converted.stdout.toString("utf8"));
	if (top === undefined) return { kind: "unreadable", text: "the managed preferences are no dictionary" };
	const policy = top.get("Policy");
	if (policy === undefined) return { kind: "absent" };
	if (policy.kind !== "string") return { kind: "unreadable", text: "Policy is not a string" };
	return { kind: "text", text: policy.text };
}

/** A top-level value of a plist dictionary: a string's text, or another kind (skipped whole). */
export type PlistValue = { readonly kind: "string"; readonly text: string } | { readonly kind: "other" };

/** One tag of an XML plist: its name, whether it closes or is empty (`<true/>`). */
type Tag = { readonly name: string; readonly closing: boolean; readonly empty: boolean; readonly end: number };

/**
 * The keys of an XML plist's root dictionary with their values (a string's text decoded; anything else only its kind,
 * nested values skipped whole); `undefined` when the root is no dictionary. The plist DTD's elements, the five XML
 * entities and numeric references: what `plutil -convert xml1` writes.
 */
export function plistTopLevel(xml: string): ReadonlyMap<string, PlistValue> | undefined {
	let at = 0;
	const next = (): Tag | undefined => {
		for (;;) {
			const open = xml.indexOf("<", at);
			if (open === -1) return undefined;
			if (xml.startsWith("<!--", open)) {
				const close = xml.indexOf("-->", open);
				at = close === -1 ? xml.length : close + 3;
				continue;
			}
			const close = xml.indexOf(">", open);
			if (close === -1) return undefined;
			at = close + 1;
			const inner = xml.slice(open + 1, close);
			if (inner.startsWith("?") || inner.startsWith("!")) continue;
			const closing = inner.startsWith("/");
			const empty = inner.endsWith("/");
			const name = /^\/?\s*([A-Za-z]+)/.exec(inner)?.[1] ?? "";
			return { name, closing, empty, end: at };
		}
	};
	let tag = next();
	if (tag?.name === "plist" && !tag.closing) tag = next();
	if (tag === undefined || tag.name !== "dict" || tag.closing) return undefined;
	const values = new Map<string, PlistValue>();
	if (tag.empty) return values;
	for (;;) {
		const key = next();
		if (key === undefined || (key.name === "dict" && key.closing)) return values;
		if (key.name !== "key" || key.closing) return undefined;
		const keyText = textUntilClose(xml, key, "key");
		if (keyText === undefined) return undefined;
		at = keyText.end;
		const value = next();
		if (value === undefined || value.closing) return undefined;
		if (value.name === "string") {
			if (value.empty) values.set(keyText.text, { kind: "string", text: "" });
			else {
				const text = textUntilClose(xml, value, "string");
				if (text === undefined) return undefined;
				at = text.end;
				values.set(keyText.text, { kind: "string", text: text.text });
			}
			continue;
		}
		values.set(keyText.text, { kind: "other" });
		if (value.empty) continue;
		// Skips the value whole: its nested elements up to its own close.
		let depth = 1;
		while (depth > 0) {
			const inner = next();
			if (inner === undefined) return undefined;
			if (inner.empty) continue;
			depth += inner.closing ? -1 : 1;
		}
	}
}

/** The decoded text of element `tag` (opened at `tag.end`) up to its `</name>`, and where that close ends. */
function textUntilClose(xml: string, tag: Tag, name: string): { text: string; end: number } | undefined {
	const close = xml.indexOf(`</${name}>`, tag.end);
	if (close === -1) return undefined;
	return { text: decodeEntities(xml.slice(tag.end, close)), end: close + name.length + 3 };
}

const ENTITIES: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** XML text with its five entities and numeric references decoded. */
function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9A-Fa-f]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
		if (name.startsWith("#x")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
		if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
		return ENTITIES[name] ?? whole;
	});
}

/**
 * The PowerShell that answers one JSON line: `{ "key": false }` without the key, `{ "value": false }` without the
 * value, else its kind and (a REG_SZ only) its text, unexpanded.
 */
const REGISTRY_SCRIPT = [
	"$ErrorActionPreference = 'Stop'",
	"[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
	"$key = [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SOFTWARE\\Policies\\Pi')",
	"if ($null -eq $key) { '{\"key\":false}'; exit 0 }",
	"$names = $key.GetValueNames()",
	"if (-not ($names -contains 'Policy')) { '{\"value\":false}'; exit 0 }",
	"$kind = $key.GetValueKind('Policy').ToString()",
	"if ($kind -ne 'String') { ConvertTo-Json -Compress @{ kind = $kind }; exit 0 }",
	"$text = $key.GetValue('Policy', $null, 'DoNotExpandEnvironmentNames')",
	"ConvertTo-Json -Compress @{ kind = $kind; text = [string]$text }",
].join("; ");

/** The `Policy` value of the registry key, read by PowerShell at its absolute path under `systemRoot`. */
export async function registryPolicy(systemRoot: string, io: ConfigIo): Promise<StorePolicy> {
	const powershell = join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
	const ran = await io.run(
		powershell,
		["-NoProfile", "-NonInteractive", "-Command", REGISTRY_SCRIPT],
		undefined,
		STORE_MS,
	);
	if (ran.code !== 0) return { kind: "unreadable", text: "the registry could not be read" };
	return registryAnswer(ran.stdout.toString("utf8"));
}

/** What the registry script's output line says. */
export function registryAnswer(output: string): StorePolicy {
	let answer: unknown;
	try {
		answer = JSON.parse(output.trim());
	} catch {
		return { kind: "unreadable", text: "the registry could not be read" };
	}
	// A trust boundary: a program's output.
	const { key, value, kind, text } = (typeof answer === "object" && answer !== null ? answer : {}) as {
		readonly key?: unknown;
		readonly value?: unknown;
		readonly kind?: unknown;
		readonly text?: unknown;
	};
	if (key === false || value === false) return { kind: "absent" };
	if (kind === "String" && typeof text === "string") return { kind: "text", text };
	if (typeof kind === "string") return { kind: "unreadable", text: "Policy must be a REG_SZ" };
	return { kind: "unreadable", text: "the registry could not be read" };
}
