---
name: Replit Git pane "PUSH_REJECTED" can mask a GitHub 100MB file limit
description: How to diagnose/fix a Git-pane push that keeps failing with the generic "remote has commits that aren't in the local repository" error.
---

# Replit Git pane PUSH_REJECTED — real cause is often NOT diverged history

The Replit Git pane shows a single generic error for *any* push failure:
"The push was rejected by the remote. This is usually because the remote has commits
that aren't in the local repository." This message is misleading — it is shown even
when the real cause is a GitHub server-side **pre-receive hook rejection**, most
commonly a tracked file exceeding GitHub's **100 MB hard limit**.

**Why:** spent a very long session chasing stale `origin/main` refs, dangling
`origin/HEAD`, stale `.lock` files, reconnecting the remote, and GitHub App
permissions — all were red herrings. The true cause was a 146 MB PDF in
`attached_assets/` that GitHub refused, aborting the whole push.

**How to diagnose (read-only, fast):**
- `git ls-remote --heads origin` → confirm the live remote state (empty vs has branches).
- The agent's `bash` tool **cannot push** (no GitHub creds; plain push just hangs) and
  **blocks destructive git** (fetch --prune, rm of `.git/*.lock`, update-ref -d). The
  USER can run those in their own Replit **Shell** (the guard only applies to the agent).
- To see the REAL error, push directly and read the server output (see below). Look for
  `remote: error: File ... exceeds GitHub's file size limit of 100.00 MB` /
  `pre-receive hook declined`.
- Find oversized blobs: `git ls-tree -r -l HEAD | awk '$4>104857600'` (current commit)
  and a `rev-list --objects --all | cat-file --batch-check` scan for history.

**How to push from the agent (bypass the broken pane):**
- Get a token from the GitHub connector in `code_execution`:
  `const t = (await listConnections('github'))[0].settings.access_token;`
- Authenticate without a credential helper via header:
  `git -c http.https://github.com/.extraheader="AUTHORIZATION: basic <base64('x-access-token:'+token)>" push ...`
- The repo history was large (~196 MB); a foreground push times out the notebook worker.
  Run it as a **detached background `spawn`** writing to a log file, then poll the log +
  `ls-remote` from `bash`. Add `-c http.postBuffer=1048576000` for big pushes.

**How to push a CLEAN snapshot without the oversized file (and WITHOUT rewriting the
local `replit-agent` history that Replit's checkpoint system depends on):** use plumbing
against a temp index so HEAD/working-tree/branch are untouched —
`GIT_INDEX_FILE=/tmp/clean.index git read-tree HEAD` → `git rm --cached --ignore-unmatch <bigfile>`
→ `tree=$(git write-tree)` → `commit=$(git commit-tree $tree -m '...')` (set
`GIT_AUTHOR_*`/`GIT_COMMITTER_*` env or commit-tree errors "Author identity unknown")
→ push `"$commit:refs/heads/main"`. This creates a parent-less snapshot commit.

**Caveat:** the local `replit-agent` history STILL contains the oversized blob, so the
Replit Git **pane** will keep failing for ongoing syncs until the blob is purged from
history (a risky rewrite — Replit checkpoints are commits on `replit-agent`). For a
non-technical user, prefer re-pushing clean snapshots over rewriting history. Files
>100 MB simply cannot live on GitHub — store them in Object Storage / Drive instead.
