const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { request } = require("node:http");
const { join } = require("node:path");
const { test } = require("node:test");
const { dinle } = require("../test-destek/oturum");
const { webSunucusuOlustur } = require("../web/kopru");

test("Arayüz doğrulama ve biçimlendirme yardımcıları parola, UTF-8 bayt ve parmak izini denetler", async () => {
  const mod = await import("../web/public/js/dogrulama.js");

  assert.equal(mod.kayitParolasiniDenetle("Sentetik123", "Farkli12345"), "Hesap parolaları eşleşmiyor.");
  assert.equal(mod.kayitParolasiniDenetle("🔑".repeat(6), "🔑".repeat(6)), "Parola en az 7 karakter olmalı.");
  assert.equal(mod.kayitParolasiniDenetle("🔑".repeat(7), "🔑".repeat(7)), null);
  assert.equal(mod.utf8BaytSayisi("şğ"), 4);

  assert.equal(mod.parolaDegisiminiDenetle("", "yeni1234567", "yeni1234567"), "Mevcut parolayı gir.");
  assert.equal(mod.parolaDegisiminiDenetle("eski123456", "🔑".repeat(6), "🔑".repeat(6)), "Yeni parola en az 7 karakter olmalı.");
  assert.equal(mod.parolaDegisiminiDenetle("eski123456", "🔑".repeat(7), "🔑".repeat(7)), null);

  assert.equal(mod.parmakIziGrupla("a".repeat(8)), "aaaa aaaa");
  assert.equal(mod.tarihAyraciEtiketi(Date.now()), "Bugün");
  assert.equal(mod.tarihAyraciEtiketi(Date.now() - 86_400_000), "Dün");
});

test("Web köprüsü yeni modüler JS dosyalarını sıkı CSP ile sunar ve HTML ID bütünlüğü tamdır", async (t) => {
  const html = readFileSync(join(__dirname, "../web/public/index.html"), "utf8");
  assert.match(html, /class="erisim panel"/);
  assert.match(html, /<script type="module" src="\/js\/uygulama\.js"><\/script>/);
  for (const id of [
    "erisim", "kimlik-form", "kasa-form", "sohbet", "kenar-sekmeler", "sohbet-listesi",
    "mesaj-form", "mesaj", "bayt-sayaci", "denetci-panel", "denetci-icerik", "iz-pencere", "iz-kopyala", "ayarlar-pencere",
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Eksik DOM ID: ${id}`);
  }

  const { port } = await dinle(t, webSunucusuOlustur({ tls: {} }));
  const origin = `http://127.0.0.1:${port}`;
  for (const [yol, tur] of [
    ["/", "text/html"],
    ["/stil.css", "text/css"],
    ["/js/dogrulama.js", "text/javascript"],
    ["/js/api.js", "text/javascript"],
    ["/js/denetci.js", "text/javascript"],
    ["/js/uygulama.js", "text/javascript"],
  ]) {
    const yanit = await new Promise((resolve, reject) => {
      const istek = request(origin + yol, { headers: { "sec-fetch-site": "same-origin" } }, (res) => {
        res.resume();
        res.on("end", () => resolve({ durum: res.statusCode, headers: res.headers }));
      });
      istek.on("error", reject);
      istek.end();
    });
    assert.equal(yanit.durum, 200, `${yol} 200 dönmeli`);
    assert.ok(yanit.headers["content-type"].startsWith(tur), `${yol} içerik türü uyuşmuyor`);
    assert.match(yanit.headers["content-security-policy"], /script-src 'self'/);
  }
});
