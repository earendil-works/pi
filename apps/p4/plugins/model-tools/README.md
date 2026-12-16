# Model tools

The agents' tools over the models their model providers offer beside chat models: `classify` asks a classifier model
questions about a state and images, `generate_images` makes images with an image model and writes them to the
session's uploads folder on the machine its conversation works on (`<uploads>/<session>`, the machine's uploads folder
named by the environments plugin's `MachineUploads`), and `models` lists the image or classifier models the session's
agents may use. All three are behind code mode, named under the kind's
namespace (`pi__model_tools__tools__classify`, `__generate_images`, `__models`).

A model tools thing (`pi.model-tools.tools`) gives them: two switches, `classifiers` (`classify`) and `images`
(`generate_images`), `models` with either; a new one starts with both on. Pi ships none: a person makes one at a place
(Editor; an agent needs Admin), and the agents at and below it get the tools switched on; a nearer one overrides it.

A tool names a model by its model provider (the thing's id) and its id there, as `models` answers them. Their
arguments and answers are pi-coding-agent's code mode `models.classify()` and `models.generateImages()`: `classify`
takes `state`, `images` (image blocks) and `questions`; `generate_images` takes `input` (text and image blocks),
`aspectRatio` and `size`; both answer the result with its `stopReason` and `errorMessage` (a provider's error is no
throw). A generated image comes back as its block in `output`: a script shows it with `image(block)` (the model sees
it, and code mode saves it), and passes it to `classify` as it is; a picture on the machine comes in through
`tools.read()`. Each generated image is also written to the session's uploads folder (`images`: their paths).

The call goes through the harness's `Models` with the provider's own credential, as a chat request does (the providers
plugin's `TypedModels` fetches the model for the call, under the same Use rule as the session's chat models): never
through a provider of the tool's own. `generate_images` needs a machine, and is never run again after a restart (it is
paid).
