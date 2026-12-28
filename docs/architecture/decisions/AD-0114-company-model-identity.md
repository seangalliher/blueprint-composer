---
title: Pin portable company objects separately from local revisions
status: Proposed
---

# AD-0114 · Company model identity and compatibility

- Human decision owner: Project maintainer
- Delivery status: Proposed for #150, #152 and #154
- Dependencies: AD-0109, AD-0028

## First Implementation Slice

Use a small versioned manifest alongside the existing process packs.
Resolve from explicitly supplied files without network requests. Validate
the complete dependency graph and public reuse rights before projecting
the model. Bind each collection by canonical digest, pack and collection
revision. Bind object IDs to explicit slots and node IDs. An object may
be used more than once. Never merge assets on label similarity.

Use source ID, source revision, canonical digest and object ID in public
references. Maintain local instance identity in a separate private file.
Treat old revisions as immutable and reject ambiguous route lookups. An
approval definition conveys no actual approval. The public format carries
only illustrative evidence. Operational evidence stays in its own store.

## Validation

Round trip duplicate labels in different companies, a shared agent,
renames, historic versions and retirements. Reject unknown formats,
missing objects, cycles, private bindings, mismatched digests or rights
and broken approval links. Exercise the validator on the public invoice
collection and the existing local sample as distinct sources.
