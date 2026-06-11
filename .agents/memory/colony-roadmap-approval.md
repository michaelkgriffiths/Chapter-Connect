---
name: Colony roadmap operational approval flow
description: How colony operational-program items use a two-step submit→accept flow and how files are gated.
---

# Colony Road Map — Operational Programs approval

- Roadmap items in category `"operational"` (the 7 Operational Programs, listed in `OPERATIONAL_PROGRAMS` in `shared/colonyRoadmap.ts`) use a **two-step** flow instead of the single `isComplete` checkbox: colony officers toggle `submittedForReview`, then **staff** toggle `isAccepted`. An operational item counts as "done" when `isAccepted`; all other categories still count `isComplete`.
- **Staff = System Admin OR SEC OR any district officer (DGM/ADGM or district-type) OR Commissioner (`hasType("commissioner")`/`hasRole("COMM")`)**. Critically this EXCLUDES the colony's own chapter officers so a colony can't self-accept. Server computes `isStaff` in `loadAgcContext()` and must stay in sync with the client `canAccept` in `ChapterDetail.tsx`, and with `isColonyStaff()` (global template upload/delete gate). All three include the same set.
  **Why:** an earlier pass had server `isStaff` narrower than client `canAccept`, so some users saw the Accepted checkbox but got 403s.
  **How to apply:** the roadmap PATCH route gates by FIELD — colony-side fields (`isComplete`/`dueDate`/`submittedForReview`) require `isOfficer`, while `isAccepted` requires `isStaff`. The early guard allows `isOfficer || isStaff` through, then enforces per-field. Don't widen `isOfficer` globally (it's shared by all AGC routes via `loadAgcContext`).
- **Educational Workshops (`category: "workshop"`) use a SEPARATE approval gate from Operational Programs.** They have a single "Approved" checkbox bound to `isAccepted` (no submit-for-review step). A workshop counts as "done" when `isAccepted` — `isItemDone` treats `operational` and `workshop` the same.
  - **Workshop approver = System Admin OR DGM/ADGM (by ROLE) OR the colony's own AA (Alumnus Advisor, a chapter role).** Server `isWorkshopApprover` in `loadAgcContext()`; client `canApproveWorkshops` in `ChapterDetail.tsx`.
  **Why:** AA is a *chapter* role (in `CHAPTER_POSITIONS`), NOT a district role — so the colony's own AA legitimately approves its workshops, unlike operational `isStaff` which excludes the colony's own officers.
  **How to apply:** keep the two gates exactly in sync and DGM/ADGM must be checked **by role** (`userAllRoles.includes("DGM"/"ADGM")`), NOT the broad frontend `isDistrictOfficer` (which also includes `userAllTypes.includes("district")` and would let district-typed/SEC users see an "Approved" box the API 403s). The roadmap PATCH route branches on `item.category === "workshop"` → require `isWorkshopApprover`, else (operational) require `isStaff`.
- Every colony file MUST be associated with one of the 7 programs — enforced server-side in `POST /api/chapters/:id/colony/files` (rejects null/empty).
- **Example/template docs are GLOBAL, not per-chapter.** They live in a separate `colony_templates` table (no `chapterId`) with their own routes `GET /api/colony/templates` (any authed user) + `POST`/`DELETE` (staff-only via `isColonyStaff()`). One shared set is downloadable by every colony.
  **Why:** templates are generic fraternity-wide examples (full of `[Chapter Name]` placeholders) and there are often zero colony chapters in the DB, so a per-chapter store had nowhere to live and would force re-uploading to each colony. The legacy `colony_files.isTemplate` column still exists but is dead (always false) — colony file uploads are submissions only.
