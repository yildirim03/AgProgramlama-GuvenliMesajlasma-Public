const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { test } = require("node:test");
const { Pool } = require("pg");
const { kullaniciServisiOlustur } = require("../server/kullanici-servisi");
const { mesajDeposuOlustur } = require("../server/mesaj-deposu");
const { demetOlustur, demetiDogrula, mesajiSifrele, paketHashi } = require("../e2e/kriptografi");
const {
  baglan, bellekKasaAc, dinle, katil, kimlikSatiri, testKimligi, testParolasi, testSunucusu,
} = require("../test-destek/oturum");
const { GIRIS_ONAYI } = require("../protocol");

test("PostgreSQL: şifreli kuyruk, grup üyeliği, tekrar gönderim ve teslim onayı kalıcıdır", { timeout: 20000 }, async (t) => {
  const adres = process.env.TEST_DATABASE_URL;
  assert.ok(adres && URL.canParse(adres), "TEST_DATABASE_URL ile ayrı bir PostgreSQL veritabanı belirt.");
  const havuz = new Pool({ connectionString: adres, connectionTimeoutMillis: 5000 });
  t.after(() => havuz.end());
  havuz.on("error", () => {});
  const { rows: [kontrol] } = await havuz.query("SELECT current_database() AS ad");
  assert.ok(kontrol.ad.endsWith("_test"), "Entegrasyon testi, adı _test ile biten ayrı bir veritabanı ister.");

  const iz = randomBytes(8).toString("hex");
  const [aliAdi, denizAdi] = ["Ali_" + iz, "Deniz_" + iz];
  const grup = "Ders_" + iz;
  const servis = kullaniciServisiOlustur(havuz);
  const depo = mesajDeposuOlustur(havuz);
  const kullaniciIdleri = [];
  let grupOlustu = false;
  const sunucuAyar = { kullaniciServisi: servis, mesajDeposu: depo };
  try {
    for (const ad of [aliAdi, denizAdi]) {
      const kayit = await servis.kullaniciKaydet(ad, testParolasi);
      assert.equal(kayit.ok, true);
      kullaniciIdleri.push(kayit.kullanici.id);
    }
    const { port, sunucu } = await dinle(t, testSunucusu(sunucuAyar));
    const ali = await katil(t, port, aliAdi, bellekKasaAc(aliAdi, [denizAdi]));
    const deniz = await baglan(t, port);
    deniz.yaz(kimlikSatiri("LOGIN", denizAdi));
    await deniz.oku(GIRIS_ONAYI);
    const denizDemeti = demetOlustur(denizAdi, testKimligi(denizAdi));
    await deniz.iste("anahtar-yayimla", denizDemeti);
    assert.equal(await ali.iste("grup", "olustur", grup), `${grup} grubu oluşturuldu.`);
    grupOlustu = true;
    assert.deepEqual(await ali.iste("gruplar", null), [grup]);
    assert.deepEqual(await ali.iste("gruplar", grup), []);
    assert.deepEqual(await deniz.iste("gruplar", null), []);
    await assert.rejects(deniz.iste("grup-uyeler", grup), /üyesi değilsin/);
    assert.equal(await deniz.iste("grup", "katil", grup), `${grup} grubuna katıldın.`);
    const uyeler = await deniz.iste("grup-uyeler", grup);
    assert.deepEqual(uyeler.map(([ad]) => ad).sort(), [aliAdi, denizAdi]);
    assert.deepEqual(uyeler.find(([ad]) => ad === denizAdi)[1], denizDemeti);
    assert.deepEqual(await depo.tumGruplariBul(aliAdi), [{ ad: grup, uyeSayisi: 2, uye: true }]);
    assert.equal((await depo.tumAnahtarlariBul(aliAdi)).length, 1);

    const { surum } = await ali.iste("hedefler", "grup", grup);
    const alininKimligi = testKimligi(aliAdi);
    const kaynak = demetiDogrula(demetOlustur(aliAdi, alininKimligi));
    const hedef = demetiDogrula(denizDemeti);
    const eskiPaket = mesajiSifrele("eski sürüm", kaynak, alininKimligi, hedef, "grup", grup);
    await deniz.iste("grup", "ayril", grup);
    await deniz.iste("grup", "katil", grup);
    await assert.rejects(ali.iste("gonder", "grup", grup, surum, [eskiPaket]), /değişti/);
    deniz.socket.end();
    await deniz.kapandi;

    await ali.sohbet(`@${denizAdi} çevrimdışı özel mesaj`);
    await ali.sohbet(`/grup-mesaj ${grup} çevrimdışı grup mesajı`);
    await ali.sohbet(`@${denizAdi} bozulacak mesaj`);
    const { paketler } = await depo.getir(denizAdi, "0");
    assert.equal(paketler.length, 3);
    const { paket, hash } = paketler[0];
    assert.equal(hash, paketHashi(paket));
    assert.equal(await ali.iste("gonder", "ozel", denizAdi, null, [paket]), "Mesaj kabul edildi.");
    await assert.rejects(ali.iste("teslim", paket.h[0], hash), /eşleşmedi/);
    await assert.rejects(ali.iste("anahtar-yayimla", denizDemeti), /oturum sahibine ait değil/);

    const { rows: kayitlar } = await havuz.query(
      `SELECT ciphertext, sha256, delivered_at FROM public.offline_messages
       WHERE sender_id = $1 ORDER BY id`, [kullaniciIdleri[0]],
    );
    assert.equal(kayitlar.length, 3);
    assert.ok(kayitlar.every((r) => r.sha256.length === 32 && r.delivered_at === null));
    assert.ok(kayitlar.every((r) => !r.ciphertext.includes("çevrimdışı")));
    await havuz.query(
      "UPDATE public.offline_messages SET ciphertext = decode('01', 'hex') WHERE message_uuid = $1",
      [paketler[2].paket.h[0]],
    );

    ali.socket.end();
    await ali.kapandi;
    await new Promise((resolve) => sunucu.close(resolve));

    const yeni = await dinle(t, testSunucusu(sunucuAyar));
    const kasa = bellekKasaAc(denizAdi, [aliAdi]);
    const alici = await katil(t, yeni.port, denizAdi, kasa);
    assert.deepEqual(await alici.iste("gruplar", null), [grup]);
    await alici.oku("Bozuk bekleyen mesajlar teslim edilmedi.");
    await alici.oku(`[Özel] ${aliAdi}: çevrimdışı özel mesaj`);
    await alici.oku(`[${grup}] ${aliAdi}: çevrimdışı grup mesajı`);
    assert.equal(kasa.oku().gelen.length, 2);
    assert.deepEqual(await depo.getir(denizAdi, "0"), { paketler: [], bozuk: 1, sonraki: null });
    assert.ok((await depo.grupUyeleri(grup)).uyeler.includes(denizAdi));
    alici.socket.end();
    await alici.kapandi;
  } finally {
    // Yalnızca bu çalıştırmada oluşturulan sentetik kimlikler silinir.
    if (grupOlustu) await havuz.query("DELETE FROM public.chat_groups WHERE name = $1", [grup]);
    await havuz.query(
      "DELETE FROM public.offline_messages WHERE sender_id = ANY($1::bigint[]) AND recipient_id = ANY($1::bigint[])",
      [kullaniciIdleri],
    );
    await havuz.query("DELETE FROM public.user_public_keys WHERE user_id = ANY($1::bigint[])", [kullaniciIdleri]);
    await havuz.query("DELETE FROM public.users WHERE id = ANY($1::bigint[])", [kullaniciIdleri]);
  }
});
