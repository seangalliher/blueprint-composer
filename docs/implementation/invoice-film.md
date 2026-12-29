# Invoice rehearsal footage

This is the local portion of the Alpha story (#130). Record the Windows
installation with synthetic data. Keep all media outside Git. No Studio
connection, model session, customer file, external media service or social
posting is needed.

## Run from app

Use the installed Windows Alpha, the repository's Node and Playwright
dependencies, Edge and FFmpeg with ffprobe, libass and libx264. Stop
other collection walkthroughs before starting.

```powershell
node windows/public-collection.mjs
if ($LASTEXITCODE) { throw 'Stop before filming. Check both public downloads.' }
node windows/invoice-film.mjs
```

The first command checks the public library signed out at 1280 and 390 CSS
pixels. The second opens the exact mobile download in a fresh workspace,
checks the pinned source digest, edits the reviewer, walks the simulated
decision and saves the complete design locally. It requires a successful
local import with zero external calls. It records five clips, stills and
the installed version in the printed build directory. Render that folder
once, substituting its actual name below.

```powershell
node windows/render-invoice.mjs build/walkthrough-COMMIT-TIMESTAMP
```

The silent cut is 25 seconds at 1080 × 1350. It uses the real interface
with editorial captions, cuts and held frames. Use the SRT as a text
alternative. The first frame should show Compare quantities selected,
the ordered, received and invoiced values and the rehearsal disclosure.
Inspect every shot at phone size, especially the first frame after trimming.
Record any unexpected UI, timing, sensitive details or cropped text.
Do not distribute unreviewed captures.

## Optional second take · Hand the design to another team

Use the built-in complete invoice collection. Set the process name to
Regional supplier review, the reviewer to Regional controller and the
measure to Minutes to resolution. Update the preview. Ask for one
correction on camera, changing the measure to Minutes to decision.
Walk through Short delivery to the human checkpoint and save locally.

Reopen the draft. From My library, choose Customize & export. Explain the
reviewer and measurement change in **What changed?** Inspect the file and
license before confirming and downloading. Import it in an empty demo
workspace with a local owner. Show the reviewer on the map and the
corrected measure. Verify that no live workflow link followed the draft.

The installed collection test exercises this handoff. If an external
assistant operates the interface for a recording, retain the actual
interaction and label cuts. Test automation alone cannot establish
assistant behavior or usability for an independent team.

## Evidence boundaries

On build 8165b32 the public file SHA-256 was
`9e6e9325e40498b7d308162d19ed01c62cfad9e915dc16cf082338da5dc1545c`.
The controller reviews a proposal. The agent step illustrates a proposed
responsibility. Neither an agent execution nor payment occurred. The film
does not demonstrate deployment of this collection. Use separate, sanitized
footage of a supported connected pilot to show an actual sandbox run.

Before release, show the first five seconds silently to new viewers.
Ask what happened, who should decide, and what they believe the software
actually did. After the full cut, ask which step they would change and
where they would go to try the blueprint. Record anonymous observations
with consent. A machine check of timing and captions does not demonstrate
viewer comprehension.
