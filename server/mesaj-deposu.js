const { randomUUID } = require("node:crypto");
const { paketHashi } = require("../e2e/kriptografi");
const { ALICI_SINIRI, SAYFA_SINIRI, GRUP_SAYFA_SINIRI } = require("../e2e/tasima");

// Grup üyeliği ve mesaj ekleme aynı grup satırını kilitler.
async function islemYap(havuz, calistir) {
  const baglanti = await havuz.connect();
  let at = false;
  try {
    await baglanti.query("BEGIN");
    const sonuc = await calistir(baglanti);
    await baglanti.query("COMMIT");
    return sonuc;
  } catch (hata) {
    try {
      await baglanti.query("ROLLBACK");
    } catch {
      at = true;
    }
    throw hata;
  } finally {
    baglanti.release(at);
  }
}

// SQL kolonları zarfın değişmez ikili alanlarını taşır.
function paketOlustur(satir) {
  return {
    h: satir.envelope_header,
    n: satir.nonce.toString("base64url"),
    c: satir.ciphertext.toString("base64url"),
    t: satir.auth_tag.toString("base64url"),
    s: satir.signature.toString("base64url"),
  };
}

function mesajDeposuOlustur(havuz) {
  return {
    async anahtarYayimla(ad, demet, iz) {
      const { rows } = await havuz.query(
        `INSERT INTO public.user_public_keys (user_id, bundle, fingerprint)
         SELECT id, $2::jsonb, $3 FROM public.users WHERE username = $1
         ON CONFLICT (user_id) DO UPDATE SET bundle = EXCLUDED.bundle
         WHERE user_public_keys.fingerprint = EXCLUDED.fingerprint
         RETURNING user_id`,
        [ad, JSON.stringify(demet), iz],
      );
      return rows.length === 1;
    },

    async anahtarlariBul(adlar) {
      const { rows } = await havuz.query(
        `SELECT k.bundle FROM public.users u JOIN public.user_public_keys k ON k.user_id = u.id
         WHERE u.username = ANY($1::text[])`, [adlar],
      );
      return rows.map(({ bundle }) => bundle);
    },

    // Gönderen hariç açık anahtarını yayımlamış tüm hesapları sabit sırayla döndürür.
    async tumAnahtarlariBul(haricAd, sinir = ALICI_SINIRI) {
      const { rows } = await havuz.query(
        `SELECT k.bundle FROM public.users u JOIN public.user_public_keys k ON k.user_id = u.id
         WHERE u.username <> $1
         ORDER BY u.username COLLATE "C"
         LIMIT $2`,
        [haricAd, sinir],
      );
      return rows.map(({ bundle }) => bundle);
    },

    async tumGruplariBul(ad) {
      const { rows } = await havuz.query(
        `SELECT g.name AS ad,
                COUNT(m.user_id)::int AS uye_sayisi,
                COALESCE(BOOL_OR(u.username = $1), false) AS uye
         FROM public.chat_groups g
         LEFT JOIN public.chat_group_members m ON m.group_name = g.name
         LEFT JOIN public.users u ON u.id = m.user_id
         GROUP BY g.name
         ORDER BY g.name COLLATE "C"
         LIMIT $2`,
        [ad, GRUP_SAYFA_SINIRI],
      );
      return rows.map((r) => ({ ad: r.ad, uyeSayisi: r.uye_sayisi, uye: r.uye }));
    },

    async grupUyeleri(grup) {
      const { rows } = await havuz.query(
        `SELECT g.revision, u.username FROM public.chat_groups g
         JOIN public.chat_group_members m ON m.group_name = g.name
         JOIN public.users u ON u.id = m.user_id WHERE g.name = $1`, [grup],
      );
      return rows.length ? { surum: rows[0].revision, uyeler: rows.map((r) => r.username) } : null;
    },

    // Yalnız hesabın üyeliklerini döndürür. Sabit sıralama sayfa sınırında kaydı korur.
    async gruplariBul(ad, onceki) {
      const { rows } = await havuz.query(
        `SELECT m.group_name FROM public.chat_group_members m JOIN public.users u ON u.id = m.user_id
         WHERE u.username = $1 AND ($2::text IS NULL OR m.group_name COLLATE "C" > $2::text COLLATE "C")
         ORDER BY m.group_name COLLATE "C" LIMIT $3`, [ad, onceki, GRUP_SAYFA_SINIRI],
      );
      return rows.map(({ group_name }) => group_name);
    },

    async grupIsle(islem, grup, ad) {
      return islemYap(havuz, async (db) => {
        if (islem === "olustur") {
          const sonuc = await db.query(
            "INSERT INTO public.chat_groups VALUES ($1, $2) ON CONFLICT DO NOTHING", [grup, randomUUID()],
          );
          if (!sonuc.rowCount) return "Bu grup zaten var.";
        } else {
          const sonuc = await db.query("SELECT name FROM public.chat_groups WHERE name = $1 FOR UPDATE", [grup]);
          if (!sonuc.rowCount) return "Böyle bir grup bulunamadı.";
        }

        if (islem === "ayril") {
          const sonuc = await db.query(
            `DELETE FROM public.chat_group_members m USING public.users u
             WHERE m.group_name = $1 AND m.user_id = u.id AND u.username = $2`, [grup, ad],
          );
          if (!sonuc.rowCount) return "Bu grubun üyesi değilsin.";
          await db.query(
            `DELETE FROM public.chat_groups g WHERE g.name = $1
             AND NOT EXISTS (SELECT 1 FROM public.chat_group_members m WHERE m.group_name = g.name)`, [grup],
          );
        } else {
          const { rows } = await db.query(
            `SELECT u.username FROM public.chat_group_members m
             JOIN public.users u ON u.id = m.user_id WHERE m.group_name = $1`, [grup],
          );
          if (rows.some((r) => r.username === ad)) return "Zaten bu grubun üyesisin.";
          if (rows.length >= ALICI_SINIRI + 1) return "Grup üye sınırına ulaştı.";
          await db.query(
            `INSERT INTO public.chat_group_members (group_name, user_id)
             SELECT $1, id FROM public.users WHERE username = $2`, [grup, ad],
          );
        }

        await db.query("UPDATE public.chat_groups SET revision = $2 WHERE name = $1", [grup, randomUUID()]);
        if (islem === "olustur") return `${grup} grubu oluşturuldu.`;
        return islem === "ayril" ? `${grup} grubundan ayrıldın.` : `${grup} grubuna katıldın.`;
      });
    },

    async kayitDurumu(ad, paketler) {
      const { rows } = await havuz.query(
        `SELECT m.message_uuid, encode(m.sha256, 'hex') AS hash FROM public.offline_messages m
         JOIN public.users u ON u.id = m.sender_id
         WHERE u.username = $1 AND m.message_uuid = ANY($2::uuid[])`, [ad, paketler.map((p) => p.h[0])],
      );
      if (rows.length === 0) return false;
      const bulunan = new Map(rows.map(({ message_uuid, hash }) => [message_uuid, hash]));
      if (!paketler.every((p) => bulunan.get(p.h[0]) === paketHashi(p))) throw new Error("Mesaj kimliği çakıştı.");
      return true;
    },

    async ekle(paketler, grup, surum) {
      await islemYap(havuz, async (db) => {
        if (grup !== null) {
          const { rows } = await db.query("SELECT revision FROM public.chat_groups WHERE name = $1 FOR UPDATE", [grup]);
          if (rows[0]?.revision !== surum) throw new Error("Grup üyeleri değişti. Mesajı yeniden hazırla.");
        }
        const satirlar = paketler.map((p) => ({
          uuid: p.h[0], header: p.h, sender: p.h[1], recipient: p.h[2],
          nonce: Buffer.from(p.n, "base64url").toString("hex"),
          ciphertext: Buffer.from(p.c, "base64url").toString("hex"),
          tag: Buffer.from(p.t, "base64url").toString("hex"),
          signature: Buffer.from(p.s, "base64url").toString("hex"), hash: paketHashi(p),
        }));
        const { rowCount } = await db.query(
          `INSERT INTO public.offline_messages
           (message_uuid, envelope_header, sender_id, recipient_id, nonce, ciphertext,
            auth_tag, signature, sha256, encryption_version)
           SELECT p.uuid, p.header, s.id, r.id, decode(p.nonce, 'hex'), decode(p.ciphertext, 'hex'),
                  decode(p.tag, 'hex'), decode(p.signature, 'hex'), decode(p.hash, 'hex'), 1
           FROM jsonb_to_recordset($1::jsonb) AS p(uuid uuid, header jsonb, sender text, recipient text,
              nonce text, ciphertext text, tag text, signature text, hash text)
           JOIN public.users s ON s.username = p.sender JOIN public.users r ON r.username = p.recipient
           ORDER BY p.uuid
           ON CONFLICT (message_uuid) DO UPDATE SET message_uuid = EXCLUDED.message_uuid
           WHERE offline_messages.sha256 = EXCLUDED.sha256
           RETURNING message_uuid`, [JSON.stringify(satirlar)],
        );
        if (rowCount !== paketler.length) throw new Error("Mesajlar güvenli biçimde kaydedilemedi.");
      });
    },

    async getir(ad, son) {
      const { rows } = await havuz.query(
        `SELECT m.id, m.message_uuid, m.envelope_header, m.nonce, m.ciphertext, m.auth_tag,
                m.signature, encode(m.sha256, 'hex') AS hash
         FROM public.offline_messages m JOIN public.users u ON u.id = m.recipient_id
         WHERE u.username = $1 AND m.delivered_at IS NULL AND m.message_uuid IS NOT NULL AND m.id > $2
         ORDER BY m.id LIMIT $3`, [ad, son, SAYFA_SINIRI],
      );
      const paketler = [];
      let bozuk = 0;
      for (const satir of rows) {
        try {
          const paket = paketOlustur(satir);
          if (paket.h[0] !== satir.message_uuid || paket.h[2] !== ad || paketHashi(paket) !== satir.hash) bozuk++;
          else paketler.push({ paket, hash: satir.hash });
        } catch {
          bozuk++;
        }
      }
      return { paketler, bozuk, sonraki: rows.length === SAYFA_SINIRI ? rows.at(-1).id : null };
    },

    async onayla(ad, id, hash) {
      const { rowCount } = await havuz.query(
        `UPDATE public.offline_messages m SET delivered_at = COALESCE(m.delivered_at, CURRENT_TIMESTAMP)
         FROM public.users u WHERE u.id = m.recipient_id AND u.username = $1
         AND m.message_uuid = $2 AND m.sha256 = decode($3, 'hex')`, [ad, id, hash],
      );
      return rowCount === 1;
    },
  };
}

module.exports = { mesajDeposuOlustur };
