const { once } = require("node:events");
const tls = require("node:tls");
const { pgHavuzuOlustur } = require("../db/connection");
const { adresSiniriOlustur } = require("./kimlik-siniri");
const { kullaniciServisiOlustur } = require("./kullanici-servisi");
const { YEREL_ADRES, sohbetPortunuOku, tlsDosyasiOku } = require("../tls/ayar");
const {
  ISTEMCI_SATIR_SINIRI,
  TLS_BEKLEME_MS,
  KIMLIK_BEKLEME_MS,
  KAYIT_ONAYI,
  GIRIS_ONAYI,
  KIMLIK_HATASI,
  KIMLIK_KAPANISI,
  GIRIS_GEREKLI,
  GECERSIZ_KIMLIK,
  kullaniciAdiniDogrula,
  kimlikKomutunuAyir,
  kimlikBilgileriniOku,
  satirOkuyucu,
} = require("../protocol");

const BAGLANTI_DENEME_SINIRI = 5;
const ESZAMANLI_KIMLIK_SINIRI = 4;

// baglanti işleyicisi yalnızca TLS el sıkışması tamamlanan soketleri alır.
function tlsSunucusuOlustur(baglanti, { key, cert }) {
  if (!key || !cert) throw new Error("TLS sertifikası ve özel anahtar gerekli.");

  const sunucu = tls.createServer({
    key,
    cert,
    minVersion: "TLSv1.2",
    handshakeTimeout: TLS_BEKLEME_MS,
  }, baglanti);
  sunucu.on("tlsClientError", (hata, socket) => {
    console.error(`TLS el sıkışması başarısız (${hata.code ?? "TLS hatası"}).`);
    socket.destroy();
  });
  return sunucu;
}

// kullaniciServisi, TLS üzerinden gelen kayıt ve giriş isteklerini doğrular.
function sunucuOlustur({ key, cert, kullaniciServisi, kimlikSuresiMs = KIMLIK_BEKLEME_MS }) {
  const kullanicilar = new Map();
  const gruplar = new Map();
  const adresDenemesineIzinVer = adresSiniriOlustur();
  let devamEdenIslem = 0;

  return tlsSunucusuOlustur((socket) => {
    let kullaniciAdi = null;
    let kapaniyor = false;
    let deneme = 0;
    let islemBekliyor = false;

    // Süre, TLS tamamlanınca başlar. Yeni deneme süreyi uzatmaz.
    const kimlikSuresi = setTimeout(() => {
      baglantiyiReddet(KIMLIK_KAPANISI + "Giriş süresi doldu.");
    }, kimlikSuresiMs);

    // Hata, veri akışının sonu ve soketin kapanması aynı temizliği tetikleyebilir.
    // kapaniyor işareti temizliği tek seferle sınırlar. Son üye ayrıldığında grup silinir.
    function baglantiyiTemizle() {
      if (kapaniyor) return;
      kapaniyor = true;
      clearTimeout(kimlikSuresi);
      if (kullaniciAdi === null) return;

      kullanicilar.delete(kullaniciAdi);
      for (const [grupAdi, uyeler] of gruplar) {
        uyeler.delete(socket);
        if (uyeler.size === 0) gruplar.delete(grupAdi);
      }
      console.log(`${kullaniciAdi} bağlantıyı kapattı.`);
    }

    // Bu sokete bir yanıt satırı yazar. LF, alıcıya mesajın bittiği yeri gösterir.
    function cevapYaz(mesaj) {
      socket.write(mesaj + "\n");
    }

    // mesaj son hata satırıdır. Bekleyen yazılar bitince soket kapanır.
    // false, satır okuyucuya aynı veri parçasındaki sonraki komutları işlememesini söyler.
    function baglantiyiReddet(mesaj) {
      baglantiyiTemizle();
      socket.end(mesaj + "\n");
      socket.destroySoon();
      return false;
    }

    // Aynı sokette tek istek çalışır; yarım kalan bağlantı sonradan oturum açamaz.
    async function kimligiIsle(komut, bilgiler) {
      islemBekliyor = true;
      devamEdenIslem++;
      try {
        const kayit = komut === "REGISTER";
        const sonuc = kayit
          ? await kullaniciServisi.kullaniciKaydet(...bilgiler)
          : await kullaniciServisi.kullaniciDogrula(...bilgiler);
        if (kapaniyor || socket.destroyed) return;

        if (!sonuc.ok) {
          const mesaj = sonuc.kod === "SERVIS_HATASI"
            ? "Kimlik hizmeti şu anda kullanılamıyor."
            : kayit ? "Kayıt oluşturulamadı. Kullanıcı adını ve parola koşullarını kontrol et." : GECERSIZ_KIMLIK;
          cevapYaz(KIMLIK_HATASI + mesaj);
          return;
        }

        if (kayit) {
          cevapYaz(KAYIT_ONAYI);
          return;
        }

        const ad = sonuc.kullanici.username;
        if (kullanicilar.has(ad)) {
          baglantiyiReddet(KIMLIK_KAPANISI + "Bu hesabın zaten açık bir oturumu var.");
          return;
        }
        kullaniciAdi = ad;
        kullanicilar.set(ad, socket);
        clearTimeout(kimlikSuresi);
        cevapYaz(GIRIS_ONAYI);
      } catch {
        if (!kapaniyor && !socket.destroyed) {
          cevapYaz(KIMLIK_HATASI + "Kimlik hizmeti şu anda kullanılamıyor.");
        }
      } finally {
        islemBekliyor = false;
        devamEdenIslem--;
      }
    }

    // Rezerv komutlar, oturum açıkken de sohbet mesajı olarak iletilmez.
    function kimlikKomutunuIsle({ komut, veri }) {
      if (komut === "JOIN") {
        return baglantiyiReddet(KIMLIK_KAPANISI + "JOIN kaldırıldı. LOGIN ile giriş yap.");
      }
      if (kullaniciAdi !== null) {
        return baglantiyiReddet(KIMLIK_KAPANISI + "Açık oturumda kimlik komutu kabul edilmez.");
      }
      if (islemBekliyor) {
        cevapYaz("Önceki kimlik işleminin sonucunu bekle.");
        return;
      }
      if (deneme >= BAGLANTI_DENEME_SINIRI || !adresDenemesineIzinVer(socket.remoteAddress)) {
        return baglantiyiReddet(KIMLIK_KAPANISI + "Çok fazla kimlik denemesi. Daha sonra tekrar dene.");
      }
      deneme++;
      const bilgiler = kimlikBilgileriniOku(veri);
      if (!bilgiler) {
        cevapYaz(KIMLIK_HATASI + (komut === "LOGIN" ? GECERSIZ_KIMLIK : "Geçersiz kayıt isteği."));
        return;
      }
      if (devamEdenIslem >= ESZAMANLI_KIMLIK_SINIRI) {
        cevapYaz(KIMLIK_HATASI + "Kimlik hizmeti meşgul. Tekrar dene.");
        return;
      }
      void kimligiIsle(komut, bilgiler);
    }

    // Sohbet satırlarını yalnızca doğrulanmış bir oturumla işler.
    function mesajiIsle(satir) {
      if (kapaniyor) return false;

      const mesaj = satir.trim();
      if (!mesaj) return;
      const kimlikKomutu = kimlikKomutunuAyir(mesaj);
      if (kimlikKomutu) return kimlikKomutunuIsle(kimlikKomutu);

      if (kullaniciAdi === null) {
        cevapYaz(GIRIS_GEREKLI);
        return;
      }

      // Grup üyeliği sokete bağlıdır. Set, her soketi bir kez tutar.
      if (mesaj.startsWith("/grup-olustur ")) {
        const grupAdi = mesaj.slice("/grup-olustur ".length).trim();
        if (gruplar.has(grupAdi)) {
          cevapYaz("Bu grup zaten var.");
        } else {
          gruplar.set(grupAdi, new Set([socket]));
          cevapYaz(`${grupAdi} grubu oluşturuldu.`);
        }
        return;
      }

      if (mesaj.startsWith("/grup-katil ")) {
        const grupAdi = mesaj.slice("/grup-katil ".length).trim();
        const uyeler = gruplar.get(grupAdi);
        if (!uyeler) {
          cevapYaz("Böyle bir grup bulunamadı.");
        } else if (uyeler.has(socket)) {
          cevapYaz("Zaten bu grubun üyesisin.");
        } else {
          uyeler.add(socket);
          cevapYaz(`${grupAdi} grubuna katıldın.`);
        }
        return;
      }

      // Grubun varlığı ve gönderenin üyeliği doğrulanınca mesaj diğer üyelere gider.
      if (mesaj.startsWith("/grup-mesaj ")) {
        const [grupAdi, ...kelimeler] = mesaj.slice("/grup-mesaj ".length).split(" ");
        const icerik = kelimeler.join(" ");
        const uyeler = gruplar.get(grupAdi);

        if (!uyeler) {
          cevapYaz("Böyle bir grup bulunamadı.");
        } else if (!uyeler.has(socket)) {
          cevapYaz("Bu grubun üyesi değilsin.");
        } else if (!icerik.trim()) {
          cevapYaz("Mesaj boş olamaz.");
        } else {
          for (const uye of uyeler) {
            if (uye !== socket) {
              uye.write(`[${grupAdi}] ${kullaniciAdi}: ${icerik}\n`);
            }
          }
        }
        return;
      }

      // @ad komutunda hedefin adı da JOIN'deki kuralla normalleştirilir.
      // Kullanıcı kaydından bulunan tek sokete yazılır.
      if (mesaj.startsWith("@")) {
        const [hedefAdi, ...kelimeler] = mesaj.slice(1).split(" ");
        const icerik = kelimeler.join(" ");
        const hedef = kullanicilar.get(kullaniciAdiniDogrula(hedefAdi));

        if (hedef && icerik) {
          hedef.write(`[Özel] ${kullaniciAdi}: ${icerik}\n`);
        } else {
          cevapYaz("Kullanıcı bulunamadı veya mesaj boş.");
        }
        return;
      }

      // Broadcast, giriş yapmış diğer kullanıcıların her birine ayrı bir TCP yazımı yapar.
      for (const istemci of kullanicilar.values()) {
        if (istemci !== socket) {
          istemci.write(`${kullaniciAdi}: ${mesaj}\n`);
        }
      }
    }

    const satirlariIsle = satirOkuyucu(ISTEMCI_SATIR_SINIRI, mesajiIsle, () => {
      baglantiyiReddet(KIMLIK_KAPANISI + "Mesaj 8192 bayt sınırını aştı. Bağlantı kapatılıyor.");
    });
    // Bölünmüş UTF-8 karakterlerini birleştirir ve bozuk bayt dizilerini reddeder.
    const cozucu = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    socket.on("data", (veri) => {
      if (kapaniyor) return;
      let metin;
      try {
        metin = cozucu.decode(veri, { stream: true });
      } catch {
        baglantiyiReddet(KIMLIK_KAPANISI + "Geçersiz UTF-8 verisi.");
        return;
      }
      satirlariIsle(metin);
    });
    socket.on("error", (hata) => {
      console.error(`İstemci bağlantı hatası (${hata.code ?? "soket hatası"}).`);
      baglantiyiTemizle();
    });
    socket.on("end", baglantiyiTemizle);
    socket.on("close", baglantiyiTemizle);
  }, { key, cert });
}

// Tek bir havuz açar. Sunucu kapanırken yeni bağlantıları durdurur ve havuzu boşaltır.
async function sunucuyuBaslat() {
  const host = process.env.CHAT_BIND_HOST?.trim() || YEREL_ADRES;
  const port = sohbetPortunuOku();
  const key = tlsDosyasiOku("TLS_KEY_FILE", "certs/server-key.pem");
  const cert = tlsDosyasiOku("TLS_CERT_FILE", "certs/server-cert.pem");
  const havuz = pgHavuzuOlustur({
    max: ESZAMANLI_KIMLIK_SINIRI,
    statement_timeout: 5000,
    query_timeout: 6000,
  });

  try {
    await havuz.query("SELECT id, username, password_hash, created_at FROM public.users LIMIT 0").catch(() => {
      throw new Error("PostgreSQL kullanıcı tablosuna erişilemedi. PG ayarlarını ve db:init kurulumunu kontrol et.");
    });
    const sunucu = sunucuOlustur({ key, cert, kullaniciServisi: kullaniciServisiOlustur(havuz) });
    const soketler = new Set();
    sunucu.on("connection", (socket) => {
      soketler.add(socket);
      socket.once("close", () => soketler.delete(socket));
    });
    sunucu.listen({ port, host });
    await once(sunucu, "listening");

    let kapaniyor = false;
    function kapat() {
      if (kapaniyor) return;
      kapaniyor = true;
      sunucu.close();
      for (const socket of soketler) socket.destroy();
      void havuz.end().catch(() => {
        console.error("PostgreSQL bağlantı havuzu kapatılamadı.");
        process.exitCode = 1;
      });
    }

    process.once("SIGINT", kapat);
    process.once("SIGTERM", kapat);
    sunucu.on("error", () => {
      console.error("TLS sunucusu beklenmedik bir hatayla kapandı.");
      process.exitCode = 1;
      kapat();
    });
    console.log(`TLS sunucusu ${host} adresinde, ${port} portunda çalışıyor.`);
  } catch (hata) {
    await havuz.end();
    throw hata;
  }
}

if (require.main === module) {
  sunucuyuBaslat().catch((hata) => {
    console.error(`TLS sunucusu başlatılamadı: ${hata.message}`);
    process.exitCode = 1;
  });
}

module.exports = { sunucuOlustur };
