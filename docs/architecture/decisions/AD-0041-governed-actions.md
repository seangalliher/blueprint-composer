---
title: Keep business extensions above the ERP core
status: Accepted
---

# AD-0041 · Govern business actions at the system of record

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 50d53d9a9eabb9f8b10034d56f570dad22f2c148
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The first nested case allows one read-only step. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: Design guidance and read-only inspection under #121
- Dependencies: AD-0040, company-specific process revisions, #115 and #117

## Decision

For Dynamics 365 companies, keep ledger, posting, accounting validation,
identity and authoritative policy checks in Dynamics 365. Prefer Copilot Studio
workflows for orchestration, agents for bounded assistance and apps for the
experience. Describe each proposed operation in business terms. A connector
binding, an MCP tool and a successful workflow run each establish different
facts. None alone proves that the ERP enforces a particular control.

Apply this boundary to other systems of record as well. A standalone company
needs no ERP mapping to design a process. If the core lacks an operation or
control, expose the gap. Refer it to an owner for review before enabling a
consequential action. Avoid recreating posting logic in a flow.

## One model for configuration and extensions

Model the ERP foundation itself (#122). Keep intended, applied and observed
configuration distinct for every target. Shared setup, legal entities, ledger
settings and process-specific policies have their own dependencies. A new
company needs a reviewed setup plan and verification of each prerequisite
before a dependent workflow can be enabled. An existing company starts with
read-only discovery and reconciliation. Missing evidence means unknown.

Keep the catalog reference, actual procedure and proposed process as distinct
versions (#123). Link each redesigned step to its source purpose and controls.
Several manual lookups may become one governed read. Route ambiguous evidence
to a reviewer. Never drop a required control when a manual step disappears.

## First Implementation Slice

Use the Controls overlay to identify the design responsibility of the selected
step and the evidence still required. An agent may explain an invoice
exception. A human can approve the specific proposed resolution. The
[experimental pilot](../../invoice-pilot.md) creates a note through a connector.
Neither a note nor approval delegates authority to post or pay.

## Agent and workflow handoffs

A process may combine an inline agent with calls to a reusable agent. A
reusable agent may in turn request evidence from a separate workflow.
Represent the direction of each handoff in a local step assignment. Require
an explicit version reference, inputs and returned evidence for a proposed
lookup. Restrict the first nested case to a single read-only leaf with
escalation on failure. The draft describes intent only. Never bind arbitrary
references as tools or infer access from the design. A named dependency
requires separate target verification before implementation.

## Validation

- Exercise the same selected step in swimlanes and flow. Check proposed rules,
  human approval, agent advice and system actions independently.
- Treat missing evidence as unknown. A source citation, a workflow link or an
  agent explanation cannot serve as a runtime control receipt.
- Before allowing a new write, verify delegation, target, action version,
  control owner, expected effect, retry behavior and the reconciliation path.
  Require a fresh review on changes. Keep private evidence out of shared packs.
- Track live enforcement, revocation and failure tests separately in #121.

See [Getting Ready for Frontier ERP](https://www.linkedin.com/pulse/getting-ready-frontier-erp-sean-galliher-t3ppe/)
for the design rationale.

## Business Core dependencies

Company setup is part of the versioned company design. Maintain a typed,
ordered checklist with stable component keys and a separate definition
version. Treat shared setup as a candidate for reuse. A matching name is
insufficient to establish shared identity across environments. An explicit
manual report of absence differs from an unknown value. Preserve the source,
date and target of manual observations. Discard observations on a target
change and exclude them from copied plans.

The checklist is a planning aid for functional owners. Its ordering describes
the dependencies of our invoice example. It makes no claim that an ERP
supports automated creation in that sequence. Keep implementation blocked
pending independent evidence of actual setup for the selected environment
and legal entity. Neither manual comparison nor an owner review is an ERP
verification receipt.

## Reviewed SOP approvals

For the guided procedure table, show the proposed approval routes before
confirmation. Map explicitly reviewed Approval rows to human approval nodes.
Approval continues to the following step. Rejection or timeout ends at
Revision required. Keep the separate document review safeguard. Preserve
the source excerpt, role and step identity. Reconcile the submitted list
against the parsed table on the server and save the design atomically.
Raw extraction and existing revisions stay unchanged.

A modeled branch supplies no credentials, authority or evidence of a response.
Until an approval is bound and verified, Studio coverage must identify that
gap. Neither the source nor an advisory agent can choose an approver account.

### Isolated Teams feasibility check

An operator can separately check one terminal human decision after a single
advisory review in a sandbox. Validate a second definition against the
operator's own unique connected Teams binding. The reviewer is always the
signed-in operator. Only static test text reaches the proposed card. The
agent has no means to populate a connector input. A matching responder and
literal approval are both required to reach pending owner review. An invalid
response routes to revision and a failed or timed-out request cannot advance.

Recheck the environment, identity, saved revision and base definition before
reporting success. Discard the proposed definition. This check cannot create
or enable a workflow, contact a reviewer or supply a publish grant. Keep
ordinary draft creation tool-free until separately governed connected
deployment and run verification exist.

### Explicit connected rehearsal drafts · #125

In guided sandbox mode, a verified preview may offer a separate one-use
confirmation for creating an unpublished Teams rehearsal. The operator
reviews the environment, signed-in recipient, source versions, name and
limited effects. The card contains fixed test text. The inline reviewer
receives the same source material as in the validated draft. Neither source
content nor agent output can change the recipient, binding or connector inputs.

Use the existing authoring grant. Expire the confirmation after ten minutes
and repeat validation under the same identity. Require identical proposed
content and one owned Teams connection. Write the intent exclusively before
dispatch. On uncertainty, withhold another create even after a restart.
Check the returned service definition, binding, revision, identity and draft
state before adding a process link. Retain the original process revision
separately from the linked revision and check both on reopen. Store only
local identifiers and fingerprints in the operation record. Exclude the
card, source text, account and credentials.

Creation never publishes or runs the workflow. A new explicit action must
authorize each activation, test and cleanup. An interrupted test must be
reconciled against fresh history before another start. A timed-out bridge
request alone cannot establish whether a person acted.

A checked link is distinct from an authorization. Reconstruct its source
revision using the immutable local history and verify current Studio content.
For each rehearsal require a fresh read, a short-lived ticket and separate
operator confirmations to activate with cleanup and to submit a single
synthetic case. Use the existing guided sandbox grants. Test only the exact
revision returned by the approved publication, after readback. Keep the
receipt bound to a stable account and tenant fingerprint across restarts,
while using the session-specific sign-in key for each operation.

Reserve a test attempt before activation. Compare service history to the
previous evidence, and require exactly one new run and mutually exclusive
branch outcomes. A missing test response is never permission to retry.
Use an independent bridge for submitting the test, so an uncertain test
does not prevent the main connection from deactivating the same workflow.
Recovery can inspect and turn off that workflow without starting a new run.

### Catalog supplier invoice review

Treat the Finance supplier invoice recording scenario as a separate
rehearsal. Its one human decision reviews the discrepancy brief. An approved
brief ends the rehearsal and never authorizes a posting. Only a one-agent
design with that exact catalog provenance and terminal owner decision is
eligible. Supply a synthetic invoice, order, receipt and regional reference.
Do not send ERP data. Check supported inputs before the Teams step, compute
the comparison with workflow expressions, and show the result separately
from the reviewer's decision. Only fixed case data and fixed messages can
reach the test card. Unsupported activities and transactions remain manual.
