# Blink Web ⇄ Android feature audit — 2 December 2026

## Source checked

- Web + API: `techninxa2026-design/blink`, starting at main commit `8433e13dcb0c3bd30670e90e82d45608c793f5a8`.
- Android: `techninxa2026-design/blink-andrid-app`, starting at main commit `a6d808ec1c01803460fdce2f4e19447fe2835fce`.
- New work: Web/API PR #24 and Android PR #11.
- Maintained Flutter app: `blink_android/` in **Android repository**, not the prototype in the Web monorepo.

"Implemented" below means matching source/UI/API code was located. It does **not** mean end-to-end production certification. The live server, real accounts, camera/gallery permissions, physical-device WebRTC and provider email credentials were not accessible in this review.

| Functional area | Web | Android | Backend | Outstanding acceptance |
|---|---|---|---|---|
| Register, sign in, sign out | Implemented | Implemented | `/auth/*` | Device/session smoke tests |
| Forgot/reset password | Added in PR | Added in PR | New `/auth/password/*` | Mail sender + DB sync + E2E |
| Home/public Moments vs My Moments | Implemented | Implemented | `/moments`, `/moments/mine` | Multiple accounts/feed privacy |
| Moment camera/gallery/photo/video | Implemented | Implemented | `/moments/upload` | Gallery codecs, media sizes |
| Face filters/original music | Browser implementation | Native vector/ML implementation | Media APIs | Visual parity on real devices |
| Moment views/comments/threaded replies/reactions/BP gifts | Implemented | Implemented | `/moments/:id/*` | Ownership, concurrency, media |
| Reels upload/feed/playback/reactions/comments/share | Implemented | Implemented | `/reels/*` | Stream/video codec acceptance |
| Public profiles, images, friend requests | Implemented | Implemented | `/profile/*`, `/friends/*` | Accept/decline/block edge cases |
| Messenger, media, one-time messages, groups | Implemented | Implemented | `/inbox/*` | Cross-device sync/security |
| Voice and video calling | Implemented | Implemented | `/calls` WebSocket + REST | Device/WebRTC/ICE/TURN testing |
| Check-ins and IRL plans/invitations/chat | Implemented | Implemented | `/checkins/*`, `/irl/*` | Location/time-zone checks |
| Secrets, Hearts and reactions/reveals | Implemented | Implemented | `/secrets/*`, `/hearts/*` | Ownership/access review |
| Exchange, offer threads/chat | Implemented | Implemented | `/Exchange/*` | Offer acceptance + edits |
| Creator Tasks, images/videos, participation, reviews | Implemented | Implemented | `/creator-tasks/*`, `/task-participations/*` | Large uploads, reward integrity |
| Business Match profiles, discovery, requests, chats, meetings | Implemented | Implemented | `/business-match/*` | Role-based acceptance |
| BP wallet balance and recorded rewards | Added Web page in PR | Already implemented | `/profile/me/bp-activity` | Real balance and activity checks |
| Live notifications summary | Added Web page in PR | Already implemented | Aggregates six existing routes | Source failure/partial loading |
| General settings & theme | Added Web hub in PR | Already implemented | Local theme/session | Theme and keyboard layouts |

## Why no "100% functioning" percentage

No live multi-account E2E environment or signed physical-device deployment was provided, so source presence cannot be turned into a credible production-completion percentage. CI test success proves only what the workflows exercise.

## Explicitly not available as a shared production feature

- Persistent universal notifications ledger, per-event read status, server push/FCM — no dedicated server service. Both Web and Android now present **live actionable summaries**, not a fabricated history.
- BP cash-out/withdrawal — none implemented. BP wallet displays server-backed points and recorded reward receipts.
- Pixel-identical Web vs Android face lenses — platforms use separate rendering stacks.
- Android release signed with a production keystore — current Gradle release uses debug signing.
- Recovery email delivery without Resend domain/API credentials — requires production configuration.

## Release gate

1. Back up `blink_db` and verify restore procedure.
2. Set `RESEND_API_KEY` and `BLINK_RESET_FROM_EMAIL` privately on the NestJS server; sender domain must be verified.
3. Run `pnpm --dir apps/api exec prisma db push` against the correct database, then regenerate Prisma client and deploy API/Web together. **Do not blindly point database commands at production**.
4. Build Android using your real HTTPS `--dart-define=BLINK_API_URL=https://YOUR_API_HOST`. Emulator-only default is `http://10.0.2.2:3000`; do not ship that as production.
5. Check GitHub Actions builds and run real two-account acceptance, code email receive/reset/re-login, expired/reused wrong codes, logout old JWT, WebRTC revocation, public vs personal Moments, large media, all account actions and role checks.
6. Configure proper Android release signing and distribute signed build only after device testing.

If any of these are untested, report them as **not verified**, not complete.
