const {
  demetOlustur, demetiDogrula, mesajiAc, mesajiSifrele, paketHashi,
  parmakIziMi, mesajKimligiMi, MESAJ_BAYT_SINIRI, gecerliAd, gecerliGrup, gecerliYeniGrupAdi, GRUP_ADI_HATASI,
} = require("../e2e/kriptografi");
const { cerceveYaz, cerceveOku, SAYFA_SINIRI } = require("../e2e/tasima");
const { kullaniciAdiniDogrula } = require("../protocol");

function protokolOlustur(socket, yeniMesaj) {
  let sira = 0;
  const istekler = new Map();
  return {
    iste(komut, ...args) {
      if (socket.destroyed || socket.writableEnded) return Promise.reject(new Error("Bağlantı kapalı."));
      const id = ++sira;
      const cerceve = cerceveYaz([id, komut, ...args]);
      return new Promise((resolve, reject) => {
        const saat = setTimeout(() => {
          istekler.delete(id);
          reject(new Error("Sunucu yanıtı zaman aşımına uğradı."));
        }, 15_000);
        istekler.set(id, { resolve, reject, saat });
        socket.write(cerceve + "\n");
      });
    },
    oku(satir) {
      const cerceve = cerceveOku(satir);
      if (!cerceve) return false;
      const [tur, id, veri] = cerceve;
      if (tur === "bekleyen") yeniMesaj();
      const bekleyen = istekler.get(id);
      if (bekleyen && (tur === "sonuc" || tur === "hata")) {
        istekler.delete(id);
        clearTimeout(bekleyen.saat);
        if (tur === "sonuc") bekleyen.resolve(veri);
        else bekleyen.reject(new Error(typeof veri === "string" ? gorunurMetin(veri) : "Şifreli istek reddedildi."));
      }
      return true;
    },
    kapat() {
      for (const { reject, saat } of istekler.values()) {
        clearTimeout(saat);
        reject(new Error("Bağlantı kapalı."));
      }
      istekler.clear();
    },
  };
}

const gorunurMetin = (metin) => metin.replace(/[\p{Cc}\p{Cf}]/gu, (harf) => "\\u{" + harf.codePointAt(0).toString(16) + "}");

function satirBicimle([, ad, , tur, grup], metin) {
  const onek = tur === "ozel" ? "[Özel] " : tur === "grup" ? `[${gorunurMetin(grup)}] ` : "";
  return `${onek}${ad}: ${gorunurMetin(metin)}`;
}

// Tüm grup komutları tek ad argümanı alır. Eski adlar JSON tırnaklarıyla ayrıştırılır.
function grupKomutunuAyir(satir) {
  const komut = /^\/grup-(olustur|katil|ayril|uyeler|mesaj)(?=\s|$)/u.exec(satir);
  if (!komut) return null;

  const islem = komut[1];
  const girdi = satir.slice(komut[0].length).trimStart();
  const adParcasi = /^(?:"(?:[^"\\]|\\.)*"|[^\s"]+)(?=\s|$)/u.exec(girdi)?.[0];
  if (!adParcasi) throw new Error(GRUP_ADI_HATASI);
  const tirnakli = adParcasi.startsWith('"');
  let ad = adParcasi;
  if (tirnakli) {
    try {
      ad = JSON.parse(adParcasi);
    } catch {
      throw new Error(GRUP_ADI_HATASI);
    }
  }

  const metin = girdi.slice(adParcasi.length + 1);
  const eskiAd = tirnakli && islem !== "olustur" && gecerliGrup(ad);
  if ((!gecerliYeniGrupAdi(ad) && !eskiAd) || (islem !== "mesaj" && metin.trim())) {
    throw new Error(GRUP_ADI_HATASI);
  }
  return { islem, ad, metin };
}

function sifreliOturumOlustur({ ad, kasa, iste, yaz, sunucuBildirimi = yaz, uyar = yaz }) {
  const demet = demetOlustur(ad, kasa.kimlik);
  const yerel = demetiDogrula(demet);
  const uyarilar = new Set();
  let cekiliyor = null;
  let yenidenCek = false;
  let hazir = false;

  const kayitliIz = (hesap) => kasa.oku().guven.find(([ad]) => ad === hesap)?.[1];

  function guvenilirKimlik(bulunan) {
    const kimlik = demetiDogrula(bulunan);
    if (kimlik.ad === ad && kimlik.parmakIzi === yerel.parmakIzi) return kimlik;
    const pin = kayitliIz(kimlik.ad);

    if (pin !== kimlik.parmakIzi) {
      const yeni = `${kimlik.ad} → ${kimlik.parmakIzi}`;
      if (pin) throw new Error(`Anahtar değişikliği! ${yeni}. Önceki iz ${pin}. Ayrı kanaldan doğrula.`);
      throw new Error(`Onaysız anahtar ${yeni}. Ayrı kanaldan doğrulayıp /guven kullan.`);
    }
    return kimlik;
  }

  async function anahtarBul(hesap) {
    const anahtar = await iste("anahtar-bul", hesap);
    if (anahtar?.[0] !== hesap) throw new Error("Bu hesabın açık anahtarı bulunamadı.");
    return anahtar;
  }

  // Sunucu aday anahtarı verir, güven kararı kasada kayıtlı parmak izine dayanır.
  async function anahtarDurumu(hesap) {
    if (!hazir || !gecerliAd(hesap)) throw new Error("Geçerli bir kullanıcı adı gir.");
    const { parmakIzi: iz } = demetiDogrula(await anahtarBul(hesap));
    const onceki = kayitliIz(hesap) ?? null;
    return { iz, onceki, dogrulandi: onceki === iz };
  }

  async function anahtaraGuven(hesap, iz) {
    if (!parmakIziMi(iz)) throw new Error("Geçerli bir SHA-256 parmak izi gir.");
    if ((await anahtarDurumu(hesap)).iz !== iz) throw new Error("Parmak izi eşleşmiyor.");
    await kasa.guncelle((durum) => {
      durum.guven = durum.guven.filter(([ad]) => ad !== hesap);
      durum.guven.push([hesap, iz]);
    });
  }

  // Zarf doğrulanıp yerel kasaya yazılmadan sunucuya teslim onayı gitmez.
  async function teslimAl({ paket, hash }, anahtarlar) {
    if (!parmakIziMi(hash) || paketHashi(paket) !== hash) throw new Error("Mesaj hash'i uyuşmuyor.");
    const id = paket.h[0];
    const onceki = kasa.oku().gelen.find((kayit) => kayit.id === id);
    if (onceki) {
      if (onceki.hash !== hash) throw new Error("Teslim edilen mesaj kimliği farklı içerikle tekrarlandı.");
    } else {
      const ad = paket.h[1];
      if (!anahtarlar.has(ad)) anahtarlar.set(ad, await anahtarBul(ad));
      const kaynak = guvenilirKimlik(anahtarlar.get(ad));
      const metin = mesajiAc(paket, kaynak, yerel, kasa.kimlik);
      const satir = satirBicimle(paket.h, metin);
      await kasa.guncelle((durum) => durum.gelen.push({ id, hash, satir, zaman: Date.now() }));
      yaz(satir);
    }
    await iste("teslim", id, hash);
  }

  function bekleyenleriAl() {
    if (!hazir) return Promise.resolve();
    yenidenCek = true;
    if (cekiliyor) return cekiliyor;

    cekiliyor = (async () => {
      while (yenidenCek) {
        yenidenCek = false;
        let son = "0";
        do {
          const sayfa = await iste("bekleyen", son);
          if (!Array.isArray(sayfa?.paketler) || sayfa.paketler.length > SAYFA_SINIRI
            || (sayfa.sonraki !== null && (typeof sayfa.sonraki !== "string"
              || !/^[1-9]\d{0,18}$/.test(sayfa.sonraki) || BigInt(sayfa.sonraki) <= BigInt(son)))) {
            throw new Error("Geçersiz teslim sayfası.");
          }
          if (sayfa.bozuk) uyar("Bozuk bekleyen mesajlar teslim edilmedi.");
          const anahtarlar = new Map();
          for (const kayit of sayfa.paketler) {
            try {
              await teslimAl(kayit, anahtarlar);
            } catch (hata) {
              if (!uyarilar.has(hata.message)) {
                if (uyarilar.size >= 128) uyarilar.clear();
                uyarilar.add(hata.message);
                uyar("Teslim bekliyor. " + hata.message);
              }
            }
          }
          son = sayfa.sonraki;
        } while (son !== null);
      }
    })().finally(() => { cekiliyor = null; });
    return cekiliyor;
  }

  async function gidenKaydiGonder(giden) {
    const mesaj = await iste("gonder", giden.tur, giden.hedef, giden.surum, giden.paketler);
    await kasa.guncelle((durum) => {
      // Kuyruktan çıkış ve özel mesaj geçmişi aynı kasa yazımında güncellenir.
      if (giden.gecmiseAl && durum.giden.some(({ id }) => id === giden.id)) {
        (durum.gonderilen ??= []).push({
          id: giden.id, hedef: giden.hedef, metin: giden.metin, zaman: giden.zaman,
        });
      }
      durum.giden = durum.giden.filter(({ id }) => id !== giden.id);
    });
    return mesaj;
  }

  async function gidenleriGonder() {
    for (const giden of kasa.oku().giden) {
      try {
        await gidenKaydiGonder(giden);
      } catch (hata) {
        uyar(`Gönderim bekliyor (${giden.id}). ${hata.message}`);
      }
    }
  }

  async function sifreliGonder(tur, hedef, metin, gecmiseAl = false) {
    if (!metin.trim() || !metin.isWellFormed() || Buffer.byteLength(metin) > MESAJ_BAYT_SINIRI) {
      throw new Error(`Mesaj boş olamaz ve en fazla ${MESAJ_BAYT_SINIRI} UTF-8 baytı olabilir.`);
    }
    const { demetler, surum } = await iste("hedefler", tur, hedef);
    if (!demetler.length) return yaz("Uygun alıcı bulunamadı.");
    const hedefler = demetler.map(guvenilirKimlik);
    if (tur === "ozel" && (hedefler.length !== 1 || hedefler[0].ad !== hedef)) {
      throw new Error("Açık anahtar istenen alıcıya ait değil.");
    }
    const paketler = hedefler.map((alici) =>
      mesajiSifrele(metin, yerel, kasa.kimlik, alici, tur, tur === "grup" ? hedef : null));
    const giden = { id: paketler[0].h[0], tur, hedef, surum, paketler, metin };
    if (gecmiseAl) Object.assign(giden, { gecmiseAl: true, zaman: Date.now() });
    await kasa.guncelle((durum) => durum.giden.push(giden));
    try {
      await gidenKaydiGonder(giden);
    } catch (hata) {
      throw Object.assign(new Error(`Gönderim bekliyor (${giden.id}). ${hata.message}`), {
        kod: "GONDERIM_BEKLIYOR",
      });
    }
  }

  async function komut(satir) {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    if (satir === "/anahtar") return yaz(`Parmak izin ${yerel.parmakIzi}`);
    if (satir.startsWith("/anahtar ")) {
      const hedef = kullaniciAdiniDogrula(satir.slice(9));
      if (!hedef) throw new Error("Kullanım /anahtar kullanıcı");
      const { iz, onceki, dogrulandi } = await anahtarDurumu(hedef);
      const durum = dogrulandi ? "doğrulandı" : onceki ? "ANAHTAR DEĞİŞTİ" : "doğrulanmadı";
      return yaz(`${hedef} → ${iz} (${durum})`);
    }
    if (satir.startsWith("/guven ")) {
      const [girdi, iz, ...diger] = satir.slice(7).trim().split(/\s+/);
      const hedef = kullaniciAdiniDogrula(girdi);
      if (!hedef || !parmakIziMi(iz) || diger.length) throw new Error("Kullanım /guven kullanıcı parmak-izi");
      await anahtaraGuven(hedef, iz);
      yaz("Parmak izi kaydedildi.");
      return bekleyenleriAl();
    }
    if (satir === "/bekleyen") return bekleyenleriAl();
    if (satir === "/gecmis") {
      for (const { satir } of kasa.oku().gelen) if (satir !== undefined) yaz(satir);
      return;
    }
    if (satir === "/gecmis-temizle") {
      // Teslim kimlikleri, bağlantı sonrası tekrarları ayırt etmek için tutulur.
      await kasa.guncelle((durum) => {
        for (const kayit of durum.gelen) delete kayit.satir;
        delete durum.gonderilen;
      });
      return;
    }
    if (satir === "/giden") {
      for (const { id, metin } of kasa.oku().giden) yaz(`${id} ${gorunurMetin(metin)}`);
      return;
    }
    if (satir === "/giden-dene") return gidenleriGonder();
    if (satir.startsWith("/giden-sil ")) {
      const id = satir.slice(11).trim();
      if (!mesajKimligiMi(id)) throw new Error("Geçersiz gönderim kimliği.");
      await kasa.guncelle((durum) => { durum.giden = durum.giden.filter((giden) => giden.id !== id); });
      return;
    }
    const grupKomutu = grupKomutunuAyir(satir);
    if (grupKomutu) {
      const { islem, ad, metin } = grupKomutu;
      if (islem === "mesaj") return sifreliGonder("grup", ad, metin);
      if (islem === "uyeler") {
        const { demetler } = await iste("hedefler", "grup", ad);
        for (const demet of demetler) {
          const kimlik = demetiDogrula(demet);
          const pin = kayitliIz(kimlik.ad);
          yaz(`${kimlik.ad} → ${kimlik.parmakIzi} (${pin === kimlik.parmakIzi ? "doğrulandı" : pin ? "ANAHTAR DEĞİŞTİ" : "doğrulanmadı"})`);
        }
        return;
      }
      const yanit = await iste("grup", islem, ad);
      if (typeof yanit !== "string") throw new Error("Geçersiz grup bildirimi.");
      return sunucuBildirimi(yanit);
    }
    if (satir.startsWith("@")) {
      const [, girdi, metin] = /^@(\S+) (.*)$/u.exec(satir) ?? [];
      const hedef = kullaniciAdiniDogrula(girdi);
      if (!hedef || !metin) throw new Error("Kullanıcı bulunamadı veya mesaj boş.");
      return sifreliGonder("ozel", hedef, metin);
    }
    if (satir.trim()) return sifreliGonder("yayin", null, satir);
  }

  return {
    parmakIzi: yerel.parmakIzi,
    anahtarDurumu,
    anahtaraGuven,
    ozelGonder(hedef, metin) {
      if (!hazir || !gecerliAd(hedef) || hedef === ad || typeof metin !== "string") {
        throw new Error("Geçerli bir alıcı ve mesaj gir.");
      }
      return sifreliGonder("ozel", hedef, metin, true);
    },
    async baslat() {
      const iz = await iste("anahtar-yayimla", demet);
      if (iz !== yerel.parmakIzi) throw new Error("Sunucu yayımlanan anahtarı doğrulamadı.");
      hazir = true;
      yaz("Şifreli oturum hazır.");
      yaz(`Parmak izin ${yerel.parmakIzi}`);
      await gidenleriGonder();
      await bekleyenleriAl().catch(() => uyar("Bekleyen mesajlar alınamadı. Yeniden almayı dene."));
    },
    komut,
    bekleyenleriAl,
    async kapat() {
      hazir = false;
      yenidenCek = false;
      await cekiliyor?.catch(() => {});
    },
  };
}

module.exports = { protokolOlustur, sifreliOturumOlustur };
