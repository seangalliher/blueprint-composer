---
title: Contributing to Process Blueprint Composer
description: How to set up, test, and submit changes to Process Blueprint Composer.
---

Thank you for your interest in Process Blueprint Composer. The project is
pre-release, so interfaces and file formats can change between commits.

## Ground rules

- Be respectful. All participation is governed by the
  [Code of Conduct](CODE_OF_CONDUCT.md).
- Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md),
  never in a public issue.
- Never commit credentials, tokens, cookies, browser profiles, live ERP or
  customer data, or raw recordings. See
  [Repository Boundaries](docs/development.md#repository-boundaries).
- Add third-party content (images, fonts, media, text) only when its license
  allows redistribution under Apache-2.0, and record its source in the pull
  request.

## Set up

Use Node.js 24 or newer. From the repository root:

```powershell
npm ci --prefix app
npm run dev --prefix app
```

See [Local Setup](docs/development.md#local-setup) for environment configuration
and ports.

## Before you open a pull request

Run the offline gates from the repository root:

```powershell
npm run lint --prefix app
npm run typecheck --prefix app
npm test --prefix app
npm run build --prefix app
```

Keep each change focused, add or update tests, and update the documentation your
change affects. The tests that run the real Copilot Studio bridge skip unless it is
installed (`npm run studio:install --prefix app`); CI installs it, so install it
locally if you change the MCP transport. A change to the interface also runs the
browser tests in CI, and the
[development guide](docs/development.md#build-verification) explains how to run them
on your machine. Architecture decisions live in the
[decision register](docs/architecture/decisions/README.md); propose a new or
changed decision there before implementing a cross-cutting change.

## Contribute a synthetic invoice pack

Use the [sample pack guide](samples/invoice-packs/README.md) to generate
a reproducible case, record what a reviewer should see and run the same
validation as CI. Changes to the generator require a separate code review.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/) in the form
`type(scope): description`, in the imperative mood. Common types are `feat`,
`fix`, `docs`, `refactor`, `test`, `build`, `ci`, and `chore`. Keep the
description under 100 characters.

## License of contributions

By submitting a contribution, you agree that it is licensed under the
[Apache License 2.0](LICENSE) (Section 5 of the license). Please certify that you
have the right to submit it by adding a `Signed-off-by` line to each commit
(`git commit -s`), which asserts the
[Developer Certificate of Origin 1.1](https://developercertificate.org/).
