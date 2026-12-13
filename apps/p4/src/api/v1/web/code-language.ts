// A file's language read from its name (target §18, `codeLanguage`), as `useCodeColors` and `CodeText` take it:
// Shiki's id or alias for its extension, or its whole name for the files known by one.

/**
 * The language file `name` is written in, as `useCodeColors` takes it: Shiki's id or alias for its extension (most
 * are one: `ts`, `py`, `rs`, `yml`) or its whole name (`Dockerfile`, `Makefile`); `undefined` for a name without an
 * extension that names none. A language Shiki doesn't know stays plain.
 */
export function codeLanguage(name: string): string | undefined {
	// A path from Windows too (a model writes `C:\src\Dockerfile`): its last part is the name.
	const base = (name.split(/[\\/]/).at(-1) ?? "").toLowerCase();
	const named = NAMES.get(base);
	if (named !== undefined) return named;
	const dot = base.lastIndexOf(".");
	// A name starting with its only dot (`.env`) is a hidden file without an extension.
	if (dot <= 0) return undefined;
	const extension = base.slice(dot + 1);
	return EXTENSIONS.get(extension) ?? extension;
}

/** Files known by their whole name (lowercase). */
const NAMES: ReadonlyMap<string, string> = new Map([
	["dockerfile", "docker"],
	["containerfile", "docker"],
	["makefile", "make"],
	["gnumakefile", "make"],
	["cmakelists.txt", "cmake"],
	["justfile", "just"],
	["gemfile", "ruby"],
	["rakefile", "ruby"],
	[".bashrc", "bash"],
	[".bash_profile", "bash"],
	[".zshrc", "zsh"],
	[".profile", "sh"],
	[".env", "dotenv"],
]);

/** Extensions Shiki knows by another name. */
const EXTENSIONS: ReadonlyMap<string, string> = new Map([
	["htm", "html"],
	["svg", "xml"],
	["pyi", "python"],
	["h", "c"],
	["cc", "cpp"],
	["cxx", "cpp"],
	["hpp", "cpp"],
	["hh", "cpp"],
	["hxx", "cpp"],
	["ex", "elixir"],
	["exs", "elixir"],
	["ml", "ocaml"],
	["mli", "ocaml"],
	["pl", "perl"],
	["pm", "perl"],
	["patch", "diff"],
	["gradle", "groovy"],
	["mk", "make"],
	["m", "objective-c"],
	["mm", "objective-cpp"],
	["sol", "solidity"],
	["s", "asm"],
]);
