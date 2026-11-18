const { createHmac, randomBytes } = require("node:crypto");
const { isIP } = require("node:net");
const tls = require("node:tls");
const readline = require("node:readline");
const { PassThrough } = require("node:stream");
const { kasayiAc } = require("./anahtar-kasasi");
const { protokolOlustur, sifreliOturumOlustur } = require("./sifreli-oturum");
const { E2E_ONEK, E2E_SATIR_SINIRI } = require("../e2e/tasima");
const { YEREL_ADRES, sohbetPortunuOku, tlsDosyasiOku } = require("../tls/ayar");
const {
  ISTEMCI_SATIR_SINIRI,
  SUNUCU_SATIR_SINIRI,
  PAROLA_EN_COK_BAYT,
  TLS_BEKLEME_MS,
  KIMLIK_BEKLEME_MS,
  KAYIT_ONAYI,
  GIRIS_ONAYI,
  KIMLIK_HATASI,
  KIMLIK_KAPANISI,
  GIRIS_GEREKLI,
  KULLANICI_ADI_HATASI,
  kullaniciAdiniDogrula,
  kimlikKomutunuAyir,
  satirOkuyucu,
} = require("../protocol");

// ca güvenilecek sertifikadır. baglandi yalnızca TLS doğrulaması tamamlanınca çağrılır.
function tlsBaglantisiKur({ host, port, ca }, baglandi) {
  return tls.connect({
    host,
    port,
    // SNI yalnız DNS adlarıyla kullanılır. IP adresi sertifikanın IP alanında doğrulanır.
    servername: isIP(host) ? undefined : host,
    ca: ca ?? tlsDosyasiOku("TLS_CA_FILE", "certs/server-cert.pem"),
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
    checkServerIdentity: (_sunucuAdi, sertifika) => tls.checkServerIdentity(host, sertifika),
  }, baglandi);
}

/**
 * girdi kullanıcı adıdır. host ve port TLS sunucusunun adresidir.
 * giris, cikis ve hataCikisi terminal akışlarıdır. Testler ayrı akışlar kullanabilir.
 * Dönen Promise normal kapanışta 0, hatada 1 ile sonuçlanır.
 */
async function istemciBaslat(girdi, {
  host = process.env.CHAT_HOST?.trim() || YEREL_ADRES,
  port = sohbetPortunuOku(),
  ca,
  giris = process.stdin,
  cikis = process.stdout,
  hataCikisi = process.stderr,
  kasaAc = kasayiAc,
} = {}) {
  const kullaniciAdi = kullaniciAdiniDogrula(girdi);
  if (kullaniciAdi === null) {
    hataCikisi.write(KULLANICI_ADI_HATASI + "\nKullanım: npm run client -- kullaniciAdi\n");
    return 1;
  }

  let baglantiHazir = false;
  let oturumAcik = false;
  let parolaKomutu = null;
  let beklenenYanit = null;
  let kullaniciKapatti = false;
  let kod = 0;
  let kasa;
  let sifreliOturum;
  let kasaIslemi;
  let komutKuyrugu = Promise.resolve();
  let bekleyenKomut = 0;
  const parolaKarsilastirmaAnahtari = randomBytes(32);
  const parolaIzi = (parola) => createHmac("sha256", parolaKarsilastirmaAnahtari).update(parola).digest("hex");
  let hesapParolasiIzi = null;

  const socket = tlsBaglantisiKur({ host, port, ca }, () => {
    baglantiHazir = true;
    clearTimeout(beklemeSuresi);
    beklemeSuresi = setTimeout(() => {
      hataYaz("Giriş süresi doldu.");
      socket.destroy();
    }, KIMLIK_BEKLEME_MS);
    cikis.write("Kayıt için /kayit, giriş için /giris yaz.\n");
  });
  socket.setEncoding("utf8");
  const yaz = (satir) => cikis.write(satir + "\n");
  const terminalMetni = (metin) => metin.replace(/[\p{Cc}\p{Cf}]/gu, "");
  const sunucuBildirimi = (metin) => yaz("Sunucu bildirimi: " + terminalMetni(metin));
  const protokol = protokolOlustur(socket, () => {
    void sifreliOturum?.bekleyenleriAl().catch(() => yaz("Bekleyen mesajlar alınamadı. /bekleyen ile tekrar dene."));
  });

  // Readline düzenleme ve Ctrl+C'yi yönetir. Parola sırasında yankı ve geçmiş kapalıdır.
  const terminalCikisi = new PassThrough();
  terminalCikisi.on("data", (parca) => {
    if (parolaKomutu === null) cikis.write(parca);
  });
  const rl = readline.createInterface({
    input: giris,
    output: terminalCikisi,
    terminal: Boolean(giris.isTTY),
    historySize: 0,
    crlfDelay: Infinity,
  });

  function hataYaz(mesaj) {
    kod = 1;
    hataCikisi.write(mesaj + "\n");
  }

  let beklemeSuresi = setTimeout(() => {
    hataYaz("TLS bağlantısı zaman aşımına uğradı.");
    socket.destroy();
  }, TLS_BEKLEME_MS);

  socket.on("data", satirOkuyucu(SUNUCU_SATIR_SINIRI, (satir) => {
    if (satir.startsWith(KIMLIK_KAPANISI)) {
      hataYaz("Sunucu bildirimi: " + terminalMetni(satir.slice(KIMLIK_KAPANISI.length)));
      socket.destroy();
      return false;
    }
    if (!oturumAcik && satir.startsWith(KIMLIK_HATASI)) {
      beklenenYanit = null;
      hesapParolasiIzi = null;
      sunucuBildirimi(satir.slice(KIMLIK_HATASI.length));
      return;
    }
    if (satir === KAYIT_ONAYI && beklenenYanit === "REGISTER") {
      beklenenYanit = null;
      cikis.write("Kayıt tamamlandı. Giriş için /giris yaz.\n");
      return;
    }
    if (satir === GIRIS_ONAYI && beklenenYanit === "LOGIN") {
      beklenenYanit = null;
      oturumAcik = true;
      clearTimeout(beklemeSuresi);
      yaz(`${kullaniciAdi} olarak sunucuya katıldın.`);
      parolaKomutu = "KASA";
      cikis.write("Anahtar parolası: ");
      return;
    }
    if (!protokol.oku(satir)) sunucuBildirimi(satir);
  }, () => {
    hataYaz("Sunucudan gelen mesaj boyut sınırını aştı.");
    socket.destroy();
  }, { onek: E2E_ONEK, sinir: E2E_SATIR_SINIRI, etkin: () => oturumAcik }));

  // Sertifika adı, el sıkışma ve açık bağlantı hatalarını ayrı bildir.
  socket.on("error", (hata) => {
    if (hata.code === "ECONNREFUSED") {
      hataYaz(`Sunucuya bağlanılamadı. ${host} adresini ve ${port} portunu kontrol et.`);
    } else if (hata.code === "ERR_TLS_CERT_ALTNAME_INVALID") {
      hataYaz(`TLS sertifikasındaki ad veya IP ${host} adresiyle eşleşmiyor.`);
    } else if (!baglantiHazir) {
      hataYaz(`TLS bağlantısı kurulamadı (${hata.code ?? "TLS hatası"}). Sunucu sertifikasını ve TLS_CA_FILE ayarını kontrol et.`);
    } else {
      hataYaz(`Sunucu bağlantı hatası: ${hata.message}`);
    }
  });

  // Kasa parolası yalnızca yerel anahtarları açar ve ağ çerçevesine girmez.
  async function kasayiHazirla(parola) {
    try {
      if (parolaIzi(parola) === hesapParolasiIzi) {
        throw new Error("Anahtar parolası hesap parolasından farklı olmalı.");
      }
      kasa = await kasaAc(kullaniciAdi, parola);
      if (socket.destroyed) return;
      sifreliOturum = sifreliOturumOlustur({
        ad: kullaniciAdi, kasa, iste: protokol.iste, yaz, sunucuBildirimi,
      });
      await sifreliOturum.baslat();
      hesapParolasiIzi = null;
      parolaKarsilastirmaAnahtari.fill(0);
    } catch (hata) {
      await sifreliOturum?.kapat();
      await kasa?.kapat();
      sifreliOturum = null;
      kasa = null;
      if (!socket.destroyed && !rl.closed) {
        yaz("Anahtar kasası açılamadı. " + terminalMetni(hata.message));
        parolaKomutu = "KASA";
        cikis.write("Anahtar parolası: ");
      }
    }
  }

  // Parola yalnızca doğrulanmış TLS üzerinden ve JSON içinde gönderilir.
  rl.on("line", (satir) => {
    if (!baglantiHazir || socket.destroyed || socket.writableEnded) return;
    if (parolaKomutu !== null) {
      const komut = parolaKomutu;
      parolaKomutu = null;
      cikis.write("\n");
      if (komut === "KASA") {
        kasaIslemi = kasayiHazirla(satir);
        return;
      }
      if (!satir || Buffer.byteLength(satir) > PAROLA_EN_COK_BAYT) {
        cikis.write(`Parola 1 ile ${PAROLA_EN_COK_BAYT} UTF-8 baytı arasında olmalı.\n`);
        return;
      }
      const istek = `${komut}|${JSON.stringify([kullaniciAdi, satir])}\n`;
      if (Buffer.byteLength(istek) - 1 > ISTEMCI_SATIR_SINIRI) {
        cikis.write("Kimlik isteği satır sınırını aşıyor.\n");
        return;
      }
      if (komut === "LOGIN") hesapParolasiIzi = parolaIzi(satir);
      beklenenYanit = komut;
      socket.write(istek);
      return;
    }

    const komut = satir.trim();
    if (/^\/(kayit|giris)(?:\s|$)/i.test(komut) || kimlikKomutunuAyir(komut)) {
      if (oturumAcik) {
        cikis.write("Zaten giriş yaptın.\n");
      } else if (beklenenYanit) {
        cikis.write("Önceki kimlik işleminin sonucunu bekle.\n");
      } else if (komut === "/kayit" || komut === "/giris") {
        parolaKomutu = komut === "/kayit" ? "REGISTER" : "LOGIN";
        cikis.write("Parola: ");
      } else {
        cikis.write("Kayıt için /kayit, giriş için /giris yaz.\n");
      }
      return;
    }

    if (!oturumAcik) {
      cikis.write(GIRIS_GEREKLI + "\n");
      return;
    }
    if (Buffer.byteLength(satir) > ISTEMCI_SATIR_SINIRI) {
      cikis.write(`Mesaj en fazla ${ISTEMCI_SATIR_SINIRI} bayt olabilir.\n`);
      return;
    }
    if (!sifreliOturum) {
      yaz("Anahtar kasasının açılmasını bekle.");
      return;
    }
    if (bekleyenKomut >= 8) {
      yaz("Önceki komutların bitmesini bekle.");
      return;
    }
    bekleyenKomut++;
    komutKuyrugu = komutKuyrugu.then(async () => {
      if (!socket.destroyed) await sifreliOturum.komut(satir);
    }).catch((hata) => yaz("İşlem tamamlanamadı. " + terminalMetni(hata.message))).finally(() => { bekleyenKomut--; });
  });

  // Ctrl+C ve terminal girdisinin sona ermesi aynı kapanış yolunu kullanır.
  rl.on("SIGINT", () => rl.close());
  rl.on("close", () => {
    if (parolaKomutu !== null) {
      parolaKomutu = null;
      cikis.write("\n");
    }
    if (socket.destroyed) return;
    kullaniciKapatti = true;
    if (oturumAcik) {
      socket.end();
    } else {
      socket.destroy();
    }
  });

  // Soket kapandığında zamanlayıcıyı ve terminal okuyucusunu kapatıp çıkış kodunu döndür.
  return new Promise((resolve) => {
    socket.once("close", async () => {
      clearTimeout(beklemeSuresi);
      protokol.kapat();
      rl.close();
      await kasaIslemi;
      await komutKuyrugu;
      await sifreliOturum?.kapat();
      await kasa?.kapat();
      hesapParolasiIzi = null;
      parolaKarsilastirmaAnahtari.fill(0);

      if (!kullaniciKapatti && kod === 0) {
        if (oturumAcik) {
          cikis.write("Sunucu bağlantısı kapandı.\n");
        } else if (!baglantiHazir) {
          hataYaz("Sunucu, TLS bağlantısı kurulmadan bağlantıyı kapattı.");
        } else {
          hataYaz("Sunucu, giriş tamamlanmadan bağlantıyı kapattı.");
        }
      }
      resolve(kod);
    });
  });
}

if (require.main === module) {
  istemciBaslat(process.argv[2])
    .then((kod) => {
      process.exitCode = kod;
    })
    .catch((hata) => {
      console.error(`TLS istemcisi başlatılamadı: ${hata.message}`);
      process.exitCode = 1;
    });
}

module.exports = { istemciBaslat };
