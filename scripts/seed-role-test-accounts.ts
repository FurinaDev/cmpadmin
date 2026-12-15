/**
 * ÇMP Core — Role & Authority Level Test Accounts Seeder (Dev/QA Only)
 *
 * Provisions clearly labeled test accounts across EVERY institutional role and
 * authority tier so the General Artistic Director can inspect each dashboard,
 * permission boundary, unit workspace, Ensemble part isolation, and Artist Portal.
 *
 * SAFETY:
 * - Refuses to run in NODE_ENV=production unless --force is explicitly passed.
 * - Never touches or alters user #1 (efe@cagdasmuzik.com) or existing real accounts.
 * - Fully idempotent: safe to re-run without duplicating rows.
 *
 * Usage:
 *   npx --yes tsx scripts/seed-role-test-accounts.ts
 */

import { initDatabase, dbClient } from '../src/server/db.ts';
import { hashPassword } from '../src/server/security.ts';
import { DEFAULT_RESPONSIBLE_PERMISSIONS, type GlobalRole } from '../src/domain/types.ts';

const TEST_PASSWORD = process.env.CMP_TEST_ACCOUNT_PASSWORD || 'CmpTest2026!';

interface EntityMembershipSpec {
  entitySlug: 'cmp' | 'parantez' | 'sanatsahnede' | 'oyunekipman';
  roleKey: string;
  title: string;
  organKey?: string | null;
}

interface SeedAccountSpec {
  email: string;
  fullName: string;
  globalRole: GlobalRole;
  title: string;
  unitSlug?: string;
  office?: 'coordinator' | 'responsible' | 'member';
  appointedExecutiveBoardSeat?: string;
  entityMemberships?: EntityMembershipSpec[];
  skills?: string[];
}

const PROTECTED_REAL_EMAILS = new Set([
  'efe@cagdasmuzik.com',
  'efeozkaniletisim@gmail.com',
]);

const ACCOUNTS: SeedAccountSpec[] = [
  // 1. Üst Yönetim ve Kurullar (Executive & Boards)
  {
    email: 'test.gsy@cagdasmuzik.com',
    fullName: 'Test Genel Sanat Yönetmeni',
    globalRole: 'general_artistic_director',
    title: 'Genel Sanat Yönetmeni (Test Hesabı)',
    skills: ['Sanat Yönetimi', 'Yönetişim', 'Strateji'],
  },
  {
    email: 'test.genelsekreter@cagdasmuzik.com',
    fullName: 'Test Genel Sekreter',
    globalRole: 'secretary_general',
    title: 'Genel Sekreter (Test Hesabı)',
    entityMemberships: [
      {
        entitySlug: 'sanatsahnede',
        roleKey: 'operations',
        title: 'SanatSahnede Operasyon Sorumlusu (Geri Alınabilir Üyelik)',
      },
      {
        entitySlug: 'oyunekipman',
        roleKey: 'operations',
        title: 'OyunEkipman.com Operasyon Sorumlusu (Geri Alınabilir Üyelik)',
      },
    ],
    skills: ['Yürütme Kurulu', 'Sekreterya', 'Hukuk & Uyum'],
  },
  {
    email: 'test.yk.uye@cagdasmuzik.com',
    fullName: 'Test Yürütme Kurulu Üyesi',
    globalRole: 'member',
    title: 'Atanmış Yürütme Kurulu Üyesi (Test)',
    appointedExecutiveBoardSeat: 'Atanmış Yürütme Kurulu Üyesi',
    skills: ['Kurumsal Yönetişim', 'Strateji', 'Karar Alma'],
  },
  {
    email: 'test.danisma@cagdasmuzik.com',
    fullName: 'Test Danışma Kurulu Üyesi',
    globalRole: 'advisory_board',
    title: 'Danışma & Sanat Kurulu Üyesi (Test)',
    skills: ['Sanatsal Danışmanlık', 'Kürasyon'],
  },

  // 2. Birim Koordinatörleri (Her 5 aktif koordinatörlük için tekil koordinatör)
  {
    email: 'test.koord.iletisim@cagdasmuzik.com',
    fullName: 'Test İletişim Koordinatörü',
    globalRole: 'member',
    title: 'Kurumsal İletişim Koordinatörü (Test)',
    unitSlug: 'kurumsal-iletisim',
    office: 'coordinator',
    skills: ['Kurumsal İletişim', 'Basın', 'Dijital Medya'],
  },
  {
    email: 'test.koord.ik@cagdasmuzik.com',
    fullName: 'Test İK Koordinatörü',
    globalRole: 'member',
    title: 'İnsan Kaynakları Koordinatörü (Test)',
    unitSlug: 'insan-kaynaklari',
    office: 'coordinator',
    skills: ['İnsan Kaynakları', 'Kullanıcı Yönetimi', 'Teşkilat Şemaları'],
  },
  {
    email: 'test.koord.sanat@cagdasmuzik.com',
    fullName: 'Test Sanat Koordinatörü',
    globalRole: 'member',
    title: 'Sanat Koordinatörü (Test)',
    unitSlug: 'sanat',
    office: 'coordinator',
    skills: ['Repertuvar', 'Ensemble', 'Kürasyon'],
  },
  {
    email: 'test.koord.etkinlik@cagdasmuzik.com',
    fullName: 'Test Etkinlik Koordinatörü',
    globalRole: 'member',
    title: 'Etkinlik Yönetimi Koordinatörü (Test)',
    unitSlug: 'etkinlik-yonetimi',
    office: 'coordinator',
    skills: ['Sahne Prodüksiyon', 'QR Check-In', 'Erişilebilirlik'],
  },
  {
    email: 'test.koord.proje@cagdasmuzik.com',
    fullName: 'Test Proje Koordinatörü',
    globalRole: 'member',
    title: 'Proje Yönetimi Koordinatörü (Test)',
    unitSlug: 'proje-yonetimi',
    office: 'coordinator',
    skills: ['Fon & Hibe', 'Proje Planlama', 'Bütçe'],
  },

  // 3. Birim Sorumluları (Her 5 aktif koordinatörlük için devredilen yetkili sorumlu)
  {
    email: 'test.sorumlu.iletisim@cagdasmuzik.com',
    fullName: 'Test İletişim Sorumlusu',
    globalRole: 'member',
    title: 'Kurumsal İletişim Birim Sorumlusu (Test)',
    unitSlug: 'kurumsal-iletisim',
    office: 'responsible',
    skills: ['İçerik Planlama', 'Bülten'],
  },
  {
    email: 'test.sorumlu.ik@cagdasmuzik.com',
    fullName: 'Test İK Sorumlusu',
    globalRole: 'member',
    title: 'İnsan Kaynakları Birim Sorumlusu (Test)',
    unitSlug: 'insan-kaynaklari',
    office: 'responsible',
    skills: ['İK Operasyon', 'Kullanıcı Yönetimi', 'Oryantasyon'],
  },
  {
    email: 'test.sorumlu.sanat@cagdasmuzik.com',
    fullName: 'Test Sanat Sorumlusu',
    globalRole: 'member',
    title: 'Sanat Birim Sorumlusu (Test)',
    unitSlug: 'sanat',
    office: 'responsible',
    skills: ['Nota Takibi', 'Sanatçı Koordinasyonu'],
  },
  {
    email: 'test.sorumlu.etkinlik@cagdasmuzik.com',
    fullName: 'Test Etkinlik Sorumlusu',
    globalRole: 'member',
    title: 'Etkinlik Yönetimi Birim Sorumlusu (Test)',
    unitSlug: 'etkinlik-yonetimi',
    office: 'responsible',
    skills: ['Salon Lojistiği', 'Teknik Takip'],
  },
  {
    email: 'test.sorumlu.proje@cagdasmuzik.com',
    fullName: 'Test Proje Sorumlusu',
    globalRole: 'member',
    title: 'Proje Yönetimi Birim Sorumlusu (Test)',
    unitSlug: 'proje-yonetimi',
    office: 'responsible',
    skills: ['Hibe Raporlama', 'Aşama Takibi'],
  },

  // 4. Birim Üyeleri (Her 5 aktif koordinatörlük için standart üye)
  {
    email: 'test.uye.iletisim@cagdasmuzik.com',
    fullName: 'Test İletişim Üyesi',
    globalRole: 'member',
    title: 'Kurumsal İletişim Üyesi (Test)',
    unitSlug: 'kurumsal-iletisim',
    office: 'member',
    skills: ['Sosyal Medya', 'Arşiv'],
  },
  {
    email: 'test.uye.ik@cagdasmuzik.com',
    fullName: 'Test İK Üyesi',
    globalRole: 'member',
    title: 'İnsan Kaynakları Üyesi (Test)',
    unitSlug: 'insan-kaynaklari',
    office: 'member',
    skills: ['Gönüllü İletişimi'],
  },
  {
    email: 'test.uye.sanat@cagdasmuzik.com',
    fullName: 'Test Sanat Üyesi',
    globalRole: 'member',
    title: 'Sanat Birimi Üyesi (Test)',
    unitSlug: 'sanat',
    office: 'member',
    skills: ['Program Notları'],
  },
  {
    email: 'test.uye.etkinlik@cagdasmuzik.com',
    fullName: 'Test Etkinlik Üyesi',
    globalRole: 'member',
    title: 'Etkinlik Yönetimi Üyesi (Test)',
    unitSlug: 'etkinlik-yonetimi',
    office: 'member',
    skills: ['Konser Karşılama'],
  },
  {
    email: 'test.uye.proje@cagdasmuzik.com',
    fullName: 'Test Proje Üyesi',
    globalRole: 'member',
    title: 'Proje Yönetimi Üyesi (Test)',
    unitSlug: 'proje-yonetimi',
    office: 'member',
    skills: ['Araştırma'],
  },

  // 5. Çoklu Yapı, Girişimler ve İzole Hukuk Danışmanları (v4.0 / v4.1)
  {
    email: 'test.parantez@cagdasmuzik.com',
    fullName: 'Test Parantez Derneği Yöneticisi',
    globalRole: 'external_collaborator',
    title: 'Parantez Derneği Kurucu / Yönetim Kurulu Üyesi (Test)',
    entityMemberships: [
      {
        entitySlug: 'parantez',
        roleKey: 'board_member',
        title: 'Yönetim Kurulu Üyesi',
        organKey: 'yonetim_kurulu',
      },
    ],
    skills: ['Dernek Yönetişimi', 'Tüzük & Uyum'],
  },
  {
    email: 'test.girisim@cagdasmuzik.com',
    fullName: 'Test Girişim Lideri',
    globalRole: 'external_collaborator',
    title: 'SanatSahnede & OyunEkipman.com Girişim Lideri (Test)',
    entityMemberships: [
      {
        entitySlug: 'sanatsahnede',
        roleKey: 'lead',
        title: 'SanatSahnede Girişim Lideri',
      },
      {
        entitySlug: 'oyunekipman',
        roleKey: 'lead',
        title: 'OyunEkipman.com Girişim Lideri',
      },
    ],
    skills: ['İş Modeli (BMC)', 'Ürün Stratejisi', 'Girişim Operasyonu'],
  },
  {
    email: 'test.hukuk.parantez@cagdasmuzik.com',
    fullName: 'Test Parantez Hukuk Danışmanı',
    globalRole: 'external_collaborator',
    title: 'Parantez Derneği Hukuk Danışmanı (İzole Test)',
    entityMemberships: [
      {
        entitySlug: 'parantez',
        roleKey: 'legal_counsel_parantez',
        title: 'Parantez Derneği Hukuk Danışmanı',
      },
    ],
    skills: ['Dernekler Hukuku', 'Tüzük İncelemesi'],
  },
  {
    email: 'test.hukuk.cmp@cagdasmuzik.com',
    fullName: 'Test CMP Hukuk Danışmanı',
    globalRole: 'external_collaborator',
    title: 'CMP Kurumsal Hukuk Danışmanı (İzole Test)',
    entityMemberships: [
      {
        entitySlug: 'cmp',
        roleKey: 'legal_counsel_cmp',
        title: 'CMP Hukuk Danışmanı',
      },
    ],
    skills: ['Telif & Sözleşme Hukuku', 'KVKK'],
  },

  // 6. Müzisyen (Ensemble Consensus) ve Dış Sanatçı
  {
    email: 'test.muzisyen@cagdasmuzik.com',
    fullName: 'Test Müzisyen (Keman I)',
    globalRole: 'ensemble_only',
    title: 'Ensemble Consensus İcracısı — Keman I (Test)',
    skills: ['Keman', 'Çağdaş Oda Müziği'],
  },
  {
    email: 'test.sanatci@cagdasmuzik.com',
    fullName: 'Test Konuk Besteci / Sanatçı',
    globalRole: 'external_collaborator',
    title: 'Konuk Besteci & Dış İşbirlikçi (Test)',
    skills: ['Kompozisyon', 'Elektroakustik'],
  },
];

async function run() {
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
    console.error('[seed-role-test-accounts] Refusing to run in NODE_ENV=production without --force.');
    process.exit(1);
  }

  await initDatabase();

  const unitRows = await dbClient.query<{ id: number; slug: string; name: string }>(
    'SELECT id, slug, name FROM units WHERE is_active = 1',
  );
  const unitBySlug = new Map(unitRows.map((u) => [u.slug, { id: Number(u.id), name: u.name }]));

  const entityRows = await dbClient.query<{ id: number; slug: string; name: string }>(
    'SELECT id, slug, name FROM entities',
  );
  const entityBySlug = new Map(entityRows.map((e) => [e.slug, { id: Number(e.id), name: e.name }]));

  const passwordHash = hashPassword(TEST_PASSWORD);
  const createdOrUpdated: Array<{ email: string; id: number; role: string; scope: string }> = [];

  // Determine actor ID for office assignment metadata (prefer user #1 if present)
  const adminRow = await dbClient.get<{ id: number }>(
    "SELECT id FROM users WHERE global_role = 'general_artistic_director' AND is_active = 1 ORDER BY id ASC LIMIT 1",
  );
  let actorId = adminRow ? Number(adminRow.id) : 1;

  for (const spec of ACCOUNTS) {
    const email = spec.email.toLowerCase();
    // Safety guard: never touch real founder accounts
    if (PROTECTED_REAL_EMAILS.has(email)) continue;

    let userId = 0;
    const existing = await dbClient.get<{ id: number }>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      userId = Number(existing.id);
      await dbClient.run(
        `UPDATE users
         SET full_name = ?, password_hash = ?, global_role = ?, title = ?, is_active = 1, skills_json = ?
         WHERE id = ?`,
        [spec.fullName, passwordHash, spec.globalRole, spec.title, JSON.stringify(spec.skills || []), userId],
      );
    } else {
      const ins = await dbClient.run(
        `INSERT INTO users (email, full_name, password_hash, global_role, title, is_active, skills_json)
         VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [email, spec.fullName, passwordHash, spec.globalRole, spec.title, JSON.stringify(spec.skills || [])],
      );
      userId = Number(ins.lastInsertRowid);
    }

    if (spec.email === 'test.gsy@cagdasmuzik.com' && !adminRow) {
      actorId = userId;
    }

    // Assign unit membership and office if specified
    const scopes: string[] = [];
    if (spec.unitSlug) {
      const unit = unitBySlug.get(spec.unitSlug);
      if (unit) {
        scopes.push(unit.name);
        const existingMem = await dbClient.get<{ id: number }>(
          'SELECT id FROM unit_memberships WHERE unit_id = ? AND user_id = ?',
          [unit.id, userId],
        );
        if (existingMem) {
          await dbClient.run('UPDATE unit_memberships SET is_active = 1 WHERE id = ?', [Number(existingMem.id)]);
        } else {
          await dbClient.run(
            'INSERT INTO unit_memberships (unit_id, user_id, is_active) VALUES (?, ?, 1)',
            [unit.id, userId],
          );
        }

        if (spec.office === 'coordinator') {
          const existingCoord = await dbClient.get<{ unit_id: number }>(
            'SELECT unit_id FROM active_unit_coordinators WHERE unit_id = ?',
            [unit.id],
          );
          if (existingCoord) {
            await dbClient.run(
              'UPDATE active_unit_coordinators SET user_id = ?, assigned_by = ? WHERE unit_id = ?',
              [userId, actorId, unit.id],
            );
          } else {
            await dbClient.run(
              'INSERT INTO active_unit_coordinators (unit_id, user_id, assigned_by) VALUES (?, ?, ?)',
              [unit.id, userId, actorId],
            );
          }
        } else if (spec.office === 'responsible') {
          const permJson = JSON.stringify(DEFAULT_RESPONSIBLE_PERMISSIONS);
          const existingResp = await dbClient.get<{ unit_id: number }>(
            'SELECT unit_id FROM active_unit_responsibles WHERE unit_id = ?',
            [unit.id],
          );
          if (existingResp) {
            await dbClient.run(
              'UPDATE active_unit_responsibles SET user_id = ?, assigned_by = ?, delegated_permissions_json = ? WHERE unit_id = ?',
              [userId, actorId, permJson, unit.id],
            );
          } else {
            await dbClient.run(
              'INSERT INTO active_unit_responsibles (unit_id, user_id, assigned_by, delegated_permissions_json) VALUES (?, ?, ?, ?)',
              [unit.id, userId, actorId, permJson],
            );
          }
        }
      }
    }

    // Assign appointed Executive Board seat if specified
    if (spec.appointedExecutiveBoardSeat) {
      scopes.push('Yürütme Kurulu (Atanmış)');
      const existingEb = await dbClient.get<{ id: number }>(
        'SELECT id FROM executive_board_members WHERE user_id = ?',
        [userId],
      );
      if (existingEb) {
        await dbClient.run(
          `UPDATE executive_board_members
           SET membership_type = 'appointed', seat_title = ?, is_active = 1, appointed_by = ?, removed_by = NULL, removed_at = NULL
           WHERE id = ?`,
          [spec.appointedExecutiveBoardSeat, actorId, Number(existingEb.id)],
        );
      } else {
        await dbClient.run(
          `INSERT INTO executive_board_members (user_id, membership_type, seat_title, is_active, appointed_by, notes)
           VALUES (?, 'appointed', ?, 1, ?, 'Dev/QA test hesabı ataması')`,
          [userId, spec.appointedExecutiveBoardSeat, actorId],
        );
      }
    }

    // Assign multi-entity memberships (Parantez, Ventures, Legal Counsel, SG Venture Access)
    if (spec.entityMemberships?.length) {
      for (const em of spec.entityMemberships) {
        const entity = entityBySlug.get(em.entitySlug);
        if (!entity) continue;
        scopes.push(`${entity.name} (${em.roleKey})`);
        const existingEm = await dbClient.get<{ id: number }>(
          'SELECT id FROM entity_memberships WHERE entity_id = ? AND user_id = ? AND role_key = ?',
          [entity.id, userId, em.roleKey],
        );
        if (existingEm) {
          await dbClient.run(
            `UPDATE entity_memberships
             SET title = ?, organ_key = ?, status = 'active', ended_at = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [em.title, em.organKey || '', Number(existingEm.id)],
          );
        } else {
          await dbClient.run(
            `INSERT INTO entity_memberships (entity_id, user_id, role_key, title, organ_key, status, created_by)
             VALUES (?, ?, ?, ?, ?, 'active', ?)`,
            [entity.id, userId, em.roleKey, em.title, em.organKey || '', actorId],
          );
        }
      }
    }

    const roleLabel =
      spec.office ||
      (spec.appointedExecutiveBoardSeat ? 'appointed_eb' : '') ||
      (spec.entityMemberships?.[0]?.roleKey ?? spec.globalRole);

    createdOrUpdated.push({
      email,
      id: userId,
      role: roleLabel,
      scope: scopes.length ? scopes.join(', ') : '—',
    });
  }

  // Provision a sample Ensemble Production + Part Assignment for test.muzisyen@cagdasmuzik.com
  const musician = await dbClient.get<{ id: number }>("SELECT id FROM users WHERE email = 'test.muzisyen@cagdasmuzik.com'");
  if (musician) {
    let prod = await dbClient.get<{ id: number }>(
      "SELECT id FROM ensemble_productions WHERE title = '2026–2027 Açılış Oda Müziği Konseri (Test)'",
    );
    let prodId = prod ? Number(prod.id) : 0;
    if (!prodId) {
      const insProd = await dbClient.run(
        `INSERT INTO ensemble_productions (title, concert_date, venue, status, description, timeline_json)
         VALUES (?, ?, ?, 'rehearsal', ?, ?)`,
        [
          '2026–2027 Açılış Oda Müziği Konseri (Test)',
          '2026-12-18',
          'İstanbul Çağdaş Sanat Salonu',
          'Ensemble Consensus parti izolasyonu ve Braille nota akışı doğrulama prodüksiyonu.',
          JSON.stringify([
            { step: 1, title: 'Partitür ve Keman I partisi teslimi', dueDate: '2026-12-01', status: 'completed' },
            { step: 2, title: 'Braille nota hazırlığı ve kontrol', dueDate: '2026-12-08', status: 'in_progress' },
            { step: 3, title: 'Genel prova ve açılış konseri', dueDate: '2026-12-18', status: 'planned' },
          ]),
        ],
      );
      prodId = Number(insProd.lastInsertRowid);
    }

    const existingAssign = await dbClient.get<{ id: number }>(
      'SELECT id FROM ensemble_assignments WHERE production_id = ? AND user_id = ?',
      [prodId, Number(musician.id)],
    );
    if (!existingAssign) {
      await dbClient.run(
        "INSERT INTO ensemble_assignments (production_id, user_id, ensemble_role, instrument) VALUES (?, ?, 'performer', 'Keman I')",
        [prodId, Number(musician.id)],
      );
    }

    const existingScore = await dbClient.get<{ id: number }>(
      "SELECT id FROM ensemble_scores WHERE production_id = ? AND part_name = 'Keman I'",
      [prodId],
    );
    if (!existingScore) {
      await dbClient.run(
        `INSERT INTO ensemble_scores (
           production_id, work_title, composer_name, duration_min, instrumentation,
           version, part_name, access_scope, approval_status, braille_status, revision_notes, uploaded_by
         ) VALUES (?, ?, ?, ?, ?, 'v1.0', 'Keman I', 'part', 'distributed', 'preparing', ?, ?)`,
        [
          prodId,
          'Kuzey Yankıları (Oda Topluluğu için)',
          'Çağdaş Repertuvar Test Eseri',
          11,
          'Keman I, Keman II, Viyola, Viyolonsel, Piyano',
          'Yalnızca Keman I icracısına görünür parti izolasyonu testi.',
          actorId,
        ],
      );
    }
  }

  // Provision Artist Portal profile + sample work for test.sanatci@cagdasmuzik.com
  const artist = await dbClient.get<{ id: number }>("SELECT id FROM users WHERE email = 'test.sanatci@cagdasmuzik.com'");
  if (artist) {
    const artistId = Number(artist.id);
    const existingProfile = await dbClient.get<{ user_id: number }>(
      'SELECT user_id FROM artist_profiles WHERE user_id = ?',
      [artistId],
    );
    if (!existingProfile) {
      await dbClient.run(
        `INSERT INTO artist_profiles (user_id, artist_discipline, biography, city_country, instruments_json)
         VALUES (?, 'Besteci & Elektroakustik Sanatçı', 'Çağdaş Müzik Platformu konuk sanatçı test hesabı.', 'İstanbul, Türkiye', ?)`,
        [artistId, JSON.stringify(['Elektronik', 'Piyano'])],
      );
    }
    const existingWork = await dbClient.get<{ id: number }>(
      'SELECT id FROM artist_works WHERE artist_user_id = ?',
      [artistId],
    );
    if (!existingWork) {
      await dbClient.run(
        `INSERT INTO artist_works (artist_user_id, title, work_type, year_composed, duration_min, instrumentation, program_note)
         VALUES (?, 'Spektral Diyaloglar I', 'chamber', '2026', 9, 'Flüt, Klarnet, Viyolonsel, Elektronik', 'Sanatçı portalı doğrulama kaydı.')`,
        [artistId],
      );
    }
  }

  console.log(`\n✅ ${createdOrUpdated.length} rol/yetki test hesabı hazırlandı (Parola: ${TEST_PASSWORD}):`);
  for (const row of createdOrUpdated) {
    console.log(`  - #${row.id} | ${row.email.padEnd(38)} | ${row.role.padEnd(24)} | ${row.scope}`);
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('[seed-role-test-accounts] Error:', err);
  process.exit(1);
});
