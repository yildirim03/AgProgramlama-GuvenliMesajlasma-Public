const assert = require("node:assert/strict");
const { test } = require("node:test");
const { cerceveYaz } = require("../e2e/tasima");
const { GECERSIZ_KIMLIK, GIRIS_GEREKLI, GIRIS_ONAYI, KIMLIK_HATASI, PAROLA_DEGISTIR_KOMUTU } = require("../protocol");
const { baglan, bellekServisiOlustur, dinle, kimlikSatiri, testParolasi, testSunucusu } = require("../test-destek/oturum");

const yeni = "Sentetik yeni hesap parolası";
const ayar = { timeout: 8_000 };

async function giris(t, port, ad, parola = testParolasi) {
  const istemci = await baglan(t, port);
  istemci.yaz(kimlikSatiri("LOGIN", ad, parola));
  await istemci.oku(GIRIS_ONAYI);
  return istemci;
}

test("TLS parola komutu oturum ister, hedef hesap almaz ve eşzamanlı ikinci isteği uygulamaz", ayar, async (t) => {
  const { port } = await dinle(t);
  const anonim = await baglan(t, port);
  anonim.yaz(cerceveYaz([1, PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni]) + "\n");
  await anonim.oku(GIRIS_GEREKLI);
  const ali = await giris(t, port, "Ali");
  await assert.rejects(ali.iste(PAROLA_DEGISTIR_KOMUTU, "Deniz", testParolasi, yeni), /Geçersiz parola değiştirme/);
  await assert.rejects(ali.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, "abcdefghi"), /en az 10 karakter/);
  const [ilk, ikinci] = await Promise.allSettled([
    ali.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni),
    ali.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, "Diğer sentetik parola"),
  ]);
  assert.deepEqual(ilk, { status: "fulfilled", value: true });
  assert.equal(ikinci.status, "rejected");
  await ali.kapandi;
  const tekrar = await baglan(t, port);
  tekrar.yaz(kimlikSatiri("LOGIN", "Ali", testParolasi));
  await tekrar.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
  await giris(t, port, "Ali", yeni);
  await giris(t, port, "Deniz");
});

test("Parola değiştirme deneme sınırı yeni bağlantıda korunur ve hesap bazındadır", ayar, async (t) => {
  const { port } = await dinle(t);
  let ali = await giris(t, port, "Ali");
  const yanlisDene = () => ali.iste(PAROLA_DEGISTIR_KOMUTU, "Yanlış sentetik parola", yeni);
  for (let i = 0; i < 3; i++) await assert.rejects(yanlisDene(), /Mevcut hesap parolası yanlış/);
  ali.socket.end();
  await ali.kapandi;
  ali = await giris(t, port, "Ali");
  for (let i = 0; i < 2; i++) await assert.rejects(yanlisDene(), /Mevcut hesap parolası yanlış/);
  await assert.rejects(ali.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni), /deneme sınırına/);
  const deniz = await giris(t, port, "Deniz");
  assert.equal(await deniz.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni), true);
  await deniz.kapandi;
});

test("Parola yazılırken soket kopsun veya açık kalsın, eski parolayla yeni oturum açılamaz", ayar, async (t) => {
  const servis = bellekServisiOlustur();
  const basladi = Promise.withResolvers();
  const yaz = Promise.withResolvers();
  const tamamlandi = Promise.withResolvers();
  const { port } = await dinle(t, testSunucusu({
    kullaniciServisi: {
      ...servis,
      async parolaDegistir(...args) {
        basladi.resolve();
        await yaz.promise;
        try { return await servis.parolaDegistir(...args); } finally { tamamlandi.resolve(); }
      },
    },
  }));
  t.after(() => yaz.resolve());
  const ali = await giris(t, port, "Ali");
  const bekleyen = assert.rejects(ali.iste(PAROLA_DEGISTIR_KOMUTU, testParolasi, yeni), /Bağlantı kapalı/);
  await basladi.promise;
  const ikinci = await baglan(t, port);
  ikinci.yaz(kimlikSatiri("LOGIN", "Ali", testParolasi));
  await ikinci.oku(/doğrulama işlemi sürüyor/);
  ali.socket.destroy();
  await bekleyen;
  ikinci.yaz(kimlikSatiri("LOGIN", "Ali", testParolasi));
  await ikinci.oku(/doğrulama işlemi sürüyor/);
  yaz.resolve();
  await tamamlandi.promise;
  ikinci.yaz(kimlikSatiri("LOGIN", "Ali", testParolasi));
  await ikinci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
  ikinci.yaz(kimlikSatiri("LOGIN", "Ali", yeni));
  await ikinci.oku(GIRIS_ONAYI);
});
