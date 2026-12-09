const {
  demetiDogrula, gecerliAd, gecerliGrup, gecerliYeniGrupAdi, GRUP_ADI_HATASI,
  mesajKimligiMi, paketiDogrula, parmakIziMi,
} = require("../e2e/kriptografi");
const { ALICI_SINIRI, cerceveYaz } = require("../e2e/tasima");
const { soketeSatirYaz } = require("../protocol");

function yanitYaz(socket, yanit) {
  if (!socket.destroyed && !socket.writableEnded) soketeSatirYaz(socket, cerceveYaz(yanit));
}

// Sunucu zarf imzalarını doğrular ve yönlendirir. Mesaj içeriğini açacak anahtarı yoktur.
function sifreliSohbetOlustur(depo, oturumlar, { gonderimSiniri } = {}) {
  async function uyeOlunanGrubuBul(ad, hedef) {
    if (!gecerliGrup(hedef)) throw new Error(GRUP_ADI_HATASI);
    const grup = await depo.grupUyeleri(hedef);
    if (!grup) throw new Error("Böyle bir grup bulunamadı.");
    if (!grup.uyeler.includes(ad)) throw new Error("Bu grubun üyesi değilsin.");
    return grup;
  }

  async function hedefleriBul(ad, tur, hedef) {
    let adlar;
    let surum = null;
    if (tur === "ozel" && gecerliAd(hedef)) {
      adlar = [hedef];
    } else if (tur === "yayin" && hedef === null) {
      const demetler = await depo.tumAnahtarlariBul(ad, ALICI_SINIRI);
      return { demetler, surum: null };
    } else if (tur === "grup") {
      const grup = await uyeOlunanGrubuBul(ad, hedef);
      adlar = grup.uyeler.filter((uye) => uye !== ad);
      surum = grup.surum;
    } else {
      throw new Error("Geçersiz mesaj hedefi.");
    }
    if (adlar.length > ALICI_SINIRI) throw new Error("Bu gönderim için alıcı sınırı aşıldı.");
    const demetler = await depo.anahtarlariBul(adlar);
    if (demetler.length !== adlar.length) throw new Error("Bir alıcının yayımlanmış açık anahtarı bulunamadı.");
    return { demetler, surum };
  }

  async function gonder(ad, tur, hedef, surum, paketler) {
    if (gonderimSiniri && !gonderimSiniri(ad)) {
      throw new Error("Çok hızlı mesaj gönderiyorsun. Kısa süre sonra tekrar dene.");
    }
    if (!Array.isArray(paketler) || !paketler.length || paketler.length > ALICI_SINIRI) {
      throw new Error("Geçersiz gönderim paketi.");
    }
    const [gonderen] = await depo.anahtarlariBul([ad]);
    const kaynak = demetiDogrula(gonderen);
    const alicilar = new Map();
    const kimlikler = new Set();
    for (const paket of paketler) {
      paketiDogrula(paket, kaynak);
      const [id, , alici, paketTuru, grup] = paket.h;
      if (kimlikler.has(id) || alicilar.has(alici) || paketTuru !== tur || grup !== (tur === "grup" ? hedef : null)
        || (tur === "ozel" && alici !== hedef)) throw new Error("Zarf yönlendirme bilgisi geçersiz.");
      kimlikler.add(id);
      alicilar.set(alici, paket.h[6]);
    }

    // Onay kaybolduysa aynı gönderim, üyelik daha sonra değişse bile yeniden eklenmez.
    if (await depo.kayitDurumu(ad, paketler)) return "Mesaj kabul edildi.";
    const hedefler = await hedefleriBul(ad, tur, hedef);
    const gecerliIzler = new Map(hedefler.demetler.map((demet) => [demet[0], demetiDogrula(demet).parmakIzi]));
    const uyumlu = tur === "yayin"
      ? surum === null && alicilar.size <= gecerliIzler.size
        && [...alicilar].every(([alici, iz]) => gecerliIzler.get(alici) === iz)
      : surum === hedefler.surum && gecerliIzler.size === alicilar.size
        && [...alicilar].every(([alici, iz]) => gecerliIzler.get(alici) === iz);
    if (!uyumlu) {
      throw new Error("Alıcılar veya açık anahtarlar değişti. Mesajı yeniden hazırla.");
    }
    await depo.ekle(paketler, tur === "grup" ? hedef : null, surum);
    for (const alici of alicilar.keys()) {
      const socket = oturumlar.get(alici);
      if (socket?.e2eHazir) yanitYaz(socket, ["bekleyen"]);
    }
    return "Mesaj kabul edildi.";
  }

  async function komutuIsle(ad, socket, komut, args) {
    if (komut === "anahtar-yayimla" && args.length === 1) {
      const demet = args[0];
      const kimlik = demetiDogrula(demet);
      if (kimlik.ad !== ad) throw new Error("Anahtar oturum sahibine ait değil.");
      if (!await depo.anahtarYayimla(ad, demet, kimlik.parmakIzi)) {
        throw new Error("Hesabın açık anahtarı değişmiş. Kayıtlı anahtar kasasını kullan.");
      }
      socket.e2eHazir = true;
      return kimlik.parmakIzi;
    }
    if (!socket.e2eHazir) throw new Error("Önce açık anahtarını yayımla.");
    if (komut === "anahtar-bul" && args.length === 1 && gecerliAd(args[0])) {
      return (await depo.anahtarlariBul(args))[0] ?? null;
    }
    if (komut === "hedefler" && args.length === 2) return hedefleriBul(ad, ...args);
    if ((komut === "yayin-alicilar" || komut === "kullanicilar") && args.length === 0) {
      const { demetler } = await hedefleriBul(ad, "yayin", null);
      return demetler.map((demet) => [demet[0], demet, Boolean(oturumlar.get(demet[0])?.e2eHazir)]);
    }
    if (komut === "tum-gruplar" && args.length === 0) {
      return depo.tumGruplariBul(ad);
    }
    if (komut === "gonder" && args.length === 4) return gonder(ad, ...args);
    if (komut === "gruplar" && args.length === 1 && (args[0] === null || gecerliGrup(args[0]))) {
      return depo.gruplariBul(ad, args[0]);
    }
    if (komut === "grup-uyeler" && args.length === 1) {
      // Açık anahtar yayımlamayan hesap da üye listesinde görünür.
      const { uyeler } = await uyeOlunanGrubuBul(ad, args[0]);
      const anahtarlar = new Map((await depo.anahtarlariBul(uyeler)).map((demet) => [demet[0], demet]));
      return uyeler.map((uye) => [uye, anahtarlar.get(uye) ?? null]);
    }
    if (komut === "grup" && args.length === 2 && ["olustur", "katil", "ayril"].includes(args[0])) {
      const [islem, grup] = args;
      const gecerli = islem === "olustur" ? gecerliYeniGrupAdi(grup) : gecerliGrup(grup);
      if (!gecerli) throw new Error(GRUP_ADI_HATASI);
      return depo.grupIsle(islem, grup, ad);
    }
    if (komut === "bekleyen" && args.length === 1 && typeof args[0] === "string" && /^(0|[1-9]\d{0,18})$/.test(args[0])
      && BigInt(args[0]) <= 9223372036854775807n) {
      return depo.getir(ad, args[0]);
    }
    if (komut === "teslim" && args.length === 2 && mesajKimligiMi(args[0]) && parmakIziMi(args[1])) {
      if (!await depo.onayla(ad, ...args)) throw new Error("Teslim onayı eşleşmedi.");
      return true;
    }
    throw new Error("Geçersiz şifreli komut.");
  }

  return async (ad, socket, [id, komut, ...args]) => {
    if (!Number.isSafeInteger(id) || id < 1 || typeof komut !== "string") {
      yanitYaz(socket, ["hata", 0, "Geçersiz şifreli komut."]);
      return;
    }
    try {
      const sonuc = await komutuIsle(ad, socket, komut, args);
      yanitYaz(socket, ["sonuc", id, sonuc]);
    } catch (hata) {
      const mesaj = hata.constructor === Error && !hata.code
        ? hata.message : "Şifreli işlem tamamlanamadı. Daha sonra tekrar dene.";
      yanitYaz(socket, ["hata", id, mesaj]);
    }
  };
}

module.exports = { sifreliSohbetOlustur };
