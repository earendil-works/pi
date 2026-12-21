// Which names a listing hides until the person asks for every entry (`FolderListing`'s `hidden`): a name starting with
// `.` (a dotfile, a dot folder: tool state, caches, a shell's history, a repository's `.git`) and the junk a desktop
// leaves in folders (`Thumbs.db`, `desktop.ini`), but for the dotted names a project keeps as files people edit and
// review (`.gitignore`, `.env`, `.github/`, an editor's or formatter's settings), which show as any other. Code
// editors show dotfiles and hide only a short list of junk; a list of files here instead keeps a home folder (dozens
// of dotfiles) readable, and the names shown anyway keep a project's own configuration in reach. The rule is the
// name's alone: a folder of either kind lists what is in it the same way.

/** Whether an entry named `name` (one name, no folder) is hidden from a listing that leaves hidden entries out. */
export function hiddenName(name: string): boolean {
	if (JUNK.has(name.toLowerCase())) return true;
	if (!name.startsWith(".")) return false;
	return !SHOWN.has(name) && !SHOWN_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** Files a desktop's file manager leaves in folders, by lower-case name: hidden though not dotted. */
const JUNK: ReadonlySet<string> = new Set(["thumbs.db", "desktop.ini"]);

/** Dotted names a project keeps as files people edit: shown as any other. */
const SHOWN: ReadonlySet<string> = new Set([
	// Git and its hosts.
	".gitignore",
	".gitattributes",
	".gitmodules",
	".mailmap",
	".github",
	".gitlab",
	".gitlab-ci.yml",
	// Pi's own settings in a project.
	".pi",
	// Editors, formatters and linters.
	".editorconfig",
	".prettierignore",
	".eslintignore",
	".stylelintignore",
	".markdownlint.json",
	".browserslistrc",
	".babelrc",
	// Packages, runtimes and containers.
	".npmrc",
	".nvmrc",
	".node-version",
	".python-version",
	".ruby-version",
	".tool-versions",
	".dockerignore",
	".devcontainer",
	".husky",
	".pre-commit-config.yaml",
	".env",
]);

/** Prefixes of dotted names shown as any other: a tool's settings in its several formats, an environment's variants. */
const SHOWN_PREFIXES: readonly string[] = [".env.", ".prettierrc", ".eslintrc", ".stylelintrc"];
