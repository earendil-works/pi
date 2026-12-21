// The model tools' tools on a session's worker, behind code mode: `models` (the image or classifier models the session's
// agents may use), `classify` (a classifier model's answers) and `generate_images` (an image model's images, written to
// the session's machine). A model is named by its model provider (its thing's id) and its id, as `models` answers them,
// and called through the harness's `Models` once the providers plugin fetched it for the call (`TypedModels`): never a
// provider of the tool's own, never a script's own address or headers, so a credential goes only where its provider
// sends it. Arguments and answers are pi-coding-agent's code mode `models.classify()` and `models.generateImages()`
// (its `docs/codemode.md`, "Models"): the classifier context's fields, an images context's `input` blocks and options;
// the result with its `stopReason` and `errorMessage`, never thrown for a provider's error (a script checks it), its
// usage counted. A generated image comes back as its block in `output`, which a script shows with `image(block)`, as
// a read picture's block goes into `classify`'s `images`: no bytes go through a command's output (cut, so broken).
//
// `generate_images` runs only where the conversation works on a machine (`api.env`), and never again after a restart
// (its replay is unsafe: a restart answers `interrupted`, so no image is paid for twice). Its images also land in the
// session's folder in the machine's uploads folder (`<uploads>/<session>`, as a composer's uploads), each under a name
// no other takes, their paths answered beside the blocks.

import {
	agentTool,
	arr,
	type Context,
	described,
	type JsonObject,
	lit,
	map,
	num,
	obj,
	oneOf,
	opt,
	PluginError,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId, TypedModelType, TypedProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type {
	ExecutionEnv,
	ImageContent,
	ImagesOutputContent,
	ToolOutcome,
	Usage,
} from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import type { TypedModelAccess } from "@earendil-works/pi-roam/v1/worker/providers";
import { ModelToolsKind } from "./contract.ts";
import { savedImages } from "./image-files.ts";
import { modelToolsPlugin } from "./plugin.ts";

/**
 * What the tools read of the session: its image and classifier models, its id (its folder's name in the uploads
 * folder), and the uploads folder on the machine of an environment (`MachineUploads`).
 */
export type ModelCallSource = {
	readonly typed: () => TypedModelAccess | undefined;
	readonly session: string;
	readonly uploads: (env: ExecutionEnv, context: Context) => Promise<string>;
};

/** The model tools' tools over `source`, each by the switch that gives it (`models` by either). */
export function modelCalls(source: ModelCallSource): {
	readonly models: CodeModeTool;
	readonly classify: CodeModeTool;
	readonly images: CodeModeTool;
} {
	return { models: modelsTool(source), classify: classifyTool(source), images: imagesTool(source) };
}

/** A model as a tool names it: its model provider and its id there. */
const ModelRef = {
	provider: described(ProviderId, "The model provider's id, as `models` answers it."),
	model: described(ModelId, "The model's id at that provider, as `models` answers it."),
};

/** An image block: base64 data and its type (as `read` answers one for a picture, and `generate_images` its images). */
const ImageBlock = obj({ type: lit("image"), data: str(), mimeType: str({ max: 100 }) });

/** A text block. */
const TextBlock = obj({ type: lit("text"), text: str() });

/** `models`: the image or classifier models of the session's model providers. */
function modelsTool(source: ModelCallSource) {
	return defineTool({
		name: agentTool(ModelToolsKind.name, "models"),
		description:
			"The image or classifier models this session's agents may use (`type`), grouped by model provider: each " +
			"provider's id (`provider`) and names, and its models (`model`, `name`, `input`, an image model's `output`). " +
			"`query` filters by provider and model name, each word a prefix.",
		parameters: obj({ type: TypedModelType, query: opt(str({ max: 200 })) }),
		structuredOutputSchema: arr(TypedProviderRows),
		replay: "safe",
		execute: async ({ type, query }, _api, context) => answered(await access(source).list(type, query, context)),
	});
}

/** A classifier question: a choice among labels, a score on levels (lowest first), or a yes-or-no. */
const Question = union([
	obj({
		type: lit("choice"),
		instructions: str(),
		criteria: described(map(str()), "Each label with its meaning."),
	}),
	obj({
		type: lit("score"),
		instructions: str(),
		criteria: described(arr(str(), { min: 1 }), "The levels, lowest first."),
	}),
	obj({ type: lit("bool"), instructions: str(), criteria: obj({ true: str(), false: str() }) }),
]);

/** One answer of a classifier, by its question's type (pi-ai's `ClassifierAnswer`). */
const Answer = union([
	obj({ type: lit("choice"), choice: str(), probabilities: map(num()), confidence: num() }),
	obj({ type: lit("score"), score: num(), confidence: num() }),
	obj({ type: lit("bool"), probability: num() }),
]);

/** How a model call ended: done, failed (with why), or stopped. */
const StopReason = oneOf("stop", "error", "aborted");

/** `classify`'s answer (pi-ai's `ClassifierResult`, as code mode gives it): each question's answer, how it ended. */
const Classified = obj({
	provider: str(),
	model: str(),
	answers: map(Answer),
	stopReason: StopReason,
	errorMessage: opt(str()),
});

/** `classify`: a classifier model's answers to questions about a state (and images, for a model taking them). */
function classifyTool(source: ModelCallSource) {
	return defineTool({
		name: agentTool(ModelToolsKind.name, "classify"),
		description:
			"Asks a classifier (decision) model (`provider`, `model`, from `models` with type `classifier`) questions " +
			"about `state` (any JSON object) and `images` (image blocks: `tools.read()` gives a picture's, " +
			"`generate_images` its images'; only for a model whose `input` has `image`). One call answers every question, " +
			'by its id: `{ type: "choice", instructions, criteria: { <label>: <meaning> } }`, `{ type: "score", ' +
			'instructions, criteria: [<lowest level>, ..., <highest level>] }` or `{ type: "bool", instructions, ' +
			"criteria: { true, false } }`. Answers `{ provider, model, answers: { <id>: ... }, stopReason, errorMessage? }`: " +
			"a choice with its probabilities and confidence, a score (the expected level index, 0 to `criteria.length - " +
			"1`) with its confidence, a bool's probability of `true`. A provider's error is no throw: check `stopReason`. " +
			"Classify several items with one call per item (`Promise.all`).",
		parameters: obj({
			...ModelRef,
			state: described(map(unknown()), "What to judge: any JSON object."),
			images: opt(arr(ImageBlock, { max: 16 })),
			questions: described(map(Question), "The questions, by their ids."),
		}),
		structuredOutputSchema: Classified,
		replay: "safe",
		execute: async ({ provider, model, state, images, questions }, api, context) => {
			const found = await access(source).model(provider, model, "classifier", context);
			const result = await api.models.classify(
				found,
				// A JSON object: the parameters' schema checked it at the trust boundary (the call's arguments).
				{ state: state as JsonObject, questions, ...(images === undefined ? {} : { images }) },
				signalOf(context),
			);
			const value: Static<typeof Classified> = {
				provider,
				model,
				// pi-ai's answers, each of a question's type: `Answer` names them field by field.
				answers: result.answers,
				stopReason: result.stopReason,
				...(result.errorMessage === undefined ? {} : { errorMessage: result.errorMessage }),
			};
			return ended(result, value);
		},
	});
}

/** One image `generate_images` wrote: its full path on the session's machine and its type. */
const SavedImage = obj({ path: str(), mimeType: str() });

/**
 * `generate_images`' answer (pi-ai's `AssistantImages`, as code mode gives it): the model's output blocks, the images
 * written (`images`, the output's image blocks in order), how it ended and why it failed.
 */
const Generated = obj({
	provider: str(),
	model: str(),
	output: arr(union([TextBlock, ImageBlock])),
	images: arr(SavedImage),
	stopReason: StopReason,
	errorMessage: opt(str()),
});

/**
 * A generation's subject, for a script's list of its calls: the images it wrote (`{ images: [{ path, mimeType }] }`,
 * from its answer; none for one that failed or was stopped), so its card shows them after the script settled.
 */
function writtenImages(_args: object, outcome: ToolOutcome | undefined): JsonObject {
	const answer = outcome?.structuredOutput;
	// The tool's own answer (`Generated`), as Durable kept it.
	const images = answer !== null && typeof answer === "object" && !Array.isArray(answer) ? answer.images : undefined;
	return Array.isArray(images) ? { images } : {};
}

/** `generate_images`: an image model's images for a prompt, shown by a script and written to the session's machine. */
function imagesTool(source: ModelCallSource) {
	return defineTool({
		name: agentTool(ModelToolsKind.name, "generate-images"),
		description:
			"Generates images with an image model (`provider`, `model`, from `models` with type `image`) from `input`: " +
			'the prompt as text blocks (`{ type: "text", text }`), plus image blocks to edit or use as references ' +
			'(`tools.read()` gives a picture\'s; only for a model whose `input` has `image`). `aspectRatio` ("1:1", ' +
			'"16:9") and `size` ("1K", "2K", "4K") go to the provider unchanged. Answers `{ provider, model, output, ' +
			"images, stopReason, errorMessage? }`: show each image block of `output` with `image(block)` (pass it to " +
			"`classify`'s `images` as it is) and never print its `data`; `images` lists where each was also written " +
			"(`{ path, mimeType }`, the session's uploads folder on the conversation's machine, named after `name`). A " +
			"provider's error is no throw: check `stopReason`. Needs a machine; can take minutes (`timeout_ms`); paid: " +
			"never retried after a restart.",
		parameters: obj({
			...ModelRef,
			input: described(arr(union([TextBlock, ImageBlock]), { min: 1, max: 32 }), "Text and image blocks."),
			aspectRatio: opt(str({ max: 20 })),
			size: opt(str({ max: 20 })),
			name: opt(described(str({ min: 1, max: 100, pattern: NAME_PATTERN }), "The files' name, without extension.")),
		}),
		structuredOutputSchema: Generated,
		subject: writtenImages,
		execute: async ({ provider, model, input, aspectRatio, size, name }, api, context) => {
			const env = api.env;
			if (env === undefined) throw noMachine();
			const found = await access(source).model(provider, model, "image", context);
			const result = await api.models.generateImages(
				found,
				{ input },
				{
					...signalOf(context),
					...(aspectRatio === undefined ? {} : { aspectRatio }),
					...(size === undefined ? {} : { size }),
				},
			);
			const pictures = result.output.filter(isImage);
			const images =
				result.stopReason === "stop" && pictures.length > 0
					? await savedImages(
							env,
							await source.uploads(env, context),
							source.session,
							name ?? "image",
							pictures,
							context,
						)
					: [];
			return ended(result, {
				provider,
				model,
				output: result.output.map(blockOf),
				images,
				stopReason: result.stopReason,
				...(result.errorMessage === undefined ? {} : { errorMessage: result.errorMessage }),
			});
		},
	});
}

/** A name a file may start with: letters, digits, `.`, `_` and `-`, never a dot first. */
const NAME_PATTERN = "^[A-Za-z0-9_][A-Za-z0-9._-]*$";

/** `part` of an image model's output as a plain block (no field pi-ai adds beside the block's own). */
function blockOf(part: ImagesOutputContent): Static<typeof TextBlock> | Static<typeof ImageBlock> {
	return part.type === "image"
		? { type: "image", data: part.data, mimeType: part.mimeType }
		: { type: "text", text: part.text };
}

/** Whether `part` of an image model's output is an image. */
function isImage(part: ImagesOutputContent): part is ImageContent {
	return part.type === "image";
}

/**
 * A model call's result as the tool answers it: `value` for the script, never an error (code mode's `models.*` throws
 * none for a provider's error: the script reads `stopReason`); for the nested call's line its value without image data
 * (an image block's base64 is no text), and its usage, which the harness counts.
 */
function ended<V extends Static<typeof Classified> | Static<typeof Generated>>(
	result: { readonly usage?: Usage },
	value: V,
) {
	const line = JSON.stringify(value, (key, field) => (key === "data" && typeof field === "string" ? "…" : field));
	return {
		output: [{ type: "text" as const, text: line }],
		structuredOutput: value,
		...(result.usage === undefined ? {} : { usage: result.usage }),
	};
}

/** The session's image and classifier models; refused while the providers plugin's part isn't up. */
function access(source: ModelCallSource): TypedModelAccess {
	const typed = source.typed();
	if (typed === undefined)
		throw new PluginError(modelToolsPlugin.id("no-models"), "model-tools: the session's models are not loaded here");
	return typed;
}

/** A call's options carrying `context`'s abort. */
function signalOf(context: Context): { signal?: AbortSignal } {
	return context.abortSignal === undefined ? {} : { signal: context.abortSignal };
}

/** The refusal of `generate_images` where the conversation works on no machine. */
function noMachine(): PluginError {
	return new PluginError(
		modelToolsPlugin.id("no-machine"),
		"model-tools: generate_images writes its images to the machine the conversation works on, and it works on none",
	);
}
