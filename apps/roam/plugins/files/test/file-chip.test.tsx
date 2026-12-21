// A file mention's chip (`file-chip.tsx`) on page stand-ins, in the files plugin's composer world
// (`composer-stand-ins.tsx`): its place reads "Upload" for a file right in a place's uploads folder (a Windows
// machine's too; another place's, as a start screen's upload is in the session made from it; shown outside a session),
// and for no other path: that folder itself, a folder in it, a file deeper in it, each its path alone, no machine. What the chip draws, is read aloud
// and gives a copy is the browser's (`file-mention-web.test.ts`, the transcript's `attach.test.ts`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { ChipTooltipProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { cloneElement } from "react";
import { SESSION, SESSION_PLACE } from "../../../test/mentions-stand-ins.ts";
import { FileChip } from "../file-chip.tsx";
import { filesComposer, MACHINE } from "./composer-stand-ins.tsx";
import { FakeFiles } from "./files-stand-in.ts";

const HOME = "/home/anna";

/** The machine's uploads folder (Linux's). */
const UPLOADS_FOLDER = `${HOME}/.local/share/pi/uploads`;

/** The session's folder in it. */
const UPLOADS = `${UPLOADS_FOLDER}/${SESSION}`;

/** Another session's. */
const OTHER: SessionId = ids.session("other");

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The chips' tooltip: none, the root as it is. */
function Untipped({ render, children }: ChipTooltipProps) {
	return cloneElement(render, undefined, children);
}

/** A chip of `path` said `label`, where `where` says, marked `name` for the case to find it. */
function Case(props: {
	readonly name: string;
	readonly path: string;
	readonly label: string;
	readonly where: MentionWhere;
}) {
	return (
		<span data-case={props.name}>
			<FileChip
				label={props.label}
				outcome={undefined}
				place="transcript"
				subject={{ machine: MACHINE, path: props.path }}
				where={props.where}
				WithTooltip={Untipped}
			/>
		</span>
	);
}

/** The place case `name`'s chip shows (none: `undefined`). */
const placeOf = (name: string) =>
	document.querySelector(`[data-case="${name}"] [data-file-chip="place"]`)?.textContent ?? undefined;

describe("a file mention's chip", () => {
	it('reads "Upload" only for a file right in a place\'s uploads folder', async () => {
		const opened = await filesComposer(
			DESKTOP,
			new FakeFiles(HOME, {}),
			{ kind: "session", folder: HOME },
			context,
			(each) => {
				page = each;
			},
		);
		const session: MentionWhere = { workspace: SESSION_PLACE, session: SESSION };
		opened.page.render(
			<>
				<Case label="crash.log" name="upload" path={`${UPLOADS}/3fa9c21b-crash.log`} where={session} />
				<Case
					label="crash.log"
					name="windows"
					path={`C:\\Users\\anna\\AppData\\Local\\Pi\\uploads\\${SESSION}\\3fa9c21b-crash.log`}
					where={session}
				/>
				<Case
					label="crash.log"
					name="macos"
					path={`/Users/anna/Library/Application Support/Pi/uploads/${SESSION}/3fa9c21b-crash.log`}
					where={session}
				/>
				<Case label={`~/.local/share/pi/uploads/${SESSION}/`} name="folder" path={UPLOADS} where={session} />
				<Case label="logs/" name="inner" path={`${UPLOADS}/logs`} where={session} />
				<Case label="logs/a.log" name="deeper" path={`${UPLOADS}/logs/a.log`} where={session} />
				<Case
					label="crash.log"
					name="other"
					path={`${UPLOADS_FOLDER}/${OTHER}/3fa9c21b-crash.log`}
					where={session}
				/>
				<Case
					label="crash.log"
					name="outside"
					path={`${UPLOADS}/3fa9c21b-crash.log`}
					where={{ workspace: SESSION_PLACE }}
				/>
			</>,
		);
		await waitFor(() => assert.equal(placeOf("upload"), "Upload", "a landed upload's place"));
		for (const name of ["windows", "macos", "other", "outside"])
			assert.equal(placeOf(name), "Upload", `${name}: an upload`);
		for (const name of ["folder", "inner", "deeper"]) assert.equal(placeOf(name), undefined, `${name}: no place`);
		assert.deepEqual(
			["inner", "deeper"].map(
				(name) => document.querySelector(`[data-case="${name}"] [data-file-chip="name"]`)?.textContent,
			),
			["logs/", "logs/a.log"],
			"any other chip reads its path as its label says it, no machine",
		);
		assert.equal(
			document.querySelector('[data-case="upload"] [data-file-chip="name"]')?.textContent,
			"crash.log",
			"an upload's name as the person named it",
		);
	});
});
