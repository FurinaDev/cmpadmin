# Ensemble Consensus — Artistic Production & Score Library

## 1. Production Workspace Scope
- Dedicated artistic production environment for **Ensemble Consensus** (including the flagship production *9 Ocak 2027 — Görülmeyeni Duyma II: Bitkiler*).
- Focused role experience: `ensemble_only` users land directly in their production workspace and see only their assigned productions, rehearsal schedule, availability polls, accessible scores, and Ensemble channels—never unrelated administrative or HR modules.

## 2. Genuine File Management & Score Isolation
- **Supported Formats**: `PDF`, `MusicXML` (`.xml`, `.mxl`, `.musicxml`), `MIDI` (`.mid`, `.midi`), `WAV`, `MP3`, `TXT`, `DOCX`, and accessible Braille score formats (`.brf`, `.brl`).
- **Storage & Download Authorization**:
  - Uploaded files are validated against strict extension/MIME allowlists and stored outside public static directories (`data/uploads/scores/`).
  - Every download hits `GET /api/ensemble/scores/:id/download` and evaluates `canAccessScoreAsset` server-side.
  - Performers can ONLY download their assigned instrument's part (`part_name` matching their `ensemble_assignments.instrument`), `program_note`, and `audio_ref`—never another instrument's part or `full_score`.
  - Composers can upload and manage their own assigned works.
  - Conductors, Librarians, Artistic Unit Coordinator, and General Artistic Director hold full production score access.
- **Version Control & Distribution Automation**:
  - Approving or distributing a newer version of the same `(production_id, work_title, part_name)` atomically marks previous approved/distributed versions as `superseded`.
  - Distribution automatically posts a structured score update notice into the linked Ensemble production channel in CMP Connect.
- **Rehearsal Annotations & Braille Tracking**:
  - Measure-level rehearsal annotations (`ensemble_score_annotations`) and Braille accessibility status (`not_required → pending → preparing → review → printed → distributed`).
