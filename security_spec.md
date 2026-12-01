# SkyShift Arena III — Firestore Security Specification

## Data Invariants
1. A `UserProfile` document under `/users/{userId}` can only be read, created, updated, or deleted by the authenticated owner (`request.auth.uid == userId` with verified email).
2. `MatchRecord` documents under `/users/{userId}/matches/{matchId}` are immutable after creation and scoped strictly to `request.auth.uid == userId`.
3. `LeaderboardEntry` documents require `publicVisible == true` and owner UID matching `request.auth.uid == entryId`.
4. `MultiplayerRoom` documents enforce valid `roomCode`, bounded `memberUids` (`<= 16`), immutable `hostUserId` & `createdAt`, terminal locking when `status == 'ENDED'`, and server `request.time` timestamps.

## Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write on `/users/u1`.
2. Spoofed `userId` on profile create (`uid != request.auth.uid`).
3. Unverified email (`email_verified: false`) writing `/users/u1`.
4. Shadow extra field (`isAdmin: true`) injected into `/users/u1` update.
5. Oversized `callsign` (`> 24` chars) or `id` (`> 128` chars) resource poisoning.
6. Client-forged `createdAt` or `updatedAt` timestamp (`!= request.time`).
7. Non-owner mutating `/users/other/matches/m1`.
8. Updating an already-immutable `MatchRecord`.
9. Writing `publicVisible: false` to `/leaderboard/u1`.
10. Overwriting another pilot's `/leaderboard/other` entry.
11. Mutating an `ENDED` room `/rooms/R1` after terminal status lock.
12. Exceeding `memberUids.size() > 16` or forging `hostUserId` on room creation.
