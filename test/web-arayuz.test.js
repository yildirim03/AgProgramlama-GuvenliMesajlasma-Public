const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { setImmediate: bekle } = require("node:timers/promises");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

// Gerçek tarayıcı betiğini dar bir DOM ile çalıştırıp formun gönderdiği istekleri gözler.
test("Kayıt formu eşleşmeyen parolayı göndermez ve başarıda girişe döner", async () => {
  const ogeler = new Map();
  const istekler = [];
  class Oge extends EventTarget {
    value = "";
    classList = { toggle() {} };
    parentElement = { classList: this.classList };
    setAttribute() {}
    focus() {}
    querySelector() { return bul("kimlik-onay"); }
  }
  function bul(id) {
    if (!ogeler.has(id)) ogeler.set(id, new Oge());
    return ogeler.get(id);
  }
  const belge = { getElementById: bul, querySelectorAll: () => [], addEventListener() {} };
  const betik = readFileSync(join(__dirname, "../web/public/arayuz.js"), "utf8");
  runInNewContext(betik, {
    document: belge, AbortSignal, setInterval() {},
    fetch: async (yol, secenek) => {
      istekler.push({ yol, govde: secenek.body && JSON.parse(secenek.body) });
      return { ok: true, json: async () => ({ durum: "giris", csrf: "sentetik-deger" }) };
    },
  });
  await bekle();
  bul("kayit-sec").dispatchEvent(new Event("click"));
  assert.equal(bul("parola-tekrar").hidden, false);
  assert.equal(bul("parola-tekrar").required, true);
  const parola = "Sentetik hesap parolası";
  bul("kullanici").value = "Ada";
  bul("parola").value = parola;
  bul("parola-tekrar").value = "Farklı sentetik parola";
  const gonder = () => bul("kimlik-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert.equal(gonder(), false);
  await bekle();
  assert.equal(bul("erisim-bildirim").textContent, "Hesap parolaları eşleşmiyor.");
  assert.ok(!istekler.some(({ yol }) => yol === "/api/kayit"));
  assert.equal(bul("parola").value, "");
  assert.equal(bul("parola-tekrar").value, "");

  bul("parola").value = bul("parola-tekrar").value = parola;
  gonder();
  await bekle();
  assert.deepEqual(istekler.find(({ yol }) => yol === "/api/kayit").govde, { ad: "Ada", parola, parolaTekrar: parola });
  assert.match(bul("erisim-bildirim").textContent, /Hesap oluşturuldu/);
  assert.equal(bul("parola-tekrar").hidden, true);
  assert.equal(bul("parola-tekrar").disabled, true);
  bul("parola").value = parola;
  gonder();
  await bekle();
  assert.deepEqual(istekler.find(({ yol }) => yol === "/api/giris").govde, { ad: "Ada", parola });
});
