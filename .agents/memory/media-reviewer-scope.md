---
name: Fraternity media reviewer scope
description: Who can review Chapter Spotlight posts submitted to fraternity media, and why it's scoped narrowly.
---

# Media reviewer scope

`isMediaReviewer(user)` (server/routes.ts) returns true ONLY for: System Admins,
SEC/staff (`hasType(user,"sec")`), and email-matched members of a commission whose
`isCommunications` flag is set (`getCommunicationsCommissionMemberEmails`).

**Why:** The user explicitly wanted reviewers = System Admins/SEC **plus** a single
designated "Communications Commission". The whole point of the `commissions.isCommunications`
flag is to scope reviewer access to ONE commission. Do NOT broaden this to all
commissioners / all "commission" types — that would defeat the flag. (A code review
suggested broadening; it was deliberately rejected.)

**How to apply:** If adding new media-review surfaces, gate them through
`isMediaReviewer`, not generic role checks. To make a commission's members reviewers,
toggle its "Communications Commission" checkbox in Manage Commissions.
