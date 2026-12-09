const { kasayiAc } = require("../client/anahtar-kasasi");
const { tlsBaglantisiKur, kimlikSatiriYaz, parolaKarsilastiriciOlustur } = require("../client/baglanti");
const { protokolOlustur, sifreliOturumOlustur } = require("../client/sifreli-oturum");
const { E2E_ONEK, E2E_SATIR_SINIRI } = require("../e2e/tasima");
const { gecerliAd, gecerliGrup } = require("../e2e/kriptografi");
const {
  GIRIS_ONAYI, KAYIT_ONAYI, KIMLIK_HATASI, KIMLIK_KAPANISI, KULLANICI_ADI_HATASI,
  SUNUCU_SATIR_SINIRI, TLS_BEKLEME_MS, satirOkuyucu, kullaniciAdiniDogrula,
  PAROLA_EN_COK_BAYT, PAROLA_DEGISTIR_KOMUTU, YENI_PAROLA_HATASI, parolaGirdisiGecerliMi, yeniParolaGecerliMi,
} = require("../protocol");

const MESAJ_SAYFA_BOYUTU = 50;

// Kimlik satırı ancak sertifika ve sunucu adı doğrulandıktan sonra gönderilir.
function kimlikBaglantisiOlustur(ayarlar, komut, satir, yeniMesaj, kapandi) {
  const kimlik = Promise.withResolvers();
  let girisYapildi = false;
  let protokolAdi = null;
  let sure = setTimeout(() => kapat("TLS bağlantısı zaman aşımına uğradı."), TLS_BEKLEME_MS);
  let socket;
  try {
    socket = tlsBaglantisiKur(ayarlar, () => {
      protokolAdi = socket.getProtocol?.() ?? "TLS";
      clearTimeout(sure);
      sure = setTimeout(() => kapat("Sunucu kimlik isteğine zamanında yanıt vermedi."), 15_000);
      socket.write(satir);
      satir = null;
    });
  } catch {
    clearTimeout(sure);
    throw new Error("TLS bağlantısı başlatılamadı. Sertifika ve sunucu ayarlarını kontrol et.");
  }

  const protokol = protokolOlustur(socket, yeniMesaj);
  let kapanisMesaji = "Sunucu bağlantısı kesildi. Yeniden giriş yap.";
  function kapat(mesaj) {
    if (mesaj) kapanisMesaji = mesaj;
    socket.destroy();
  }

  socket.setEncoding("utf8");
  socket.on("data", satirOkuyucu(SUNUCU_SATIR_SINIRI, (yanit) => {
    if (yanit.startsWith(KIMLIK_KAPANISI) || (!girisYapildi && yanit.startsWith(KIMLIK_HATASI))) {
      const mesaj = yanit.slice(yanit.indexOf("|") + 1);
      kapat(mesaj);
      return false;
    }
    if (!girisYapildi && (komut === "LOGIN" ? yanit === GIRIS_ONAYI : yanit === KAYIT_ONAYI)) {
      clearTimeout(sure);
      girisYapildi = komut === "LOGIN";
      kimlik.resolve();
      return;
    }
    if (girisYapildi) protokol.oku(yanit);
  }, () => kapat("Sunucudan gelen yanıt boyut sınırını aştı."),
  { onek: E2E_ONEK, sinir: E2E_SATIR_SINIRI, etkin: () => girisYapildi }));

  socket.on("error", (hata) => {
    if (hata.code === "ECONNREFUSED") kapat("Sohbet sunucusuna ulaşılamadı. Sunucuyu kontrol et.");
    else if (!socket.authorized) kapat("TLS doğrulanamadı. Sunucu sertifikası ve adresini kontrol et.");
    else kapat();
  });
  socket.once("close", () => {
    clearTimeout(sure);
    satir = null;
    protokol.kapat();
    kimlik.reject(new Error(kapanisMesaji));
    kapandi(kapanisMesaji);
  });

  return {
    kimlik: kimlik.promise, protokol, kapat,
    get kapali() { return socket.destroyed; },
    get tlsProtokol() { return protokolAdi; },
  };
}

const sohbetKimligi = (tur, ad) => tur + ":" + (ad ?? "");

// Yeni kayıtlar imzalı zarfın türünü kullanır. Eski kasalarda yalnız görüntülenen satır vardır.
function gelenMesajiOku(kayit) {
  const { satir, metin, tur, hedef, gonderen } = kayit;
  // Güncel kayıtlar çok satırlı metni bozulmadan saklar; eski kasalar için satırdan çözülür.
  if (tur && typeof metin === "string") return { tur, hedef, gonderen, metin };
  if (typeof satir !== "string") return null;
  if (tur) {
    const etiket = tur === "grup" ? `[${hedef}] ` : tur === "ozel" ? "[Özel] " : "";
    const onek = etiket + gonderen + ": ";
    return satir.startsWith(onek) ? { tur, hedef, gonderen, metin: satir.slice(onek.length) } : null;
  }

  const [, etiket, ad, cozulmusMetin] = /^(?:\[(.+?)\] )?([^:\s]+): ([\s\S]*)$/u.exec(satir) ?? [];
  if (!gecerliAd(ad)) return null;
  if (etiket === "Özel") return { tur: "ozel", hedef: ad, gonderen: ad, metin: cozulmusMetin };
  if (!etiket) return { tur: "yayin", hedef: null, gonderen: ad, metin: cozulmusMetin };
  return gecerliGrup(etiket) ? { tur: "grup", hedef: etiket, gonderen: ad, metin: cozulmusMetin } : null;
}

function sohbetleriOlustur({ guven, gelen, giden, gonderilen = [] }, gruplar) {
  const sohbetler = new Map();
  function kaydiBul(tur, ad) {
    const kimlik = sohbetKimligi(tur, ad);
    if (!sohbetler.has(kimlik)) sohbetler.set(kimlik, { tur, ad, mesajlar: [] });
    return sohbetler.get(kimlik).mesajlar;
  }
  function ekle(tur, ad, mesaj) {
    if (tur !== "grup" || gruplar.has(ad)) kaydiBul(tur, ad).push(mesaj);
  }
  kaydiBul("yayin", null);
  for (const grup of gruplar) kaydiBul("grup", grup);
  for (const [ad] of guven) kaydiBul("ozel", ad);

  for (const kayit of gelen) {
    const mesaj = gelenMesajiOku(kayit);
    if (!mesaj) continue;
    const { tur, hedef, gonderen, metin } = mesaj;
    const gizli = kayit.guven === "dogrulanmamis" && kayit.goruldu === false;
    ekle(tur, hedef, {
      id: kayit.id,
      metin: gizli ? null : metin,
      gizli,
      guven: kayit.guven ?? "dogrulandi",
      gonderen,
      gonderenIz: kayit.gonderenIz ?? null,
      hash: kayit.hash ?? null,
      zaman: kayit.zaman ?? 0,
    });
  }
  for (const { id, tur = "ozel", hedef, metin, zaman = 0, hash = null, aliciSayisi = null, dogrulanmamis = [], aliciZarflari = null } of gonderilen) {
    ekle(tur, hedef, {
      id, metin, zaman, giden: true, hash, aliciSayisi,
      guven: dogrulanmamis.length ? "dogrulanmamis" : "dogrulandi",
      dogrulanmamis,
      aliciZarflari,
    });
  }
  for (const { id, tur, hedef, metin, zaman = 0, gecmiseAl, hash = null, aliciZarflari = null } of giden) {
    if (tur === "ozel" || gecmiseAl) ekle(tur, hedef, { id, metin, zaman, giden: true, bekliyor: true, hash, aliciZarflari });
  }
  for (const { mesajlar } of sohbetler.values()) mesajlar.sort((a, b) => a.zaman - b.zaman);
  return sohbetler;
}

// Her tarayıcı oturumu en çok bir TLS bağlantısını ve açık kasayı tutar.
function webOturumuOlustur(ayarlar, kasaAc = kasayiAc, degisti = () => {}) {
  let durum = "giris";
  let ad = null;
  let uyari = null;
  let baglanti;
  let oturum;
  let kasa;
  let karsilastirici;
  let hesapIzi;
  let temizleniyor;
  let kasaDurumu;
  let sohbetler;
  let gruplar = new Set();
  let surum = 0;

  function parolaIziniSil() {
    karsilastirici?.kapat();
    karsilastirici = undefined;
    hesapIzi = undefined;
  }

  function kasayiKapat() {
    const oncekiOturum = oturum;
    const oncekiKasa = kasa;
    oturum = kasa = kasaDurumu = sohbetler = undefined;
    gruplar = new Set();
    parolaIziniSil();
    if (oncekiKasa) {
      temizleniyor = (async () => {
        await oncekiOturum?.kapat();
        await oncekiKasa.kapat();
      })();
    }
    return temizleniyor;
  }

  function bekleyenleriAl() {
    void oturum?.bekleyenleriAl().then(() => degisti()).catch(() => {
      if (durum === "sohbet") {
        uyari = "Bekleyen mesajlar alınamadı. Yeniden almayı dene.";
        degisti();
      }
    });
  }

  function sohbetleriOku() {
    const veri = kasa.oku();
    if (veri !== kasaDurumu) {
      kasaDurumu = veri;
      sohbetler = sohbetleriOlustur(veri, gruplar);
      surum++;
    }
    return sohbetler;
  }

  async function gruplariYenile(gecerliOturum) {
    const liste = await gecerliOturum.gruplariOku();
    if (oturum !== gecerliOturum) return;
    gruplar = new Set(liste);
    kasaDurumu = undefined;
  }

  return {
    get durum() { return durum; },
    async kimlik(komut, girdi, parola) {
      await temizleniyor;
      if (durum === "kapali") throw new Error("Web oturumu kapandı.");
      const hesap = typeof girdi === "string" && kullaniciAdiniDogrula(girdi);
      if (!hesap) throw new Error(KULLANICI_ADI_HATASI);
      const satir = kimlikSatiriYaz(komut, hesap, parola);
      const yeni = kimlikBaglantisiOlustur(ayarlar, komut, satir, bekleyenleriAl, (mesaj) => {
        if (baglanti !== yeni) return;
        baglanti = undefined;
        durum = "kesildi";
        uyari = mesaj;
        void kasayiKapat();
        degisti();
      });
      baglanti = yeni;
      try {
        await yeni.kimlik;
        if (baglanti !== yeni || yeni.kapali) throw new Error("Sunucu bağlantısı kapandı.");
        if (komut === "REGISTER") {
          durum = "giris";
          uyari = null;
          return;
        }
        karsilastirici = parolaKarsilastiriciOlustur();
        hesapIzi = karsilastirici.iz(parola);
        ad = hesap;
        uyari = null;
        durum = "kasa";
      } finally {
        if (komut === "REGISTER" && baglanti === yeni) {
          baglanti = undefined;
          yeni.kapat();
        }
      }
    },
    async kasaAc(parola) {
      if (typeof parola !== "string" || Buffer.byteLength(parola) > PAROLA_EN_COK_BAYT) throw new Error("Geçerli bir kasa parolası gir.");
      if (karsilastirici.iz(parola) === hesapIzi) throw new Error("Anahtar parolası hesap parolasından farklı olmalı.");
      const gecerliBaglanti = baglanti;
      const acilan = await kasaAc(ad, parola);
      if (gecerliBaglanti !== baglanti || gecerliBaglanti.kapali) {
        await acilan.kapat();
        throw new Error("Sunucu bağlantısı kapandı.");
      }
      const orijinalGuncelle = acilan.guncelle.bind(acilan);
      acilan.guncelle = async (islem) => {
        await orijinalGuncelle(islem);
        degisti();
      };
      kasa = acilan;
      try {
        oturum = sifreliOturumOlustur({
          ad, kasa, iste: baglanti.protokol.iste, yaz() {},
          uyar: (mesaj) => { uyari = mesaj; },
        });
        const gecerliOturum = oturum;
        await gecerliOturum.baslat();
        await gruplariYenile(gecerliOturum).catch(() => {
          if (oturum === gecerliOturum && !uyari) uyari = "Grup listesi alınamadı. Sohbet sunucusunun güncel sürümünü kontrol et.";
        });
        if (gecerliBaglanti !== baglanti || gecerliBaglanti.kapali) throw new Error("Sunucu bağlantısı kapandı.");
        // Hesap parolasının geçici izi, kasa parolası değişirken ayrımı korur.
        durum = "sohbet";
      } catch (hata) {
        // Yayım başarısızsa yeniden kasa açılabilir. Hesap parolası karşılaştırması korunur.
        if (gecerliBaglanti === baglanti) {
          await oturum?.kapat();
          await acilan.kapat();
          oturum = kasa = undefined;
        }
        throw hata;
      }
    },
    async hesapParolasiniDegistir(eski, yeni) {
      if (!parolaGirdisiGecerliMi(eski)) throw new Error("Geçerli bir mevcut hesap parolası gir.");
      if (!yeniParolaGecerliMi(yeni)) throw new Error(YENI_PAROLA_HATASI);
      const { protokol } = baglanti;
      if (await kasa.parolayaEsitMi(yeni)) throw new Error("Hesap parolası kasa parolasından farklı olmalı.");
      if (await protokol.iste(PAROLA_DEGISTIR_KOMUTU, eski, yeni) !== true) {
        throw new Error("Parola değişimi doğrulanamadı. Yeniden giriş yap.");
      }
    },
    kasaParolasiniDegistir(eski, yeni) {
      if (typeof yeni !== "string" || Buffer.byteLength(yeni) > PAROLA_EN_COK_BAYT) throw new Error("Geçerli bir kasa parolası gir.");
      if (karsilastirici.iz(yeni) === hesapIzi) throw new Error("Anahtar parolası hesap parolasından farklı olmalı.");
      return kasa.parolaDegistir(eski, yeni);
    },
    durumOku() {
      if (durum !== "sohbet") return { durum, ad, uyari };
      const ozetler = [...sohbetleriOku().values()].map(({ tur, ad, mesajlar }) => {
        const son = mesajlar.at(-1);
        const gizliSayisi = mesajlar.filter((m) => m.gizli).length;
        return {
          tur, ad,
          son: son ? (son.gizli ? "Doğrulanmamış mesaj" : son.metin.slice(0, 110)) : undefined,
          zaman: son?.zaman ?? 0,
          gizliSayisi,
        };
      });
      ozetler.sort((a, b) => b.zaman - a.zaman || (a.ad ?? "").localeCompare(b.ad ?? "", "tr"));
      return { durum, ad, uyari, iz: oturum.parmakIzi, tlsProtokol: baglanti?.tlsProtokol ?? null, surum, sohbetler: ozetler };
    },
    gecmis(tur, ad, once) {
      const tumu = sohbetleriOku().get(sohbetKimligi(tur, ad))?.mesajlar ?? [];
      const son = Math.min(once ?? tumu.length, tumu.length);
      const ilk = Math.max(0, son - MESAJ_SAYFA_BOYUTU);
      return { mesajlar: tumu.slice(ilk, son), once: ilk || null };
    },
    grupUyesiMi: (ad) => gruplar.has(ad),
    grupUyeleri: (ad) => oturum.grupUyeleri(ad),
    yayinAlicilari: () => oturum.yayinAlicilari(),
    tumGruplar: () => oturum.tumGruplariOku(),
    kullanicilar: () => oturum.kullanicilariOku(),
    mesajiGoster: (id) => oturum.mesajiGoster(id),
    async grupIsle(islem, ad) {
      const gecerliOturum = oturum;
      const bildirim = await gecerliOturum.grupIsle(islem, ad);
      await gruplariYenile(gecerliOturum);
      degisti();
      return { bildirim, uye: gruplar.has(ad) };
    },
    anahtar: (ad) => oturum.anahtarDurumu(ad),
    async guven(ad, iz) {
      uyari = null;
      await oturum.anahtaraGuven(ad, iz);
      await oturum.bekleyenleriAl();
      degisti();
    },
    async gonder(tur, ad, metin) {
      try {
        return { bekliyor: false, ...await oturum.mesajGonder(tur, ad, metin) };
      } catch (hata) {
        if (hata.kod === "GONDERIM_BEKLIYOR") return { bekliyor: true, neden: hata.neden };
        throw hata;
      }
    },
    gideniTekrarDene: (id) => oturum.gideniTekrarDene(id),
    gideniSil: (id) => oturum.gideniSil(id),
    bekleyen: () => { uyari = null; return oturum.bekleyenleriAl(); },
    async kapat() {
      durum = "kapali";
      const oncekiBaglanti = baglanti;
      baglanti = undefined;
      oncekiBaglanti?.kapat();
      await kasayiKapat();
    },
  };
}

module.exports = { webOturumuOlustur };
