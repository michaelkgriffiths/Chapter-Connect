---
name: District officer session identity
description: How district-type officers (DGM/ADGM/SEC/Commissioner) are represented in the auth session, and the districtId gotcha.
---

# District officer session identity

District officers (DGM, ADGM, SEC, Commissioner) all authenticate as `officerType: "district"`
and resolve via `storage.getDistrictOfficer(id)`. SEC/Commissioner are distinguished only by their
position `type` ("sec" / "commissioner") landing in the session `allTypes` array — they are NOT a
separate login type or table.

**Gotcha:** the session `chapterId` is always `null` for district officers, and `districtId` was
historically also `null` because it was only derived from a chapter. Any feature that needs to scope
by a district officer's own district must surface `district_officers.districtId` explicitly (done at
login + a self-heal backfill in `GET /api/auth/user`).

**Why:** the PNM Exchange chapter picker needs the officer's district to (a) put a DGM's own district
first and (b) limit lower district officers to their own district. Relying on session `districtId`
without surfacing it would silently break that scoping.

**How to apply:** when scoping any officer-facing list by district, treat a null `districtId` as
"unknown" and fail closed (show nothing) for district-limited roles rather than exposing everything.
Staff tier = System Admin OR `allTypes` includes "sec"/"commissioner"; there is no "staff" officer type.
