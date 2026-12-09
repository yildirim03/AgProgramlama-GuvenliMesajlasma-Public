const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const { PassThrough } = require("node:stream");
const { istemciBaslat } = require("../client/client");
const {
  GECERSIZ_KIMLIK, GIRIS_GEREKLI, GIRIS_ONAYI, KAYIT_ONAYI, KIMLIK_HATASI, KIMLIK_KAPANISI,
} = require("../protocol");
const {
  sertifika, testParolasi, bellekServisiOlustur, testSunucusu, dinle, kimlikSatiri, baglan, katil,
} = require("../test-destek/oturum");

const testAyarlari = { timeout: 5000 };
const sinirMesaji = KIMLIK_KAPANISI + "Çok fazla kimlik denemesi. Daha sonra tekrar dene.";

test("Eski JOIN, giriş yapılmamış bir bağlantıya oturum kazandırmaz", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const istemci = await baglan(t, port);
  istemci.yaz("JOIN|Ali\niletilemez\n");
  await istemci.oku(KIMLIK_KAPANISI + "JOIN kaldırıldı. LOGIN ile giriş yap.");
  await istemci.kapandi;
  await katil(t, port, "Ali");
});

test("Kayıt oturum açmaz ve JSON paroladaki ayraçları ve satır sonlarını korur", testAyarlari, async (t) => {
  const { port } = await dinle(t, testSunucusu({ kullaniciServisi: bellekServisiOlustur([]) }));
  const istemci = await baglan(t, port);
  const parola = '  sentetik | "alıntı" 🔑\r\n deneme  ';
  istemci.yaz(kimlikSatiri("REGISTER", "Çağrı", parola));
  await istemci.oku(KAYIT_ONAYI);

  istemci.yaz("/grup-olustur ders\nLOGIN|geçersiz-json\n");
  await istemci.oku(GIRIS_GEREKLI);
  await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
  istemci.yaz(kimlikSatiri("LOGIN", "Çağrı", parola.trim()));
  await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
  istemci.yaz(kimlikSatiri("LOGIN", "Çağrı", parola));
  await istemci.oku(GIRIS_ONAYI);
  await istemci.hazirla("Çağrı");

  await istemci.sohbet("/grup-olustur ders");
  await istemci.oku("ders grubu oluşturuldu.");
});

test("Yanlış parola ve bilinmeyen kullanıcı aynı yanıtı alır, altıncı deneme kapanır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const istemci = await baglan(t, port);
  for (const ad of ["Ali", "Bilinmeyen", "Ali", "Ali", "Ali"]) {
    istemci.yaz(kimlikSatiri("LOGIN", ad, "yanlış sentetik parola"));
    await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
  }
  istemci.yaz(kimlikSatiri("LOGIN", "Ali"));
  await istemci.oku(sinirMesaji);
  await istemci.kapandi;
});

test("Adres sınırı yeni TLS bağlantıları açılarak sıfırlanmaz", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  for (let baglanti = 0; baglanti < 4; baglanti++) {
    const istemci = await baglan(t, port);
    for (let deneme = 0; deneme < 5; deneme++) {
      istemci.yaz("LOGIN|[]\n");
      await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
    }
    istemci.socket.end();
    await istemci.kapandi;
  }
  const yeni = await baglan(t, port);
  yeni.yaz(kimlikSatiri("LOGIN", "Ali"));
  await yeni.oku(sinirMesaji);
  await yeni.kapandi;
});

test("Bekleyen giriş mesajlaşmayı açmaz ve süre dolunca geç dönen sonuç atılır", testAyarlari, async (t) => {
  const servis = bellekServisiOlustur();
  let sonucuVer;
  const ilkSonuc = new Promise((resolve) => { sonucuVer = resolve; });
  const sunucu = testSunucusu({
    kimlikSuresiMs: 350,
    kullaniciServisi: { ...servis, kullaniciDogrula: () => ilkSonuc },
  });
  const { port } = await dinle(t, sunucu);
  const istemci = await baglan(t, port);
  istemci.yaz(kimlikSatiri("LOGIN", "Ali") + "mesaj\n" + kimlikSatiri("LOGIN", "Ali"));
  await istemci.oku(GIRIS_GEREKLI);
  await istemci.oku("Önceki kimlik işleminin sonucunu bekle.");
  await istemci.oku(KIMLIK_KAPANISI + "Giriş süresi doldu.");
  await istemci.kapandi;
  sonucuVer({ ok: true, kullanici: { username: "Ali" } });
  await katil(t, port, "Ali");
});

test("Bozuk UTF-8 ve boyutu aşan kimlik çerçevesi doğrulama servisine gitmez", testAyarlari, async (t) => {
  let sorgular = 0;
  const servis = { async kullaniciDogrula() { sorgular++; return { ok: false }; } };
  const { port } = await dinle(t, testSunucusu({ kullaniciServisi: servis }));
  const bozuk = await baglan(t, port);
  bozuk.yaz(Buffer.concat([Buffer.from('LOGIN|["Ali","'), Buffer.of(0xff), Buffer.from('"]\n')]));
  await bozuk.oku(KIMLIK_KAPANISI + "Geçersiz UTF-8 verisi.");
  await bozuk.kapandi;

  const uzun = await baglan(t, port);
  uzun.yaz(kimlikSatiri("LOGIN", "Ali", "🔑".repeat(2200)));
  await uzun.oku(/bayt sınırını aştı/);
  await uzun.kapandi;
  assert.equal(sorgular, 0);
});

test("Oturum açıkken kimlik çerçeveleri sohbete sızmaz", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const deniz = await katil(t, port, "Deniz");
  ali.yaz(kimlikSatiri("REGISTER", "Yeni", testParolasi) + "iletilemez\n");
  await ali.oku(KIMLIK_KAPANISI + "Açık oturumda kimlik komutu kabul edilmez.");
  await ali.kapandi;

  const yeniOturum = await katil(t, port, "Ali");
  await yeniOturum.sohbet("güvenli yayın");
  await deniz.oku("Ali: güvenli yayın");
});

test("TTY üzerinde kayıt ve giriş parolası ekranda yankılanmaz", testAyarlari, async (t) => {
  const { port } = await dinle(t, testSunucusu({ kullaniciServisi: bellekServisiOlustur([]) }));
  const giris = new PassThrough();
  const cikis = new PassThrough();
  const hataCikisi = new PassThrough();
  giris.isTTY = true;
  giris.setRawMode = (aktif) => { giris.isRaw = aktif; };
  t.after(() => giris.end());

  let gorunen = "";
  cikis.setEncoding("utf8").on("data", (parca) => { gorunen += parca; });
  async function ciktiyiBekle(metin) {
    while (!gorunen.includes(metin)) await once(cikis, "data");
  }
  function parolayiYaz() {
    const onceki = gorunen;
    for (const karakter of testParolasi) giris.write(karakter);
    assert.equal(gorunen, onceki);
    giris.write("\r");
  }

  const sonuc = istemciBaslat("Ece", { host: "127.0.0.1", port, ca: sertifika.cert, giris, cikis, hataCikisi });
  await ciktiyiBekle("Kayıt için /kayit, giriş için /giris yaz.");
  giris.write("/kayit\r");
  await ciktiyiBekle("Parola: ");
  parolayiYaz();
  await ciktiyiBekle("Kayıt tamamlandı.");

  gorunen = "";
  giris.write("/giris\r");
  await ciktiyiBekle("Parola: ");
  parolayiYaz();
  await ciktiyiBekle("Ece olarak sunucuya katıldın.");
  assert.equal(gorunen.includes(testParolasi.trim()), false);

  giris.end();
  assert.equal(await sonuc, 0);
  assert.equal(hataCikisi.read(), null);
  assert.equal(giris.isRaw, false);
});

test("Hesap bazlı deneme sınırı farklı bağlantılardan gelen girişleri sınırlar ve varlığı sızdırmaz", testAyarlari, async (t) => {
  const { port } = await dinle(t, testSunucusu({ hesapDenemeSiniri: { sinir: 3, sureMs: 60_000 } }));
  for (const ad of ["Ali", "BilinmeyenHesap"]) {
    for (let i = 0; i < 3; i++) {
      const istemci = await baglan(t, port);
      istemci.yaz(kimlikSatiri("LOGIN", ad, "yanlış sentetik parola"));
      await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
      istemci.socket.end();
      await istemci.kapandi;
    }
    const engellenen = await baglan(t, port);
    engellenen.yaz(kimlikSatiri("LOGIN", ad, "yanlış sentetik parola"));
    await engellenen.oku(sinirMesaji);
    await engellenen.kapandi;
  }
});

test("Başarılı giriş hesap deneme sınırını sıfırlar ve art arda oturum açmayı kilitlemez", testAyarlari, async (t) => {
  const { port } = await dinle(t, testSunucusu({ hesapDenemeSiniri: { sinir: 2, sureMs: 60_000 } }));
  for (let i = 0; i < 4; i++) {
    const ali = await baglan(t, port);
    ali.yaz(kimlikSatiri("LOGIN", "Ali", testParolasi));
    await ali.oku(GIRIS_ONAYI);
    ali.socket.end();
    await ali.kapandi;
  }
});
