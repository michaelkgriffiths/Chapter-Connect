---
name: Roster name matching from scraped KappaSig data
description: How to safely link scraped kappasig.net rows (AGC entries, FACE, etc.) to chapter_members roster rows.
---

When matching scraped kappasig.net rows to `chapter_members`, always prefer the
Salesforce contact id; fall back to a normalized-name match (`normalizeMemberName`,
order-independent token set) **only when exactly one** roster member normalizes to
that name.

**Why:** chapters can have two brothers whose names normalize identically. A plain
`Map<normalizedName, member>` silently overwrites on collision, so totals/entries
get misassigned to the wrong person. Discovered during AGC individual-entries work —
the per-member totals path had this latent bug too.

**How to apply:** build `Map<string, member[]>` and treat length>1 as unmatched
(never auto-assign). The `matchMember(contactId, name)` helper in `refreshChapterAgc`
(server/routes.ts) is the canonical implementation — reuse that pattern for any new
scraped-data→roster linkage.
