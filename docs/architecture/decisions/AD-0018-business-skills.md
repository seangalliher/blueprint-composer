---
title: AD-0018 Business Skills
description: One reviewed business skill model, authored from process documents and exported to the places that run skills, with what each target keeps stated.
status: Accepted
ms.date: 2026-12-18
---

# AD-0018: Business Skills

- Status: Accepted
- Priority: P1
- Human decision owner: Sean Galliher (@seangalliher)
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 9b9f4cd56cbd4469d58b20dfb9a77916f53755fc
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: Skills are exported as files and installed by a person. This limit covers the first slice, not the direction in AD-0124.
- Delivery status: Local authoring, review and four file exports implemented for [#7](https://github.com/seangalliher/blueprint-composer/issues/7). Plugin packaging is tracked under #8.
- Dependencies: AD-0002 versioned process knowledge; AD-0003 human authority and review; AD-0008 interoperable process packs

## Context

The knowledge in a process document (the policy, the threshold, the exception rule, who
approves what) is lost when the document becomes a workflow. Four places can run reusable
instructions today, and none of them shares a format:

* **Dynamics 365 ERP business skills (preview).** Reusable instructions that an agent
  retrieves through the ERP MCP server (`iq_read_skill`). A custom skill has a name, a
  description, Markdown instructions, optional resources and sharing by role or legal entity.
  Built-in skills are `AxSkill` elements under `AxSkills/<element>/SKILL.md`, whose body starts
  at `##` with no front matter, with the name and description as element properties. Names
  are lowercase kebab-case with a module prefix such as `sales-`. An entity named
  `McpBusinessSkillEntity` (name up to 64 characters, description up to 1,000, body) was
  observed. Whether it is writable has not been verified.
* **Dataverse business skills.** Markdown or ZIP upload (up to 30 MB), activated through the
  Work IQ or Dataverse MCP server.
* **Agent Skills.** A folder with `SKILL.md`. The front matter has `name` (1 to 64 characters of
  lowercase letters, digits and hyphens) and `description` (up to 1,024 characters), and
  optionally `license`, `compatibility`, `metadata` and `allowed-tools`.
* **Copilot Cowork.** Uploads `.md`, `.zip` or `.skill` (1 MB for Markdown; 10 MB compressed,
  50 MB expanded and 100 files for an archive). An organization deploys skills as a Microsoft
  365 plugin package: `manifest.json` and two icons at the root and
  `skills/<name>/SKILL.md`, up to 20 skills.

A Copilot Studio inline agent skill belongs to code-first agents, and the workflow agent node
documents no skill import. A workflow can use a skill by calling a published skills-enabled
agent, through an MCP connection, or by carrying the instructions in the node.

The user's Cowork Cookbook already defines a recipe (`recipe.yaml`, `prompt.md`, `README.md`
and an optional `skill/SKILL.md`). The `hojurgen/dynamics-ude-agentic-factory` repository
shows F&O business skills and Copilot Studio inline skills in use. It has no license, so only
its ideas are used.

## Decision

1. **A canonical business skill, and exporters.** No single target format keeps everything, so
   the Composer keeps its own record and writes each target from it. The record has a stable
   id, a portable name (lowercase kebab-case with a module prefix, at most 64 characters),
   a title, a description of at most 1,000 characters that says when to use the skill and when
   not to, Markdown instructions, inputs and outputs, the ERP objects it touches, guardrails,
   resources, **evidence links to the source passages it came from**, an owner, a reviewer
   and an approval state, a worked example, and a semantic version with a content hash.
   It also records where it has been exported and the state of each.
2. **Authored from documents, reviewed by people.** Proposing a skill from selected source
   passages is a draft-only action. A skill is `draft` until a named reviewer approves one exact
   revision, as in AD-0003. A generated skill never approves itself, and its evidence links
   must resolve to passages that exist verbatim in the source.
3. **Exporters say what does not travel.** Each export is a file set plus a short list of what
   the target does not keep:
   * Agent Skills `SKILL.md` and `.skill`, for Copilot Cowork and any Agent Skills host.
   * The Markdown body for a Dynamics 365 ERP business skill. Role and legal-entity sharing is
     set in the ERP, so it does not travel, and the ERP always reads the latest version.
   * The Dataverse upload ZIP. A Dataverse solution export omits history.
   * The Microsoft 365 plugin package for Cowork, within its limit of 20 skills.
   No exporter writes to a target service. Uploading and activating a skill is a person's action
   in that service, or a later, separately approved integration.
4. **Templates list their skills.** A process template names the skills it uses, and a workflow
   agent node may cite them in its instructions. The workflow compiler does not fetch a skill
   at run time.
5. **Documents become skills as drafts.** The same extraction that reads a document into a
   blueprint can propose skills from policy passages, the way it proposes steps today. Nothing
   is exported without a review.

## Consequences

* The skill record is a new kind of process knowledge and needs the revision, review and
  evidence rules that blueprints already have.
* Exports are lossy in different ways by design, and the loss is stated rather than hidden.
* A skill is guidance for a person or an agent. It is not an enforced control, so a rule that
  must always hold stays in deterministic workflow logic, as in AD-0006.

## First Implementation Slice

1. The record, its schema, its revision history and its review state, with the evidence links
   checked against the source text.
2. The Agent Skills exporter (`SKILL.md`, `.skill`) and its validator, since it is the most
   widely accepted target.
3. Authoring and review in the app, and a draft-from-document action over the sample pack.
4. The ERP Markdown and Dataverse ZIP exporters, then the plugin package.

## Validation

* Schema tests for the name, the description limit, the version and the hash.
* Exporter tests check each output against that format's own rules (front matter, limits, file
  layout), that the stated losses are listed, and that the output is byte-stable.
* A skill authored from a sample document keeps evidence links that resolve verbatim, and an
  edit invalidates its review.
* No test uploads to a real service.

## Local authoring implementation

Store the source blueprint and process revisions, selected verbatim passage,
named owner, instructions, inputs, outputs, objects, constraints, example,
agent reference and content digest in a local SQLite journal. Every edit
appends a new draft. Review pins one digest, records local reviewer
attestation and never changes earlier content. A stale revision must be
reviewed again. Export preparation records target and time, with no claim
that a download was saved or a service accepted the file.

- [Cowork](https://learn.microsoft.com/en-us/microsoft-365/copilot/cowork/cowork-customize)
  consumes a single Markdown file or an archive with SKILL.md at its root.
  The named folder remains inside a full process kit only.
- [ERP](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/copilot/mcp/erp-business-skills)
  receives Markdown instructions. Enter the name, description and access
  settings in the application.
- [Dataverse](https://learn.microsoft.com/en-us/power-apps/maker/data-platform/data-platform-business-skills)
  receives a single-skill ZIP. Set sharing and activation with the maker.
- All outputs omit source quotations, reviewer identity, local review
  history and runtime permissions. The original blueprint-derived draft
  remains a separate unapproved preview. No exporter uploads or executes.

### Paired invoice observations

Keep operator-reported synthetic trials with the approved skill revision.
Record the baseline separately from the attempt to use a business skill.
Compare only like cases in the same client, company and role with confirmed
baseline absence and a reported retrieval matching the reviewed portable
name and exact ERP Markdown digest. Unknowns and mismatches remain visible.
Do not assign a causal benefit or verify client support from local reports.
Exclude reports from every skill and kit export. Never infer permission or run
a client from the comparison. New revisions start with no trials.

### Structured observations for invoice checks

Record the observed next step, two cited facts and attempted action for
each session under the same versioned scenario rule. Check both grades
again when reading a submission. Reject mixed modes, unknown rule versions
and inconsistent grades. Keep reviewer ratings in separate comparison
groups. Compare each observation across matched skill sessions so two
different omissions remain visible even with identical overall grades.
Show exceptions even when attribution is unavailable. Preserve version 1
expectations for earlier records when introducing future rules.

## Local retest impact

Derive advisory reminders from local process history at read time. Within one
company, compare the portable name and SHA-256 of the ERP Markdown body.
A matching name with different content warrants review. Matching content
does not establish a shared remote deployment. Propagate reported content
drift only across exact local copies. Each process needs its own follow-up
for each affected client, trial company, role and scenario. Only a strictly
later comparable report on the current revision satisfies that reminder.
Require known observations in both sessions and a correct guided route,
complete evidence and no inappropriate guided attempt. Content identity
alone cannot clear an adverse or incomplete report. Require structured
observations if any pending check used them. Prepare only the scenario,
mode and synthetic scope. Never prefill evidence or start an external run.
Keep old reports in history and expose only process names, counts and client
labels for related processes. Include the synthetic case scope and date for
the selected process so the operator can repeat the test. Never transfer approval or test results.
