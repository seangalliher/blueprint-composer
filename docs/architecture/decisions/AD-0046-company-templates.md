---
title: Linked process templates for companies
status: Accepted
---

# AD-0046 · Reuse a set of company processes

Link [company portfolios](AD-0028-company-portfolio.md) to shared process
revisions before planning deployment under [AD-0043](AD-0043-deployment-review.md).

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 5165dc34f8a8f8ba203e7c44ffc0e70ee13cdc4d
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Exchanging templates is covered by AD-0070 and building a company by AD-0123. Updates across companies are tracked in #231.
- Delivery status: Local process templates implemented. No remote provisioning.
- Dependencies: Company adoptions and versioned shared processes.

## First Implementation Slice

Store a named template locally with an immutable identity and references
to the selected shared process and blueprint IDs and versions. Distinguish
required processes from optional ones. Let people review the source and
choose optional processes for a specific company. Use the existing adoption
path to create independent local drafts in one transaction. Persist the
template origin alongside each adoption and preserve it during later edits.

Resolve the selected references again on save. Reject changed sources,
duplicate adoptions and company-local sources. Keep earlier copies intact.
A changed shared design needs a new review and a new template. Never apply
a new revision silently. Templates contain no connection, company binding,
receipt or run data. Creating a template and adopting it have no remote effects.

## Shared company settings

Before adoption, resolve the selected, current process pins against the same
setting graph used after adoption. Group settings by their stable key and
consumers by process ID. Show direct step reasons and indirect prerequisites
separately. A process using one setting from several steps counts once.
Keep owner-linked requirements separate from suggestions and disclose
unresolved or stale mappings. These are design relationships only. They
do not imply a target, common values across companies or applied ERP setup.

## Boundaries

The first layer covers local process and workflow designs. The separate
finance and requirement templates still require their own review. Public
template exchange, nested references, policy enforcement, automatic ERP
provisioning and cross-company updates need further decisions.

## Validation

Exercise both required and optional choices, saving a template and
reopening it in a fresh session, adopting into two companies with
different reviewers and editing one without changing the other. Verify
that a stale second source rolls back the first adoption and that reused
invoice designs retain the reviewed rule without a Studio link.

A company can adopt the same shared design as another without sharing a runtime.
