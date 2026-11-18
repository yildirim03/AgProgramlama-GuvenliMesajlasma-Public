const { isIP } = require("node:net");
const tls = require("node:tls");
const readline = require("node:readline");
const { YEREL_ADRES, sohbetPortunuOku, tlsDosyasiOku } = require("../tls/ayar");
const {
  ISTEMCI_SATIR_SINIRI,
  SUNUCU_SATIR_SINIRI,
  JOIN_BEKLEME_MS,
  JOIN_ONAYI,
  JOIN_RED,
  KULLANICI_ADI_HATASI,
  kullaniciAdiniDogrula,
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
 * giris, cikis ve hataCikisi terminal akışlarıdır. Testler akışları ve taşıma işlevini verebilir.
 * Dönen Promise normal kapanışta 0, hatada 1 ile sonuçlanır.
 */
async function istemciBaslat(girdi, {
  host = process.env.CHAT_HOST?.trim() || YEREL_ADRES,
  port = sohbetPortunuOku(),
  ca,
  testIcinBaglantiKur = tlsBaglantisiKur,
  giris = process.stdin,
  cikis = process.stdout,
  hataCikisi = process.stderr,
} = {}) {
  const kullaniciAdi = kullaniciAdiniDogrula(girdi);
  if (kullaniciAdi === null) {
    hataCikisi.write(KULLANICI_ADI_HATASI + "\nKullanım: npm run client -- kullaniciAdi\n");
    return 1;
  }

  let baglantiHazir = false;
  const socket = testIcinBaglantiKur({ host, port, ca }, () => {
    baglantiHazir = true;
    socket.write(`JOIN|${kullaniciAdi}\n`);
  });
  socket.setEncoding("utf8");
  // readline, terminal girdisini satır satır okur ve CRLF'yi tek satır sonu sayar.
  const rl = readline.createInterface({ input: giris, output: cikis, crlfDelay: Infinity });
  let joinOnaylandi = false;
  let kullaniciKapatti = false;
  let kod = 0;

  // Hata mesajını ayrı akışa yazar ve kapanış kodunu 1 olarak kaydeder.
  function hataYaz(mesaj) {
    kod = 1;
    hataCikisi.write(mesaj + "\n");
  }

  const joinSuresi = setTimeout(() => {
    hataYaz("TLS bağlantısı veya JOIN onayı zaman aşımına uğradı.");
    socket.destroy();
  }, JOIN_BEKLEME_MS);

  // Sunucudan gelen tam satırlar içinde JOIN onayı ve reddi bağlantı durumunu belirler.
  socket.on("data", satirOkuyucu(SUNUCU_SATIR_SINIRI, (satir) => {
    if (satir.startsWith(JOIN_RED)) {
      hataYaz(satir.slice(JOIN_RED.length));
      socket.destroy();
      return false;
    }

    if (!joinOnaylandi && satir === JOIN_ONAYI) {
      joinOnaylandi = true;
      clearTimeout(joinSuresi);
      cikis.write(`${kullaniciAdi} olarak sunucuya katıldın.\n`);
      return;
    }

    cikis.write(satir + "\n");
  }, () => {
    hataYaz("Sunucudan gelen mesaj boyut sınırını aştı.");
    socket.destroy();
  }));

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

  // Terminalden gelen satır, JOIN onayından sonra ve bayt sınırı içindeyse sunucuya yazılır.
  rl.on("line", (mesaj) => {
    if (socket.destroyed || socket.writableEnded) return;
    if (!joinOnaylandi) {
      cikis.write("Mesaj göndermek için JOIN onayını bekle.\n");
      return;
    }
    if (Buffer.byteLength(mesaj) > ISTEMCI_SATIR_SINIRI) {
      cikis.write(`Mesaj en fazla ${ISTEMCI_SATIR_SINIRI} bayt olabilir.\n`);
      return;
    }

    socket.write(mesaj + "\n");
  });

  // Ctrl+C ve terminal girdisinin sona ermesi aynı kapanış yolunu kullanır.
  rl.on("SIGINT", () => rl.close());
  rl.on("close", () => {
    if (socket.destroyed) return;
    kullaniciKapatti = true;
    if (joinOnaylandi) {
      socket.end();
    } else {
      socket.destroy();
    }
  });

  // Soket kapandığında zamanlayıcıyı ve terminal okuyucusunu kapatıp çıkış kodunu döndür.
  return new Promise((resolve) => {
    socket.once("close", () => {
      clearTimeout(joinSuresi);
      rl.close();

      if (!kullaniciKapatti && kod === 0) {
        if (joinOnaylandi) {
          cikis.write("Sunucu bağlantısı kapandı.\n");
        } else if (!baglantiHazir) {
          hataYaz("Sunucu, TLS bağlantısı kurulmadan bağlantıyı kapattı.");
        } else {
          hataYaz("Sunucu, JOIN onayı vermeden bağlantıyı kapattı.");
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
