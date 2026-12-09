const { createServer } = require("node:http");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { randomBytes, timingSafeEqual } = require("node:crypto");
const { kullaniciAdiniDogrula } = require("../protocol");
const { gecerliGrup, GRUP_ADI_HATASI } = require("../e2e/kriptografi");
const { YEREL_ADRES, sohbetPortunuOku } = require("../tls/ayar");
const { webOturumuOlustur } = require("./sohbet");

const CEREZ = "bsm451_web";
const OTURUM_SURESI = 20 * 60_000;
const OTURUM_SINIRI = 16;
const GOVDE_SINIRI = 64 * 1024;
const TOKEN_BICIMI = /^[A-Za-z0-9_-]{43}$/;
const yeniToken = () => randomBytes(32).toString("base64url");

class IstekHatasi extends Error {
  constructor(durum, mesaj) {
    super(mesaj);
    this.durum = durum;
  }
}

function cerezYaz(yanit, deger) {
  const ek = deger ? "" : "; Max-Age=0";
  yanit.setHeader("Set-Cookie", `${CEREZ}=${deger}; Path=/api; HttpOnly; SameSite=Strict${ek}`);
}

function cerezOku(istek) {
  const adaylar = (istek.headers.cookie ?? "").split(";")
    .map((alan) => alan.trim()).filter((alan) => alan.startsWith(CEREZ + "="));
  return adaylar.length === 1 ? adaylar[0].slice(CEREZ.length + 1) : null;
}

function jsonYaz(yanit, durum, veri) {
  yanit.writeHead(durum, { "Content-Type": "application/json; charset=utf-8" });
  yanit.end(JSON.stringify(veri));
}

// Kimlik ve mesaj isteklerinin gövdesi günlüklenmez ve sınırlı boyutta okunur.
async function jsonOku(istek) {
  if (istek.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new IstekHatasi(415, "JSON isteği gerekli.");
  }
  if (Number(istek.headers["content-length"]) > GOVDE_SINIRI) throw new IstekHatasi(413, "İstek çok büyük.");
  let boyut = 0;
  const parcalar = [];
  istek.setTimeout(10_000, () => istek.destroy());
  for await (const parca of istek.iterator({ destroyOnReturn: false })) {
    boyut += parca.length;
    if (boyut > GOVDE_SINIRI) throw new IstekHatasi(413, "İstek çok büyük.");
    parcalar.push(parca);
  }
  let veri;
  try {
    veri = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parcalar)));
  } catch {
    throw new IstekHatasi(400, "İstek okunamadı.");
  }
  if (veri === null || typeof veri !== "object" || Array.isArray(veri)) throw new IstekHatasi(400, "Geçersiz istek.");
  return veri;
}

function hedefOku(girdi) {
  const ad = typeof girdi === "string" && kullaniciAdiniDogrula(girdi);
  if (!ad) throw new IstekHatasi(400, "Geçerli bir kullanıcı adı gir.");
  return ad;
}

function grupAdiOku(ad) {
  if (!gecerliGrup(ad)) throw new IstekHatasi(400, GRUP_ADI_HATASI);
  return ad;
}

function sohbetHedefiOku(tur, ad, istemci) {
  if (tur === "ozel") return hedefOku(ad);
  if (tur === "yayin" && (ad === undefined || ad === null)) return null;
  if (tur !== "grup") throw new IstekHatasi(400, "Geçersiz sohbet hedefi.");
  const grup = grupAdiOku(ad);
  if (!istemci.grupUyesiMi(grup)) throw new IstekHatasi(403, "Bu grubun üyesi değilsin.");
  return grup;
}

function basliklariYaz(yanit) {
  yanit.setHeader("Cache-Control", "no-store");
  yanit.setHeader("X-Content-Type-Options", "nosniff");
  yanit.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  yanit.setHeader("Referrer-Policy", "no-referrer");
  yanit.setHeader("X-Frame-Options", "DENY");
  yanit.setHeader("Content-Security-Policy",
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
}

// Yalnız sabit dosyalar sunulur. Tarayıcı oturumu başına tek kimlik ve işlem kuyruğu vardır.
function webSunucusuOlustur(ayarlar) {
  const saat = ayarlar.saat ?? (() => performance.now());
  const dosyalar = new Map([
    ["/", ["index.html", "text/html"]],
    ["/stil.css", ["stil.css", "text/css"]],
    ["/js/dogrulama.js", ["js/dogrulama.js", "text/javascript"]],
    ["/js/api.js", ["js/api.js", "text/javascript"]],
    ["/js/denetci.js", ["js/denetci.js", "text/javascript"]],
    ["/js/uygulama.js", ["js/uygulama.js", "text/javascript"]],
  ].map(([yol, [ad, tur]]) => [yol, [readFileSync(join(__dirname, "public", ad)), tur]]));
  const oturumlar = new Map();

  function akisiKapat(kayit, akis) {
    kayit.olayAkislari.delete(akis);
    clearInterval(akis.saat);
    if (!akis.yanit.destroyed && !akis.yanit.writableEnded) akis.yanit.end();
  }

  function olayYayinla(kayit) {
    for (const akis of kayit.olayAkislari) {
      if (!akis.yanit.destroyed && !akis.yanit.writableEnded) {
        akis.yanit.write("event: degisim\ndata: {}\n\n");
      }
    }
  }

  function kaydiKapat(kayit) {
    oturumlar.delete(kayit.id);
    for (const akis of [...kayit.olayAkislari]) akisiKapat(kayit, akis);
    return kayit.istemci.kapat();
  }

  function suresiDolanlariKapat() {
    const simdi = saat();
    for (const kayit of oturumlar.values()) if (kayit.sonIslem <= simdi - OTURUM_SURESI) void kaydiKapat(kayit);
  }

  function oturumuYenile(yanit, kayit) {
    oturumlar.delete(kayit.id);
    kayit.id = yeniToken();
    kayit.csrf = yeniToken();
    kayit.sonIslem = saat();
    oturumlar.set(kayit.id, kayit);
    cerezYaz(yanit, kayit.id);
  }

  function durumOku(kayit) {
    const kalanMs = Math.max(0, OTURUM_SURESI - (saat() - kayit.sonIslem));
    return { ...kayit.istemci.durumOku(), kalanMs };
  }

  function olayAkisiAc(istek, yanit, kayit) {
    if (kayit.olayAkislari.size >= 2) {
      const ilk = kayit.olayAkislari.values().next().value;
      akisiKapat(kayit, ilk);
    }
    yanit.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    yanit.write(": bagli\n\n");
    const saatlik = setInterval(() => {
      if (!yanit.destroyed && !yanit.writableEnded) yanit.write(": ok\n\n");
    }, 25_000).unref();
    const akis = { yanit, saat: saatlik };
    kayit.olayAkislari.add(akis);
    istek.once("close", () => akisiKapat(kayit, akis));
    yanit.once("close", () => akisiKapat(kayit, akis));
  }

  async function apiIsle(istek, yanit, url) {
    const { pathname: yol } = url;
    const { method: yontem } = istek;
    suresiDolanlariKapat();
    const id = cerezOku(istek);
    let kayit = TOKEN_BICIMI.test(id) ? oturumlar.get(id) : undefined;

    if (yol === "/api/olaylar" && yontem === "GET") {
      if (!kayit) throw new IstekHatasi(401, "Web oturumu sona erdi.");
      olayAkisiAc(istek, yanit, kayit);
      return;
    }
    if (istek.headers["x-bsm451-ui"] !== "1" || !["GET", "POST"].includes(yontem)) {
      throw new IstekHatasi(403, "Arayüz isteği doğrulanamadı.");
    }

    if (yol === "/api/oturum" && yontem === "GET") {
      if (!kayit) {
        if (oturumlar.size >= OTURUM_SINIRI) throw new IstekHatasi(503, "Çok fazla yerel oturum açık.");
        const yeniKayit = { olayAkislari: new Set(), mesgul: false };
        yeniKayit.istemci = webOturumuOlustur(ayarlar.tls, ayarlar.kasaAc, () => olayYayinla(yeniKayit));
        kayit = yeniKayit;
        oturumuYenile(yanit, kayit);
      }
      return jsonYaz(yanit, 200, { csrf: kayit.csrf, ...durumOku(kayit) });
    }
    if (!kayit) throw new IstekHatasi(401, "Web oturumu sona erdi.");
    const csrf = istek.headers["x-csrf-token"];
    if (!TOKEN_BICIMI.test(csrf) || !timingSafeEqual(Buffer.from(kayit.csrf), Buffer.from(csrf))) {
      throw new IstekHatasi(403, "İstek doğrulanamadı. Sayfayı yenile.");
    }
    const istemci = kayit.istemci;
    if (yontem === "GET" && yol === "/api/durum") return jsonYaz(yanit, 200, durumOku(kayit));
    if (yontem === "GET" && yol === "/api/gecmis") {
      if (istemci.durum !== "sohbet") throw new IstekHatasi(401, "Önce anahtar kasasını aç.");
      const girdi = url.searchParams.get("once");
      if (girdi !== null && !/^\d{1,9}$/.test(girdi)) throw new IstekHatasi(400, "Geçersiz geçmiş sayfası.");
      const tur = url.searchParams.get("tur") ?? "ozel";
      const ad = sohbetHedefiOku(tur, url.searchParams.get("ad"), istemci);
      return jsonYaz(yanit, 200, istemci.gecmis(tur, ad, girdi === null ? null : Number(girdi)));
    }
    if (yontem !== "POST") throw new IstekHatasi(404, "İşlem bulunamadı.");
    if (yol === "/api/etkinlik") {
      await jsonOku(istek);
      if (oturumlar.get(id) !== kayit || !["kasa", "sohbet"].includes(istemci.durum)) {
        throw new IstekHatasi(401, "Önce hesabına giriş yap.");
      }
      // Polling GET istekleri bu zamanı güncellemez. Etkinlik diğer işlemleri bekletmez.
      kayit.sonIslem = saat();
      return jsonYaz(yanit, 200, { kalanMs: OTURUM_SURESI });
    }
    if (kayit.mesgul) throw new IstekHatasi(409, "Önceki işlemin bitmesini bekle.");

    kayit.mesgul = true;
    try {
      const veri = await jsonOku(istek);
      if (oturumlar.get(id) !== kayit) throw new IstekHatasi(401, "Web oturumu sona erdi.");
      kayit.sonIslem = saat();
      let sonuc = {};
      if (yol === "/api/cikis") {
        await kaydiKapat(kayit);
        cerezYaz(yanit, "");
        return jsonYaz(yanit, 200, sonuc);
      }
      if (yol === "/api/giris" || yol === "/api/kayit") {
        if (!["giris", "kesildi"].includes(istemci.durum)) throw new IstekHatasi(409, "Önce açık oturumdan çık.");
        if (yol === "/api/kayit" && (typeof veri.parola !== "string" || veri.parola !== veri.parolaTekrar)) {
          throw new IstekHatasi(400, "Hesap parolaları eşleşmiyor.");
        }
        await istemci.kimlik(yol === "/api/giris" ? "LOGIN" : "REGISTER", veri.ad, veri.parola);
        if (oturumlar.get(id) !== kayit) throw new IstekHatasi(401, "Web oturumu sona erdi.");
        if (yol === "/api/giris") {
          oturumuYenile(yanit, kayit);
          sonuc = { csrf: kayit.csrf };
        }
      } else if (yol === "/api/kasa") {
        if (istemci.durum !== "kasa") throw new IstekHatasi(409, "Önce hesabına giriş yap.");
        await istemci.kasaAc(veri.parola);
      } else if (istemci.durum !== "sohbet") {
        throw new IstekHatasi(401, "Önce anahtar kasasını aç.");
      } else if (yol === "/api/hesap-parolasi") {
        if (Object.keys(veri).length !== 3) throw new IstekHatasi(400, "Geçersiz parola değiştirme isteği.");
        if (typeof veri.yeni !== "string" || veri.yeni !== veri.tekrar) throw new IstekHatasi(400, "Yeni hesap parolaları eşleşmiyor.");
        await istemci.hesapParolasiniDegistir(veri.eski, veri.yeni);
        // Sunucu TLS oturumunu kapatır. Tarayıcının eski oturum bilgisi de geçersiz kılınır.
        await kaydiKapat(kayit);
        cerezYaz(yanit, "");
        return jsonYaz(yanit, 200, { parolaDegisti: true });
      } else if (yol === "/api/kasa-parolasi") {
        if (typeof veri.yeni !== "string" || veri.yeni !== veri.tekrar) throw new IstekHatasi(400, "Yeni kasa parolaları eşleşmiyor.");
        sonuc = await istemci.kasaParolasiniDegistir(veri.eski, veri.yeni);
      } else if (yol === "/api/anahtar") {
        sonuc = { anahtar: await istemci.anahtar(hedefOku(veri.ad)) };
      } else if (yol === "/api/guven") {
        await istemci.guven(hedefOku(veri.ad), veri.iz);
      } else if (yol === "/api/grup") {
        sonuc = await istemci.grupIsle(veri.islem, grupAdiOku(veri.ad));
      } else if (yol === "/api/grup-uyeler") {
        sonuc = { uyeler: await istemci.grupUyeleri(sohbetHedefiOku("grup", veri.ad, istemci)) };
      } else if (yol === "/api/yayin-alicilar") {
        sonuc = { alicilar: await istemci.yayinAlicilari() };
      } else if (yol === "/api/tum-gruplar") {
        sonuc = { gruplar: await istemci.tumGruplar() };
      } else if (yol === "/api/kullanicilar") {
        sonuc = { kullanicilar: await istemci.kullanicilar() };
      } else if (yol === "/api/mesaj-gor") {
        sonuc = { mesaj: await istemci.mesajiGoster(veri.id) };
      } else if (yol === "/api/gonder") {
        const tur = veri.tur ?? "ozel";
        sonuc = await istemci.gonder(tur, sohbetHedefiOku(tur, veri.ad, istemci), veri.metin);
      } else if (yol === "/api/giden-dene") {
        await istemci.gideniTekrarDene(veri.id);
      } else if (yol === "/api/giden-sil") {
        await istemci.gideniSil(veri.id);
      } else if (yol === "/api/bekleyen") {
        await istemci.bekleyen();
      } else {
        throw new IstekHatasi(404, "İşlem bulunamadı.");
      }
      if (oturumlar.get(kayit.id) !== kayit) throw new IstekHatasi(401, "Web oturumu sona erdi.");
      jsonYaz(yanit, 200, { ...sonuc, ...durumOku(kayit) });
    } finally {
      kayit.mesgul = false;
    }
  }

  const sunucu = createServer({ requestTimeout: 20_000, headersTimeout: 10_000 }, (istek, yanit) => {
    basliklariYaz(yanit);
    const host = `${YEREL_ADRES}:${istek.socket.localPort}`;
    const origin = "http://" + host;
    const gonderen = istek.headers.origin;
    const fetchSite = istek.headers["sec-fetch-site"];
    if (istek.socket.remoteAddress !== YEREL_ADRES || istek.headers.host !== host) {
      return jsonYaz(yanit, 403, { hata: "Yerel arayüz adresi gerekli." });
    }
    if ((gonderen !== undefined && gonderen !== origin) || (istek.method === "POST" && gonderen !== origin)
      || (fetchSite && fetchSite !== "same-origin" && !(fetchSite === "none" && istek.method === "GET" && !istek.url.startsWith("/api/")))) {
      return jsonYaz(yanit, 403, { hata: "İstek kaynağı doğrulanamadı." });
    }
    let url;
    try {
      url = new URL(istek.url, origin);
    } catch {
      return jsonYaz(yanit, 400, { hata: "Geçersiz adres." });
    }
    if (url.origin !== origin || !istek.url.startsWith("/")) return jsonYaz(yanit, 400, { hata: "Geçersiz adres." });

    if (url.pathname.startsWith("/api/")) {
      void apiIsle(istek, yanit, url).catch((hata) => {
        if (yanit.destroyed) return;
        if (!istek.complete) {
          yanit.setHeader("Connection", "close");
          istek.resume();
        }
        const bilinen = hata.constructor === Error && !hata.code;
        const durum = hata instanceof IstekHatasi ? hata.durum : bilinen ? 400 : 500;
        const mesaj = durum === 500 ? "İşlem tamamlanamadı. Yerel köprüyü kontrol et." : hata.message;
        jsonYaz(yanit, durum, { hata: mesaj.slice(0, 500) });
      });
      return;
    }
    const dosya = dosyalar.get(url.pathname);
    if (!dosya || istek.method !== "GET") return jsonYaz(yanit, 404, { hata: "Sayfa bulunamadı." });
    yanit.writeHead(200, { "Content-Type": dosya[1] + "; charset=utf-8" });
    yanit.end(dosya[0]);
  });
  const temizlik = setInterval(suresiDolanlariKapat, 30_000).unref();
  sunucu.once("close", () => {
    clearInterval(temizlik);
    for (const kayit of oturumlar.values()) void kaydiKapat(kayit);
  });
  return sunucu;
}

if (require.main === module) {
  try {
    const girdi = process.env.WEB_PORT ?? "8787";
    const port = Number(girdi);
    if (!/^\d{1,5}$/.test(girdi) || port < 1024 || port > 65535) throw new Error("WEB_PORT 1024 ile 65535 arasında olmalı.");
    const tls = { host: process.env.CHAT_HOST?.trim() || YEREL_ADRES, port: sohbetPortunuOku() };
    const sunucu = webSunucusuOlustur({ tls });
    sunucu.on("error", (hata) => {
      console.error(`Web arayüzü başlatılamadı (${hata.code ?? "bağlantı hatası"}).`);
      process.exitCode = 1;
    });
    sunucu.listen(port, YEREL_ADRES, () => console.log(`Web arayüzü http://${YEREL_ADRES}:${port}`));
    const kapat = () => { sunucu.close(); sunucu.closeAllConnections(); };
    process.once("SIGINT", kapat);
    process.once("SIGTERM", kapat);
  } catch (hata) {
    console.error(hata.message);
    process.exitCode = 1;
  }
}

module.exports = { webSunucusuOlustur };
