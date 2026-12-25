# Model tools

The agents' tools over the models their model providers offer beside chat models: `classify` asks a classifier model
questions about a state and images, `generate_images` makes images with an image model, and `models` lists the image
or classifier models the session's agents may use. This doc says how a place gives them, how to call them, and where
the images go.

## What it adds

- **Model tools** (kind `pi.model-tools.tools`): a configuration thing with two switches, `classifiers` (gives
  `classify`) and `images` (gives `generate_images`); `models` comes with either. One made where none is in effect
  starts with both on; one made over another (Override here) starts from its switches. Pi seeds one, both on, so every
  session has the tools unless a place hides it or a nearer one switches them off; a person makes one at a place
  (Editor; an agent needs Admin) to override it there. One per place.
- **The three tools**, behind code mode, named under the kind's namespace: `pi__model_tools__tools__classify`,
  `pi__model_tools__tools__generate_images`, `pi__model_tools__tools__models`.
- **Tool cards** in the transcript for the three ("Classifying", "Generating images", "Listing models").

## For agents

`pi__model_tools__tools`, given while model tools are in effect at your session (Use, Viewer) and by their switches:

- `models({ type, query? })`: the image or classifier models (`type`: `image` or `classifier`) this session's agents may
  use, grouped by model provider: each provider's id (`provider`) and names, and its models (`model`, `name`, `input`,
  an image model's `output`). `query` filters by provider and model name, each word a prefix.
- `classify({ provider, model, state, images?, questions })`: asks a classifier (decision) model questions about
  `state` (any JSON object) and `images` (image blocks; only for a model whose `input` has `image`). Each question by
  its id: `{ type: "choice", instructions, criteria: { <label>: <meaning> } }`, `{ type: "score", instructions,
  criteria: [<lowest level>, ..., <highest>] }` or `{ type: "bool", instructions, criteria: { true, false } }`. Answers
  `{ provider, model, answers, stopReason, errorMessage? }`: a choice with its probabilities and confidence, a score
  (the expected level index) with its confidence, a bool's probability of `true`. One call per item to classify
  several (`Promise.all`).
- `generate_images({ provider, model, input, aspectRatio?, size?, name? })`: images from an image model. `input` is text
  blocks (the prompt) plus image blocks to edit or use as references; `aspectRatio` (`"1:1"`, `"16:9"`) and `size`
  (`"1K"`, `"2K"`, `"4K"`) go to the provider unchanged; `name` names the files. Answers `{ provider, model, output,
  images, stopReason, errorMessage? }`.

The switches themselves, in the same namespace:

- `make({ workspace?, disabled? })`: model tools in your session, or in a place (`workspace` from
  `pi__things__workspace__workspaces`), starting from those in effect there; agents need Admin where it goes. Answers
  `{ thing, applies }` (`in-effect`, `overridden`, `not-yet` or `elsewhere`, as the coding tools' make).
- `config({ thing })`: which switches are off (`classifiers`, `images`, `manage`) (Read, Viewer). Answers
  `{ disabled }`.
- `switch({ thing, tool, on })`: `classifiers` or `images` on or off, the other kept (Edit: Admin for agents).
  `tool: "manage"` is the switch of these tools themselves: off where the model tools are in effect, the agents there
  don't get `make`, `config` and `switch` (a call is refused) until a person switches it on again.

A tool names a model by its model provider (the thing's id) and its id there, as `models` answers them. Arguments and
answers are pi-coding-agent's code mode `models.classify()` and `models.generateImages()`. Both answer the result with
its `stopReason` and `errorMessage`: a provider's error is no throw, so check `stopReason`. A generated image comes back
as its block in `output`: show it with `image(block)` (the model sees it, and code mode saves it) and never print its
`data`; pass it to `classify` as it is. A picture on the machine comes in through `tools.read()`.

```ts
const [{ provider, models }] = await tools.pi__model_tools__tools__models({ type: "image" });
const made = await tools.pi__model_tools__tools__generate_images({
  provider, model: models[0].model, input: [{ type: "text", text: "a lighthouse at dusk" }], aspectRatio: "16:9",
});
if (made.stopReason !== "stop") return made.errorMessage;
for (const block of made.output) if (block.type === "image") image(block);
return made.images; // [{ path, mimeType }]
```

## For people

Model tools show in a place's Settings: a note and two switches, "Classify" (answers questions about text and images
with a classifier model) and "Generate images" (writes the images an image model makes to the session's machine), then
"Agents in here can change this" (`manage`: off, the agents there don't get make, config and switch). Each flip saves at once. Override here makes a place's own; Disable here on the one from above leaves the agents there and
below with no model tools.

## Rules

- **Ticks:** Read (Viewer) shows the switches; Use (agents, Viewer) gives the tools switched on; Edit (people at
  Editor, agents at Admin) flips them.
- **The provider's credential, never the tool's own.** The call goes through the harness's `Models` with the provider's
  own credential, as a chat request does (the providers plugin's `TypedModels` fetches the model for the call, under
  the same Use rule as the session's chat models): never through a provider of the tool's own, never a script's own
  address or headers.
- **Images land on the machine.** Each generated image is also written to the session's uploads folder on the machine
  its conversation works on (`<uploads>/<session>`, the machine's uploads folder named by the environments plugin's
  `MachineUploads`), each under a name no other takes; `images` answers their paths. `generate_images` needs a machine,
  can take minutes (give the script a `timeout_ms`), and is never run again after a restart (it is paid: a restart
  answers `interrupted`).
- **Switched off means refused:** a tool switched off leaves the agents' next request, and a call emitted before that
  is refused; a call already running finishes.
- Image and classifier models are listed apart from chat models: never in a model picker or in
  `pi__providers__model_provider__models`.

## More

`pi:target-api` ("Built-in kinds an app makes"), `pi:harness`. Related: `pi.providers` (where the models come from:
its Rules, "Image and classifier models"), `pi.tools` (the same switches over the coding tools), `pi.environments` (the
machine and its uploads folder).
