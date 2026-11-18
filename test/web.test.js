const assert = require("node:assert/strict");
const { request } = require("node:http");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { setTimeout: bekle } = require("node:timers/promises");
const { kasayiAc } = require("../client/anahtar-kasasi");
const { bellekDeposuOlustur } = require("../test-destek/mesaj-deposu");
const { dinle, sertifika, testParolasi, testKasaParolasi, testSunucusu } = require("../test-destek/oturum");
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
  assert.equal((await gecerli(defne, "/api/kayit", { ad: "Defne", parola: testParolasi })).durum, "giris");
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
  assert.match((await ali.git("/api/gonder", { ad: "Defne", metin: "deneme" })).veri.hata, /Onaysız anahtar/);
  assert.match((await ali.git("/api/guven", { ad: "Defne", iz: "0".repeat(64) })).veri.hata, /eşleşmiyor/);
  await gecerli(ali, "/api/guven", { ad: "Defne", iz: defneninIzi });
  await gecerli(defne, "/api/guven", { ad: "Ali", iz: alininIzi });
  const canli = "Çevrimiçi şifreli mesaj";
  await gecerli(ali, "/api/gonder", { ad: "Defne", metin: canli });
  for (let deneme = 0; deneme < 40 && (await depo.getir("Defne", "0")).paketler.length; deneme++) await bekle(25);
  assert.equal((await gecerli(defne, "/api/gecmis?ad=Ali")).mesajlar[0]?.metin, canli);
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
  assert.deepEqual(gelen.mesajlar.map(({ metin }) => metin), [canli, metin]);
  assert.equal((await depo.getir("Defne", "0")).paketler.length, 0);
  await gecerli(yenilenen, "/api/bekleyen", {});
  assert.equal((await gecerli(yenilenen, "/api/gecmis?ad=Ali")).mesajlar.length, 2);
  await gecerli(ali, "/api/cikis", {});
  await gecerli(ali, "/api/oturum");
  await gecerli(ali, "/api/giris", { ad: "Ali", parola: testParolasi });
  await gecerli(ali, "/api/kasa", { parola: testKasaParolasi });
  assert.equal((await gecerli(ali, "/api/gecmis?ad=Defne")).mesajlar.at(-1).metin, metin);
});
