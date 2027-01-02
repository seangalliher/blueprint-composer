---
title: AD-0019 Process Kits
description: A process kit is a meal kit for one business process, with the prompts, skills, evidence, cost and value that Copilot Cowork needs to perform it.
status: Accepted
ms.date: 2026-12-18
---

# AD-0019: Process Kits

- Status: Accepted
- Priority: P1
- Human decision owner: Sean Galliher (@seangalliher)
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 7725bbb14d10bbcf65ae1213b7facb6cc38660ed
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: A kit covers one process. Company, component and enterprise blueprints have their own work in #230 and #231.
- Delivery status: Local kit, sample cases, reviewed skills, standalone Cookbook drafts and skills-only plugin downloads implemented for #8. External publication and installation remain manual.
- Dependencies: AD-0018 business skills; AD-0008 interoperable process packs; AD-0011 process economics and scenarios

## Context

A business process is more than a workflow. A team that wants to perform one with Copilot
Cowork also needs the prompts to start it, the skills that carry its rules, the evidence
behind them, what it costs and what it is worth. The Composer holds each of those in a
different place, and the Cowork Cookbook holds recipes that carry a prompt and a skill but no
cost or value.

The Cookbook's recipe is `recipe.yaml` (id, title, summary, plugin, process tags, recipe type,
difficulty, whether it mutates data, who generated and who reviewed it, status, license, the
skills it uses, authors, created date and version), `prompt.md`, `README.md` and an optional
`skill/SKILL.md`, released under CC-BY-4.0. Copilot Cowork takes skills as `.md`, `.zip` or
`.skill` files and organizations deploy them as a Microsoft 365 plugin package (see AD-0018).

## Decision

1. **A kit is a folder, and a ZIP of that folder.** One kit holds one process at one blueprint
   revision:

   ```text
   kit.yaml                    process, version, owner, status, systems touched, what it changes
   evidence.json               the sources the blueprint cites, with their hashes
   prompts/<name>.md           the prompts, one file each
   skills/<name>/SKILL.md      the business skills it uses (AD-0018)
   references/cost-estimate.md       modeled Copilot credit cost, with its assumptions
   references/business-value.md      modeled value, with its assumptions
   cases/<name>.json           a sample case (from the sample pack)
   exports/                    the `.skill` files and the Cowork plugin package
   ```

2. **Cost and value come from the models that already exist.** The numbers are the modeled
   Copilot credit consumption and the Outcomes ROI from Decision Lab (AD-0011), written with
   their assumptions and the date. They are labeled modeled and never presented as measured. A
   kit never states a saving as realized. They model the complete Copilot Studio workflow, not
   the use of the kit's prompts in Copilot Cowork. The model weights the credits and minutes of
   each path before they are rounded for display (`#88`), so a monthly figure is never a
   rounded one multiplied by the volume of a month. Money is held in millionths of a dollar, and
   a kit does not state a direction for a net effect or a cost of no more than a cent a month.
3. **A kit says what it changes.** `kit.yaml` lists the systems the process reads, the ones it
   would write to after approval, and the approvals it needs. A process that only drafts says so.
4. **Compatible with the Cookbook.** A kit can be turned into a recipe: `prompt.md`,
   `skill/SKILL.md` and a `recipe.yaml` whose required fields are filled from `kit.yaml`. Cost and
   value stay outside `recipe.yaml`, which has no field for them. The license of the output is the
   author's choice, and the exporter does not set one silently.
5. **Review is part of the kit.** The kit records who reviewed which exact blueprint and skill
   revisions. A kit built from unreviewed content is marked draft and says so in its first
   lines.
6. **Export only.** Building a kit writes files. Publishing it to a catalog, deploying the plugin
   package to a tenant or uploading a skill is a person's action or a later, separately approved
   integration.
7. **A kit has a size budget.** A kit, and a skill drafted on its own, is built from a copy of a
   valid blueprint whose compact JSON fits in 512 KiB (`MAX_JSON_BYTES`, the size that the
   Composer accepts in one request). A larger blueprint is refused at once, before anything is
   hashed or modeled, with a message that says so. The budget bounds the files that are built
   (the blueprint hash, the evidence file, the ZIP). It is not a statement that a blueprint is or
   is not saved: a pack can import a larger one. The blueprint schema alone allows far more (512
   sources of 200,000 characters each), which no saved blueprint reaches, and a budget on the
   total is the one rule that holds for every shape of blueprint. The skill has its own limit of
   1,000,000 bytes, which a blueprint within the budget can still exceed (a text of markup
   characters is written twice), and which is refused, not cut.

## Consequences

* The kit is derived data. The blueprint, skills and models stay the source of truth, and a kit
  records the revisions it was built from so a stale kit can be detected.
* The 20-skill limit of a Cowork plugin package applies to a kit's package, and the exporter says
  so when a kit needs more.
* Sharing a kit outside the organization is a content and licensing decision for a person, not
  for the exporter.

## First Implementation Slice

1. `kit.yaml`, its schema and the builder for one template, using the blueprint, the cost model
   and the value model that already exist, with a sample case from the pack.
2. The ZIP export and a check that every file hash and figure agrees with the blueprint.
3. The Cookbook recipe export, then the Cowork plugin package once AD-0018 has its exporter.

## Validation

* A kit builds for each of the 16 templates. A test reads the kit back and checks that the files,
  the hashes, and the cost and value figures agree with the blueprint and the models.
* A kit built twice from the same revisions is byte-identical.
* A recipe export passes the Cookbook's own schema check for the fields it requires.
* A stale kit, built from an older blueprint or skill revision, is reported as stale.

## Alpha implementation boundary

Each built-in template gets its matching synthetic test case from the sample pack by exact template ID.
An unrelated custom design gets no invented case. A process kit can include a second, reviewed local
skill when both process and blueprint revisions match. Its review never extends to the other files.
Recheck the current saved revision before preparing exports. Do not include private reviewer names,
passage records or audit logs in a plugin or recipe.

Separate downloads have separate trust boundaries. The Cookbook draft needs explicit authorship,
rights and classification. A skills-only Microsoft 365 app package requires the publisher's own
identity, version and policy URLs. Neither export installs, publishes or grants ERP permissions.
