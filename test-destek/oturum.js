const assert = require("node:assert/strict");
const { once } = require("node:events");
const readline = require("node:readline");
const { PassThrough } = require("node:stream");
const tls = require("node:tls");
const { istemciBaslat } = require("../client/client");
const { kullaniciAdiniDogrula, GIRIS_ONAYI } = require("../protocol");
const { sunucuOlustur } = require("../server/server");
const { testSertifikasiOlustur } = require("./sertifika");

const sertifika = testSertifikasiOlustur();
const testParolasi = "  Sentetik | \"🔑\" test parolası  ";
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
  };
}

function testSunucusu(ayar = {}) {
  return sunucuOlustur({ ...sertifika, kullaniciServisi: bellekServisiOlustur(), ...ayar });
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
    if (beklenen instanceof RegExp) assert.match(value, beklenen);
    else assert.equal(value, beklenen);
  };
}

function kimlikSatiri(komut, ad, parola = testParolasi) {
  return `${komut}|${JSON.stringify([ad, parola])}\n`;
}

async function baglan(t, port) {
  const socket = tls.connect({ host: "127.0.0.1", port, ca: sertifika.cert });
  const kapandi = new Promise((resolve) => socket.once("close", resolve));
  const oku = satirlariOku(socket);
  t.after(() => socket.destroy());
  await once(socket, "secureConnect");
  return { socket, oku, kapandi, yaz: (veri) => socket.write(veri) };
}

async function katil(t, port, ad) {
  const istemci = await baglan(t, port);
  istemci.yaz(kimlikSatiri("LOGIN", ad));
  await istemci.oku(GIRIS_ONAYI);
  return istemci;
}

function terminalIstemcisi(t, ad, ayarlar) {
  const giris = new PassThrough();
  const cikis = new PassThrough();
  const hataCikisi = new PassThrough();
  const sonuc = istemciBaslat(ad, { ca: sertifika.cert, ...ayarlar, giris, cikis, hataCikisi });
  t.after(() => giris.end());
  return { giris, cikis, hataCikisi, sonuc };
}

module.exports = {
  sertifika, testParolasi, bellekServisiOlustur, testSunucusu, dinle, satirlariOku, kimlikSatiri,
  baglan, katil, terminalIstemcisi,
};
