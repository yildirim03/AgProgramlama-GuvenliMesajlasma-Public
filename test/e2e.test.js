const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const {
  kimlikOlustur, demetOlustur, demetiDogrula, mesajiSifrele, mesajiAc, paketHashi, GRUP_ADI_HATASI,
} = require("../e2e/kriptografi");
const { kasayiAc } = require("../client/anahtar-kasasi");
const { GIRIS_ONAYI } = require("../protocol");
const {
  baglan, bellekKasaAc, dinle, katil, kimlikSatiri, testKimligi, testSunucusu,
} = require("../test-destek/oturum");
const { bellekDeposuOlustur } = require("../test-destek/mesaj-deposu");

async function cik(istemci) {
  istemci.socket.end();
  await istemci.kapandi;
}

const ayar = { timeout: 10000 };

test("Zarfı yalnız hedef açabilir; değişen metin, imza, yön ve anahtar reddedilir", () => {
  const ali = kimlikOlustur(), deniz = kimlikOlustur(), ece = kimlikOlustur();
  const kaynak = demetiDogrula(demetOlustur("Ali", ali));
  const hedef = demetiDogrula(demetOlustur("Deniz", deniz));
  const yanlis = demetiDogrula(demetOlustur("Ece", ece));
  const metin = "Yalnızca alıcının göreceği selam 🔑";
  const paket = mesajiSifrele(metin, kaynak, ali, hedef, "ozel", null);
  const ikinci = mesajiSifrele(metin, kaynak, ali, hedef, "ozel", null);
  assert.notEqual(paketHashi(paket), paketHashi(ikinci));
  assert.notEqual(paket.c, ikinci.c);
  assert.equal(JSON.stringify(paket).includes(metin), false);
  assert.equal(mesajiAc(paket, kaynak, hedef, deniz), metin);
  assert.throws(() => mesajiAc(paket, kaynak, hedef, ece));
  assert.throws(() => mesajiAc(paket, yanlis, hedef, deniz));
  assert.throws(() => mesajiAc({ ...paket, c: ikinci.c }, kaynak, hedef, deniz), /imzası geçersiz/);
  assert.throws(() => mesajiAc({ ...paket, t: ikinci.t }, kaynak, hedef, deniz), /imzası geçersiz/);
  assert.throws(() => mesajiAc({ ...paket, s: ikinci.s }, kaynak, hedef, deniz), /imzası geçersiz/);
  const h = [...paket.h];
  h[2] = "Ece";
  assert.throws(() => mesajiAc({ ...paket, h }, kaynak, hedef, deniz), /imzası geçersiz/);
});

test("Kasa kalıcı ve parola korumalıdır, yanlış parola yeni anahtar yazmaz", ayar, async (t) => {
  const dizin = await fs.mkdtemp(join(tmpdir(), "bsm451-kasa-"));
  t.after(() => fs.rm(dizin, { recursive: true, force: true }));
  const parola = "yalnızca kasaya ait sentetik parola";
  const kasa = await kasayiAc("Ali", parola, dizin);
  const ilk = demetOlustur("Ali", kasa.kimlik);
  await kasa.guncelle((durum) => {
    durum.guven.push(["Deniz", "b".repeat(64)]);
    durum.gelen.push({ id: "deneme", hash: "a".repeat(64), satir: "yerel gizli geçmiş" });
    durum.giden.push({ id: "giden", metin: "yerel taslak" });
  });
  await kasa.kapat();

  const [dosya] = await fs.readdir(dizin);
  const kasaYolu = join(dizin, dosya);
  const icerik = await fs.readFile(kasaYolu, "utf8");
  assert.doesNotMatch(icerik, /PRIVATE KEY|yerel gizli geçmiş|yerel taslak/);
  await assert.rejects(kasayiAc("Ali", "yanlış sentetik kasa parolası", dizin), /parolası yanlış/);
  assert.equal(await fs.readFile(kasaYolu, "utf8"), icerik);

  const kasaVerisi = JSON.parse(icerik);
  const bozukAlanlar = [
    { salt: kasaVerisi.salt + "=" },
    { nonce: Buffer.alloc(11).toString("base64url") },
    { t: Buffer.alloc(15).toString("base64url") },
  ];
  for (const alan of bozukAlanlar) {
    const bozuk = JSON.stringify({ ...kasaVerisi, ...alan });
    await fs.writeFile(kasaYolu, bozuk);
    await assert.rejects(kasayiAc("Ali", parola, dizin), /kasa.*biçimi geçersiz/);
    assert.equal(await fs.readFile(kasaYolu, "utf8"), bozuk);
  }
  await fs.writeFile(kasaYolu, icerik);

  const yeniden = await kasayiAc("Ali", parola, dizin);
  assert.deepEqual(demetOlustur("Ali", yeniden.kimlik), ilk);
  assert.deepEqual(yeniden.oku().guven, [["Deniz", "b".repeat(64)]]);
  assert.equal(yeniden.oku().gelen[0].satir, "yerel gizli geçmiş");
  assert.equal(yeniden.oku().giden[0].metin, "yerel taslak");
  await yeniden.kapat();
});

test("İlk temas karantina ve onay sunar, değiştirilen anahtar gönderimi durdurur", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const degistirilmis = demetOlustur("Deniz", kimlikOlustur());
  let degistir = false;
  const { port } = await dinle(t, testSunucusu({
    mesajDeposu: {
      ...depo,
      async anahtarlariBul(adlar) {
        const demetler = await depo.anahtarlariBul(adlar);
        return demetler.map((d) => degistir && d[0] === "Deniz" ? degistirilmis : d);
      },
      async tumAnahtarlariBul(haricAd, sinir) {
        const demetler = await depo.tumAnahtarlariBul(haricAd, sinir);
        return demetler.map((d) => degistir && d[0] === "Deniz" ? degistirilmis : d);
      },
    },
  }));
  const ali = await katil(t, port, "Ali", bellekKasaAc("Ali", []));
  const deniz = await katil(t, port, "Deniz", bellekKasaAc("Deniz", []));
  await ali.sohbet("@Deniz ilk temas mesajı");
  await ali.oku("Not: Doğrulanmamış anahtarla şifrelendi: Deniz");
  let gelenId;
  await deniz.oku((satir) => {
    const eslesen = /^\[Doğrulanmamış\] Ali mesaj gönderdi \(([0-9a-f-]+)\)/.exec(satir);
    assert.ok(eslesen, `Beklenmeyen karantina satırı: ${satir}`);
    gelenId = eslesen[1];
  });
  await deniz.sohbet(`/mesaj-gor ${gelenId}`);
  await deniz.oku("[Doğrulanmamış] [Özel] Ali: ilk temas mesajı");
  assert.equal(depo.satirlar.size, 1);

  const iz = demetiDogrula(demetOlustur("Deniz", testKimligi("Deniz"))).parmakIzi;
  await ali.sohbet("/guven Deniz " + "0".repeat(64));
  await ali.oku("Parmak izi eşleşmiyor.");
  await ali.sohbet("/guven Deniz " + iz);
  await ali.oku("Parmak izi kaydedildi.");
  await ali.sohbet("@Deniz doğrulanmış mesaj");
  await deniz.oku(/^\[Doğrulanmamış\] Ali mesaj gönderdi/);
  const aliIz = demetiDogrula(demetOlustur("Ali", testKimligi("Ali"))).parmakIzi;
  await deniz.sohbet(`/guven Ali ${aliIz}`);
  await deniz.oku("Parmak izi kaydedildi.");

  degistir = true;
  await ali.sohbet("@Deniz yeni mesaj");
  await ali.oku(/^Anahtar değişikliği!/);
  assert.equal(depo.satirlar.size, 2);
});

test("Grup sürümü değişince eski alıcı zarfları kabul edilmez", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali");
  const deniz = await katil(t, port, "Deniz");
  const ece = await katil(t, port, "Ece");
  await ali.sohbet("/grup-olustur ders");
  await ali.oku("ders grubu oluşturuldu.");
  await deniz.sohbet("/grup-katil ders");
  await deniz.oku("ders grubuna katıldın.");

  const { surum, demetler } = await ali.iste("hedefler", "grup", "ders");
  const kaynak = demetiDogrula(demetOlustur("Ali", testKimligi("Ali")));
  const paket = mesajiSifrele("eski üye listesi", kaynak, testKimligi("Ali"), demetiDogrula(demetler[0]), "grup", "ders");
  await deniz.sohbet("/grup-ayril ders");
  await deniz.oku("ders grubundan ayrıldın.");
  await ece.sohbet("/grup-katil ders");
  await ece.oku("ders grubuna katıldın.");
  await assert.rejects(ali.iste("gonder", "grup", "ders", surum, [paket]), /Alıcılar veya açık anahtarlar değişti/);
  assert.equal(depo.satirlar.size, 0);
  await ali.sohbet("/grup-mesaj ders yeni üye");
  await ece.oku("[ders] Ali: yeni üye");
  assert.equal([...depo.satirlar.values()][0].paket.h[2], "Ece");
});

test("Onay kaybı yeniden teslim edilir, yerel kayıt tekrar gösterilmez", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  let engelle = true;
  const { port } = await dinle(t, testSunucusu({
    mesajDeposu: { ...depo, onayla: (...args) => engelle ? false : depo.onayla(...args) },
  }));
  const ali = await katil(t, port, "Ali");
  const kasa = bellekKasaAc("Deniz");
  let deniz = await katil(t, port, "Deniz", kasa);
  await cik(deniz);

  await ali.sohbet("@Deniz bağlantı yokken");
  const [kayit] = depo.satirlar.values();
  assert.equal(kayit.teslim, false);

  deniz = await katil(t, port, "Deniz", kasa);
  await deniz.oku("[Özel] Ali: bağlantı yokken");
  await deniz.oku(/^Teslim bekliyor/);
  assert.equal(kasa.oku().gelen.length, 1);
  assert.equal(kayit.teslim, false);
  await cik(deniz);

  engelle = false;
  deniz = await katil(t, port, "Deniz", kasa);
  assert.equal(kayit.teslim, true);
  assert.equal(kasa.oku().gelen.length, 1);
  await ali.sohbet("@Deniz yeni mesaj");
  await deniz.oku("[Özel] Ali: yeni mesaj");
});

test("Ham TLS satırı iletilmez ve başka hesap teslim onayı veremez", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali");
  const deniz = await baglan(t, port);
  deniz.yaz(kimlikSatiri("LOGIN", "Deniz"));
  await deniz.oku(GIRIS_ONAYI);
  const demet = demetOlustur("Deniz", testKimligi("Deniz"));
  await deniz.iste("anahtar-yayimla", demet);
  ali.yaz("@Deniz açık metin\n");
  await ali.oku("Sohbet için şifreli E2E çerçevesi gerekli.");
  assert.equal(depo.satirlar.size, 0);

  await ali.sohbet("@Deniz bekleyen mesaj");
  const { paketler } = await deniz.iste("bekleyen", "0");
  const { paket, hash } = paketler[0];
  await assert.rejects(ali.iste("teslim", paket.h[0], hash), /eşleşmedi/);
  await assert.rejects(deniz.iste("teslim", paket.h[0], "0".repeat(64)), /eşleşmedi/);
  assert.equal(depo.satirlar.get(paket.h[0]).teslim, false);
  await deniz.iste("teslim", paket.h[0], hash);
  await deniz.iste("teslim", paket.h[0], hash);
  assert.equal(depo.satirlar.get(paket.h[0]).teslim, true);
});

test("Gönderim onayı kaybolursa kasa aynı zarfları tekrar gönderir", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  let onayKayboldu = false;
  const { port } = await dinle(t, testSunucusu({
    mesajDeposu: {
      ...depo,
      async ekle(...args) {
        await depo.ekle(...args);
        if (!onayKayboldu) {
          onayKayboldu = true;
          throw new Error("Testte kabul yanıtı kayboldu.");
        }
      },
    },
  }));
  const deniz = await katil(t, port, "Deniz");
  await cik(deniz);
  const kasa = bellekKasaAc("Ali");
  let ali = await katil(t, port, "Ali", kasa);
  await ali.sohbet("@Deniz iki kez görünmemeli");
  await ali.oku(/^Gönderim bekliyor/);
  assert.equal(kasa.oku().giden.length, 1);
  assert.equal(depo.satirlar.size, 1);
  await cik(ali);

  ali = await katil(t, port, "Ali", kasa);
  assert.equal(kasa.oku().giden.length, 0);
  assert.equal(depo.satirlar.size, 1);
  const alici = await katil(t, port, "Deniz");
  await alici.oku("[Özel] Ali: iki kez görünmemeli");
});

test("Şifreli çerçeve 8192 baytlık sohbet metnini taşır", ayar, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const deniz = await katil(t, port, "Deniz");
  const metin = "ş".repeat(4096);
  await ali.sohbet(metin);
  await deniz.oku("Ali: " + metin);
});

test("İstemci geçersiz grup adlarını tüm grup komutlarında reddeder", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali");
  const deniz = await katil(t, port, "Deniz");

  for (const komut of [
    "/grup-olustur Ağ Dersi",
    '/grup-olustur "Ağ Dersi"',
    "/grup-katil Ağ Dersi",
    "/grup-ayril Ağ Dersi",
    "/grup-uyeler Ağ Dersi",
    "/grup-mesaj Ağ/Dersi selam",
    '/grup-mesaj "Ağ Dersi selam',
  ]) {
    await ali.sohbet(komut);
    await ali.oku(GRUP_ADI_HATASI);
  }

  const grup = "Ağ_Dersi-1.şube";
  await ali.sohbet(`/grup-olustur ${grup}`);
  await ali.oku(`${grup} grubu oluşturuldu.`);
  await deniz.sohbet(`/grup-katil ${grup}`);
  await deniz.oku(`${grup} grubuna katıldın.`);
  await ali.sohbet(`/grup-uyeler ${grup}`);
  await ali.oku(/^Deniz → /);
  await ali.sohbet(`/grup-mesaj ${grup} geçerli mesaj`);
  await deniz.oku(`[${grup}] Ali: geçerli mesaj`);
  await deniz.sohbet(`/grup-ayril ${grup}`);
  await deniz.oku(`${grup} grubundan ayrıldın.`);
  assert.equal(depo.satirlar.size, 1);
});

test("Sunucu doğrudan grup oluşturma isteğinde boşluk ve bayt sınırını denetler", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali");
  const gecersizAdlar = ["Ağ Dersi", "Ağ\u00a0Dersi", "Ağ/Dersi", "ş".repeat(41)];
  for (const ad of gecersizAdlar) {
    await assert.rejects(ali.iste("grup", "olustur", ad), { message: GRUP_ADI_HATASI });
    assert.equal(await depo.grupUyeleri(ad), null);
  }
  for (const islem of ["katil", "ayril"]) {
    await assert.rejects(ali.iste("grup", islem, "Ağ\tDersi"), { message: GRUP_ADI_HATASI });
  }
  await assert.rejects(ali.iste("hedefler", "grup", "Ağ\tDersi"), { message: GRUP_ADI_HATASI });

  const sinir = "ş".repeat(40);
  assert.equal(await ali.iste("grup", "olustur", sinir), `${sinir} grubu oluşturuldu.`);
});

test("Var olan boşluklu grubun üyesi çevrimdışı şifreli mesajı alıp onaylayabilir", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali");
  let deniz = await katil(t, port, "Deniz");
  const eskiAd = 'Ağ "Dersi"';
  const arguman = JSON.stringify(eskiAd);
  await depo.grupIsle("olustur", eskiAd, "Ali");
  await deniz.sohbet(`/grup-katil ${arguman}`);
  await deniz.oku(`${eskiAd} grubuna katıldın.`);
  await ali.sohbet(`/grup-uyeler ${arguman}`);
  await ali.oku(/^Deniz → /);
  await cik(deniz);

  await ali.sohbet(`/grup-mesaj ${arguman} çevrimdışı grup mesajı`);
  const [kayit] = depo.satirlar.values();
  assert.equal(kayit.paket.h[4], eskiAd);
  assert.equal(kayit.teslim, false);

  deniz = await katil(t, port, "Deniz");
  await deniz.oku(`[${eskiAd}] Ali: çevrimdışı grup mesajı`);
  assert.equal(kayit.teslim, true);
  await deniz.sohbet(`/grup-ayril ${arguman}`);
  await deniz.oku(`${eskiAd} grubundan ayrıldın.`);
  assert.deepEqual((await depo.grupUyeleri(eskiAd)).uyeler, ["Ali"]);
});

test("Sunucu oturum içi aşırı gönderim hızını sınırlar", ayar, async (t) => {
  const { port } = await dinle(t, testSunucusu({ gonderimSiniri: { sinir: 2, sureMs: 60_000 } }));
  const ali = await katil(t, port, "Ali");
  const deniz = await katil(t, port, "Deniz");
  await ali.sohbet("@Deniz ilk");
  await deniz.oku("[Özel] Ali: ilk");
  await ali.sohbet("@Deniz ikinci");
  await deniz.oku("[Özel] Ali: ikinci");
  await ali.sohbet("@Deniz üçüncü");
  await ali.oku(/Gönderim bekliyor.*Çok hızlı mesaj gönderiyorsun/);
});

test("İmzalı zarf gönderim zamanını korur, yayın çevrimdışıya da gider ve keşif CLI komutları çalışır", ayar, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const ali = await katil(t, port, "Ali", bellekKasaAc("Ali", ["Deniz"]));
  const denizKasa = bellekKasaAc("Deniz", ["Ali"]);
  const deniz = await katil(t, port, "Deniz", denizKasa);
  const canKasa = bellekKasaAc("Can", ["Ali"]);
  const can = await katil(t, port, "Can", canKasa);

  // Can çevrimdışı olsa da açık anahtarı kayıtlı olduğu için yayını sonradan almalı
  await cik(can);
  await ali.sohbet("herkese duyuru");
  await deniz.oku("Ali: herkese duyuru");
  await ali.oku("Not: Doğrulanmamış anahtarla şifrelendi: Can");
  assert.equal((await depo.getir("Can", "0")).paketler.length, 1);

  const canYeni = await katil(t, port, "Can", canKasa);
  await canYeni.oku("Ali: herkese duyuru");

  // Çevrimdışı imzalı gönderim zamanı korunur
  await cik(deniz);
  await ali.sohbet("@Deniz çevrimdışı zamanlı");
  const [kayit] = [...depo.satirlar.values()].filter((r) => r.paket.h[3] === "ozel");
  const zarfZamani = kayit.paket.h[8];
  assert.equal(typeof zarfZamani, "number");
  const denizYeni = await katil(t, port, "Deniz", denizKasa);
  await denizYeni.oku("[Özel] Ali: çevrimdışı zamanlı");
  assert.equal(denizKasa.oku().gelen.at(-1).zaman, zarfZamani);

  // CLI /gruplar, /tum-gruplar, /kisiler, /grup-uyeler (sen dahil) ve /yardim
  await ali.sohbet("/gruplar");
  await ali.oku("Üye olduğun grup yok.");
  await ali.sohbet("/grup-olustur ekip");
  await ali.oku("ekip grubu oluşturuldu.");
  await ali.sohbet("/gruplar");
  await ali.oku("Grupların: ekip");
  await canYeni.sohbet("/tum-gruplar");
  await canYeni.oku("ekip (1 üye · katılabilirsin)");
  await ali.sohbet("/kisiler");
  await ali.oku(/^Can \[çevrimiçi · doğrulanmadı\]/);
  await ali.oku(/^Deniz \[çevrimiçi · doğrulandı\]/);
  await ali.sohbet("/grup-uyeler ekip");
  await ali.oku(/^Ali → .* \(sen\)$/);
  await ali.sohbet("/yardim");
  await ali.oku(/^Komutlar:/);

  // Bilinmeyen slash komutları broadcast olarak gönderilmez; /gecmis karantinayı sızdırmaz
  await ali.sohbet("/cikis");
  await ali.oku("Bilinmeyen komut. Komutları görmek için /yardim yaz.");
  const eceKasa = bellekKasaAc("Ece", []);
  const ece = await katil(t, port, "Ece", eceKasa);
  await ali.sohbet("@Ece KarantinaGizliMetin");
  await ali.oku("Not: Doğrulanmamış anahtarla şifrelendi: Ece");
  let eceMesajId;
  await ece.oku((satir) => {
    const eslesen = /^\[Doğrulanmamış\] Ali mesaj gönderdi \(([0-9a-f-]+)\)/.exec(satir);
    assert.ok(eslesen, `Beklenmeyen karantina satırı: ${satir}`);
    eceMesajId = eslesen[1];
  });
  await ece.sohbet("/gecmis");
  await ece.oku((satir) => {
    assert.match(satir, /^\[Doğrulanmamış\] Ali mesaj gönderdi/);
    assert.equal(satir.includes("KarantinaGizliMetin"), false);
  });
  await ece.sohbet(`/mesaj-gor ${eceMesajId}`);
  await ece.oku("[Doğrulanmamış] [Özel] Ali: KarantinaGizliMetin");

  await cik(ece);
  await cik(canYeni);
});
