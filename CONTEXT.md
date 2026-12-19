# CONTEXT

The shared language and operating model of this repository. It records only what was confirmed in the source code and the docs. For depth, read [docs/concepts.md](docs/concepts.md) (the ideas), [docs/architecture.md](docs/architecture.md) (the code), and [docs/research-loop.md](docs/research-loop.md) (the loop).

## What this is

**SEEK** (Science Exploration Engine Kernel) treats a long-running research project as an engineering project: research is split into separately identified **research objects** with typed relations, states, and content versions, stored as Markdown in Git. **SEEK-MATH** is the only implementation in this repository: SEEK for mathematics, shipped as a VS Code extension and an Antigravity App plugin with the same dashboard and research loop.

Three parties, with fixed responsibilities:

| Party | Does | Never does |
| --- | --- | --- |
| **Researcher** (the human) | Sets goals, gives directions, accepts results | — |
| **Agent** (Claude Code, Codex, or Antigravity) | The mathematical work: searching, proving, checking, explaining | Accept a result, write approval or other shared records, set what the researcher understood |
| **Controller** (software, not an agent) | Selects the next task, prepares context, validates each report, asks the researcher | Make mathematical judgments |

The core analogy: **a statement is an interface and a proof is one implementation of it.** Replacing a proof does not affect results that use the statement. Changing a statement puts every dependent result back in question.

## Language

### Research objects

| Term | Meaning | Avoid / note |
| --- | --- | --- |
| **Research object** | One unit of research with its own identity, status, relations, and versions. In code: `ResearchNode`. | "Node" is the code and file word for the same thing. |
| **Family** | One of four fixed kinds of object, defined by the kernel: **Asset**, **Declaration**, **Idea**, **Plan**. The family fixes the lifecycle and allowed relations. | |
| **Asset** | A stated claim, result, or construction. SEEK-MATH types: `theorem`, `lemma`, `proposition`, `example`, `construction`, `conjecture`. | **Result** is the everyday word for an asset. |
| **Declaration** | What results rest on; agreed, never proved. Kinds: `definition`, `assumption`, `convention`. | Stored as `type: definition` with a `definition_kind`, in `research/definitions/`. "Definition" is both the storage type and one kind. |
| **Idea** | Unfinished thinking. Kinds: `approach`, `question`, `observation`, `test_case`, `risk`, `conjecture`. | |
| **Plan** | One attempt at one target asset, with its outcome. | A failed plan records where it broke; the target stays open. |
| **Type / kind** | Names inside a family. The **domain** supplies them; the kernel names none. | "Kind" is overloaded in code (`NodeKind`, `idea_kind`, `definition_kind`, `source.kind`, package `seek.kind`). Say which one. |
| **ID** | The file name without `.md`, matching `^[a-z][a-z0-9_]*$`, unique across all research folders. Library objects carry the reserved prefix `lib_`. | |
| **Required result** | A result the project contract lists as a goal (`required_results` in `project.md`). | Also called **main result**. |
| **Project contract** | `research/project.md`: the main problem, scope, assumptions, and required results. | |

### Statuses

| Family | Statuses |
| --- | --- |
| Asset, Declaration | `draft`, `approved`, `deprecated`, `archived` |
| Idea | `draft`, `resolved`, `refuted`, `obstructed`, `archived` (subset depends on the idea kind) |
| Plan | `pending`, `failed`, `succeeded`, `abandoned`, `superseded` |

A status records an object's standing in the project. **It never certifies mathematical truth.**

### Relations

Only forward relations are stored; reverse ones (what uses this, which plans target it) are derived.

| Relation | From → to | Meaning |
| --- | --- | --- |
| `depends_on` | asset → asset, declaration → declaration | Declared prerequisite |
| `uses_definitions` | asset → declaration | Relies on the concept as defined |
| `target_asset` | plan → asset | The statement the attempt tries to establish |
| `inspired_by` | plan → idea | Where the approach came from; not a logical prerequisite |
| `adapts` | plan → result | Follows that result's proof with changes; not a dependency |
| `refutes` | example → asset | Put forward as a counterexample |
| `derived_from` | asset or declaration → library result | Promoted from a known result |
| `serves` | conjecture → asset | Results the conjecture would unblock |
| `related_assets` | idea → asset | The idea is about these results |

### Versions, checks, and acceptance

| Term | Meaning | Avoid / note |
| --- | --- | --- |
| **Version** | A content digest (sha256), not a number. There are separate digests for the whole content, the statement, and the evidence. | |
| **Evidence** | What justifies a result. The kernel's neutral word; the proof workflow's form is the `## Proof` section. | Kernel code says "evidence" and "establish"; stored field names such as `proof_digest` keep the old word and are never renamed. |
| **Verdict** | An independent check of one version of a proof, definition, or citation. Values: `confirmed`, `rejected`. | "Check", "verify", and "verdict" are used interchangeably in the code. A verdict is not an acceptance. |
| **Approval** | Acceptance of one content version, recorded as a file under `research/approvals/` with the digests. An object counts as approved only if the record's digest equals its current digest. | "Accept/acceptance" and "approve/approval" mean the same thing. Acceptance does not establish truth. |
| **Automatic acceptance** | An approval made by a rule the researcher enabled, kept distinguishable from the researcher's own. | In code: `autoApprove`, "auto mode". |
| **Needs re-check** | A mark on a result whose dependency changed while it keeps its approval. | |
| **Set aside** | A result the loop stopped working on after it ran out of attempts or direction. | In code and records: "parked". |
| **Hold** | A local block on automatic acceptance of one object, for example after `status: approved` was found without an approval record. | |

Change impact, as the code enforces it:

- Content changed since approval → the object returns to `draft`.
- A **statement** changed → everything downstream through `depends_on` and `uses_definitions` is returned to `draft` or marked *needs re-check*, depending on the `onDependencyChange` setting (`revert` or `flag`).
- Only the **proof** changed → dependents are unaffected; the new proof is checked.
- `status: approved` without a matching approval record → reverted.

### Roles

Roles are kinds of work, not different AI systems. Each is an agent session with its own instructions.

| Role | Stages | Contributes |
| --- | --- | --- |
| **Searcher** | `search`, `search_summary` | Candidates or counterexamples |
| **Prover** | `plan`, `execute` | An argument or an obstruction for a fixed target; may not change the target |
| **Verifier** | `verify_proof`, `verify_node`, `verify_counterexample`, `verify_construction` | A version-specific verdict with reasons |
| **Teacher** | (kernel role, separate teaching chat) | Explanations of verified results |

No role may accept a result, issue a check credential, set the researcher's understanding, or write shared records. This is enforced in three layers: every write through the controller is checked (the only guarantee), agent hooks block the writes they recognise, and other changes are caught afterwards by digest checks. An instruction in a skill is guidance, not an enforced rule; in particular, "a fresh agent checks the proof" is skill guidance, while what the code enforces is which files a stage may write and which versions a verdict covers.

### Building blocks of the code

| Term | Meaning | Avoid / note |
| --- | --- | --- |
| **Kernel** | `@seek/kernel`: the domain-neutral core. Research records and their store, the controller, contracts, roles, teaching, library. | It may not contain domain or workflow words; see the vocabulary check below. |
| **Domain** | A package that names the object types, kinds, words, and templates for one field. Here: `@seek/math`. | |
| **Workflow** | A package holding one kind of research process the controller runs on a target: its stages, roles, selector, settings, and file formats. Here there is exactly one: `proof` (`@seek/proof`). | Counterexample search, planning, verification, routes, intake and repair are **stages and sections of the proof workflow**, not separate workflows. |
| **Protocol** | A workflow's pure data (relations, validation, wording, settings, record kinds), readable without the controller. | One workflow package fills two slots: its controller code and its protocol. |
| **Capability** | A library for anything outside the loop's core. Here: `@seek/manuscript` (the LaTeX paper) and `@seek/sync` (sharing through Git). The kernel never imports one. | |
| **Slot** | One of three import points the kernel reaches other packages through: `@seek/domain`, `@seek/workflows`, `@seek/protocols`. Filled at build time. | Nothing is loaded at run time. |
| **Profile** | A JSON manifest naming one kernel, one domain, the workflows, capabilities, shared packages, and apps that make a product. Here: `profiles/seek-math.json`. | |
| **Stage** | One step of the loop, declared once as a `StageSpec`: the files it may write, its instruction and context pack, how its report advances the loop. | |
| **Context pack** | The file the controller prepares for a stage, which the agent reads instead of the research folders. | |
| **Controller** | The one research loop, in `kernel/src/controller/`. | |
| **Driver** | The `research-loop` skill that an agent chat runs to step through the loop. | |
| **Route** | In the proof workflow: one way to prove a result from a few lemmas by a short reduction. Several routes may run in parallel. | The math domain's word for the kernel's "approach". |

### Sharing

| Term | Meaning | Avoid / note |
| --- | --- | --- |
| **Sync** | Bringing a researcher's clone and the collaborators' shared copy to the same state. Covers both directions. | Not a synonym for publish or pull; say which one. |
| **Pull** | Bringing collaborators' changes into this clone and re-checking the research afterwards. | |
| **Prepare** | The checks that decide whether this clone's research is fit to share. Publish only shares a prepared state. | |
| **Publish** | Sharing this clone's research with collaborators. It first brings in their changes, never overwrites their work, and stops on a conflict for the researchers to decide. | "Push" is the git step inside publish, not the domain word. |
| **Publish confirmation** | The researcher's consent to one publish. An agent can never give it. | In code: `confirm`, "the human gate". |
| **Publish mode** | The researcher's own, per-machine choice of how consent is given: `ask` (confirm each publish), `onSync` (the researcher starting a sync is the consent), or `auto` (standing consent; see automatic publish). | Never shared with the project: one researcher cannot switch it on for another. |
| **Automatic publish** | Under publish mode `auto`: the researcher's own software publishes after every reported stage, before the next stage starts. The agent still does not publish. | Counterpart of automatic pull. |

## How the research loop works

The loop is driven from an agent chat. It never runs without one. The product (extension or plugin) holds the state, validates files, shows questions, and records approvals.

1. The researcher starts the loop from the dashboard and sends `/research-loop` in the agent chat (`$research-loop` in Codex).
2. The driver skill calls `next`. The controller picks a stage and returns an instruction plus a context pack.
3. The agent does the stage, in a subagent for larger ones, writing only the files that stage allows.
4. The agent calls `report`. The controller validates the changed files, confirms that the stage's inputs have not changed since it began (otherwise the work is redone), and advances the loop.
5. A Stop hook keeps the agent going until the loop waits for the researcher, is paused, or reaches its limit.

Stage order: `discuss_goals` → `draft_project` → `review_project` → `scaffold` → `sources` → then for each required result `search` (for a counterexample) → `plan` → `execute` → `verify_proof` → approval → `ready`. A rejected proof fails its plan and the next plan starts from the verdict. `ready` means the required results and their dependencies meet the approval conditions, not that the paper is finished.

Choosing the next task has three layers, each in a different package:

1. **Scheduling (kernel):** the researcher's pending questions and approvals first, then stale work, then each target in dependency order, then batches of independent stages, then idle.
2. **Workflow:** the workflow's selector decides what one target needs next.
3. **Binding (domain and project):** the domain lists which workflows each target type may go through; a project may pick another listed one in `.research-assistant.json`.

Two settings steer the loop:

- **Involvement** — `review` (everything waits for the researcher), `routine` (enabled kinds are approved automatically after their checks), or `alone` (autonomous mode, the default: no questions, all kinds approved automatically, bounded by a budget of attempts and a time limit, ending in a handoff).
- **Thoroughness** — the rigor preset `careful` (default), `fast`, or `custom`. It covers whether to search for a counterexample before proving, who checks each proof, whether definitions are agreed first, and what a dependency change does to dependents.

## Where things live in a user's project

| Path | Shared through Git | Holds |
| --- | --- | --- |
| `research/` | yes | The project contract, objects (`assets/`, `definitions/`, `ideas/`, `plans/`), library, and loop records (`checks/`, `candidates/`, `decisions/`, `handoffs/`, `approvals/`) |
| `.research-assistant.json` | yes | Path configuration and each package's settings block |
| `research-local/` | no | Source PDFs, exported packages, `understanding.json` (what the researcher marked as understood) |
| `.research-assistant-loop/` | no | Loop state, events, lock, bridge token, context packs |
| `AGENTS.md`, `.claude/`, `.agents/`, `.codex/`, `.mcp.json` | no | Generated agent guidance, skills, hooks, MCP registration |

Shared loop records exist so that a collaborator's loop continues from the same point after a pull. SEEK-MATH does not modify the manuscript.

## How agents are integrated

The same four mechanisms serve Claude Code, Codex, and Antigravity. Everything that differs between agents lives in one table, `kernel/src/executors/AgentProviders.ts`.

- **Skills** — seventeen bundled skills, copied into the project's skill folders. The kernel owns `research-loop`, `explore-research`, `research-maintenance`, and `teach`; the domain, the proof workflow, and the manuscript capability own the rest.
- **Loop CLI** — `research-loop.cjs`, the script the skills run (`status`, `next`, `report`, and more).
- **Hooks** — commands the agent runs on its own events. They deny forbidden writes, keep the agent on the next stage, inject context, and refuse questions and permission requests during an autonomous run.
- **MCP bridge** — a stdio server named `research-assistant` with the tools `ask_researcher`, `request_approval`, `await_answer`, `record_idea`, `add_remark`, `mark_understood`, and `loop_status`.

## How the repository is organised

A pnpm workspace of nine packages. Each package's `package.json` states its kind in a `seek` field.

| Package | Path | Kind |
| --- | --- | --- |
| `@seek/kernel` | `kernel/` | kernel |
| `@seek/math` | `domains/math/` | domain |
| `@seek/proof` | `workflows/proof/` | workflow |
| `@seek/manuscript`, `@seek/sync` | `capabilities/` | capability |
| `@seek/cli`, `@seek/dashboard` | `apps/shared/` | shared |
| `seek-math` | `apps/vscode/` | app |
| `@seek/antigravity` | `apps/antigravity/` | app |

Dependency rules, enforced by `pnpm run check:deps`:

- The kernel imports only the three slots.
- A workflow, capability, or domain imports only the kernel.
- Shared packages and apps may import the kernel, workflows, capabilities, and shared packages. An app never imports another app.
- Only the VS Code app may import `vscode`.

The two apps are thin shells. The dashboard page and its back end live in `apps/shared/dashboard` and reach a product only through `DashboardHost`; the scripts agents run live in `apps/shared/cli`.

## Contributor workflow

```bash
pnpm install
pnpm run build      # builds the products from profiles/seek-math.json
pnpm test           # builds, then runs node --test tests/*.test.cjs
```

| Command | What it does |
| --- | --- |
| `pnpm run typecheck` | Three passes: the extension, the webview, and the kernel alone with empty slots |
| `pnpm run check:deps` | The import rules above |
| `pnpm run check:vocabulary` | Rejects domain, workflow, and manuscript-format words in kernel code and skills |
| `dev/verify.sh` | Typecheck, both checks, build, and tests in one run. Given a baseline build and checkout, it also compares the product surface, the golden runs, and that existing tests are unchanged |
| `pnpm run package`, `pnpm run package:antigravity` | Development builds of the two products |

Things to know before changing code:

- **The build is profile-driven.** It validates the profile, assembles and fills the skills, generates the slot files, and bundles the apps with esbuild.
- **Generated files.** `apps/vscode/{out,skills,seek-build.json,README.md,LICENSE}` are generated and ignored. `profiles/seek-math.workflows.ts` and `profiles/seek-math.protocols.ts` are generated but tracked; do not edit them.
- **The kernel stays domain-neutral.** Words such as theorem, lemma, proof, route, LaTeX, and Overleaf are banned from kernel identifiers, string literals, and skill prose. Kernel code takes domain words through `WORDS`; kernel skills use `{{word}}` and `{{fragment:name}}` placeholders that the build fills.
- **Stored names never change.** Names that project files already use, such as `proof_digest`, are listed in `kernel/src/protocol/stored.ts` and are not renamed.
- **Tests** use Node's built-in runner, live flat in `tests/` as `*.test.cjs`, and mostly run against the built bundles, which is why `pnpm test` builds first.
- **Behaviour-preserving changes** are verified by comparing a baseline build against the current one: the **surface** (manifest, skill hashes, CLI usage, MCP tool list) and the **golden runs** (fixed scenarios replayed with a fixed clock, with every output and the file tree recorded).

## Naming traps

- The product is SEEK-MATH, but identifiers keep an older name: `.research-assistant.json`, `.research-assistant-loop/`, `researchAssistant.*` settings, the `research-assistant` MCP server.
- "Workflow" means a package such as `proof`, never a single step. Steps are stages.
- "Result" usually means an asset, and in some code an asset or a definition.
- "Target" can mean a target asset type, a plan's `target_asset`, or the target of a record.
