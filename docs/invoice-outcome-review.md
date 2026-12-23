# Invoice quality review for managed Windows installations

A reviewer confirms the correctness of individual invoice decisions from
an independent system of record. A workflow success signal, an operator's
own report, or a signed copy of the operator's figures is insufficient.
This optional integration requires an external reviewer. Composer does
not issue reviewer credentials or send records outside the workspace.

## Administrator setup

Use a managed Windows installation with Windows in C:\Windows. Assign a
separate controls authority to the company. It holds an Ed25519 signing key
outside the Composer workspace. Verify custody and the public key through
an independent channel. Use 64-bit machine policy to set a REG_SZ value
named `Ed25519SPKI` containing the public key in standard Base64-encoded
DER SubjectPublicKeyInfo at the following key.

```text
HKLM\SOFTWARE\Policies\BlueprintComposer\InvoiceReview\<company-uuid>
```

Use the local company UUID from the reviewed scope. Operators must have
read-only access to this policy and no access to the private key. Avoid
self-administered devices for independent assurance. Verify company and
deployment mappings separately from the user's scope file. Removing or
replacing the key invalidates old reports on the next check. This is a
point-in-time check with no historical key store or automatic revocation.
Non-Windows systems and absent policy cannot corroborate a report.

## Controls team procedure

1. Receive the approved scope file through the organization's normal
   transfer channel. It contains pseudonymous operational information.
2. Confirm company, process and blueprint identities and revisions, the
   published workflow URL and service revision, population, cases, scenarios
   and step timestamps against independent records. Decline mismatched
   scopes. Do not echo a scope without reconciling it.
3. Determine the correctness of each case independently. Use true for a
   correct decision, false for a failure and null for missing evidence.
   Include exactly one verdict per supplied case.
4. Build the following object with the downloaded scope substituted for
   the empty object. Preserve its property and record order. The issue
   time is UTC, after the last event and no later than the current time.

```json
{
  "purpose": "composer.invoice-quality.v1",
  "issuedAt": "2026-03-05T12:00:00Z",
  "scope": {},
  "verdicts": [
    {"case": "case-001", "correct": true},
    {"case": "case-002", "correct": null}
  ]
}
```

5. Serialize with JavaScript JSON.stringify semantics, without indentation
   or trailing newline. Sign those exact UTF-8 bytes with Ed25519. Return
   a JSON file with only two fields. The string `message` holds the serialized
   text and `signature` holds the standard padded Base64 signature. The
   message limit is 300,000 characters. The file limit is 480,000 bytes.
   No key or key location belongs in the report.

A report covers only the stated historical verdicts. It does not certify
deployment safety, causal effects, cost, duration, sampling fairness or
the current state of the business. Composer does not persist the comparison.
Keep the signed evidence and the source review in the controls system.

## Automated coverage

On pushes to main, the GitHub-hosted Windows runner creates a temporary
company and simulates publication in a disposable SQLite workspace.
The test records a synthetic cohort shaped like an observed submission
through the owner review path. It checks the local HTTP API before key
installation, after installation, after rotation with both the previous
and current signatures, and after removal. Only a random test company’s
public key is installed. The test reopens the database to check that the
journal is unchanged. This exercise supplies no evidence about real
invoices or an organization's independent review system.
