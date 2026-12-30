---
title: Company Composer product name
status: Proposed
---

# AD-0099 · Name the app Company Composer

- Human decision owner: Project maintainer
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
