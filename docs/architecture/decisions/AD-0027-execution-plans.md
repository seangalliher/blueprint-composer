---
title: AD-0027 Step recommendations and reusable drafts
status: Accepted
---

# Step recommendations and reusable drafts

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob c7531fd1fa72e24dd7b14908a9b2246d5f7a78d9
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: In progress
- Dependencies: AD-0026

## First Implementation Slice

Use local, deterministic recommendations based on step kind, purpose and
process context. Keep human review and authoritative controls explicit.
A proposed allocation does not change the executable graph or grant tools.
Show the handoff and ownership before Studio setup.

Reuse the versioned process pack format for community designs. Preview
before import, allocate fresh local identities and require a local owner.
Only sanitized draft designs may be exchanged. Never auto-publish or run
community content. Derive skill and agent drafts from the reviewed design.

## Validation

Validate invoice routing, approvals, export boundaries and local round trips.

## Attribution and lineage

Preserve draft provenance in the immutable import record and project only
public credit fields into the library. Reuse v1 sources (newest first) and
revision references for change notes and parent pack digests. Keep source
licenses intact. Names and changes are contributor declarations, not verified
identities. Never infer authorship from a workspace owner. Require explicit
permission before exporting. Keep internal packs out of public sharing.
Validate legacy imports and multi-generation exports across a restart.
## Process-level execution choices

Store a revisioned plan per local process and cadence. Bind choices by stable node ID and
keep them through label changes. Flag any change to the process or blueprint for review.
The reviewed plan is a local design attachment. Export as a separate JSON record so private
roles, notes and review status never leak into the public v1 pack. Require matching revision
and step IDs, reject stale edits and forbid treating a recommendation as an authorization.

Keep deterministic rules, human decisions and potential writes explicit. Rank alternatives
using evidence coverage, whether a step must be deterministic, risk and qualitative cost.
Separate recommendations from user choices. Record sources and show gaps for reconciliation.
Never infer a process sequence from narrative prose without review. The compiler still reads
the executable graph. The plan must explain unsupported mappings and cannot deploy changes.
## Reconcile a procedure before saving a draft

In the local import guide show extracted tasks next to the original evidence. Let a person
select exact passages and assign tasks, controls and approvals. Unstructured prose is
evidence, never an inferred executable sequence. The original file remains with its owner.
Store reviewed wording, roles, control category and source excerpts in a derived step table
only after explicit confirmation. Label the table as human interpretation. Check the
parser round trip before saving. No control category may convert a document into an
authorized Studio operation. Preserve the existing exact sample check and its separate path.

## Local multi-document review

Parse each original source separately to isolate Markdown and layout state. Use a synthetic
ordered list of source IDs to replay new extractions against the retained originals. Scope line
evidence to the input document, with line one at its start. Keep the combined text as a display
source for compatibility. Titles never create tasks. Preserve the existing single-document
replay for historical drafts and the procedure guide. Unstructured inputs remain review items.

### Word table boundaries in local review (#9)

Record table number and skipped grid columns on multi-cell segments. Include
both in the text anchor consumed by local parsing, host generation and
server replay. A table ends at a different table ID or a plain paragraph.
Match numbered rows only when offsets agree. Leave existing untagged
document text replayable. Treat metadata as source context, never proof
of authority. Cell spans and nested layouts still need separate treatment.

### Candidate passages

Keep narrative recognition outside deterministic compilation. Offer a
separate preview of candidate sentences with recognizable job roles and
actions. Keep the full sentence as evidence, including qualifying conditions.
Require a user action to add candidates, then the same editable review and
confirmation as manual entry. Never change an existing row or infer that
an approval has been granted. Measure this separately from raw extraction.

Retain vertical merge start and continuation columns, horizontal spans and
nested content flags with each row. Carry down only explicitly merged
number and role cells. Reference the role's original line. Never copy an
action from a previous row. Keep nested content available in the source,
but never assign a nested or spanned cell as an accountable role.
