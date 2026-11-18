const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { setImmediate: bekle } = require("node:timers/promises");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

// Gerçek tarayıcı betiğini dar bir DOM ile çalıştırıp formun gönderdiği istekleri gözler.
function arayuzuKur() {
  const ogeler = new Map();
  const istekler = [];
  class Oge extends EventTarget {
    value = "";
    classList = { toggle() {} };
    parentElement = { classList: this.classList };
    setAttribute() {}
    focus() {}
    reset() {}
    showModal() { this.open = true; }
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
  return { bul, istekler };
}

test("Kayıt formu eşleşmeyen parolayı göndermez ve başarıda girişe döner", async () => {
  const { bul, istekler } = arayuzuKur();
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

test("Ayarlar iki parola türünü ayırır ve geçersiz hesap parolasını köprüye göndermez", async () => {
  const { bul, istekler } = arayuzuKur();
  await bekle();
  bul("ayarlar-ac").dispatchEvent(new Event("click"));
  assert.equal(bul("ayarlar-pencere").open, true);
  assert.equal(bul("hesap-parolasi-paneli").hidden, false);
  bul("kasa-parolasi-sec").dispatchEvent(new Event("click"));
  assert.equal(bul("hesap-parolasi-paneli").hidden, true);
  assert.equal(bul("kasa-parolasi-form").hidden, false);
  bul("hesap-parolasi-sec").dispatchEvent(new Event("click"));
  const eski = "Sentetik eski hesap parolası";
  const gonder = async (yeni, tekrar) => {
    bul("hesap-eski-parola").value = eski;
    bul("hesap-yeni-parola").value = yeni;
    bul("hesap-yeni-tekrar").value = tekrar;
    bul("hesap-parolasi-form").dispatchEvent(new Event("submit", { cancelable: true }));
    await bekle();
  };
  await gonder("🔑".repeat(10), "🔑".repeat(11));
  assert.match(bul("ayarlar-bildirim").textContent, /eşleşmiyor/);
  await gonder("🔑".repeat(9), "🔑".repeat(9));
  assert.match(bul("ayarlar-bildirim").textContent, /en az 10 karakter/);
  assert.ok(!istekler.some(({ yol }) => yol === "/api/hesap-parolasi"));
  const yeni = "🔑".repeat(10);
  await gonder(yeni, yeni);
  assert.deepEqual(istekler.find(({ yol }) => yol === "/api/hesap-parolasi").govde, { eski, yeni, tekrar: yeni });
  assert.match(bul("erisim-bildirim").textContent, /Hesap parolası değiştirildi/);
});
