# Files

A machine's files from a session: the Files pane browses them, the File pane shows one, downloads and uploads go
through the browser, the composer attaches files and mentions them with `@`, and paths in the agents' answers link
to the file. Who may reach a machine's files follows the machine: a person needs Use on it there.

## What it adds
- **Files pane** (a session side entry, `pi.files.pane`): one machine's folders and files, starting where the
  session's conversation works (else This device's home). Opened from a pane's "+" menu, Browse files, or a folder's
  chip.
- **File pane** (a session side entry, `pi.files.file`): one file shown by its viewers, a tab per file grouped beside
  the chat. Opened by what opens a file (the Files pane, a file's chip, a path an answer names), never by a toggle.
- **File viewers**: Source (the text), Rendered (Markdown), Picture, Sound, Video, PDF and Page (an HTML file in a
  sandboxed frame, its scripts off). Other plugins add their own (`FileViewers`).
- **File mentions** (mention type `pi.files.file`): a file or a folder by its machine and full path, found with `@` in
  the composer, sent as a chip, read for the agents.
- **Attachments**: files from the browser attached in a session's composer upload to the session's uploads folder on
  the machine the conversation works on, and are sent as file mentions.
- **Folder and file pickers** (`FolderPicker`, `FilePicker`): a machine browsed in a sheet, offered to other plugins'
  pages to pick a path on it.

The plugin has no thing kind and no ticks of its own: every use is checked by the machine rule.

## For agents
No tools: the agents read and write files with the coding tools. What reaches them from this plugin is a person's file
mention, expanded into the message:
- On the machine the conversation's tools run on, it is read as the tools would read it.
- On another machine the agents work on, it is read there, with a note that it lives on another machine and that
  `pi__sessions__session__configure` moves the conversation's location there to use the tools on it.
- On a machine the agents may not work on (a person can give them Work there), it comes with its machine and path and
  no content, saying why.

A file a person attached lands in `<uploads>/<session>/` on the conversation's machine (the machine's uploads folder;
on macOS `~/Library/Application Support/Pi/uploads`), under a name with a short random prefix, and reaches the agents
as a mention of that path.

## For people
- **The Files pane**: the current folder and, where it fits, a shortcut to its parent. The folder icon opens the full
  path and a menu of parent folders, nearest first. On a desktop, folders expand in a tree; on a phone, one folder
  opens at a time. A tap opens a file in the File pane's pending tab (in italics: the next file takes its place), a
  double-click keeps it. Large folders show 200 entries at first, More adds as many.
- **Uploads**: drop files from the device onto a folder's row or the tree's free space (desktop), or a folder's
  "Upload here…". If the name is already there, choose Replace on the upload card to overwrite the file or × to cancel.
  A failed upload offers Retry.
- **Hidden files**: dotfiles (but a project's own, such as `.gitignore`, `.env`, `.github/`) and a desktop's junk
  (`Thumbs.db`, `desktop.ini`) are left out until "Show hidden files" in the "…" menu at the crumbs: one choice per
  device for the panes and the pickers.
- **The File pane**: the file shown whole, its size and type at the foot, Download, and the "…" menu (Show in Files,
  Copy path). When several viewers are available, press the current viewer's name to open "Show as". A file opened at
  a line has the line marked and in sight.
- **The composer**: `@` finds files and folders below where the session works (a path-shaped query, `~/…`, `../…` or one
  holding a `/`, completes a folder at a time, as a shell does); Attach, a drop or a paste uploads files from the
  browser (at most 25 MB each). A sent chip opens its file in the File pane, a folder's in the Files pane; a picture's
  shows full screen. Before a session exists, the start screen finds files where its session will work.
- **Links in the transcript**: a path an answer writes in backticks is a chip, and a path at a line in a step's output
  a link, drawn from the path's form alone; a press asks the machine and opens the file (a folder's chip the Files
  pane). A path naming nothing there is searched for below the session's folder: the one entry ending in it opens,
  several are offered in a popover, none is said there and the chip or link stays. A diff's line numbers open the file
  at that line.

## Rules
- The machine rule: a person needs Use on the machine in the session's workspace (live: Use taken away ends the hold
  and cuts a transfer under way). Without it, the panes show the refusal and `@` finds nothing there.
- A file opens as text up to 1 MiB of UTF-8; past that, or not text, it is downloaded or shown by a viewer for its
  bytes. An upload is at most 2 GiB and lands whole, replacing a file of its name; a cut upload lands nothing.
- A download address is signed for that file only, for one request within 60 s, or for every request within an hour
  or a day (a sound or a video seeking). A download is an attachment: it never runs on Pi's origin.
- The panes read a folder once while it shows, and again after an upload landed in it or on Retry: a change made
  otherwise shows at the next read. Entries the machine names but can't read (the files Windows holds in `C:\`) are
  left out and counted ("2 entries here can't be read."); `@` never offers them.
- Any folder the machine's connection reaches can be browsed, Pi's own data folder too.

## More
`pi:target-api` ("Mentions" and "Mentions on the page": the `file` mention type; "18. Reusing built-ins":
`FileViewers`, `FileTypes`, the pickers), `pi:recipes` ("I want files of a type shown my way"), `pi:sessions` ("The
transcript": attachments and chips). Related plugins: `pi.environments` (machines, the machine rule), `pi.terminals`,
`pi.mentions`, `pi.transcript`.
