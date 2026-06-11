---
name: drizzle-kit push interactivity
description: Why `npm run db:push` can stall and how to add a simple table without it
---

`npm run db:push` (drizzle-kit) is an interactive prompt. For a brand-new table
it sometimes asks "Is X created or renamed from another table?" and pre-lists an
unrelated existing table (e.g. `sessions`) as a rename candidate.

**Problem:** It requires a real TTY. Piping `printf '\n' | npm run db:push` does
NOT select the highlighted option — the menu just re-renders and the command
hangs in non-interactive tool environments.

**How to apply:** For a simple new table, skip push and create it directly with
`psql "$DATABASE_URL" -c "CREATE TABLE IF NOT EXISTS ..."` matching the Drizzle
schema column-for-column (snake_case names, serial PK, unique constraints,
defaults). Keep the table definition in `shared/schema.ts` so the ORM types stay
correct; the SQL just materializes it. Verify with `psql ... -c "\d table"`.
