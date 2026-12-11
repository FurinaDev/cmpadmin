# CMP Connect — Internal Communication & Collaboration System

CMP Connect is ÇMP Core's native institutional communication product, distinct from Official Announcements and external Mail Center.

---

## 1. Channel & Conversation Taxonomy

1. **Organization-Wide Channels**:
   - `#genel-ekip`, `#duyurular`, `#organizasyon`, `#fikirler`, `#etkinlikler`, `#yardim`
   - Accessible to authorized internal CMP members (excludes `external_collaborator` unless explicitly added).
2. **Private Unit Channels**:
   - One dedicated private channel per active coordination unit (`#kurumsal-iletisim`, `#insan-kaynaklari`, `#sanat`, `#etkinlik-yonetimi`, `#proje-yonetimi`, plus any dynamically created unit).
   - Access dynamically reflects active `unit_memberships`, active coordinator/responsible offices, and audited executive oversight (GAD & SG).
3. **Project & Event Channels**:
   - Created per project or event (e.g., `Görülmeyeni Duyma II — Üretim Ekibi`) with membership scoped to authorized participants.
4. **Ensemble Consensus Channels**:
   - Production-scoped channels (`#ensemble-genel`, `#gorulmeyeni-duyma-ii-uretim`, `#nota-revizyonlari`) synced with production assignments. Automatically receives system updates when a score version is approved or distributed.
5. **Direct & Group Messages**:
   - 1-to-1 and named group conversations stored in `conversations` & `conversation_participants`.
   - **Strict Privacy**: Visible ONLY to listed participants. Administrative global roles do NOT silently bypass participant isolation.

---

## 2. Core Messaging Capabilities

- Send, edit own, and soft-delete own messages with revision tracking.
- Threaded replies (`parent_message_id`), emoji reactions (`message_reactions`), `@mentions` with instant notifications, pinned messages (`message_pins`), real file attachments (`message_attachments` via confined upload/download), unread counters, and permission-filtered message search.
- **Contextual Institutional Actions**:
  - Convert any message into a **Task** (links back to source message).
  - Add a **Calendar Entry** directly from a message.
  - Push a message into a **Meeting Agenda**.

---

## 3. Realtime & Mobile Architecture

- **Hostinger-Compatible Realtime**: Persisted in SQLite/MariaDB and polled cleanly via `src/lib/realtimeAdapter.ts` (pauses automatically when tab is hidden, immediate optimistic refresh on send). Adapter interface supports future Ably/Pusher pub/sub without refactoring UI components.
- **Mobile Navigation**: Master-detail transition on `< lg` viewports (Channel/DM List → Dedicated Full-Width Chat View with Back button and touch-sized composer).
