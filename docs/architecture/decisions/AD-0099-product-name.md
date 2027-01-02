---
title: Company Composer product name
status: Accepted
---

# AD-0099 · Name the app Company Composer

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob cb94544489e0435c911547b7266f5c9fe95f365e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for [#149](https://github.com/seangalliher/blueprint-composer/issues/149)

- Follow-up: [#156](https://github.com/seangalliher/blueprint-composer/issues/156) updates the display name after the Blueprint Composer preview.
- Dependencies: Windows Setup, Tauri shell, report and kit generators

Company and process design share a workspace. Use Company Composer for
the desktop, web fallback, documentation and newly generated materials.
Retain Alpha status. The community library Composer Blueprints and the Infinite
Company Factory vision have separate identities.

## First Implementation Slice

Keep the existing package, installer filename, executable, workspace,
registry, authentication and single-instance identifiers. Do not rewrite
previous exports, historical credits or signed artifacts. Preserve the
reference collection's attribution and digest.

On Windows validate shortcut ownership by target, working directory and
arguments. Refuse destination collisions before swapping the runtime.
Retire owned Process Blueprint Composer and Blueprint Composer shortcuts
after successful registration. Keep the existing Studio sign-in entry and
remembered preference. Use companycomposer.com for the desktop product and
composerblueprints.com for the library. Keep the Company Model Explorer view.

## Validation

Check the browser title, launcher metadata and shortcut collision handling.
Verify both clean installation and upgrade using a disposable Windows profile.
