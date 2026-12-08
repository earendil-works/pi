// The mutation check (testing.md rule 12; `test/mutate.ts`) for the files plugin's rules: the machine rule's admission,
// people only, Pi's data folder refused and left out (in any spelling), a download's address signed in as the caller, a
// start without a location, a folder's order and pages, what reads as text, a download ended when Use goes, a tool
// card's path placed in the session's location, and the upload's rules (ended when Use goes, its temp file removed,
// its name checked, a replace asked first). Its pane case needs `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`. Run by
// hand (through `heavy.sh test`), not by `npm test`:
//   node --conditions=source --disable-warning=ExperimentalWarning plugins/files/test/mutations.ts [--rule=<rule>...]

import { type Mutation, mutate } from "../../../test/mutate.ts";

const F = "plugins/files";
const SERVER = [`${F}/test/server.test.ts`];
const PANE = [`${F}/test/pane.test.ts`];
const PLACES = [`${F}/test/places.test.ts`];
const SPOT = [`${F}/test/spot.test.ts`];
const UPLOAD = [`${F}/test/upload.test.ts`];
const TRANSFER = [`${F}/test/transfer.test.ts`];

/** The mutations, one per rule. */
const MUTATIONS: readonly Mutation[] = [
	{
		rule: "Files admits a person only with Use on the machine",
		file: `${F}/files-object.ts`,
		find: "return denial === undefined ? ADMITTED : deny(denial.text, denial.message);",
		replace: "return ADMITTED;",
		tests: SERVER,
		fails: "a person without Use is refused",
	},
	{
		rule: "Files is for people only",
		file: `${F}/files-object.ts`,
		find: 'if (caller.kind !== "person") return constant(NOT_A_PERSON);',
		replace: 'if (caller.kind === "agent") return constant(NOT_A_PERSON);',
		tests: SERVER,
		fails: "the server is refused",
	},
	{
		rule: "Pi's data folder is refused, also through a link",
		file: `${F}/places.ts`,
		find: "if (hiddenIn(at, real)) throw hidden(real);",
		replace: "",
		tests: SERVER,
		fails: "the data folder is refused",
	},
	{
		rule: "Pi's data folder is left out of its parent's listing",
		file: `${F}/files-object.ts`,
		find: "if (!hiddenIn(at, entry.path)) listed.push(entry);",
		replace: "listed.push(entry);",
		tests: SERVER,
		fails: "no data folder",
	},
	{
		rule: "a folder's entries come folders first",
		file: `${F}/files-object.ts`,
		find: "if (a.folder !== b.folder) return a.folder ? -1 : 1;",
		replace: "",
		tests: SERVER,
		fails: "the folders come before the files, each by name",
	},
	{
		rule: "a page starts after the last one's place",
		file: `${F}/files-object.ts`,
		find: "compare(placeOf(entry), after) > 0",
		replace: "compare(placeOf(entry), after) >= 0",
		tests: SERVER,
		fails: "the second page starts after the first",
	},
	{
		rule: "a text of up to the limit is shown",
		file: `${F}/files-object.ts`,
		find: "if (size > FILES_TEXT_MAX)",
		replace: "if (size >= FILES_TEXT_MAX)",
		tests: SERVER,
		fails: "a text of the limit is shown",
	},
	{
		rule: "a file with NUL is downloaded, not shown",
		file: `${F}/files-object.ts`,
		find: 'if (bytes.includes(0)) return { kind: "download", size };',
		replace: "",
		tests: SERVER,
		fails: "a file with NUL is downloaded",
	},
	{
		rule: "a running download ends when Use is withdrawn",
		file: `${F}/transfer.ts`,
		find: 'abortWhenLost(files, "read", ended, ctx);',
		replace: "",
		tests: SERVER,
		fails: "the download ends",
	},
	{
		rule: "an upload ends when Use is withdrawn, landing nothing",
		file: `${F}/transfer.ts`,
		find: 'abortWhenLost(files, "read", ended, ctx);',
		replace: "",
		tests: UPLOAD,
		fails: "the upload goes on after Use was withdrawn",
	},
	{
		rule: "a failed upload removes its temp file",
		file: `${F}/upload.ts`,
		find: "const removed = await at.env.remove(temp, { force: true }, BACKGROUND_CONTEXT);",
		replace: "const removed = { ok: true } as const;",
		tests: UPLOAD,
		fails: "a temp file is left after a cut body",
	},
	{
		rule: "an upload's name is never a hidden folder's",
		file: `${F}/places.ts`,
		find: "if (hiddenIn(at, path)) throw hidden(path);\n\treturn { folder: real, path };",
		replace: "return { folder: real, path };",
		tests: UPLOAD,
		fails: "the data folder itself is no upload's name",
	},
	{
		rule: "an upload's name holds no `/` and never names `..`",
		file: `${F}/contract.ts`,
		find: '"^(?!\\\\.\\\\.?$)',
		replace: '"^',
		tests: UPLOAD,
		fails: "a name naming `..` is refused",
	},
	{
		rule: "an upload asks before it replaces a file of its name",
		file: `${F}/uploads.tsx`,
		find: 'else update(id, { kind: "asking" });',
		replace: "else await send(id, job);",
		tests: PANE,
		fails: 'dataset.filesUploadState === "asking"',
	},
	{
		rule: "a tool card's relative path is placed in the session's location",
		file: `${F}/spot.ts`,
		find: '[folder, spelled].join("/")',
		replace: '["", spelled].join("/")',
		tests: PANE,
		fails: "data-files-link",
	},
	{
		rule: "a download's address is signed in as the calling sign-in",
		file: `${F}/files-object.ts`,
		find: "signedUrl(signIns, ctx.principal, downloadPath(",
		replace: "signedUrl(signIns, _principal, downloadPath(",
		tests: SERVER,
		fails: "the address is the second sign-in's",
	},
	{
		rule: "Pi's data folder is hidden in macOS's Data-volume spelling too",
		file: `${F}/places.ts`,
		find: "? path.slice(DATA_VOLUME.length) : path;",
		replace: "? path : path;",
		tests: PLACES,
		fails: "the Data-volume spelling is hidden",
	},
	{
		rule: "a start with no location and no This device says so",
		file: `${F}/start.ts`,
		find: "return machine === undefined ? NONE :",
		replace: "return machine === undefined ? LOADING :",
		tests: PANE,
		fails: "No machine is available to you here.",
	},
	{
		rule: "a tool card's path is spelled as the coding tools read it",
		file: `${F}/spot.ts`,
		find: 'const named = spaced.startsWith("@") ? spaced.slice(1) : spaced;',
		replace: "const named = spaced;",
		tests: SPOT,
		fails: "a tool's `@` path",
	},
	{
		rule: "a cancelled upload lands nothing",
		file: `${F}/uploads.tsx`,
		find: "jobs.current.get(id)?.cancelled.abort();",
		replace: "",
		tests: PANE,
		fails: "a cancelled upload lands nothing",
	},
	{
		rule: "an upload has landed once renamed: a failing flush is reported, never refused",
		file: `${F}/upload.ts`,
		find: "if (!flushed.ok)\n\t\treportError(",
		replace: "if (!flushed.ok) must(flushed);\n\tif (false)\n\t\treportError(",
		tests: UPLOAD,
		fails: "flush failed",
	},
	{
		rule: "a temp file not removed is reported",
		file: `${F}/upload.ts`,
		find: "if (!removed.ok)\n\t\t\treportError(",
		replace: "if (false)\n\t\t\treportError(",
		tests: UPLOAD,
		fails: "a failed removal of the temp file is reported",
	},
	{
		rule: "an upload's temp name fits whatever the target's name",
		file: `${F}/upload.ts`,
		find: ".p4-upload-",
		// The temp file named after the target, as it once was (`$` apart: the source's template literal).
		replace: ".$" + "{target.path.slice(target.folder.length + 1)}.p4-upload-",
		tests: UPLOAD,
		fails: "a 255-byte name is taken",
	},
	{
		rule: "an upload's name holds no backslash",
		file: `${F}/contract.ts`,
		find: "[^/\\\\\\\\\\\\x00]",
		replace: "[^/\\\\x00]",
		tests: UPLOAD,
		fails: "a name with `\\` is refused",
	},
	{
		rule: "Use withdrawn while the machine is reached answers 403",
		file: `${F}/transfer.ts`,
		find: "if (lostUse) return refused(403);",
		replace: "",
		tests: TRANSFER,
		fails: "Use lost while connecting is refused",
	},
	{
		rule: "a machine that can't be reached answers 404",
		file: `${F}/transfer.ts`,
		find: 'if (isChordError(error) && error.code === "invalid") return refused(404);',
		replace: "",
		tests: TRANSFER,
		fails: "an unreachable machine is not found",
	},
	{
		rule: "an upload's limit is 2 GiB, not the default",
		file: `${F}/upload.ts`,
		find: "request.body(FILES_UPLOAD_MAX)",
		replace: "request.body()",
		tests: UPLOAD,
		fails: "a 2 MiB upload is taken",
	},
];

await mutate(MUTATIONS);
