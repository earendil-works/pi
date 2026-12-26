# Scratch

A scratch folder per session on the server's disk, a cache its tools could fill, removed once the session is archived or
removed: a handler of workspace changes (`WorkspaceChanges`), and at each start a pass over the folders left from
sessions that went while the plugin was off (`Things.archivedOf`).
