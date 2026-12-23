# Vendor invoice exceptions

Open **Blueprint library → Community → Vendor invoice exceptions** or import [the example file](vendor-invoice-exceptions.blueprint.json) in the library. Inspect the seven linked designs. Switch between short delivery, complete delivery and overbilling in the app preview. Quantities are synthetic. The preview does not run a prompt, evaluate price tolerances, approve an invoice or write records.

1. Review the file, supply a local owner role and select **Add to my library**.
2. Open **Blueprint library → My library → Customize & export** on the imported row. Change the name, app title, reviewer, evidence source or matching skill prompt. Choose **Apply to preview**. Check the approval step and sample screen.
3. Review the proposed change note. Save a new local collection to keep the original intact. For a portable copy, inspect the JSON, confirm sharing rights and choose **Download collection**. Names, prompts and change notes travel with the file. Use generic roles and remove sensitive details. Nothing is uploaded.
4. Import the downloaded JSON in another Composer workspace. Check the role, matching instructions, attribution and app title. A collection needs a version of Composer that understands its extension.
5. For company-specific changes, adopt the shared process from its overview. A company name is sufficient. Its local reviewer takes precedence in the preview. Company drafts stay private. Export a reusable design from the shared library.

## Scope

The collection extension pins seven designs to one revision. The native process graph is the workflow design. Its read, rule, agent and approval nodes bind the supporting designs. Deleting a required step prevents export. The workflow, app, agent and skills are specifications for review. This file cannot be deployed directly into Copilot Studio. The Dynamics 365 Finance option records an intended source only. Manual evidence requires no Dynamics tenant. Neither option contains a connection.

From the app directory run `npx vitest run server/collections.test.ts` for storage and validation tests. After `npm run build`, run `node windows/collection-smoke.mjs` with Edge installed for the interactive round trip in an isolated local workspace.
