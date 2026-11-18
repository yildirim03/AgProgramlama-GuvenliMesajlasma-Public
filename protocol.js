const ISTEMCI_SATIR_SINIRI = 8 * 1024;
const SUNUCU_SATIR_SINIRI = 16 * 1024;
const PAROLA_EN_COK_BAYT = 1024;
const PAROLA_EN_AZ_KARAKTER = 10;
const PAROLA_DEGISTIR_KOMUTU = "parola-degistir";
const YENI_PAROLA_HATASI = `Parola en az ${PAROLA_EN_AZ_KARAKTER} karakter ve en fazla ${PAROLA_EN_COK_BAYT} UTF-8 baytı olmalı.`;
const TLS_BEKLEME_MS = 10_000;
const KIMLIK_BEKLEME_MS = 90_000;
const SOKET_YAZMA_SINIRI = 512 * 1024;
const KAYIT_ONAYI = "REGISTER_OK";
const GIRIS_ONAYI = "LOGIN_OK";
const KIMLIK_HATASI = "AUTH_ERROR|";
const KIMLIK_KAPANISI = "AUTH_CLOSE|";
const GIRIS_GEREKLI = "Önce giriş yapmalısın.";
const GECERSIZ_KIMLIK = "Kullanıcı adı veya parola hatalı.";
const KULLANICI_ADI_HATASI =
  "Kullanıcı adı 1–32 karakter olmalı, harf veya rakamla başlamalı ve yalnızca harf, rakam, nokta, tire ya da alt çizgi içermeli.";

/**
 * girdi, kullanıcıdan veya özel mesajın hedefinden alınan addır.
 * Adın başındaki ve sonundaki boşlukları atar. Geçerliyse NFC biçimini, geçersizse null döndürür.
 * NFC, eşdeğer Unicode gösterimlerini kullanıcı adı karşılaştırması için tek biçime getirir.
 */
function kullaniciAdiniDogrula(girdi) {
  const ad = (girdi ?? "").trim().normalize("NFC");
  const kural = /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]{0,31}$/u;
  return kural.test(ad) ? ad : null;
}

// Kimlik komutlarını sohbet satırlarından ayırır. JOIN, eski istemcileri reddetmek için ayrılmıştır.
function kimlikKomutunuAyir(satir) {
  const ayrac = satir.indexOf("|");
  if (ayrac === -1) return null;
  const komut = satir.slice(0, ayrac).toUpperCase();
  if (komut !== "LOGIN" && komut !== "REGISTER" && komut !== "JOIN") return null;
  return { komut, veri: satir.slice(ayrac + 1) };
}

// JSON kaçışları ayraçları, Unicode karakterleri ve satır sonlarını tek satırda korur.
function kimlikBilgileriniOku(veri) {
  let alanlar;
  try {
    alanlar = JSON.parse(veri);
  } catch {
    return null;
  }
  if (!Array.isArray(alanlar) || alanlar.length !== 2) return null;
  const [ad, parola] = alanlar;
  return typeof ad === "string" && typeof parola === "string" ? [ad, parola] : null;
}

function parolaGirdisiGecerliMi(parola) {
  return typeof parola === "string" && parola.length > 0 && parola.length <= PAROLA_EN_COK_BAYT
    && parola.isWellFormed() && Buffer.byteLength(parola, "utf8") <= PAROLA_EN_COK_BAYT;
}

// Kayıt ve parola değişimi Unicode kod noktalarını sayar. Giriş eski biçimleri de doğrulayabilir.
function yeniParolaGecerliMi(parola) {
  return parolaGirdisiGecerliMi(parola) && [...parola].length >= PAROLA_EN_AZ_KARAKTER;
}

// Yavaş bir alıcı için bekleyen yazılara yeni satırın UTF-8 boyutunu da dahil eder.
function soketeSatirYaz(socket, satir) {
  if (socket.destroyed || socket.writableEnded) return false;
  if (socket.writableLength + Buffer.byteLength(satir) + 1 > SOKET_YAZMA_SINIRI) {
    socket.destroy();
    return false;
  }
  socket.write(satir + "\n");
  return true;
}

/**
 * UTF-8 metin parçalarını alan bir soket veri işleyicisi döndürür.
 * sinir satırın bayt cinsinden üst sınırıdır ve eksik satırın tamponda büyümesini sınırlar.
 * satirGeldi her tam satırı alır. false dönerse satır işleme durur.
 * Bayt sınırı aşılırsa sinirAsildi çağrılır. buyukCerceve yalnızca belirtilen öneğin sınırını artırır.
 */
function satirOkuyucu(sinir, satirGeldi, sinirAsildi, buyukCerceve) {
  let tampon = "";
  let tamponBayt = 0;
  let durdu = false;

  return (veri) => {
    if (durdu) return;

    let baslangic = 0;
    while (baslangic < veri.length) {
      const yeniSatir = veri.indexOf("\n", baslangic);
      const parca = veri.slice(baslangic, yeniSatir === -1 ? veri.length : yeniSatir);
      const crVar = (parca || tampon).endsWith("\r");
      tamponBayt += Buffer.byteLength(parca);

      // CRLF bölündüğünde sondaki CR, sonraki parçaya kadar satır sonu olabilir.
      const satirSiniri = buyukCerceve && (buyukCerceve.etkin?.() ?? true)
        && (tampon.slice(0, buyukCerceve.onek.length) + parca.slice(0, buyukCerceve.onek.length)).startsWith(buyukCerceve.onek)
        ? buyukCerceve.sinir : sinir;
      if (tamponBayt - (crVar ? 1 : 0) > satirSiniri) {
        durdu = true;
        tampon = "";
        sinirAsildi();
        return;
      }

      // TCP bir bayt akışıdır. Eksik satırı sonraki veri olayına sakla.
      tampon += parca;
      if (yeniSatir === -1) return;

      const satir = crVar ? tampon.slice(0, -1) : tampon;
      tampon = "";
      tamponBayt = 0;
      if (satirGeldi(satir) === false) {
        durdu = true;
        return;
      }

      // Aynı parçada başka satırlar varsa onları sırayla işle.
      baslangic = yeniSatir + 1;
    }
  };
}

module.exports = {
  ISTEMCI_SATIR_SINIRI,
  SUNUCU_SATIR_SINIRI,
  PAROLA_EN_COK_BAYT,
  PAROLA_EN_AZ_KARAKTER,
  PAROLA_DEGISTIR_KOMUTU,
  YENI_PAROLA_HATASI,
  TLS_BEKLEME_MS,
  KIMLIK_BEKLEME_MS,
  KAYIT_ONAYI,
  GIRIS_ONAYI,
  KIMLIK_HATASI,
  KIMLIK_KAPANISI,
  GIRIS_GEREKLI,
  GECERSIZ_KIMLIK,
  KULLANICI_ADI_HATASI,
  kullaniciAdiniDogrula,
  kimlikKomutunuAyir,
  kimlikBilgileriniOku,
  parolaGirdisiGecerliMi,
  yeniParolaGecerliMi,
  soketeSatirYaz,
  satirOkuyucu,
};
