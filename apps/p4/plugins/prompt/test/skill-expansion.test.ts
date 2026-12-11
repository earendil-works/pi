// The skill mention type on the session's worker (`skill-expansion.ts`) through a real session (`testHarness`), working
// on This device in a folder of This device's home, a send's mentions expanded as the mentions plugin expands them.
// Pins: a mentioned skill expands to pi's skill block (its name, its file, the folder its references are relative to,
// its text without frontmatter); a skill kept from the model's list expands too; a name not found where the
// conversation works is unavailable, saying so.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type EpochMs, type FolderPath, until } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ExpandedMention } from "@earendil-works/p4/v1/harness";
import { OneThing } from "@earendil-works/p4/v1/server";
import {
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { Expansion } from "@earendil-works/p4/v1/worker/mentions";
import { within } from "../../../test/until.ts";
import { NOT_FOUND } from "../skill-expansion.ts";
import { SkillMention } from "../skill-mention.ts";

/** The prompt plugin's folder, the environments plugin's and the mentions plugin's: the session's worker facets. */
const PROMPT = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));
const MENTIONS = fileURLToPath(new URL("../../mentions/", import.meta.url));

let t: TestServer | undefined;
let h: TestHarness | undefined;
/** The session's working folder, in This device's home. */
let work: string;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	work = join(t.home, "work");
	await mkdir(work);
	const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
	// This device's one thing is a machine.
	const machine = (await until(one.thing, (thing) => thing !== "", within("This device", context))) as MachineId;
	h = await testHarness(
		t,
		{ plugins: [PROMPT, ENVIRONMENTS, MENTIONS], location: { machine, folder: work as FolderPath } },
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		h = undefined;
		t = undefined;
	}
});

/** Writes skill `name` in the working folder's `.pi/skills` with `frontmatter`'s lines and `body`; its file's path. */
async function putSkill(name: string, frontmatter: string, body = "Do it.\n"): Promise<string> {
	const path = join(work, ".pi/skills", name, "SKILL.md");
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, `---\n${frontmatter}\n---\n${body}`);
	return path;
}

/** Skill `name` mentioned as "@<name>", expanded on the session's worker as a send expands it. */
async function expanded(name: string): Promise<ExpandedMention> {
	await h!.harness(context);
	const {
		mentions: [mention],
	} = await h!.host.root(
		async (ctx) =>
			(await ctx.get(Expansion, {})).expand(
				{
					conversation: ROOT_CONVERSATION,
					text: `@${name}`,
					mentions: [{ type: SkillMention.name, subject: { name }, label: name, at: 0, end: name.length + 1 }],
					deadline: (Date.now() + 30_000) as EpochMs,
				},
				ctx,
			),
		context,
	);
	return mention!;
}

/** An expansion's text. */
const textOf = (mention: ExpandedMention) =>
	mention.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");

describe("a mentioned skill", () => {
	it("expands to pi's skill block: its name, its file, where its references are, its text", async () => {
		const path = await putSkill("review", "description: Reviews code.", "# Review\nRead the diff.\n");
		const mention = await expanded("review");
		assert.equal(mention.mention.outcome, "expanded");
		assert.match(
			textOf(mention),
			new RegExp(
				`<skill name="review" location="${path}">\\nReferences are relative to ${dirname(path)}\\.\\n\\n# Review\\nRead the diff\\.\\n</skill>`,
			),
		);
	});

	it("expands a skill kept from the model's list too", async () => {
		await putSkill("deploy", "description: Deploys.\ndisable-model-invocation: true", "Ship it.\n");
		assert.match(textOf(await expanded("deploy")), /<skill name="deploy"[^>]*>[\s\S]*Ship it\./);
	});

	it("is unavailable when no skill of its name is found where the conversation works, saying so", async () => {
		await putSkill("review", "description: Reviews code.");
		const mention = await expanded("nope");
		assert.equal(mention.mention.outcome, "unavailable");
		assert.match(textOf(mention), new RegExp(NOT_FOUND));
	});
});
