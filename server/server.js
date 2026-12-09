const { once } = require("node:events");
const { resolve } = require("node:path");
const tls = require("node:tls");
const { pgHavuzuOlustur } = require("../db/connection");
const { loglayiciOlustur } = require("./loglayici");
const { mesajDeposuOlustur } = require("./mesaj-deposu");
const { sifreliSohbetOlustur } = require("./sifreli-sohbet");
const { E2E_ONEK, E2E_SATIR_SINIRI, cerceveOku, cerceveYaz } = require("../e2e/tasima");
const { denemeSiniriOlustur } = require("./kimlik-siniri");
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
  PAROLA_DEGISTIR_KOMUTU,
  kimlikKomutunuAyir,
  kimlikBilgileriniOku,
  kullaniciAdiniDogrula,
  soketeSatirYaz,
  satirOkuyucu,
} = require("../protocol");

const BAGLANTI_DENEME_SINIRI = 5;
const ESZAMANLI_KIMLIK_SINIRI = 4;
const KAPANMA_SURESI_MS = 5_000;
const VARSAYILAN_KEEPALIVE_MS = 30_000;
const VARSAYILAN_MAX_BAGLANTI = 128;
const SESSIZ_LOGLAYICI = Object.freeze({ bilgi() {}, hata() {}, async kapat() {} });

// baglanti işleyicisi yalnızca TLS el sıkışması tamamlanan soketleri alır.
function tlsSunucusuOlustur(baglanti, { key, cert, loglayici = SESSIZ_LOGLAYICI, maxBaglanti = VARSAYILAN_MAX_BAGLANTI }) {
  if (!key || !cert) throw new Error("TLS sertifikası ve özel anahtar gerekli.");

  const sunucu = tls.createServer({
    key,
    cert,
    minVersion: "TLSv1.2",
    handshakeTimeout: TLS_BEKLEME_MS,
  }, baglanti);
  sunucu.maxConnections = maxBaglanti;
  sunucu.on("tlsClientError", (hata, socket) => {
    const kod = hata.code ?? "TLS hatası";
    console.error(`TLS el sıkışması başarısız (${kod}).`);
    loglayici.hata("tls_hatasi", { kod });
    socket.destroy();
  });
  return sunucu;
}

// kullaniciServisi, TLS üzerinden gelen kayıt ve giriş isteklerini doğrular.
function sunucuOlustur({
  key,
  cert,
  kullaniciServisi,
  mesajDeposu,
  kimlikSuresiMs = KIMLIK_BEKLEME_MS,
  keepAliveMs = VARSAYILAN_KEEPALIVE_MS,
  maxBaglanti = VARSAYILAN_MAX_BAGLANTI,
  hesapDenemeSiniri,
  gonderimSiniri,
  loglayici = SESSIZ_LOGLAYICI,
}) {
  const kullanicilar = new Map();
  const gonderimIzni = denemeSiniriOlustur(gonderimSiniri ?? { sinir: 60, sureMs: 60_000 });
  const sifreliKomutuIsle = sifreliSohbetOlustur(mesajDeposu, kullanicilar, { gonderimSiniri: gonderimIzni });
  const adresDenemesineIzinVer = denemeSiniriOlustur();
  const hesapDenemesineIzinVer = denemeSiniriOlustur(hesapDenemeSiniri ?? { sinir: 10, sureMs: 5 * 60_000 });
  const parolaDenemesineIzinVer = denemeSiniriOlustur({ sinir: 5, sureMs: 5 * 60_000 });
  const hesapIslemleri = new Set();
  let devamEdenIslem = 0;

  return tlsSunucusuOlustur((socket) => {
    if (keepAliveMs > 0) socket.setKeepAlive(true, keepAliveMs);
    let kullaniciAdi = null;
    let kapaniyor = false;
    let deneme = 0;
    let islemBekliyor = false;
    let sohbetKuyrugu = Promise.resolve();
    let kuyrukBoyutu = 0;

    // Süre, TLS tamamlanınca başlar. Yeni deneme süreyi uzatmaz.
    const kimlikSuresi = setTimeout(() => {
      baglantiyiBitir(KIMLIK_KAPANISI + "Giriş süresi doldu.");
    }, kimlikSuresiMs);

    // Hata, veri akışının sonu ve soketin kapanması aynı temizliği tetikleyebilir.
    // Oturum kapanır, hesap bazlı grup üyeliği veritabanında kalır.
    function baglantiyiTemizle() {
      if (kapaniyor) return;
      kapaniyor = true;
      clearTimeout(kimlikSuresi);
      if (kullaniciAdi === null) return;

      if (kullanicilar.get(kullaniciAdi) === socket) kullanicilar.delete(kullaniciAdi);
      console.log(`${kullaniciAdi} bağlantıyı kapattı.`);
      loglayici.bilgi("oturum_kapandi", { kullanici: kullaniciAdi });
    }

    function cevapYaz(mesaj) {
      return soketeSatirYaz(socket, mesaj);
    }

    // Son yanıta süre tanır, yazıları tüketmeyen alıcıyı açık bırakmaz.
    // false, satır okuyucuya aynı veri parçasındaki sonraki komutları işlememesini söyler.
    function baglantiyiBitir(mesaj) {
      baglantiyiTemizle();
      if (cevapYaz(mesaj)) {
        const sure = setTimeout(() => socket.destroy(), KAPANMA_SURESI_MS).unref();
        socket.once("close", () => clearTimeout(sure));
        socket.end();
        socket.destroySoon();
      }
      return false;
    }

    // Aynı sokette tek istek çalışır; yarım kalan bağlantı sonradan oturum açamaz.
    async function kimligiIsle(komut, bilgiler) {
      const hesap = komut === "LOGIN" ? kullaniciAdiniDogrula(bilgiler[0]) : null;
      if (hesap !== null && hesapIslemleri.has(hesap)) {
        cevapYaz(KIMLIK_HATASI + "Bu hesap için bir doğrulama işlemi sürüyor. Tekrar dene.");
        return;
      }
      if (hesap !== null) hesapIslemleri.add(hesap);
      islemBekliyor = true;
      devamEdenIslem++;
      try {
        const kayit = komut === "REGISTER";
        const sonuc = kayit
          ? await kullaniciServisi.kullaniciKaydet(...bilgiler)
          : await kullaniciServisi.kullaniciDogrula(...bilgiler);
        if (kapaniyor || socket.destroyed) return;

        if (!sonuc.ok) {
          loglayici.bilgi("kimlik_reddedildi", { komut, kod: sonuc.kod });
          const mesaj = sonuc.kod === "SERVIS_HATASI"
            ? "Kimlik hizmeti şu anda kullanılamıyor."
            : kayit ? "Kayıt oluşturulamadı. Kullanıcı adını ve parola koşullarını kontrol et." : GECERSIZ_KIMLIK;
          cevapYaz(KIMLIK_HATASI + mesaj);
          return;
        }

        if (kayit) {
          loglayici.bilgi("kayit_basarili", { kullanici: sonuc.kullanici.username });
          cevapYaz(KAYIT_ONAYI);
          return;
        }

        const ad = sonuc.kullanici.username;
        if (kullanicilar.has(ad)) {
          baglantiyiBitir(KIMLIK_KAPANISI + "Bu hesabın zaten açık bir oturumu var.");
          return;
        }
        kullaniciAdi = ad;
        kullanicilar.set(ad, socket);
        hesapDenemesineIzinVer.sifirla(ad);
        clearTimeout(kimlikSuresi);
        loglayici.bilgi("giris_basarili", { kullanici: ad });
        cevapYaz(GIRIS_ONAYI);
      } catch {
        if (!kapaniyor && !socket.destroyed) {
          cevapYaz(KIMLIK_HATASI + "Kimlik hizmeti şu anda kullanılamıyor.");
        }
      } finally {
        if (hesap !== null) hesapIslemleri.delete(hesap);
        islemBekliyor = false;
        devamEdenIslem--;
      }
    }

    // Parola alanları TLS içindedir. Hesap adı yalnız doğrulanmış soketten alınır.
    async function parolayiDegistir(id, alanlar) {
      const hataYaz = (no, mesaj) => cevapYaz(cerceveYaz(["hata", no, mesaj]));
      if (!Number.isSafeInteger(id) || id < 1) return hataYaz(0, "Geçersiz istek numarası.");
      if (hesapIslemleri.has(kullaniciAdi) || devamEdenIslem >= ESZAMANLI_KIMLIK_SINIRI) {
        return hataYaz(id, "Kimlik hizmeti meşgul. Tekrar dene.");
      }
      if (!parolaDenemesineIzinVer(kullaniciAdi)) {
        return hataYaz(id, "Parola değiştirme deneme sınırına ulaşıldı. Daha sonra tekrar dene.");
      }
      if (alanlar.length !== 2 || alanlar.some((parola) => typeof parola !== "string")) {
        return hataYaz(id, "Geçersiz parola değiştirme isteği.");
      }

      // İşlem sürerken kopuş olsa bile eski parolayla yeni bir oturum açılamaz.
      hesapIslemleri.add(kullaniciAdi);
      devamEdenIslem++;
      const belirsizYanit = () => baglantiyiBitir(cerceveYaz(["hata", id, "Parola değişimi doğrulanamadı. Yeniden giriş yap."]));
      try {
        const sonuc = await kullaniciServisi.parolaDegistir(kullaniciAdi, ...alanlar);
        if (kapaniyor || socket.destroyed) return;
        if (sonuc.ok) {
          loglayici.bilgi("parola_degisti", { kullanici: kullaniciAdi });
          baglantiyiBitir(cerceveYaz(["sonuc", id, true]));
        } else if (sonuc.kod === "SERVIS_HATASI") belirsizYanit();
        else hataYaz(id, sonuc.kod === "GECERSIZ_KIMLIK" ? "Mevcut hesap parolası yanlış veya değişmiş." : sonuc.mesaj);
      } catch {
        if (!kapaniyor && !socket.destroyed) belirsizYanit();
      } finally {
        devamEdenIslem--;
        hesapIslemleri.delete(kullaniciAdi);
      }
    }

    // Rezerv komutlar, oturum açıkken de sohbet mesajı olarak iletilmez.
    function kimlikKomutunuIsle({ komut, veri }) {
      if (komut === "JOIN") {
        return baglantiyiBitir(KIMLIK_KAPANISI + "JOIN kaldırıldı. LOGIN ile giriş yap.");
      }
      if (kullaniciAdi !== null) {
        return baglantiyiBitir(KIMLIK_KAPANISI + "Açık oturumda kimlik komutu kabul edilmez.");
      }
      if (islemBekliyor) {
        cevapYaz("Önceki kimlik işleminin sonucunu bekle.");
        return;
      }
      if (deneme >= BAGLANTI_DENEME_SINIRI || !adresDenemesineIzinVer(socket.remoteAddress)) {
        return baglantiyiBitir(KIMLIK_KAPANISI + "Çok fazla kimlik denemesi. Daha sonra tekrar dene.");
      }
      deneme++;
      const bilgiler = kimlikBilgileriniOku(veri);
      if (!bilgiler) {
        cevapYaz(KIMLIK_HATASI + (komut === "LOGIN" ? GECERSIZ_KIMLIK : "Geçersiz kayıt isteği."));
        return;
      }
      if (komut === "LOGIN") {
        const hesap = kullaniciAdiniDogrula(bilgiler[0]);
        if (hesap !== null && !hesapDenemesineIzinVer(hesap)) {
          loglayici.bilgi("hesap_deneme_siniri", { kullanici: hesap });
          return baglantiyiBitir(KIMLIK_KAPANISI + "Çok fazla kimlik denemesi. Daha sonra tekrar dene.");
        }
      }
      if (devamEdenIslem >= ESZAMANLI_KIMLIK_SINIRI) {
        cevapYaz(KIMLIK_HATASI + "Kimlik hizmeti meşgul. Tekrar dene.");
        return;
      }
      void kimligiIsle(komut, bilgiler);
    }

    // Sohbet satırlarını yalnızca doğrulanmış bir oturumla işler.
    function mesajiIsle(satir) {
      if (kapaniyor || socket.destroyed) return false;

      const mesaj = satir.trim();
      if (!mesaj) return;
      const kimlikKomutu = kimlikKomutunuAyir(mesaj);
      if (kimlikKomutu) return kimlikKomutunuIsle(kimlikKomutu);

      if (kullaniciAdi === null) {
        cevapYaz(GIRIS_GEREKLI);
        return;
      }

      const cerceve = cerceveOku(satir);
      if (!cerceve) {
        cevapYaz("Sohbet için şifreli E2E çerçevesi gerekli.");
        return;
      }
      if (kuyrukBoyutu >= 8) {
        return baglantiyiBitir(KIMLIK_KAPANISI + "Şifreli istek kuyruğu dolu.");
      }
      kuyrukBoyutu++;
      sohbetKuyrugu = sohbetKuyrugu.then(async () => {
        if (kapaniyor || socket.destroyed) return;
        const [id, komut, ...alanlar] = cerceve;
        if (komut === PAROLA_DEGISTIR_KOMUTU) await parolayiDegistir(id, alanlar);
        else await sifreliKomutuIsle(kullaniciAdi, socket, cerceve);
      }).catch(() => {
        if (!kapaniyor) baglantiyiBitir(KIMLIK_KAPANISI + "Şifreli bağlantıda hata oluştu.");
      }).finally(() => { kuyrukBoyutu--; });
    }

    const satirlariIsle = satirOkuyucu(ISTEMCI_SATIR_SINIRI, mesajiIsle, () => {
      baglantiyiBitir(KIMLIK_KAPANISI + "Mesaj bayt sınırını aştı. Bağlantı kapatılıyor.");
    }, { onek: E2E_ONEK, sinir: E2E_SATIR_SINIRI, etkin: () => kullaniciAdi !== null });
    // Bölünmüş UTF-8 karakterlerini birleştirir ve bozuk bayt dizilerini reddeder.
    const cozucu = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    socket.on("data", (veri) => {
      if (kapaniyor) return;
      let metin;
      try {
        metin = cozucu.decode(veri, { stream: true });
      } catch {
        baglantiyiBitir(KIMLIK_KAPANISI + "Geçersiz UTF-8 verisi.");
        return;
      }
      satirlariIsle(metin);
    });
    socket.on("error", (hata) => {
      console.error(`İstemci bağlantı hatası (${hata.code ?? "soket hatası"}).`);
      loglayici.hata("soket_hatasi", { kod: hata.code ?? "soket hatası", kullanici: kullaniciAdi });
      baglantiyiTemizle();
    });
    socket.on("end", baglantiyiTemizle);
    socket.on("close", baglantiyiTemizle);
  }, { key, cert, loglayici, maxBaglanti });
}

// Tek bir havuz açar. Sunucu kapanırken yeni bağlantıları durdurur ve havuzu boşaltır.
async function sunucuyuBaslat() {
  const host = process.env.CHAT_BIND_HOST?.trim() || YEREL_ADRES;
  const port = sohbetPortunuOku();
  const key = tlsDosyasiOku("TLS_KEY_FILE", resolve(__dirname, "..", "certs", "server-key.pem"));
  const cert = tlsDosyasiOku("TLS_CERT_FILE", resolve(__dirname, "..", "certs", "server-cert.pem"));
  const logDizini = process.env.LOG_DIR?.trim() || undefined;
  const loglayici = logDizini ? loglayiciOlustur({ dizin: logDizini, konsol: false }) : SESSIZ_LOGLAYICI;
  const havuz = pgHavuzuOlustur({
    max: 10,
    statement_timeout: 5000,
    query_timeout: 6000,
  });

  try {
    await havuz.query("SELECT id, username, password_hash, created_at FROM public.users LIMIT 0").catch(() => {
      throw new Error("PostgreSQL kullanıcı tablosuna erişilemedi. PG ayarlarını ve db:init kurulumunu kontrol et.");
    });
    await havuz.query(
      "SELECT sha256, envelope_header FROM public.offline_messages LIMIT 0; SELECT 1 FROM public.user_public_keys LIMIT 0; SELECT 1 FROM public.chat_group_members LIMIT 0",
    ).catch(() => { throw new Error("E2E şeması eksik. npm run db:init çalıştır."); });
    const sunucu = sunucuOlustur({
      key, cert, kullaniciServisi: kullaniciServisiOlustur(havuz), mesajDeposu: mesajDeposuOlustur(havuz), loglayici,
    });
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
      void loglayici.kapat();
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
