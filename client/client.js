const net = require("node:net");
const readline = require("node:readline");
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

/**
 * girdi kullanıcı adıdır. port sunucunun dinlediği porttur.
 * giris, cikis ve hataCikisi terminal akışlarıdır. Testler bunların yerine kendi akışlarını verebilir.
 * İstemciyi başlatır. Dönen Promise normal kapanışta 0, hatada 1 ile sonuçlanır.
 */
async function istemciBaslat(girdi, {
  port = 3000,
  giris = process.stdin,
  cikis = process.stdout,
  hataCikisi = process.stderr,
} = {}) {
  const kullaniciAdi = kullaniciAdiniDogrula(girdi);
  if (kullaniciAdi === null) {
    hataCikisi.write(KULLANICI_ADI_HATASI + "\nKullanım: npm run client -- kullaniciAdi\n");
    return 1;
  }

  const socket = net.createConnection({ host: "localhost", port });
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
    hataYaz("Sunucu bağlantısı veya JOIN onayı zaman aşımına uğradı.");
    socket.destroy();
  }, JOIN_BEKLEME_MS);

  // TCP bağlantısı kurulunca ilk protokol satırı olarak JOIN gönderilir.
  socket.on("connect", () => {
    socket.write(`JOIN|${kullaniciAdi}\n`);
  });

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

  // Bağlantı reddinde kullanıcıya hangi portu kontrol edeceğini bildir.
  socket.on("error", (hata) => {
    const aciklama = hata.code === "ECONNREFUSED"
      ? `Sunucuya bağlanılamadı. Sunucunun ${port} portunda çalıştığını kontrol et.`
      : `Sunucu bağlantı hatası: ${hata.message}`;
    hataYaz(aciklama);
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
        } else {
          hataYaz("Sunucu, JOIN onayı vermeden bağlantıyı kapattı.");
        }
      }
      resolve(kod);
    });
  });
}

if (require.main === module) {
  istemciBaslat(process.argv[2]).then((kod) => {
    process.exitCode = kod;
  });
}

module.exports = { istemciBaslat };
