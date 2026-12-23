---
title: Process Blueprint Composer app
description: React workbench and Node.js API package for Process Blueprint Composer.
---

This directory contains the React workbench (`src/`) and the Node.js API
(`server/`). Setup, configuration, architecture, and release status are
documented in the [repository README](../README.md).

Run these commands from this directory with Node.js 24 or newer:

| Command             | Purpose                                              |
| ------------------- | ---------------------------------------------------- |
| `npm ci`            | Install the locked dependencies                      |
| `npm run dev`       | Start the API and the Vite dev server on loopback    |
| `npm test`          | Run the offline unit and integration tests           |
| `npm run typecheck` | Type-check the client and server projects            |
| `npm run lint`      | Lint with Oxlint                                     |
| `npm run build`     | Type-check, then build the UI                        |

The API reads the repository-root `.env`, not an app-local file. Copy
[.env.example](../.env.example) to `.env` before the first run.
