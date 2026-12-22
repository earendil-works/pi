# Secrets

Keeps encrypted values for things on this Pi: a model provider's credential, an MCP server's sign-in, the Pi's sign-in
to Radius. The file vault is the default; on a macOS server the owner can move the vault key to macOS Keychain from
**Settings → Things → Vault**. Pi does not include vault keys in backups, so this doc also says what to keep for a
restore.

## What it adds

- **Built-in key vault** (kind `pi.secrets.file`): Pi's fixed vault at Global, seeded. Its key is in a protected file
  outside Pi's data directory and its backups (beside it, `.<data folder>.secrets-key-<hash>/key`). Nobody makes one by
  hand: a migration to a file vault makes a new one.
- **macOS Keychain vault** (kind `pi.secrets.macos-keychain`): keeps its key in the server user's Keychain. Made only
  by a migration from Vault settings, on a macOS server.
- **The vault interface** (`pi.secrets.vault`): what every vault kind implements, so a plugin can offer a vault of its
  own ("Create a compatible vault plugin and reload this Pi to see it here.").
- **Vault** (kind `pi.secrets.settings`): the fixed thing at Global that opens the owner's Vault settings.
- **Recovery key**: the built-in file vault's key as text, shown to the owner in Backup Settings while backups are on.

A vault keeps one encryption key, never the values: the values are encrypted (AES-256-GCM) in the plugin's own store,
each bound to one thing and gone with it. One vault is active for the whole Pi; plugins choose none.

## For agents

Agents never get a stored value: a worker can't reach the secrets, and no credential, token, ciphertext or key reaches
a page, a tool result, a prompt, a transcript or a model's context. Server code of a plugin reads a value only to build
one request's authorization.

## For people

- **Settings → Things → Vault** (the owner only): the current vault ("File vault" or "macOS Keychain", or a plugin's),
  the vaults it can move to, and "Saved secrets": every thing holding a secret, with its kind and a link to its
  settings, read without decrypting anything.
  - **Migrate vault** to another kind: Pi makes a new key in the destination and re-encrypts every saved secret.
  - **Rotate key**: choosing the current kind makes a new key and re-encrypts.
  - An interrupted change shows "Resume migration" and "Cancel migration".
  - After a move to or a rotation of a file vault, "Save your new recovery key" shows the new key once (Reveal key):
    save it before closing. Backups made before the change still need their original recovery key.
  - On macOS, "If macOS asks for access, respond on the Mac running Pi."
- **Recovery key** (the owner only), in Backup Settings while backups are on, beside the note to keep it: opens a
  sheet with the key, grouped for reading, and Copy. The key is read from the server as the sheet opens and never kept
  in the page.
- **Restoring a backup on a new Pi** asks for the recovery key on its restore card; the restore checks it before the
  restart.

## Rules

- **Backups carry no keys.** A backup holds the encrypted values and the keys' fingerprints. Restoring saved secrets
  needs the original keys: keep a file vault's recovery key, or keep the original Keychain items readable by the macOS
  account that runs the restored Pi. A backup taken during a migration can need both the source and the destination
  keys. A migration never deletes old keys.
- **Restore needs the file vault:** "Finish any vault change and switch this Pi to File vault before restoring a
  backup."
- **A vault with its own key has no recovery key** (a Keychain vault, or a plugin's): "This Pi's logins are in a vault
  that keeps its own key, so there's no recovery key to show."
- **The recovery key** is the file vault's 32 key bytes in Crockford base32, groups of four joined by `-`; as typed,
  separators, spaces and case are ignored, I and L read as 1, O as 0.
- **The key file** is protected by the system: on Linux and macOS its folder is the server user's with mode 0700 and
  the file 0600 or 0400, anything else refused. Keychain access goes through macOS's `security` helper at each load;
  Pi keeps no key cache.
- **A value that can't be read** (its key missing, its item gone) fails closed with a plain error ("The saved secret can
  no longer be unlocked."); its thing asks to sign in again.

Planned: on Windows the built-in key vault works with its key unencrypted, protected only by the profile's access list
(Pi Roam on Windows is in progress, [ERNDL-1059 Platform hardening of the command channel: Windows named pipes, the
takeover guard](https://linear.app/earendil/issue/ERNDL-1059)); a key wrapped by the system or an access list Pi sets
and checks is later work.

## More

`pi:target-api` ("15. Secrets: the vault"). Related: `pi.backup` (backups and restore),
`pi.providers`, `pi.mcp`, `pi.radius` (the things whose credentials live here).
