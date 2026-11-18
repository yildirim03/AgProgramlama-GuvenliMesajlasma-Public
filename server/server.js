const net = require("node:net");
const {
  ISTEMCI_SATIR_SINIRI,
  JOIN_BEKLEME_MS,
  JOIN_ONAYI,
  JOIN_RED,
  KULLANICI_ADI_HATASI,
  kullaniciAdiniDogrula,
  satirOkuyucu,
} = require("../protocol");

// Her sunucu için ayrı kullanıcı ve grup kayıtları oluşturur, dinlemeyi çağırana bırakır.
function sunucuOlustur() {
  const kullanicilar = new Map();
  const gruplar = new Map();

  // net.createServer, her yeni TCP bağlantısını ayrı bir soketle teslim eder.
  return net.createServer((socket) => {
    console.log("Bir istemci bağlandı.");

    let kullaniciAdi = null;
    let kapaniyor = false;
    // UTF-8 çözümleyicisi, veri parçaları arasına bölünen karakterlerin baytlarını birleştirir.
    socket.setEncoding("utf8");

    // İstemcinin JOIN işlemini ne kadar sürede tamamlaması gerektiğini belirle.
    const joinSuresi = setTimeout(() => {
      baglantiyiReddet(JOIN_RED + "JOIN işlemi zaman aşımına uğradı.");
    }, JOIN_BEKLEME_MS);

    // Hata, veri akışının sonu ve soketin kapanması aynı temizliği tetikleyebilir.
    // kapaniyor işareti temizliği tek seferle sınırlar. Son üye ayrıldığında grup silinir.
    function baglantiyiTemizle() {
      if (kapaniyor) return;
      kapaniyor = true;
      clearTimeout(joinSuresi);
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

    // Tamamlanmış bir protokol satırını JOIN, grup komutu, özel mesaj veya yayın olarak işler.
    function mesajiIsle(satir) {
      if (kapaniyor) return false;

      const mesaj = satir.trim();
      if (!mesaj) return;

      // JOIN, doğrulanmış ve boşta olan kullanıcı adını bu sokete bağlar.
      // JOIN_OK, istemciye mesaj gönderebileceğini bildiren uygulama yanıtıdır.
      if (mesaj.startsWith("JOIN|")) {
        if (kullaniciAdi !== null) {
          return baglantiyiReddet(JOIN_RED + "JOIN işlemi zaten tamamlandı.");
        }

        const ad = kullaniciAdiniDogrula(mesaj.slice(5));
        if (ad === null) {
          return baglantiyiReddet(JOIN_RED + KULLANICI_ADI_HATASI);
        }
        if (kullanicilar.has(ad)) {
          return baglantiyiReddet(JOIN_RED + "Kullanıcı adı zaten kullanımda.");
        }

        kullaniciAdi = ad;
        kullanicilar.set(ad, socket);
        clearTimeout(joinSuresi);
        cevapYaz(JOIN_ONAYI);
        console.log(`${ad} sisteme katıldı.`);
        return;
      }

      // Diğer komutlara erişim, bu soketin başarılı bir JOIN kaydı oluşturmasına bağlıdır.
      if (kullaniciAdi === null) {
        cevapYaz("Önce JOIN işlemini tamamlamalısın.");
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

      // Broadcast, JOIN yapmış diğer kullanıcıların her birine ayrı bir TCP yazımı yapar.
      console.log(`${kullaniciAdi}: ${mesaj}`);
      for (const istemci of kullanicilar.values()) {
        if (istemci !== socket) {
          istemci.write(`${kullaniciAdi}: ${mesaj}\n`);
        }
      }
    }

    // TCP'nin getirdiği veri parçalarını tam satırlara ayır. Sınır aşılırsa bağlantıyı kapat.
    socket.on("data", satirOkuyucu(ISTEMCI_SATIR_SINIRI, mesajiIsle, () => {
      const hata = `Mesaj ${ISTEMCI_SATIR_SINIRI} bayt sınırını aştı. Bağlantı kapatılıyor.`;
      baglantiyiReddet(kullaniciAdi === null ? JOIN_RED + hata : hata);
    }));
    // Soket hatasını kaydet ve bu istemcinin kullanıcı ve grup kayıtlarını temizle.
    socket.on("error", (hata) => {
      console.error(`İstemci bağlantı hatası (${kullaniciAdi ?? "JOIN bekleniyor"}): ${hata.message}`);
      baglantiyiTemizle();
    });
    socket.on("end", baglantiyiTemizle);
    socket.on("close", baglantiyiTemizle);
  });
}

if (require.main === module) {
  const port = 3000;
  const server = sunucuOlustur();
  server.on("error", (hata) => {
    const aciklama = hata.code === "EADDRINUSE"
      ? `${port} portu zaten kullanımda.`
      : hata.message;
    console.error(`TCP sunucusu başlatılamadı: ${aciklama}`);
    process.exitCode = 1;
  });
  server.listen(port, () => {
    console.log(`TCP sunucusu ${port} portunda çalışıyor.`);
  });
}

module.exports = { sunucuOlustur };
