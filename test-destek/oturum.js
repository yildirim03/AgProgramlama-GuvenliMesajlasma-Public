const assert = require("node:assert/strict");
const { once } = require("node:events");
const readline = require("node:readline");
const { PassThrough } = require("node:stream");
const tls = require("node:tls");
const { istemciBaslat } = require("../client/client");
const { kullaniciAdiniDogrula, GIRIS_ONAYI, YENI_PAROLA_HATASI, satirOkuyucu, yeniParolaGecerliMi } = require("../protocol");
const { protokolOlustur, sifreliOturumOlustur } = require("../client/sifreli-oturum");
const { demetOlustur, demetiDogrula, kimlikOlustur } = require("../e2e/kriptografi");
const { E2E_ONEK, E2E_SATIR_SINIRI } = require("../e2e/tasima");
const { bellekDeposuOlustur } = require("./mesaj-deposu");
const { sunucuOlustur } = require("../server/server");
const { testSertifikasiOlustur } = require("./sertifika");

const sertifika = testSertifikasiOlustur();
const testParolasi = "  Sentetik | \"🔑\" test parolası  ";
const testKasaParolasi = "sentetik ayrı anahtar parolası";
const varsayilanAdlar = ["Ali", "Selin", "Deniz", "Işıl", "Sonraki", "Çağrı", "Ece", "Can", "Ada", "a".repeat(32)];

// Yalnızca depolama bellektedir. TLS, komut ayrıştırma ve oturum denetimi uygulamadakiyle aynıdır.
function bellekServisiOlustur(adlar = varsayilanAdlar) {
  const kayitlar = new Map(adlar.map((ad) => [ad, testParolasi]));
  return {
    async kullaniciKaydet(girdi, parola) {
      const ad = kullaniciAdiniDogrula(girdi);
      if (!ad || kayitlar.has(ad)) return { ok: false, kod: "GECERSIZ_GIRDI" };
      kayitlar.set(ad, parola);
      return { ok: true, kullanici: { username: ad } };
    },
    async kullaniciDogrula(girdi, parola) {
      const ad = kullaniciAdiniDogrula(girdi);
      if (!kayitlar.has(ad) || kayitlar.get(ad) !== parola) return { ok: false, kod: "GECERSIZ_KIMLIK" };
      return { ok: true, kullanici: { username: ad } };
    },
    async parolaDegistir(ad, eski, yeni) {
      if (!kayitlar.has(ad) || kayitlar.get(ad) !== eski) return { ok: false, kod: "GECERSIZ_KIMLIK" };
      if (!yeniParolaGecerliMi(yeni)) return { ok: false, kod: "GECERSIZ_YENI_PAROLA", mesaj: YENI_PAROLA_HATASI };
      if (eski === yeni) return { ok: false, kod: "AYNI_PAROLA", mesaj: "Yeni hesap parolası eskisinden farklı olmalı." };
      kayitlar.set(ad, yeni);
      return { ok: true };
    },
  };
}

const testKimlikleri = new Map();

function testKimligi(ad) {
  if (!testKimlikleri.has(ad)) testKimlikleri.set(ad, kimlikOlustur());
  return testKimlikleri.get(ad);
}

function bellekKasaAc(ad, guvenliAdlar = varsayilanAdlar) {
  const kimlik = testKimligi(ad);
  const durum = {
    guven: guvenliAdlar.map((hesap) => [hesap, demetiDogrula(demetOlustur(hesap, testKimligi(hesap))).parmakIzi]),
    gelen: [], giden: [],
  };
  return { kimlik, oku: () => durum, guncelle: async (islem) => islem(durum), async kapat() {} };
}

function testSunucusu(ayar = {}) {
  return sunucuOlustur({
    ...sertifika, kullaniciServisi: bellekServisiOlustur(), mesajDeposu: bellekDeposuOlustur(), ...ayar,
  });
}

// Kapanışta el sıkışması devam eden soketler de serbest bırakılır.
async function dinle(t, sunucu = testSunucusu()) {
  const soketler = new Set();
  sunucu.on("connection", (socket) => {
    soketler.add(socket);
    socket.once("close", () => soketler.delete(socket));
  });
  t.after(async () => {
    for (const socket of soketler) socket.destroy();
    if (sunucu.listening) await new Promise((resolve) => sunucu.close(resolve));
  });
  sunucu.listen(0, "127.0.0.1");
  await once(sunucu, "listening");
  return { sunucu, port: sunucu.address().port };
}

function satirlariOku(giris) {
  const rl = readline.createInterface({ input: giris, crlfDelay: Infinity });
  const satirlar = rl[Symbol.asyncIterator]();
  return async (beklenen) => {
    const { value, done } = await satirlar.next();
    assert.equal(done, false, "Beklenen satır gelmeden akış kapandı.");
    if (typeof beklenen === "function") beklenen(value);
    else if (beklenen instanceof RegExp) assert.match(value, beklenen);
    else assert.equal(value, beklenen);
  };
}

function kimlikSatiri(komut, ad, parola = testParolasi) {
  return `${komut}|${JSON.stringify([ad, parola])}\n`;
}

async function baglan(t, port) {
  const socket = tls.connect({ host: "127.0.0.1", port, ca: sertifika.cert });
  const kapandi = new Promise((resolve) => socket.once("close", resolve));
  const cikis = new PassThrough();
  const oku = satirlariOku(cikis);
  const yaz = (satir) => cikis.write(satir + "\n");
  let oturum;
  const protokol = protokolOlustur(socket, () => { void oturum?.bekleyenleriAl().catch(() => {}); });
  socket.on("close", () => protokol.kapat());
  socket.setEncoding("utf8");
  socket.on("data", satirOkuyucu(16384, (satir) => {
    if (!protokol.oku(satir)) yaz(satir);
  }, () => socket.destroy(), { onek: E2E_ONEK, sinir: E2E_SATIR_SINIRI }));
  t.after(() => socket.destroy());
  await once(socket, "secureConnect");
  return {
    socket, oku, kapandi, yaz: (veri) => socket.write(veri), iste: protokol.iste,
    async hazirla(ad, kasa = bellekKasaAc(ad)) {
      oturum = sifreliOturumOlustur({ ad, kasa, yaz, iste: protokol.iste });
      await oturum.baslat();
      await oku("Şifreli oturum hazır.");
      await oku(/^Parmak izin /);
    },
    async sohbet(satir) {
      try { await oturum.komut(satir); } catch (hata) { yaz(hata.message); }
    },
  };
}

async function katil(t, port, ad, kasa) {
  const istemci = await baglan(t, port);
  istemci.yaz(kimlikSatiri("LOGIN", ad));
  await istemci.oku(GIRIS_ONAYI);
  await istemci.hazirla(ad, kasa);
  return istemci;
}

function terminalIstemcisi(t, ad, ayarlar) {
  const giris = new PassThrough();
  const cikis = new PassThrough();
  const hataCikisi = new PassThrough();
  const sonuc = istemciBaslat(ad, {
    ca: sertifika.cert, kasaAc: async (hesap) => bellekKasaAc(hesap), ...ayarlar, giris, cikis, hataCikisi,
  });
  t.after(() => giris.end());
  return { giris, cikis, hataCikisi, sonuc };
}

module.exports = {
  sertifika, testParolasi, testKasaParolasi, bellekServisiOlustur, testSunucusu, dinle, satirlariOku, kimlikSatiri,
  baglan, katil, terminalIstemcisi, testKimligi, bellekKasaAc,
};
