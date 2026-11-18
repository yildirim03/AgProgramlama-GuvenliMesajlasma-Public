const { kasayiAc } = require("../client/anahtar-kasasi");
const { tlsBaglantisiKur, kimlikSatiriYaz, parolaKarsilastiriciOlustur } = require("../client/baglanti");
const { protokolOlustur, sifreliOturumOlustur } = require("../client/sifreli-oturum");
const { E2E_ONEK, E2E_SATIR_SINIRI } = require("../e2e/tasima");
const { gecerliAd } = require("../e2e/kriptografi");
const {
  GIRIS_ONAYI, KAYIT_ONAYI, KIMLIK_HATASI, KIMLIK_KAPANISI, KULLANICI_ADI_HATASI,
  SUNUCU_SATIR_SINIRI, TLS_BEKLEME_MS, satirOkuyucu, kullaniciAdiniDogrula,
} = require("../protocol");

const MESAJ_SAYFA_BOYUTU = 50;

// Kimlik satırı ancak sertifika ve sunucu adı doğrulandıktan sonra gönderilir.
function kimlikBaglantisiOlustur(ayarlar, komut, satir, yeniMesaj, kapandi) {
  const kimlik = Promise.withResolvers();
  let girisYapildi = false;
  let sure = setTimeout(() => kapat("TLS bağlantısı zaman aşımına uğradı."), TLS_BEKLEME_MS);
  let socket;
  try {
    socket = tlsBaglantisiKur(ayarlar, () => {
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

  return { kimlik: kimlik.promise, protokol, kapat, get kapali() { return socket.destroyed; } };
}

// Eski kasalardaki özel mesaj satırları ve yeni gönderim kayıtları aynı görünümde birleşir.
function sohbetleriOlustur({ guven, gelen, giden, gonderilen = [] }) {
  const sohbetler = new Map(guven.map(([ad]) => [ad, []]));
  function ekle(ad, mesaj) {
    if (!sohbetler.has(ad)) sohbetler.set(ad, []);
    sohbetler.get(ad).push(mesaj);
  }
  for (const { id, satir, zaman = 0 } of gelen) {
    if (typeof satir !== "string") continue;
    const [, ad, metin] = /^\[Özel\] ([^:]+): ([\s\S]*)$/u.exec(satir) ?? [];
    if (gecerliAd(ad)) ekle(ad, { id, metin, zaman });
  }
  for (const { id, hedef, metin, zaman = 0 } of gonderilen) {
    ekle(hedef, { id, metin, zaman, giden: true });
  }
  for (const { id, tur, hedef, metin, zaman = 0 } of giden) {
    if (tur === "ozel") ekle(hedef, { id, metin, zaman, giden: true, bekliyor: true });
  }
  for (const mesajlar of sohbetler.values()) mesajlar.sort((a, b) => a.zaman - b.zaman);
  return sohbetler;
}

// Her tarayıcı oturumu en çok bir TLS bağlantısını ve açık kasayı tutar.
function webOturumuOlustur(ayarlar, kasaAc = kasayiAc) {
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
    void oturum?.bekleyenleriAl().catch(() => {
      if (durum === "sohbet") uyari = "Bekleyen mesajlar alınamadı. Yeniden almayı dene.";
    });
  }

  function sohbetleriOku() {
    const veri = kasa.oku();
    if (veri !== kasaDurumu) {
      kasaDurumu = veri;
      sohbetler = sohbetleriOlustur(veri);
      surum++;
    }
    return sohbetler;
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
      if (typeof parola !== "string" || Buffer.byteLength(parola) > 1024) throw new Error("Geçerli bir kasa parolası gir.");
      if (karsilastirici.iz(parola) === hesapIzi) throw new Error("Anahtar parolası hesap parolasından farklı olmalı.");
      const gecerliBaglanti = baglanti;
      const acilan = await kasaAc(ad, parola);
      if (gecerliBaglanti !== baglanti || gecerliBaglanti.kapali) {
        await acilan.kapat();
        throw new Error("Sunucu bağlantısı kapandı.");
      }
      kasa = acilan;
      try {
        oturum = sifreliOturumOlustur({
          ad, kasa, iste: baglanti.protokol.iste, yaz() {},
          uyar: (mesaj) => { uyari = mesaj; },
        });
        await oturum.baslat();
        if (gecerliBaglanti !== baglanti || gecerliBaglanti.kapali) throw new Error("Sunucu bağlantısı kapandı.");
        parolaIziniSil();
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
    durumOku() {
      if (durum !== "sohbet") return { durum, ad, uyari };
      const ozetler = [...sohbetleriOku()].map(([ad, kayitlar]) => {
        const son = kayitlar.at(-1);
        return { ad, son: son?.metin.slice(0, 110), zaman: son?.zaman ?? 0 };
      });
      ozetler.sort((a, b) => b.zaman - a.zaman || a.ad.localeCompare(b.ad, "tr"));
      return { durum, ad, uyari, iz: oturum.parmakIzi, surum, sohbetler: ozetler };
    },
    gecmis(ad, once) {
      const tumu = sohbetleriOku().get(ad) ?? [];
      const son = Math.min(once ?? tumu.length, tumu.length);
      const ilk = Math.max(0, son - MESAJ_SAYFA_BOYUTU);
      return { mesajlar: tumu.slice(ilk, son), once: ilk || null };
    },
    anahtar: (ad) => oturum.anahtarDurumu(ad),
    async guven(ad, iz) {
      uyari = null;
      await oturum.anahtaraGuven(ad, iz);
      await oturum.bekleyenleriAl();
    },
    async gonder(ad, metin) {
      try {
        await oturum.ozelGonder(ad, metin);
        return { bekliyor: false };
      } catch (hata) {
        if (hata.kod === "GONDERIM_BEKLIYOR") return { bekliyor: true };
        throw hata;
      }
    },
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
