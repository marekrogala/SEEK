# Collaboration

Sharing research with collaborators through Git and Overleaf: the sync commands, recommended setups, and automatic pull.

## Sharing through sync

Use the loop's sync commands instead of raw `git pull`/`push` while the research loop is in use. Plain git stays fine for the manuscript when no loop is running.

```bash
research-loop sync status            # ahead/behind, uncommitted research, latest handoff
research-loop sync pull              # fetch + rebase, validate, invalidate stale approvals, rebuild loop state, research summary
research-loop sync prepare [--latex] # pre-share checklist; writes a handoff
research-loop sync publish           # commit research + manuscript paths only, re-validate after rebase, push; asks the researcher to confirm
```

(`research-loop` is `node .agents/skills/research-loop/scripts/research-loop.cjs`; the same actions are the **SEEK-MATH: … (Git)** commands.)

The dashboard's **⇅ Sync** button (also **SEEK-MATH: Sync Research (Pull and Publish)**) does this in one click, for collaborators who do not use git. Under the button, a line shows how many changes are waiting to be shared or pulled. If there is local work, Sync runs prepare. When the checks pass, it publishes after you confirm; publish also brings in collaborators' commits first. If there is no local work, it pulls. When something needs a person (a failed check, a conflict, an unreachable remote, or an agent in the middle of a step), the dashboard shows what to fix. Nothing is force-pushed, and conflicts are never resolved automatically.

- **Pull** refuses while a stage has unreported edits and while research files are uncommitted. On conflicts it stops, pauses the loop, and never picks a side. When two people changed the same statement, the researchers decide. Resolve, finish the rebase or merge, then `sync pull --continue`. If someone ran a raw `git pull` mid-stage, `report` refuses to count those files as the agent's; `sync pull --continue` re-baselines.
- **Prepare** checks that:
  - the stage is reported and every research file is valid
  - dependencies resolve and there are no cycles
  - approvals still match their content
  - cited papers have an index entry, exact location, stable URL, and BibTeX entry
  - BibTeX keys are unique
  - the manuscript compiles (with `--latex` and `sync.latexCommand`)
  - upstream has no newer commits
- **Publish** needs a fresh prepare and the researcher's consent: by default a confirmation in a VS Code dialog, or `--interactive` in a terminal. Agents cannot confirm it. The [publish mode](#publish-mode) lets you give that consent in advance. After pushing to `sync.remote`, it fast-forwards `sync.overleafRemote` when configured and never force-pushes Overleaf.

Recommended topologies:

- **Overleaf only** (small teams): `sync.remote` is the Overleaf remote and `sync.branch` is `master`. Overleaf Git has a single linear `master` history, so publish rebases onto it.
- **GitHub primary, Overleaf mirror** (several active researchers): each researcher works on a branch and opens pull requests on GitHub for review and CI. After merging to `main`, one designated person publishes with `sync.overleafRemote` set, so Overleaf receives `main` as a fast-forward.

Overleaf [warns](https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization/git-integration/advanced-git-operations) that Git pushes can lose or displace comments and tracked changes. Keep research discussion in ideas, decisions, and handoffs, not only in Overleaf comments.

Prefer one node per file so independent results merge cleanly. Approvals are one file per target for the same reason; `research-loop migrate-approvals` (also run on **Refresh Project Setup**) splits a legacy `research/approvals.json`. Avoid renaming files that have active Overleaf comments or tracked changes, because a Git-side rename is represented as delete-and-create by Overleaf.

### Publish mode

`researchAssistant.sync.publish` says how you consent to a publish. It is your own setting on your own machine: it is read from your user settings only, so the project's files cannot switch it on and it never arrives with a pull. Each collaborator chooses for themselves. It is also in the dashboard under **Settings → Sync**.

| Mode | When you sync yourself | After every step the loop reports |
| --- | --- | --- |
| `ask` (default) | A dialog asks before anything is shared | Nothing |
| `onSync` | Published at once; starting the sync is the consent | Nothing |
| `auto` | Published at once | Published automatically |

A publish that an agent asks for (`sync publish` from its shell) is confirmed in a dialog in every mode.

### Automatic publish

With publish mode `auto`, your work reaches your collaborators after every reported step, and theirs reaches you, because publish brings in their commits first. The product (the extension or the App plugin) does the publishing, not the agent: after `report`, the loop command asks the product to publish and waits up to five minutes, so the next step starts from the shared state. It works only while the product is open; a loop driven from a bare terminal does not publish.

- **A conflict** (you and a collaborator changed the same file) pauses the loop and pushes nothing, as in any publish. Resolve it, then `sync pull --continue`.
- **Failed prepare checks or an unreachable remote** skip that publish and the loop goes on. A card in the Overview's *Needs you* list says what failed, and the next reported step tries again.
- **No handoff is written.** A handoff still means you are handing work over: a manual sync and the end of an autonomous run write one.
- It publishes what any publish does, including the fast-forward of `sync.overleafRemote` when that is set.

Two loops can still pick the same result to work on; frequent publishing makes that window one step long, but does not close it.

### Automatic pull

The extension fetches `sync.remote` on startup, when the VS Code window regains focus (at most once a minute), and every `researchAssistant.sync.autoPullIntervalMinutes` minutes (default 5; `0` disables the timer). If the remote is ahead, it runs the same `sync pull` as the command, but only when the working tree has no uncommitted changes and the research loop is not running. Otherwise it adds a **Pull now** card to the Overview's *Needs you* list, once per new remote commit. Set `researchAssistant.sync.autoPull` to `notify` to only be told, or `off` to disable it. Fetch failures, such as missing Overleaf credentials, are logged to the SEEK-MATH output channel without a popup.
