const assert = require("node:assert/strict");
const { request } = require("node:http");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { setTimeout: bekle } = require("node:timers/promises");
const { kasayiAc } = require("../client/anahtar-kasasi");
const { bellekDeposuOlustur } = require("../test-destek/mesaj-deposu");
const {
  dinle, katil, satirlariOku, sertifika, terminalIstemcisi, testParolasi, testKasaParolasi, testSunucusu,
} = require("../test-destek/oturum");
const { testSertifikasiOlustur } = require("../test-destek/sertifika");
const { webSunucusuOlustur } = require("../web/kopru");

function tarayici(port) {
  const origin = `http://127.0.0.1:${port}`;
  let cerez;
  let csrf;
  // Ayrı çerezler, aynı köprü üzerinde ayrı tarayıcı oturumlarını temsil eder.
  async function git(yol, veri, ayar = {}) {
    const secenek = {
      "x-bsm451-ui": "1", "sec-fetch-site": "same-origin",
      ...(cerez && { cookie: cerez }),
      ...(csrf && { "x-csrf-token": csrf }),
      ...(veri !== undefined && { origin, "content-type": "application/json" }),
      ...ayar,
    };
    for (const anahtar of Object.keys(secenek)) if (secenek[anahtar] === null) delete secenek[anahtar];
    const yanit = await new Promise((resolve, reject) => {
      const istek = request(origin + yol, { method: veri === undefined ? "GET" : "POST", headers: secenek }, (res) => {
        const parcalar = [];
        res.setEncoding("utf8");
        res.on("data", (parca) => parcalar.push(parca));
        res.on("end", () => resolve({ durum: res.statusCode, headers: res.headers, metin: parcalar.join("") }));
        res.on("error", reject);
      });
      istek.on("error", reject);
      istek.end(veri === undefined ? undefined : JSON.stringify(veri));
    });
    if (yanit.headers["content-type"].startsWith("application/json")) {
      yanit.veri = JSON.parse(yanit.metin);
      if (yanit.veri.csrf) csrf = yanit.veri.csrf;
    }
    if (yanit.headers["set-cookie"]) cerez = yanit.headers["set-cookie"][0].split(";")[0];
    return yanit;
  }
  return { git, get cerez() { return cerez; }, get csrf() { return csrf; } };
}

async function gecerli(istemci, yol, veri) {
  const yanit = await istemci.git(yol, veri);
  assert.equal(yanit.durum, 200, yanit.veri?.hata);
  return yanit.veri;
}

async function webHazirla(t, mesajDeposu = bellekDeposuOlustur(), ayarlar = {}) {
  const dizin = await fs.mkdtemp(join(tmpdir(), "bsm451-web-kasa-"));
  t.after(() => fs.rm(dizin, { recursive: true, force: true }));
  const sohbet = await dinle(t, testSunucusu({ mesajDeposu }));
  const kasaAc = (ad, parola) => kasayiAc(ad, parola, dizin);
  const { port } = await dinle(t, webSunucusuOlustur({ tls: { host: "127.0.0.1", port: sohbet.port, ca: sertifika.cert }, kasaAc, ...ayarlar }));
  return { sohbetPortu: sohbet.port, port, kasaAc };
}

async function webGirisYap(istemci, ad) {
  await gecerli(istemci, "/api/oturum");
  await gecerli(istemci, "/api/giris", { ad, parola: testParolasi });
  return gecerli(istemci, "/api/kasa", { parola: testKasaParolasi });
}

async function bekleVeDogrula(kosul) {
  for (let deneme = 0; deneme < 80; deneme++) {
    if (await kosul()) return;
    await bekle(25);
  }
  assert.fail("Beklenen teslim gerçekleşmedi.");
}

test("Web köprüsü loopback adresini, kaynak başlıklarını, oturumu ve CSRF değerini doğrular", { timeout: 8_000 }, async (t) => {
  const { port, sunucu } = await dinle(t, webSunucusuOlustur({ tls: {} }));
  assert.equal(sunucu.address().address, "127.0.0.1");
  const istemci = tarayici(port);
  const sayfa = await istemci.git("/", undefined, { "sec-fetch-site": "none" });
  assert.equal(sayfa.durum, 200);
  assert.match(sayfa.metin, /<html lang="tr">/);
  assert.match(sayfa.headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.equal((await istemci.git("/api/oturum", undefined, { host: "gecersiz.test" })).durum, 403);
  assert.equal((await istemci.git("/api/oturum", undefined, { "x-bsm451-ui": null })).durum, 403);
  assert.equal((await istemci.git("/api/oturum", undefined, { "sec-fetch-site": "cross-site" })).durum, 403);
  assert.equal((await istemci.git("/api/durum")).durum, 401);
  const oturum = await istemci.git("/api/oturum");
  assert.equal(oturum.durum, 200);
  assert.equal(oturum.headers["cache-control"], "no-store");
  assert.match(oturum.headers["set-cookie"][0], /Path=\/api; HttpOnly; SameSite=Strict/);
  assert.equal(oturum.headers["access-control-allow-origin"], undefined);
  assert.equal((await istemci.git("/api/giris", {}, { origin: null })).durum, 403);
  assert.equal((await istemci.git("/api/cikis", {}, { origin: "http://127.0.0.1:33333" })).durum, 403);
  assert.equal((await istemci.git("/api/cikis", {}, { "x-csrf-token": null })).durum, 403);
  assert.equal((await istemci.git("/api/bekleyen", {}, { "content-type": "text/plain" })).durum, 415);
  assert.equal((await istemci.git("/api/gonder", { metin: "a".repeat(66_000) })).durum, 413);
  assert.equal((await istemci.git("/api/gonder", { ad: "Deniz", metin: "deneme" })).durum, 401);
  assert.equal((await istemci.git("/api/gecmis?ad=Deniz")).durum, 401);
  const eskiCerez = istemci.cerez;
  const eskiCsrf = istemci.csrf;
  await gecerli(istemci, "/api/cikis", {});
  assert.equal((await istemci.git("/api/durum", undefined, { cookie: eskiCerez, "x-csrf-token": eskiCsrf })).durum, 401);
});

test("Web köprüsü güvenilmeyen TLS sertifikasında parolayı iletmez", { timeout: 8_000 }, async (t) => {
  let deneme = 0;
  const sohbet = await dinle(t, testSunucusu({
    kullaniciServisi: { async kullaniciDogrula() { deneme++; return { ok: false }; } },
  }));
  const { port } = await dinle(t, webSunucusuOlustur({
    tls: { host: "127.0.0.1", port: sohbet.port, ca: testSertifikasiOlustur().cert },
  }));
  const istemci = tarayici(port);
  await gecerli(istemci, "/api/oturum");
  const giris = await istemci.git("/api/giris", { ad: "Ali", parola: testParolasi });
  assert.equal(giris.durum, 400);
  assert.match(giris.veri.hata, /TLS doğrulanamadı/);
  assert.equal(deneme, 0);
});

test("Web arayüzü kayıt, kasa, karşılıklı doğrulama, şifreli geçmiş ve çevrimdışı teslimi birleştirir", { timeout: 20_000 }, async (t) => {
  const dizin = await fs.mkdtemp(join(tmpdir(), "bsm451-web-kasa-"));
  t.after(() => fs.rm(dizin, { recursive: true, force: true }));
  const depo = bellekDeposuOlustur();
  const sohbet = await dinle(t, testSunucusu({ mesajDeposu: depo }));
  const { port } = await dinle(t, webSunucusuOlustur({
    tls: { host: "127.0.0.1", port: sohbet.port, ca: sertifika.cert },
    kasaAc: (ad, parola) => kasayiAc(ad, parola, dizin),
  }));
  const ali = tarayici(port);
  const defne = tarayici(port);
  await gecerli(ali, "/api/oturum");
  await gecerli(defne, "/api/oturum");
  const eskiCerez = ali.cerez;
  const eskiCsrf = ali.csrf;
  const yanlis = await ali.git("/api/giris", { ad: "Ali", parola: "sentetik yanlış parola" });
  assert.match(yanlis.veri.hata, /Kullanıcı adı veya parola hatalı/);
  const kayit = { ad: "Defne", parola: testParolasi };
  assert.equal((await defne.git("/api/kayit", { ...kayit, parolaTekrar: "uyuşmayan sentetik parola" })).durum, 400);
  assert.equal((await gecerli(defne, "/api/kayit", { ...kayit, parolaTekrar: testParolasi })).durum, "giris");
  assert.equal((await gecerli(ali, "/api/giris", { ad: "Ali", parola: testParolasi })).durum, "kasa");
  assert.notEqual(ali.cerez, eskiCerez);
  assert.notEqual(ali.csrf, eskiCsrf);
  assert.equal((await ali.git("/api/durum", undefined, { cookie: eskiCerez, "x-csrf-token": eskiCsrf })).durum, 401);
  assert.equal((await ali.git("/api/gecmis?ad=Defne")).durum, 401);
  assert.match((await ali.git("/api/kasa", { parola: testParolasi })).veri.hata, /farklı olmalı/);
  const alininIzi = (await gecerli(ali, "/api/kasa", { parola: testKasaParolasi })).iz;
  await gecerli(defne, "/api/giris", { ad: "Defne", parola: testParolasi });
  const defneninIzi = (await gecerli(defne, "/api/kasa", { parola: testKasaParolasi })).iz;

  const { anahtar } = await gecerli(ali, "/api/anahtar", { ad: "Defne" });
  assert.deepEqual(anahtar, { iz: defneninIzi, onceki: null, dogrulandi: false });
  assert.match((await ali.git("/api/guven", { ad: "Defne", iz: "0".repeat(64) })).veri.hata, /eşleşmiyor/);
  const ilkTemas = await gecerli(ali, "/api/gonder", { ad: "Defne", metin: "Doğrulanmamış ilk mesaj" });
  assert.deepEqual(ilkTemas.dogrulanmamis, ["Defne"]);
  await bekleVeDogrula(async () => (await gecerli(defne, "/api/gecmis?ad=Ali")).mesajlar.length === 1);
  const karantina = (await gecerli(defne, "/api/gecmis?ad=Ali")).mesajlar[0];
  assert.equal(karantina.gizli, true);
  assert.equal(karantina.metin, null);
  assert.equal(karantina.guven, "dogrulanmamis");
  assert.equal((await gecerli(defne, "/api/mesaj-gor", { id: karantina.id })).mesaj.goruldu, true);
  assert.equal((await gecerli(defne, "/api/gecmis?ad=Ali")).mesajlar[0].metin, "Doğrulanmamış ilk mesaj");

  await gecerli(ali, "/api/guven", { ad: "Defne", iz: defneninIzi });
  await gecerli(defne, "/api/guven", { ad: "Ali", iz: alininIzi });
  const canli = "Çevrimiçi şifreli mesaj";
  await gecerli(ali, "/api/gonder", { ad: "Defne", metin: canli });
  for (let deneme = 0; deneme < 40 && (await depo.getir("Defne", "0")).paketler.length; deneme++) await bekle(25);
  assert.equal((await gecerli(defne, "/api/gecmis?ad=Ali")).mesajlar[1]?.metin, canli);
  await gecerli(defne, "/api/cikis", {});

  const metin = "Özel mesaj <örnek> | şifreli";
  assert.equal((await gecerli(ali, "/api/gonder", { ad: "Defne", metin })).bekliyor, false);
  assert.equal((await gecerli(ali, "/api/gecmis?ad=Defne")).mesajlar.at(-1).metin, metin);
  const kuyruk = await depo.getir("Defne", "0");
  assert.equal(kuyruk.paketler.length, 1);
  assert.doesNotMatch(JSON.stringify(kuyruk), /Özel mesaj/);
  const yenilenen = tarayici(port);
  await gecerli(yenilenen, "/api/oturum");
  await gecerli(yenilenen, "/api/giris", { ad: "Defne", parola: testParolasi });
  await gecerli(yenilenen, "/api/kasa", { parola: testKasaParolasi });
  const gelen = await gecerli(yenilenen, "/api/gecmis?ad=Ali");
  assert.deepEqual(gelen.mesajlar.map(({ metin }) => metin), ["Doğrulanmamış ilk mesaj", canli, metin]);
  assert.equal((await depo.getir("Defne", "0")).paketler.length, 0);
  await gecerli(yenilenen, "/api/bekleyen", {});
  assert.equal((await gecerli(yenilenen, "/api/gecmis?ad=Ali")).mesajlar.length, 3);
  await gecerli(ali, "/api/cikis", {});
  await gecerli(ali, "/api/oturum");
  await gecerli(ali, "/api/giris", { ad: "Ali", parola: testParolasi });
  await gecerli(ali, "/api/kasa", { parola: testKasaParolasi });
  assert.equal((await gecerli(ali, "/api/gecmis?ad=Defne")).mesajlar.at(-1).metin, metin);
});

test("Web oturumu polling ile uzamaz, doğrulanmış kullanıcı etkinliği süreyi yeniler", { timeout: 10_000 }, async (t) => {
  let simdi = 0;
  const { port } = await webHazirla(t, undefined, { saat: () => simdi });
  const ali = tarayici(port);
  await gecerli(ali, "/api/oturum");
  assert.equal((await ali.git("/api/etkinlik", {})).durum, 401);
  await webGirisYap(ali, "Ali");
  const dakika = 60_000;
  simdi = 18 * dakika;
  assert.equal((await gecerli(ali, "/api/durum")).kalanMs, 2 * dakika);
  simdi += dakika;
  await gecerli(ali, "/api/gecmis?ad=Deniz");
  assert.equal((await gecerli(ali, "/api/oturum")).kalanMs, dakika);
  assert.equal((await ali.git("/api/etkinlik", {}, { "x-csrf-token": null })).durum, 403);
  assert.equal((await gecerli(ali, "/api/etkinlik", {})).kalanMs, 20 * dakika);
  simdi += dakika;
  assert.equal((await gecerli(ali, "/api/durum")).durum, "sohbet");
  simdi += 19 * dakika - 2_000;
  assert.equal((await gecerli(ali, "/api/durum")).kalanMs, 2_000);
  simdi += 2_000;
  assert.equal((await ali.git("/api/durum")).durum, 401);
  assert.equal((await ali.git("/api/etkinlik", {})).durum, 401);
});

test("Aynı yerel kasayı iki web oturumu eşzamanlı açamaz", { timeout: 12_000 }, async (t) => {
  const ilk = await webHazirla(t);
  // Aynı sohbet sunucusu ikinci hesabı zaten reddeder. Bağımsız sunucu bu denetimi kasada sınar.
  const ikinci = await webHazirla(t, undefined, { kasaAc: ilk.kasaAc });
  const tarayicilar = [tarayici(ilk.port), tarayici(ikinci.port)];
  for (const istemci of tarayicilar) {
    await gecerli(istemci, "/api/oturum");
    await gecerli(istemci, "/api/giris", { ad: "Ali", parola: testParolasi });
  }
  const ac = (istemci) => istemci.git("/api/kasa", { parola: testKasaParolasi });
  const yanitlar = await Promise.all(tarayicilar.map(ac));
  const sira = yanitlar.findIndex(({ durum }) => durum === 200);
  assert.ok(sira !== -1);
  const engellenen = 1 - sira;
  assert.match(yanitlar[engellenen].veri.hata, /kasa.*kilitli/i);
  await gecerli(tarayicilar[sira], "/api/cikis", {});
  const ikinciAcilis = await ac(tarayicilar[engellenen]);
  assert.equal(ikinciAcilis.durum, 200);
  assert.equal(ikinciAcilis.veri.iz, yanitlar[sira].veri.iz);
});

test("Web kasa parolasını yalnız doğrulanmış oturumda değiştirir", { timeout: 12_000 }, async (t) => {
  const { port } = await webHazirla(t);
  const ali = tarayici(port);
  const yeni = "kasa-12345";
  const istek = { eski: testKasaParolasi, yeni, tekrar: yeni };
  await gecerli(ali, "/api/oturum");
  assert.equal((await ali.git("/api/kasa-parolasi", istek)).durum, 401);
  const { iz } = await webGirisYap(ali, "Ali");
  assert.equal((await ali.git("/api/kasa-parolasi", istek, { "x-csrf-token": null })).durum, 403);
  assert.equal((await ali.git("/api/kasa-parolasi", { ...istek, tekrar: "" })).durum, 400);
  const ayni = await ali.git("/api/kasa-parolasi", { ...istek, yeni: testParolasi, tekrar: testParolasi });
  assert.match(ayni.veri.hata, /hesap parolasından farklı/);
  assert.equal((await gecerli(ali, "/api/kasa-parolasi", istek)).esitlendi, true);
  await gecerli(ali, "/api/cikis", {});
  await gecerli(ali, "/api/oturum");
  await gecerli(ali, "/api/giris", { ad: "Ali", parola: testParolasi });
  assert.match((await ali.git("/api/kasa", { parola: testKasaParolasi })).veri.hata, /parolası yanlış/);
  assert.equal((await gecerli(ali, "/api/kasa", { parola: yeni })).iz, iz);
});

test("Web ayarları yalnız oturum sahibinin hesap parolasını değiştirir ve yeniden giriş ister", { timeout: 15_000 }, async (t) => {
  const { port } = await webHazirla(t);
  const ali = tarayici(port);
  const deniz = tarayici(port);
  const yeni = "🔑".repeat(7);
  const istek = { eski: testParolasi, yeni, tekrar: yeni };
  await gecerli(ali, "/api/oturum");
  assert.equal((await ali.git("/api/hesap-parolasi", istek)).durum, 401);
  const { iz } = await webGirisYap(ali, "Ali");
  await webGirisYap(deniz, "Deniz");
  assert.equal((await ali.git("/api/hesap-parolasi", istek, { "x-csrf-token": null })).durum, 403);
  assert.match((await ali.git("/api/hesap-parolasi", { ...istek, tekrar: "eşleşmeyen" })).veri.hata, /eşleşmiyor/);
  assert.match((await ali.git("/api/hesap-parolasi", { ...istek, yeni: "🔑".repeat(6), tekrar: "🔑".repeat(6) })).veri.hata, /en az 7 karakter/);
  assert.match((await ali.git("/api/hesap-parolasi", { ...istek, ad: "Deniz" })).veri.hata, /Geçersiz/);
  assert.match((await ali.git("/api/hesap-parolasi", { ...istek, eski: "yanlış sentetik parola" })).veri.hata, /Mevcut hesap parolası yanlış/);
  const kasaIleAyni = { ...istek, yeni: testKasaParolasi, tekrar: testKasaParolasi };
  assert.match((await ali.git("/api/hesap-parolasi", kasaIleAyni)).veri.hata, /kasa parolasından farklı/);

  const eskiCerez = ali.cerez;
  const eskiCsrf = ali.csrf;
  assert.deepEqual(await gecerli(ali, "/api/hesap-parolasi", istek), { parolaDegisti: true });
  assert.equal((await ali.git("/api/durum", undefined, { cookie: eskiCerez, "x-csrf-token": eskiCsrf })).durum, 401);
  assert.equal((await gecerli(deniz, "/api/durum")).durum, "sohbet");
  await gecerli(deniz, "/api/cikis", {});
  await webGirisYap(deniz, "Deniz");

  await gecerli(ali, "/api/oturum");
  assert.match((await ali.git("/api/giris", { ad: "Ali", parola: testParolasi })).veri.hata, /hatalı/);
  await gecerli(ali, "/api/giris", { ad: "Ali", parola: yeni });
  assert.equal((await gecerli(ali, "/api/kasa", { parola: testKasaParolasi })).iz, iz);
});

test("Web grup üyeliklerini sayfalar, üye listesini korur ve yetkisiz erişimi reddeder", { timeout: 15_000 }, async (t) => {
  const depo = bellekDeposuOlustur();
  for (let i = 0; i < 101; i++) await depo.grupIsle("olustur", "Ders" + i, "Ali");
  await depo.grupIsle("olustur", "Ağ Dersi", "Ali");
  const { sohbetPortu, port, kasaAc } = await webHazirla(t, depo);
  const kasa = await kasaAc("Ali", testKasaParolasi);
  await kasa.guncelle(({ gelen }) => {
    gelen.push({ id: "eski-grup", satir: "[Ağ Dersi] Deniz: Eski grup mesajı" });
    gelen.push({ id: "eski-yayin", satir: "Deniz: Eski yayın" });
  });
  await kasa.kapat();
  const ali = tarayici(port);
  const deniz = tarayici(port);
  const giris = await webGirisYap(ali, "Ali");
  assert.equal(giris.sohbetler.filter(({ tur }) => tur === "grup").length, 102);
  assert.ok(giris.sohbetler.some(({ tur, ad }) => tur === "grup" && ad === "Ağ Dersi"));
  const eskiGrupSorgusu = new URLSearchParams({ tur: "grup", ad: "Ağ Dersi" });
  assert.equal((await gecerli(ali, "/api/gecmis?" + eskiGrupSorgusu)).mesajlar[0].metin, "Eski grup mesajı");
  assert.equal((await gecerli(ali, "/api/gecmis?tur=yayin")).mesajlar[0].metin, "Eski yayın");
  const olustur = await gecerli(ali, "/api/grup", { islem: "olustur", ad: "Deniz" });
  assert.equal(olustur.uye, true);
  assert.match(olustur.bildirim, /oluşturuldu/);
  assert.equal((await ali.git("/api/grup", { islem: "olustur", ad: "Yeni Ders" })).durum, 400);
  await depo.grupIsle("katil", "Deniz", "Ece");

  const disarida = await katil(t, sohbetPortu, "Can");
  assert.deepEqual(await disarida.iste("gruplar", null), []);
  await assert.rejects(disarida.iste("grup-uyeler", "Deniz"), /üyesi değilsin/);
  const denizinGirisi = await webGirisYap(deniz, "Deniz");
  assert.equal(denizinGirisi.sohbetler.filter(({ tur }) => tur === "grup").length, 0);
  assert.equal((await deniz.git("/api/grup-uyeler", { ad: "Deniz" })).durum, 403);
  assert.equal((await deniz.git("/api/gonder", { tur: "grup", ad: "Deniz", metin: "üye değil" })).durum, 403);
  assert.equal((await deniz.git("/api/gecmis?tur=grup&ad=Deniz")).durum, 403);
  assert.equal((await gecerli(deniz, "/api/grup", { islem: "katil", ad: "Ağ Dersi" })).uye, true);
  assert.equal((await gecerli(deniz, "/api/grup", { islem: "katil", ad: "Deniz" })).uye, true);
  const { uyeler } = await gecerli(deniz, "/api/grup-uyeler", { ad: "Deniz" });
  assert.deepEqual(uyeler.map(({ ad }) => ad).sort(), ["Ali", "Deniz", "Ece"]);
  assert.equal(uyeler.find(({ ad }) => ad === "Ece").iz, null);
  assert.equal(uyeler.find(({ ad }) => ad === "Ali").dogrulandi, false);
  await gecerli(ali, "/api/guven", { ad: "Deniz", iz: denizinGirisi.iz });
  const sohbetler = (await gecerli(ali, "/api/durum")).sohbetler.filter(({ ad }) => ad === "Deniz");
  assert.deepEqual(sohbetler.map(({ tur }) => tur).sort(), ["grup", "ozel"]);
  const ayril = await gecerli(deniz, "/api/grup", { islem: "ayril", ad: "Deniz" });
  assert.equal(ayril.uye, false);
  assert.match(ayril.bildirim, /ayrıldın/);
  assert.equal(ayril.sohbetler.some(({ ad }) => ad === "Deniz"), false);
  assert.equal((await deniz.git("/api/grup-uyeler", { ad: "Deniz" })).durum, 403);
});

test("Grup mesajları web ve terminal arasında gider, çevrimdışı teslim tekrarları çoğalmaz", { timeout: 20_000 }, async (t) => {
  const depo = bellekDeposuOlustur();
  let onayBeklet = false;
  const { port, sohbetPortu, kasaAc } = await webHazirla(t, {
    ...depo,
    onayla(ad, ...alanlar) {
      return onayBeklet && ad === "Deniz" ? false : depo.onayla(ad, ...alanlar);
    },
  });
  const ali = tarayici(port);
  const { iz: aliIzi } = await webGirisYap(ali, "Ali");
  await gecerli(ali, "/api/grup", { islem: "olustur", ad: "Özel" });
  const terminal = terminalIstemcisi(t, "Deniz", { port: sohbetPortu, kasaAc });
  const oku = satirlariOku(terminal.cikis);
  await oku("Kayıt için /kayit, giriş için /giris yaz.");
  terminal.giris.write(`/giris\n${testParolasi}\n`);
  await oku("Parola: ");
  await oku("Deniz olarak sunucuya katıldın.");
  terminal.giris.write(testKasaParolasi + "\n");
  await oku("Anahtar parolası: ");
  await oku("Şifreli oturum hazır.");
  let denizIzi;
  await oku((satir) => { denizIzi = satir.slice("Parmak izin ".length); });
  terminal.giris.write("/grup-katil Özel\n");
  await oku(/Özel grubuna katıldın/);
  const gonder = (metin) => ali.git("/api/gonder", { tur: "grup", ad: "Özel", metin });
  await gecerli(ali, "/api/guven", { ad: "Deniz", iz: denizIzi });
  terminal.giris.write(`/guven Ali ${aliIzi}\n`);
  await oku("Parmak izi kaydedildi.");
  const webMesaji = "Web'den gruba";
  assert.equal((await gonder(webMesaji)).veri.aliciSayisi, 1);
  await oku("[Özel] Ali: " + webMesaji);
  terminal.giris.write("/grup-mesaj Özel Terminalden gruba\n");
  const aliGrupGecmisi = () => gecerli(ali, "/api/gecmis?tur=grup&ad=%C3%96zel");
  await bekleVeDogrula(async () => (await aliGrupGecmisi()).mesajlar.some(({ metin }) => metin === "Terminalden gruba"));
  assert.deepEqual((await gecerli(ali, "/api/gecmis?ad=Deniz")).mesajlar, []);
  await bekleVeDogrula(async () => [...depo.satirlar.values()].every(({ teslim }) => teslim));
  terminal.giris.end();
  assert.equal(await terminal.sonuc, 0);

  const cevrimdisi = "Çevrimdışı grup mesajı";
  assert.equal((await gonder(cevrimdisi)).veri.aliciSayisi, 1);
  assert.equal((await depo.getir("Deniz", "0")).paketler.length, 1);
  onayBeklet = true;
  const deniz = tarayici(port);
  const giris = await webGirisYap(deniz, "Deniz");
  assert.ok(giris.sohbetler.some(({ tur, ad }) => tur === "grup" && ad === "Özel"));
  assert.equal((await depo.getir("Deniz", "0")).paketler.length, 1);
  const denizGecmisi = () => gecerli(deniz, "/api/gecmis?tur=grup&ad=%C3%96zel");
  assert.deepEqual((await denizGecmisi()).mesajlar.map(({ metin }) => metin), [webMesaji, cevrimdisi]);
  await gecerli(deniz, "/api/cikis", {});
  onayBeklet = false;
  await webGirisYap(deniz, "Deniz");
  assert.equal((await depo.getir("Deniz", "0")).paketler.length, 0);
  assert.deepEqual((await denizGecmisi()).mesajlar.map(({ metin }) => metin), [webMesaji, cevrimdisi]);
});

test("Web yayını çevrimdışı dahil tüm kayıtlı hesaplara ayrı şifreli zarflar gönderir", { timeout: 15_000 }, async (t) => {
  const depo = bellekDeposuOlustur();
  const { port } = await webHazirla(t, depo);
  const ali = tarayici(port);
  const { iz: aliIzi } = await webGirisYap(ali, "Ali");
  const can = tarayici(port);
  await webGirisYap(can, "Can");
  await gecerli(can, "/api/cikis", {});
  const yayin = (metin) => ali.git("/api/gonder", { tur: "yayin", metin });
  const canaGiden = await yayin("Çevrimdışı Can dahil");
  assert.equal(canaGiden.veri.aliciSayisi, 1);
  assert.deepEqual(canaGiden.veri.dogrulanmamis, ["Can"]);
  assert.equal((await depo.getir("Can", "0")).paketler.length, 1);

  const alicilar = [];
  for (const ad of ["Deniz", "Ece"]) {
    const istemci = tarayici(port);
    const { iz } = await webGirisYap(istemci, ad);
    await gecerli(istemci, "/api/guven", { ad: "Ali", iz: aliIzi });
    alicilar.push({ ad, istemci, iz });
  }
  for (const { ad, iz } of alicilar) await gecerli(ali, "/api/guven", { ad, iz });
  const metin = "Herkese gizli duyuru";
  const sonuc = await yayin(metin);
  assert.equal(sonuc.veri.aliciSayisi, 3);
  assert.deepEqual(sonuc.veri.dogrulanmamis, ["Can"]);
  const zarflar = [...depo.satirlar.values()].map(({ paket }) => paket);
  assert.equal(zarflar.length, 4);
  assert.ok(zarflar.every(({ h }) => h[3] === "yayin"));
  assert.doesNotMatch(JSON.stringify(zarflar), /gizli duyuru/);
  for (const { istemci } of alicilar) {
    await bekleVeDogrula(async () => (await gecerli(istemci, "/api/gecmis?tur=yayin")).mesajlar.some((mesaj) =>
      mesaj.metin === metin && mesaj.gonderen === "Ali"));
  }
  assert.equal((await gecerli(ali, "/api/gecmis?tur=yayin")).mesajlar.at(-1).metin, metin);
  assert.equal((await depo.getir("Can", "0")).paketler.length, 2);

  // Çevrimdışı Can giriş yaptığında yayını doğrulanmamış karantina kartı olarak alır
  await webGirisYap(can, "Can");
  const canYayin = await gecerli(can, "/api/gecmis?tur=yayin");
  assert.equal(canYayin.mesajlar.length, 2);
  assert.ok(canYayin.mesajlar.every((m) => m.gizli === true && m.metin === null));
  await gecerli(can, "/api/guven", { ad: "Ali", iz: aliIzi });
  const acilan = await gecerli(can, "/api/gecmis?tur=yayin");
  assert.deepEqual(acilan.mesajlar.map((m) => m.metin), ["Çevrimdışı Can dahil", metin]);
});

test("Web keşif, karantina, outbox yönetimi ve SSE olay akışı güvenli çalışır", { timeout: 15_000 }, async (t) => {
  let simdi = 0;
  let ekleEngelli = false;
  const depo = bellekDeposuOlustur();
  const sariliDepo = {
    ...depo,
    async ekle(...args) {
      if (ekleEngelli) throw new Error("Geçici depo hatası.");
      return depo.ekle(...args);
    },
  };
  const { port } = await webHazirla(t, sariliDepo, { saat: () => simdi });
  const ali = tarayici(port);
  const deniz = tarayici(port);
  const can = tarayici(port);

  const { iz: aliIzi } = await webGirisYap(ali, "Ali");
  const { iz: denizIzi } = await webGirisYap(deniz, "Deniz");
  await webGirisYap(can, "Can");
  await gecerli(can, "/api/cikis", {});
  await gecerli(deniz, "/api/guven", { ad: "Ali", iz: aliIzi });
  await gecerli(ali, "/api/guven", { ad: "Deniz", iz: denizIzi });

  // Kullanıcılar ve tüm gruplar keşif API'leri
  await gecerli(deniz, "/api/grup", { islem: "olustur", ad: "AgDers" });
  const { gruplar } = await gecerli(ali, "/api/tum-gruplar", {});
  assert.deepEqual(gruplar, [{ ad: "AgDers", uyeSayisi: 1, uye: false }]);
  const { kullanicilar } = await gecerli(ali, "/api/kullanicilar", {});
  assert.equal(kullanicilar.find((k) => k.ad === "Deniz")?.cevrimici, true);
  assert.equal(kullanicilar.find((k) => k.ad === "Can")?.cevrimici, false);

  // Yayın alıcıları ve doğrulanmamış alıcıya da gönderim (Can çevrimdışı + onaysız)
  const { alicilar } = await gecerli(ali, "/api/yayin-alicilar", {});
  assert.deepEqual(alicilar.map((a) => a.ad).sort(), ["Can", "Deniz"]);
  const yayin = await gecerli(ali, "/api/gonder", { tur: "yayin", metin: "Herkese duyuru" });
  assert.equal(yayin.aliciSayisi, 2);
  assert.deepEqual(yayin.dogrulanmamis, ["Can"]);

  // SSE akışı bağlantıyı açar, yeni mesajda event: degisim verir ve kalanMs süresini uzatmaz
  simdi = 60_000;
  const olaylar = [];
  let sseKapandi = false;
  const sseIstek = request(`http://127.0.0.1:${port}/api/olaylar`, {
    method: "GET",
    headers: { cookie: deniz.cerez, "sec-fetch-site": "same-origin" },
  }, (res) => {
    assert.equal(res.statusCode, 200);
    assert.match(res.headers["content-type"], /^text\/event-stream/);
    res.setEncoding("utf8");
    res.on("data", (parca) => olaylar.push(parca));
    res.on("end", () => { sseKapandi = true; });
  });
  sseIstek.end();
  t.after(() => sseIstek.destroy());

  await bekleVeDogrula(() => olaylar.join("").includes(": bagli"));
  await gecerli(ali, "/api/gonder", { tur: "ozel", ad: "Deniz", metin: "Anlık SSE gizli metin" });
  await bekleVeDogrula(() => olaylar.join("").includes("event: degisim"));
  assert.doesNotMatch(olaylar.join(""), /Anlık SSE gizli metin/);
  assert.equal((await gecerli(deniz, "/api/durum")).kalanMs, 19 * 60_000);

  // Outbox yönetimi: takılan mesajı tekrar deneme ve silme
  ekleEngelli = true;
  const basarisiz1 = await gecerli(ali, "/api/gonder", { tur: "ozel", ad: "Deniz", metin: "Tekrar dene" });
  assert.equal(basarisiz1.bekliyor, true);
  const basarisiz2 = await gecerli(ali, "/api/gonder", { tur: "ozel", ad: "Deniz", metin: "Silinecek" });
  assert.equal(basarisiz2.bekliyor, true);
  const gecmis = await gecerli(ali, "/api/gecmis?ad=Deniz");
  const bekleyenler = gecmis.mesajlar.filter((m) => m.bekliyor);
  assert.equal(bekleyenler.length, 2);

  ekleEngelli = false;
  await gecerli(ali, "/api/giden-dene", { id: bekleyenler[0].id });
  await gecerli(ali, "/api/giden-sil", { id: bekleyenler[1].id });
  const sonGecmis = await gecerli(ali, "/api/gecmis?ad=Deniz");
  assert.equal(sonGecmis.mesajlar.filter((m) => m.bekliyor).length, 0);
  assert.ok(sonGecmis.mesajlar.some((m) => m.metin === "Tekrar dene"));
  assert.ok(!sonGecmis.mesajlar.some((m) => m.metin === "Silinecek"));

  await gecerli(deniz, "/api/cikis", {});
  await bekleVeDogrula(() => sseKapandi);
});

test("Web arayüzü çok satırlı metni korur, mesaj-gor özetini günceller ve çoklu alıcı zarf kimliklerini taşır", { timeout: 15_000 }, async (t) => {
  const { port } = await webHazirla(t);
  const ali = tarayici(port);
  const deniz = tarayici(port);
  const can = tarayici(port);
  await webGirisYap(ali, "Ali");
  await webGirisYap(deniz, "Deniz");
  await webGirisYap(can, "Can");

  // Çok satırlı birebir mesaj alıcıda \n ile korunmalı ve mesaj-gor gizliSayisi değerini sıfırlamalı
  const cokSatir = "Birinci satır\nİkinci satır\nÜçüncü satır";
  await gecerli(ali, "/api/gonder", { tur: "ozel", ad: "Deniz", metin: cokSatir });
  const ilkDurum = await gecerli(deniz, "/api/durum");
  const aliSohbet = ilkDurum.sohbetler.find((s) => s.tur === "ozel" && s.ad === "Ali");
  assert.equal(aliSohbet.gizliSayisi, 1);
  assert.equal(aliSohbet.son, "Doğrulanmamış mesaj");

  const ilkGecmis = await gecerli(deniz, "/api/gecmis?tur=ozel&ad=Ali");
  assert.equal(ilkGecmis.mesajlar[0].gizli, true);
  const gorSonuc = await gecerli(deniz, "/api/mesaj-gor", { id: ilkGecmis.mesajlar[0].id });
  assert.equal(gorSonuc.sohbetler.find((s) => s.tur === "ozel" && s.ad === "Ali").gizliSayisi, 0);
  const acikGecmis = await gecerli(deniz, "/api/gecmis?tur=ozel&ad=Ali");
  assert.equal(acikGecmis.mesajlar[0].metin, cokSatir);

  // Çoklu alıcılı yayında gönderen kasasında aliciZarflari listesi bulunmalı
  await gecerli(ali, "/api/gonder", { tur: "yayin", metin: "Çoklu zarf denetimi" });
  const yayinGecmis = await gecerli(ali, "/api/gecmis?tur=yayin");
  const gonderilen = yayinGecmis.mesajlar.at(-1);
  assert.equal(gonderilen.aliciZarflari.length, 2);
  assert.deepEqual(gonderilen.aliciZarflari.map((z) => z.alici).sort(), ["Can", "Deniz"]);
  for (const z of gonderilen.aliciZarflari) {
    assert.match(z.id, /^[0-9a-f-]{36}$/);
    assert.match(z.hash, /^[0-9a-f]{64}$/);
  }
});
