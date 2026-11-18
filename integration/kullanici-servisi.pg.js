const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { test } = require("node:test");
const { Client, Pool } = require("pg");
const { kullaniciServisiOlustur } = require("../server/kullanici-servisi");
const { baglan, dinle, kimlikSatiri, testSunucusu } = require("../test-destek/oturum");
const { GECERSIZ_KIMLIK, GIRIS_ONAYI, KAYIT_ONAYI, KIMLIK_HATASI, PAROLA_DEGISTIR_KOMUTU } = require("../protocol");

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
    const yeni = "🔑".repeat(10);
    await assert.rejects(baglanti.iste(PAROLA_DEGISTIR_KOMUTU, "Yanlış sentetik parola", yeni), /Mevcut hesap parolası yanlış/);
    assert.equal(await baglanti.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni), true);
    await baglanti.kapandi;
    const { rows: [son] } = await istemci.query("SELECT password_hash FROM public.users WHERE username = $1", [ad]);
    assert.notEqual(son.password_hash.split("$")[1], rows[0].password_hash.split("$")[1]);
    assert.doesNotMatch(son.password_hash, /🔑/);
    const yeniBaglanti = await baglan(t, port);
    yeniBaglanti.yaz(kimlikSatiri("LOGIN", ad, testParolasi));
    await yeniBaglanti.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
    yeniBaglanti.yaz(kimlikSatiri("LOGIN", ad, yeni));
    await yeniBaglanti.oku(GIRIS_ONAYI);
    yeniBaglanti.socket.end();
    await yeniBaglanti.kapandi;
  });
});

test("PostgreSQL: eşzamanlı parola güncellemelerinde tek yazım kazanır", testAyarlari, async () => {
  const adres = process.env.TEST_DATABASE_URL;
  assert.ok(adres && URL.canParse(adres), "TEST_DATABASE_URL ile bir PostgreSQL test veritabanı belirt.");
  const havuz = new Pool({ connectionString: adres, max: 2, connectionTimeoutMillis: 5000 });
  const sentetikKimlikler = [];
  try {
    const { rows: [{ ad: veritabani }] } = await havuz.query("SELECT current_database() AS ad");
    assert.ok(veritabani.endsWith("_test"), "Entegrasyon testleri adı _test ile biten ayrı bir veritabanı gerektirir.");
    const ek = randomBytes(8).toString("hex");
    const [ad, digerAd] = ["Parola_" + ek, "Diger_" + ek];
    const servis = kullaniciServisiOlustur(havuz);
    for (const hesap of [ad, digerAd]) {
      const kayit = await servis.kullaniciKaydet(hesap, testParolasi);
      assert.equal(kayit.ok, true);
      sentetikKimlikler.push(kayit.kullanici.id);
    }
    // İki bağımsız sorgu da eski hash'i okuduktan sonra güncelleme yarışına başlar.
    const ikisiOkudu = Promise.withResolvers();
    let okuma = 0;
    const eszamanli = kullaniciServisiOlustur({
      async query(sql, parametreler) {
        const sonuc = await havuz.query(sql, parametreler);
        if (sql.startsWith("SELECT id, password_hash")) {
          if (++okuma === 2) ikisiOkudu.resolve();
          await ikisiOkudu.promise;
        }
        return sonuc;
      },
    });
    const adaylar = ["İlk sentetik yeni parola", "İkinci sentetik yeni parola"];
    const sonuclar = await Promise.all(adaylar.map((parola) => eszamanli.parolaDegistir(ad, testParolasi, parola)));
    const kazanan = sonuclar.findIndex(({ ok }) => ok);
    assert.ok(kazanan !== -1);
    assert.equal(sonuclar[1 - kazanan].ok, false);
    assert.equal((await servis.kullaniciDogrula(ad, testParolasi)).ok, false);
    assert.equal((await servis.kullaniciDogrula(ad, adaylar[kazanan])).ok, true);
    assert.equal((await servis.kullaniciDogrula(ad, adaylar[1 - kazanan])).ok, false);
    assert.equal((await servis.kullaniciDogrula(digerAd, testParolasi)).ok, true);
  } finally {
    try {
      if (sentetikKimlikler.length) await havuz.query("DELETE FROM public.users WHERE id = ANY($1::bigint[])", [sentetikKimlikler]);
    } finally {
      await havuz.end();
    }
  }
});
