# Radius

The Pi's sign-in to Radius: its models, its MCP server, its machines and remote access through Radius.

The Radius account's switches (`sync`, `models`, `tools`, `remote`) may come from `pi.json`, and a layer may lock them
(`kinds["pi.radius.account"]`; `account-lock.ts` checks every switch write at its commit). Their effects follow
`effectsOpen`: while a lock on the account is being applied or held closed, the sync makes, renames and deletes
nothing (`sync.ts`), the kept MCP server and models are neither made nor deleted (`kept-thing.ts`), remote access holds
no link (`remote.ts`), Radius's models refuse to authorize (also while `models` is off, `radius-models.ts`) and the
MCP sign-in source gives no address or token (also while `tools` is off, `mcp-sync.ts`); each acts again once the lock
is in force or gone.
