const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { test } = require("node:test");
const { Client } = require("pg");
const { kullaniciServisiOlustur } = require("../server/kullanici-servisi");
const { baglan, dinle, kimlikSatiri, testSunucusu } = require("../test-destek/oturum");
const { GECERSIZ_KIMLIK, GIRIS_ONAYI, KAYIT_ONAYI, KIMLIK_HATASI } = require("../protocol");

const testParolasi = "sentetik kullanıcı parolası";
const testAyarlari = { timeout: 15000 };

// Her senaryoyu ayrı bir işlemde çalıştırır ve sentetik kayıtları geri alır.
async function testIslemi(kontrol) {
  const adres = process.env.TEST_DATABASE_URL;
  assert.ok(adres && URL.canParse(adres), "TEST_DATABASE_URL ile bir PostgreSQL test veritabanı belirt.");
  const istemci = new Client({ connectionString: adres, connectionTimeoutMillis: 5000 });

  try {
    await istemci.connect();
    const { rows: [{ ad }] } = await istemci.query("SELECT current_database() AS ad");
    // Yazma işlemlerinden önce gerçekten bağlanılan veritabanını denetle.
    assert.ok(ad.endsWith("_test"), "Entegrasyon testleri adı _test ile biten ayrı bir veritabanı gerektirir.");

    await istemci.query("BEGIN");
    try {
      await kontrol(istemci, kullaniciServisiOlustur(istemci));
    } finally {
      await istemci.query("ROLLBACK");
    }
  } finally {
    await istemci.end();
  }
}

test("PostgreSQL: kullanıcı kaydı, saklanan hash ve normalleştirilmiş ad çakışması", testAyarlari, async () => {
  await testIslemi(async (istemci, servis) => {
    const ek = randomBytes(8).toString("hex");
    const ad = `Işıl_${ek}`;
    const kayit = await servis.kullaniciKaydet(ad, testParolasi);
    assert.equal(kayit.ok, true);
    assert.equal(kayit.kullanici.username, ad);

    const tekrar = await servis.kullaniciKaydet(`Is\u0327ıl_${ek}`, "ikinci sentetik parola");
    assert.equal(tekrar.kod, "KULLANICI_ADI_KULLANIMDA");

    const { rows } = await istemci.query(
      "SELECT id, password_hash FROM public.users WHERE username = $1",
      [ad],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, kayit.kullanici.id);
    assert.match(rows[0].password_hash, /^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    assert.equal(rows[0].password_hash.includes(testParolasi), false);
  });
});

test("PostgreSQL: doğru parola geçer, yanlış parola ve eksik kullanıcı aynı sonucu alır", testAyarlari, async () => {
  await testIslemi(async (_istemci, servis) => {
    const ek = randomBytes(8).toString("hex");
    const ad = `Deneme_${ek}`;
    const kayit = await servis.kullaniciKaydet(ad, testParolasi);
    assert.equal(kayit.ok, true);
    assert.deepEqual(Object.keys(kayit.kullanici).sort(), ["created_at", "id", "username"]);
    assert.deepEqual(await servis.kullaniciDogrula(ad, testParolasi), kayit);

    const yanlis = await servis.kullaniciDogrula(ad, "başka bir sentetik parola");
    assert.equal(yanlis.kod, "GECERSIZ_KIMLIK");
    assert.deepEqual(await servis.kullaniciDogrula(`Eksik_${ek}`, testParolasi), yanlis);
  });
});

test("PostgreSQL ve TLS: satır protokolü ile kayıt, doğrulama ve mesajlaşma", testAyarlari, async (t) => {
  await testIslemi(async (istemci, servis) => {
    const { port } = await dinle(t, testSunucusu({ kullaniciServisi: servis }));
    const ek = randomBytes(8).toString("hex");
    const ad = `TLS_${ek}`;
    const baglanti = await baglan(t, port);
    baglanti.yaz(kimlikSatiri("REGISTER", ad, testParolasi));
    await baglanti.oku(KAYIT_ONAYI);
    baglanti.yaz(kimlikSatiri("LOGIN", ad, "yanlış sentetik parola"));
    await baglanti.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
    baglanti.yaz(kimlikSatiri("LOGIN", ad, testParolasi));
    await baglanti.oku(GIRIS_ONAYI);
    await baglanti.hazirla(ad);
    await baglanti.sohbet(`@${ad} TLS ve PostgreSQL hazır`);
    await baglanti.oku(`[Özel] ${ad}: TLS ve PostgreSQL hazır`);

    const { rows } = await istemci.query("SELECT password_hash FROM public.users WHERE username = $1", [ad]);
    assert.match(rows[0].password_hash, /^scrypt-v1\$/);
    assert.equal(rows[0].password_hash.includes(testParolasi), false);
    baglanti.socket.end();
    await baglanti.kapandi;
  });
});
