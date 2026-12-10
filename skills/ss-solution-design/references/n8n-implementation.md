# Reference implementation — n8n

> The fifteen capabilities of `principles.md`, translated into concrete n8n nodes and
> patterns. **Read this only when the implementation target is specifically n8n** — it is
> the one stack with a translation, because it is where this harness's own author builds
> and maintains solutions for SMB clients. The absence of an equivalent file for the other
> stacks is a gap, not a judgement about them.

The skill decides **what the solution needs**. This decides **what that looks like as
nodes**. Nothing here overrides a Step 3 sizing: if a capability came out "Not applicable",
it does not get built because this file shows how.

---

## 0. Before opening n8n: the one decision you cannot postpone

**n8n is stateless per execution.** Every time a workflow runs it "remembers" nothing from
the previous run except what you stored outside it. **M1 · Stage map** and **M1 · State
record** need to live in an **external, queryable table**:

| Client volume | Where the state record goes |
|---|---|
| Low (a few dozen cases/month) | Google Sheets or Airtable — fast to set up, the client can see it without logging into anything unfamiliar |
| Medium | Airtable or Baserow — supports filtered views (= your control surface for **M3 · Quality gates**) |
| High / several connected processes | Postgres/Supabase — required for **M8 · Correction cascade** to run real queries |

**Practical rule:** decide this in the first discovery meeting, not after building half the
workflow. Moving from Sheets to Postgres mid-project means redoing every node that reads or
writes state.

> This is the decision with the largest second-order effect, and the skill's Step 4 says so
> in the abstract: *"did the state record end up at Lite? Then gates cannot record
> content-bound approvals and contracts have nothing to compare against."* In n8n it is
> sharper, because there is no in-process memory to fall back on.

---

## Mapping the fifteen capabilities to n8n

### M1 · Stage map + M1 · State record
- Each stage = a value in a `stage` column of your external table (e.g. `new → qualified →
  proposed → closed`)
- The main workflow starts by reading the record by `id` (Airtable/Postgres "Get" node) and
  ends by updating `stage` + `history` ("Update" node)
- **The `history` field** (array/text) feeds the closing summary in M2 · Constraints

### M2 · Constraints — the three moments
- **Before (blocking):** an IF/Switch node evaluates the risk condition before any write
  node. If it does not pass → a branch that notifies and ends, without touching the action
  node
- **After each action:** a "Set" or "Code" node immediately after each write action,
  appending to `history` in the external table (what was done, with what data, result)
- **On case close:** an "AI Agent" (or Code) node at the end of the workflow that reads the
  whole `history` and generates the summary — this feeds M8 · Observability and M8 ·
  Correction cascade
- **Global Error Workflow** (configurable per workflow in n8n) = the safety net for
  anything that breaks without an IF having anticipated it

### M3 · Quality gates
- Gate = a "Wait" node configured to wait for a response webhook, combined with a node that
  sends a Slack/Telegram message with buttons (Approve/Reject) pointing at that webhook
- **Control surface:** an Airtable/Baserow view filtered by `status = "awaiting approval"` —
  the client or the supervisor checks it without needing access to n8n
- At low volume, even a dedicated Slack channel where the agent posts each pending item is
  enough

### M6 · Success criteria
- Not a node — it is the document you write BEFORE touching n8n, one per workflow. Each
  criterion becomes:
  - a condition on an IF node (M2 · Constraints or M5 · Weighted rubric), or
  - a question the AI Agent node of M4 · Independent review answers, or
  - a column of the state record that M8 · Observability measures
- If a criterion appears in none of those three places, **it is not being verified** — go
  back and rework it

### M4 · Capabilities → reusable sub-workflows
- Each capability = a separate workflow, invoked with the **"Execute Workflow"** node
- Naming convention: `[client]-[capability]` for client-specific ones, `lib-[capability]`
  for the generic ones in your library (e.g. `lib-classify-intent`, `lib-build-email-summary`)
- **Load on demand (progressive disclosure):** the sub-workflow only runs if the case
  triggers it — do not put the logic of ten capabilities into one giant workflow
- **Iterate with evidence:** before replacing a sub-workflow version, duplicate it (`-v2`),
  run both against the same 3-5 test cases (one "Execute Workflow" node pointing at each
  version) and compare the output

### M4 · Independent review — LLM-as-judge
- A separate sub-workflow with an **"AI Agent"** node that receives ONLY the output to
  evaluate + the rubric (M5) — **never** the reasoning of the agent that produced it
- Returns a JSON `{ score, passes: true/false, reason }` that the main workflow consumes in
  a Switch
- **Adversarial testing:** build a test workflow that fires the whole harness with 5-10
  "trap" inputs stored as sample data (not as real client executions) — run it before
  moving a client up a supervision level

### M8 · Observability — cost per case
- n8n keeps a native execution log — use it for errors and duration
- **Cost per case:** the AI Agent/OpenAI node returns tokens used — sum them in a "Set"
  node and write them as a column in the state record. An Airtable view aggregating by week
  gives you "AI cost per case" against what you charge
- **Learning loop:** when you or the client manually correct something in the external
  table, that is a correction — review them periodically to see whether a sub-workflow (M4)
  or a threshold (M5) needs adjusting

### M-1 · Connectors
- Your connector inventory is, almost row for row, your list of **n8n credentials**
- **Least privilege in practice:** create an API key / service account PER CLIENT and PER
  SYSTEM, with the minimum permissions that system lets you configure (e.g. a read-only CRM
  key if the agent never writes there). Do not reuse the client's personal Gmail/Drive
  account for everything
- **RAG / knowledge base:** if the client has documents or policies, a separate workflow
  indexes them ("Embeddings" node + vector store — n8n supports Pinecone/Supabase
  Vector/Qdrant) and the main workflow uses a "Vector Store Retriever" node before the AI
  Agent
- **Ports & adapters:** name nodes for what they DO ("Find customer"), not for the tool
  ("HubSpot Get") — if the client changes CRM tomorrow you replace the node and the rest of
  the workflow does not change

### M3 · Propose before executing
- Pattern: AI Agent node drafts the complete action (the exact email, the exact amount) →
  node posts that proposal to Slack/Telegram with buttons → "Wait" node until the response →
  Switch (approved/edited/rejected) → only then does the connector node execute
- At the lowest supervision level, practically EVERY write node should have this pattern in
  front of it, not after

### M5 · Weighted rubric
- A "Code" node (JavaScript) computing `score = Σ(weight × value)` from the workflow's
  earlier outputs
- A "Switch" node with three branches by threshold: resolve automatically / propose (M3) /
  escalate
- Document the rubric as a sticky note beside the Code node **on the n8n canvas itself** —
  so the next person to open the workflow understands the thresholds without reading code

### M-1 · Degraded mode
- Per node: configure **"Continue on Fail"** + **"Retry on Fail"** by criticality:
  - Blocking → no Continue on Fail; the global Error Workflow notifies with the detail of
    what was missing
  - Degradable → Continue on Fail enabled, an IF branch detects the failure and marks
    `incomplete = true` in the state record
  - Optional → Continue on Fail + Retry, blocking nothing
- Keep that classification table as a sticky note in the workflow — it is the reference for
  configuring each node

### M8 · Correction cascade
- A separate "reprocess" workflow: it receives a filter (e.g. `category = X AND date > Y`),
  queries the external table, and for each row re-fires the corresponding sub-workflow (M4)
- Only viable if the state record is in Airtable/Postgres — not in a giant unstructured
  Google Sheet

### M4 · Multi-actor topology
- An "orchestrator" workflow: reads the state record, decides with a Switch which
  sub-workflow (specialist) matches the current stage, invokes it with "Execute Workflow",
  and updates the stage on return
- Each specialist is its own workflow with its own success criteria (M6) and, where it
  applies, its own AI Agent
- The reviewer (M4 · Independent review) is ALWAYS a separate workflow — never one more
  node inside the specialist's workflow that is being reviewed

### M7 · Verified contracts
- The capability with no obvious n8n node, and the one most often skipped: **what checks
  that a sub-workflow returns what its caller expects?**
- A "Code" node at the entry of each `lib-*` sub-workflow that validates the incoming shape
  and **fails loudly** on a mismatch — not a silent `undefined` propagating three nodes down
- The state record's column list and the fields the workflows write are two places
  declaring the same thing. Either generate one from the other, or add a scheduled workflow
  that compares them and alerts — **a schema drifting from its writers is the failure this
  capability exists to catch**
- Sticky notes documenting a node's behaviour are a second editable copy of that behaviour.
  Cheap to keep honest, easy to leave lying: re-read them when you change the node

---

## Templates on the canvas

| Template | Where it lives in n8n |
|---|---|
| Constitution / non-negotiable principle (M0) | Large sticky note at the top of the orchestrator workflow + a separate document you hand the client |
| State record (M1) | The Airtable/Postgres table schema — one row per case |
| Connector inventory (M-1) | A separate table (can be a tab of the same Airtable) — credentials + who authorises |
| Constraint hook (M2) | An IF node before each write node, with a sticky note explaining the rule |
| Propose-before-executing (M3) | AI Agent → Slack/Telegram → Wait → Switch sequence |
| Capability (M4) | One sub-workflow per capability, with a sticky note of "what it does / when it fires / what it returns" |
| Rubric (M5) | Code node + sticky note with the weights/thresholds table |
| Correction record (M8) | A new row in a "Corrections" table of the same Airtable, which the cascade workflow queries |
| Gate checklist (M3) | Slack/Telegram message with the checklist as buttons or a list, before the Wait |
| Topology (M4) | The orchestrator workflow canvas itself — each "Execute Workflow" is one row of the topology |

---

## Supervision levels as service packages

`principles/M3.md` defines **three levels of supervision**, chosen per kind of decision rather
than per system. They map almost directly onto a menu of client plans — the fourth tier
below is the pre-automation baseline, not a fourth level:

| Supervision level | Package | What you are selling |
|---|---|---|
| *(none yet — assistant only)* | Basic | Workflows that prepare and draft; the client reviews and executes everything by hand |
| **Approves before execution** | Standard | The workflow leaves the action ready (M3 · Propose before executing) — the client approves with one click |
| **Acts, human monitors** | Pro | Low-risk cases resolve themselves (M5 · Weighted rubric); the client only sees what escalated |
| **Autonomous for routine work** | Enterprise / with SLA | The client audits aggregate metrics (M8) and exceptions; requires mature M-1 · Degraded mode, M8 · Correction cascade and M4 · Multi-actor topology |

**Why this matters commercially:** upgrading a client from one plan to the next is not "more
features" — it is **raising a supervision level**, which requires the specific capabilities
already mapped above. That gives you a concrete upsell argument: *"to move to Pro we need to
add the decision rubric and the automatic reviewer"* — identifiable implementation work, not
a vague sale.

> **The floor overrides all of this.** Whatever the package, a decision that is irreversible,
> that is the go/no-go, or that is the premise everything rests on does not get automated at
> any tier. Selling Enterprise does not sell that away.

---

## Your profile library

Each profile translates into n8n as:
- An **orchestrator "mould" workflow** with the generic sub-workflows already wired
- A **table template** (Airtable base template) with the state record schema already built
- A **credentials checklist** (M-1 · Connectors) of what to request from EACH new client to
  activate that profile

When a new client fits an existing profile: duplicate the mould, request the credentials on
the checklist, adjust the success criteria (M6) and the thresholds (M5) — the rest is done.
That is where your margin is.

**Pick a niche before generalising:** your first profile ships faster if the first 3-5
clients are in the SAME sector (only estate agents, or only small clinics). Processes within
a sector resemble each other far more than they resemble another sector's — so your first
mould gets proven and reusable before you try to generalise it. Expanding to a second sector
is the moment to create a second profile, not to force the first to cover both.

---

## n8n instance: shared or per client?

The "monorepo vs multi-repo" decision, for your n8n infrastructure:

| Option | Advantage | Risk |
|---|---|---|
| **Shared instance**, one folder/project per client | You update a `lib-*` sub-workflow once and it reflects for every client using it | A bug in a shared workflow can hit several clients at once; requires strong discipline about credentials separated per project |
| **Separate instance per client** (self-hosted or cloud) | Total isolation — one client's bug or outage does not touch another; better for data-sensitive clients | Updating your library means replicating the change N times, manually or via export/import |

**Practical recommendation to start:** shared instance with separate projects (n8n Cloud and
self-hosted both support it) while you have few clients and your library changes often.
Migrate specific clients to separate instances when the contract demands it (compliance) or
when one client generates enough volume to justify performance isolation.
