const {
  demetOlustur, demetiDogrula, mesajiAc, mesajiSifrele, paketHashi,
  parmakIziMi, mesajKimligiMi, MESAJ_BAYT_SINIRI, gecerliAd, gecerliGrup, gecerliYeniGrupAdi, GRUP_ADI_HATASI,
} = require("../e2e/kriptografi");
const { cerceveYaz, cerceveOku, ALICI_SINIRI, SAYFA_SINIRI, GRUP_SAYFA_SINIRI } = require("../e2e/tasima");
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

  // İlk temasta (TOFU) şifrelemeye ve karantinaya izin verir; değişen anahtarı her durumda engeller.
  function kimlikCoz(bulunan) {
    const kimlik = demetiDogrula(bulunan);
    if (kimlik.ad === ad && kimlik.parmakIzi === yerel.parmakIzi) return { kimlik, dogrulandi: true };
    const pin = kayitliIz(kimlik.ad);
    if (pin && pin !== kimlik.parmakIzi) {
      throw new Error(`Anahtar değişikliği! ${kimlik.ad} → ${kimlik.parmakIzi}. Önceki iz ${pin}. Ayrı kanaldan doğrula.`);
    }
    return { kimlik, dogrulandi: pin === kimlik.parmakIzi };
  }

  async function anahtarBul(hesap) {
    const anahtar = await iste("anahtar-bul", hesap);
    if (anahtar?.[0] !== hesap) throw new Error("Bu hesabın açık anahtarı bulunamadı.");
    return anahtar;
  }

  function izDurumu(hesap, iz) {
    const onceki = kayitliIz(hesap) ?? null;
    return { iz, onceki, dogrulandi: iz !== null && (hesap === ad ? yerel.parmakIzi === iz : onceki === iz) };
  }

  // Sunucu aday anahtarı verir, güven kararı kasada kayıtlı parmak izine dayanır.
  async function anahtarDurumu(hesap) {
    if (!hazir || !gecerliAd(hesap)) throw new Error("Geçerli bir kullanıcı adı gir.");
    const { parmakIzi: iz } = demetiDogrula(await anahtarBul(hesap));
    return izDurumu(hesap, iz);
  }

  async function anahtaraGuven(hesap, iz) {
    if (!parmakIziMi(iz)) throw new Error("Geçerli bir SHA-256 parmak izi gir.");
    if ((await anahtarDurumu(hesap)).iz !== iz) throw new Error("Parmak izi eşleşmiyor.");
    await kasa.guncelle((durum) => {
      durum.guven = durum.guven.filter(([ad]) => ad !== hesap);
      durum.guven.push([hesap, iz]);
      for (const kayit of durum.gelen) {
        if (kayit.gonderen === hesap && kayit.gonderenIz === iz) {
          kayit.guven = "dogrulandi";
          kayit.goruldu = true;
        }
      }
    });
  }

  // Grup adının tam değeri kullanılır. Eski boşluklu adlar katılma ve ayrılmada geçerlidir.
  async function grupIsle(islem, grup) {
    if (!hazir || !["olustur", "katil", "ayril"].includes(islem)) throw new Error("Geçersiz grup işlemi.");
    if (!(islem === "olustur" ? gecerliYeniGrupAdi(grup) : gecerliGrup(grup))) throw new Error(GRUP_ADI_HATASI);
    const yanit = await iste("grup", islem, grup);
    if (typeof yanit !== "string") throw new Error("Geçersiz grup bildirimi.");
    return yanit;
  }

  function uyeleriCoz(uyeler, sinir) {
    if (!Array.isArray(uyeler) || uyeler.length > sinir) throw new Error("Geçersiz üye listesi.");
    return uyeler.map((uye) => {
      if (!Array.isArray(uye) || (uye.length !== 2 && uye.length !== 3) || !gecerliAd(uye[0])) {
        throw new Error("Geçersiz grup üyesi.");
      }
      const [hesap, demet, cevrimici] = uye;
      const kimlik = demet === null ? null : demetiDogrula(demet);
      if (kimlik && kimlik.ad !== hesap) throw new Error("Açık anahtar grup üyesine ait değil.");
      return { ad: hesap, cevrimici: Boolean(cevrimici), ...izDurumu(hesap, kimlik?.parmakIzi ?? null) };
    });
  }

  async function grupUyeleri(grup) {
    if (!hazir || !gecerliGrup(grup)) throw new Error(GRUP_ADI_HATASI);
    return uyeleriCoz(await iste("grup-uyeler", grup), ALICI_SINIRI + 1);
  }

  async function yayinAlicilari() {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    return uyeleriCoz(await iste("yayin-alicilar"), ALICI_SINIRI);
  }

  async function kullanicilariOku() {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    return uyeleriCoz(await iste("kullanicilar"), ALICI_SINIRI);
  }

  async function tumGruplariOku() {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    const gruplar = await iste("tum-gruplar");
    if (!Array.isArray(gruplar) || gruplar.length > GRUP_SAYFA_SINIRI) throw new Error("Geçersiz grup listesi.");
    return gruplar.map((kayit) => {
      if (!kayit || !gecerliGrup(kayit.ad) || !Number.isInteger(kayit.uyeSayisi) || typeof kayit.uye !== "boolean") {
        throw new Error("Geçersiz grup listesi.");
      }
      return { ad: kayit.ad, uyeSayisi: kayit.uyeSayisi, uye: kayit.uye };
    });
  }

  // İstemci yalnızca kendi üyeliklerini ister ve ilerlemeyen bir sayfayı reddeder.
  async function gruplariOku() {
    const gruplar = new Set();
    let onceki = null;
    let sayfa;
    do {
      sayfa = await iste("gruplar", onceki);
      if (!Array.isArray(sayfa) || sayfa.length > GRUP_SAYFA_SINIRI) throw new Error("Geçersiz grup listesi.");
      for (const grup of sayfa) {
        if (!gecerliGrup(grup) || gruplar.has(grup)) {
          throw new Error("Geçersiz grup listesi.");
        }
        gruplar.add(grup);
      }
      onceki = sayfa.at(-1);
    } while (sayfa.length === GRUP_SAYFA_SINIRI);
    return [...gruplar];
  }

  // Zarf doğrulanıp yerel kasaya yazılmadan sunucuya teslim onayı gitmez.
  async function teslimAl({ paket, hash }, anahtarlar) {
    if (!parmakIziMi(hash) || paketHashi(paket) !== hash) throw new Error("Mesaj hash'i uyuşmuyor.");
    const id = paket.h[0];
    const onceki = kasa.oku().gelen.find((kayit) => kayit.id === id);
    if (onceki) {
      if (onceki.hash !== hash) throw new Error("Teslim edilen mesaj kimliği farklı içerikle tekrarlandı.");
      await kasa.esitle?.();
    } else {
      const ad = paket.h[1];
      if (!anahtarlar.has(ad)) anahtarlar.set(ad, await anahtarBul(ad));
      const { kimlik: kaynak, dogrulandi } = kimlikCoz(anahtarlar.get(ad));
      const metin = mesajiAc(paket, kaynak, yerel, kasa.kimlik);
      const satir = satirBicimle(paket.h, metin);
      const [, gonderen, , tur, grup] = paket.h;
      const zaman = Number.isSafeInteger(paket.h[8]) ? paket.h[8] : Date.now();
      const hedef = tur === "grup" ? grup : tur === "ozel" ? gonderen : null;
      const guven = dogrulandi ? "dogrulandi" : "dogrulanmamis";
      await kasa.guncelle((durum) => durum.gelen.push({
        id, hash, satir, metin, zaman, tur, hedef, gonderen, gonderenIz: kaynak.parmakIzi, guven, goruldu: dogrulandi,
      }));
      if (dogrulandi) yaz(satir);
      else uyar(`[Doğrulanmamış] ${gonderen} mesaj gönderdi (${id}). /mesaj-gor ${id} veya /guven ${gonderen} ${kaynak.parmakIzi}`);
    }
    await iste("teslim", id, hash);
  }

  async function mesajiGoster(id) {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    if (!mesajKimligiMi(id)) throw new Error("Geçersiz mesaj kimliği.");
    let bulunan = null;
    await kasa.guncelle((durum) => {
      const kayit = durum.gelen.find((oge) => oge.id === id);
      if (!kayit) throw new Error("Mesaj kasada bulunamadı.");
      kayit.goruldu = true;
      bulunan = { ...kayit };
    });
    return bulunan;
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
          if (sayfa.bozuk && !uyarilar.has("bozuk")) {
            if (uyarilar.size >= 128) uyarilar.clear();
            uyarilar.add("bozuk");
            uyar("Bozuk bekleyen mesajlar teslim edilmedi.");
          }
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
      // Kuyruktan çıkış ve web mesaj geçmişi aynı kasa yazımında güncellenir.
      if (giden.gecmiseAl && durum.giden.some(({ id }) => id === giden.id)) {
        (durum.gonderilen ??= []).push({
          id: giden.id, tur: giden.tur, hedef: giden.hedef, metin: giden.metin, zaman: giden.zaman,
          hash: giden.hash, aliciSayisi: giden.aliciSayisi, dogrulanmamis: giden.dogrulanmamis,
          aliciZarflari: giden.aliciZarflari,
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
    if (!demetler.length) return { aliciSayisi: 0, dogrulanmamis: [] };
    const cozulmus = demetler.map(kimlikCoz);
    const hedefler = cozulmus.map(({ kimlik }) => kimlik);
    const dogrulanmamis = cozulmus.filter(({ dogrulandi }) => !dogrulandi).map(({ kimlik }) => kimlik.ad);
    if (tur === "ozel" && (hedefler.length !== 1 || hedefler[0].ad !== hedef)) {
      throw new Error("Açık anahtar istenen alıcıya ait değil.");
    }
    const paketler = hedefler.map((alici) =>
      mesajiSifrele(metin, yerel, kasa.kimlik, alici, tur, tur === "grup" ? hedef : null));
    const aliciZarflari = paketler.map((p) => ({ alici: p.h[2], id: p.h[0], hash: paketHashi(p) }));
    const giden = {
      id: paketler[0].h[0], tur, hedef, surum, paketler, metin,
      hash: paketHashi(paketler[0]), aliciSayisi: paketler.length, dogrulanmamis, aliciZarflari,
    };
    if (gecmiseAl) Object.assign(giden, { gecmiseAl: true, zaman: Date.now() });
    await kasa.guncelle((durum) => durum.giden.push(giden));
    try {
      await gidenKaydiGonder(giden);
    } catch (hata) {
      throw Object.assign(new Error(`Gönderim bekliyor (${giden.id}). ${hata.message}`), {
        kod: "GONDERIM_BEKLIYOR",
        neden: hata.message,
      });
    }
    return { aliciSayisi: paketler.length, dogrulanmamis };
  }

  async function terminalGonder(tur, hedef, metin) {
    const sonuc = await sifreliGonder(tur, hedef, metin);
    if (!sonuc.aliciSayisi) yaz("Uygun alıcı bulunamadı.");
    else if (sonuc.dogrulanmamis?.length) {
      uyar("Not: Doğrulanmamış anahtarla şifrelendi: " + sonuc.dogrulanmamis.join(", "));
    }
  }

  async function gideniTekrarDene(id) {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    if (id !== undefined) {
      if (!mesajKimligiMi(id)) throw new Error("Geçersiz gönderim kimliği.");
      const giden = kasa.oku().giden.find((kayit) => kayit.id === id);
      if (!giden) throw new Error("Bekleyen gönderim bulunamadı.");
      await gidenKaydiGonder(giden);
      return true;
    }
    await gidenleriGonder();
    return true;
  }

  async function gideniSil(id) {
    if (!hazir) throw new Error("Anahtar kasası henüz hazır değil.");
    if (!mesajKimligiMi(id)) throw new Error("Geçersiz gönderim kimliği.");
    let silindi = false;
    await kasa.guncelle((durum) => {
      const onceki = durum.giden.length;
      durum.giden = durum.giden.filter((giden) => giden.id !== id);
      silindi = durum.giden.length !== onceki;
    });
    if (!silindi) throw new Error("Bekleyen gönderim bulunamadı.");
    return true;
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
      for (const kayit of kasa.oku().gelen) {
        if (kayit.guven === "dogrulanmamis" && kayit.goruldu === false) {
          yaz(`[Doğrulanmamış] ${kayit.gonderen ?? "Bilinmeyen"} mesaj gönderdi (${kayit.id}). /mesaj-gor ${kayit.id}`);
        } else if (kayit.satir !== undefined) {
          yaz(kayit.satir);
        }
      }
      return;
    }
    if (satir === "/gecmis-temizle") {
      // Teslim kimlikleri, bağlantı sonrası tekrarları ayırt etmek için tutulur.
      await kasa.guncelle((durum) => {
        durum.gelen = durum.gelen.map(({ id, hash, zaman }) => ({ id, hash, zaman }));
        delete durum.gonderilen;
      });
      return;
    }
    if (satir === "/giden") {
      for (const { id, metin } of kasa.oku().giden) yaz(`${id} ${gorunurMetin(metin)}`);
      return;
    }
    if (satir === "/giden-dene") return gidenleriGonder();
    if (satir === "/yardim") {
      yaz("Komutlar: @kullanici metin, /anahtar [kullanici], /guven kullanici iz, /kisiler, /tum-gruplar, /gruplar, /grup-olustur, /grup-katil, /grup-ayril, /grup-uyeler, /grup-mesaj, /mesaj-gor id, /bekleyen, /gecmis, /gecmis-temizle, /giden, /giden-dene, /giden-sil id");
      return;
    }
    if (satir === "/gruplar") {
      const liste = await gruplariOku();
      yaz(liste.length ? "Grupların: " + liste.join(", ") : "Üye olduğun grup yok.");
      return;
    }
    if (satir === "/tum-gruplar") {
      const liste = await tumGruplariOku();
      if (!liste.length) return yaz("Henüz oluşturulmuş grup yok.");
      for (const g of liste) yaz(`${g.ad} (${g.uyeSayisi} üye · ${g.uye ? "üyesin" : "katılabilirsin"})`);
      return;
    }
    if (satir === "/kisiler") {
      const liste = await kullanicilariOku();
      if (!liste.length) return yaz("Kayıtlı başka kullanıcı yok.");
      for (const k of liste) {
        const guven = k.dogrulandi ? "doğrulandı" : k.onceki ? "ANAHTAR DEĞİŞTİ" : "doğrulanmadı";
        yaz(`${k.ad} [${k.cevrimici ? "çevrimiçi" : "çevrimdışı"} · ${guven}] → ${k.iz ?? "-"}`);
      }
      return;
    }
    if (satir.startsWith("/mesaj-gor ")) {
      const kayit = await mesajiGoster(satir.slice(11).trim());
      yaz(`[Doğrulanmamış] ${kayit.satir}`);
      return;
    }
    if (satir.startsWith("/giden-sil ")) {
      await gideniSil(satir.slice(11).trim());
      return;
    }
    const grupKomutu = grupKomutunuAyir(satir);
    if (grupKomutu) {
      const { islem, ad: grup, metin } = grupKomutu;
      if (islem === "mesaj") return terminalGonder("grup", grup, metin);
      if (islem === "uyeler") {
        const uyeler = await grupUyeleri(grup);
        const sirali = [...uyeler.filter((u) => u.ad !== ad), ...uyeler.filter((u) => u.ad === ad)];
        for (const uye of sirali) {
          const durum = uye.ad === ad ? "sen"
            : !uye.iz ? "anahtar yok"
              : uye.dogrulandi ? "doğrulandı" : uye.onceki ? "ANAHTAR DEĞİŞTİ" : "doğrulanmadı";
          yaz(`${uye.ad} → ${uye.iz ?? "-"} (${durum})`);
        }
        return;
      }
      return sunucuBildirimi(await grupIsle(islem, grup));
    }
    if (satir.startsWith("/")) {
      throw new Error("Bilinmeyen komut. Komutları görmek için /yardim yaz.");
    }
    if (satir.startsWith("@")) {
      const [, girdi, metin] = /^@(\S+) (.*)$/u.exec(satir) ?? [];
      const hedef = kullaniciAdiniDogrula(girdi);
      if (!hedef || !metin) throw new Error("Kullanıcı bulunamadı veya mesaj boş.");
      return terminalGonder("ozel", hedef, metin);
    }
    if (satir.trim()) return terminalGonder("yayin", null, satir);
  }

  return {
    parmakIzi: yerel.parmakIzi,
    anahtarDurumu,
    anahtaraGuven,
    grupIsle,
    grupUyeleri,
    yayinAlicilari,
    kullanicilariOku,
    tumGruplariOku,
    gruplariOku,
    mesajiGoster,
    gideniTekrarDene,
    gideniSil,
    mesajGonder(tur, hedef, metin) {
      const gecerli = tur === "ozel" ? gecerliAd(hedef) && hedef !== ad
        : tur === "grup" ? gecerliGrup(hedef) : tur === "yayin" && hedef === null;
      if (!hazir || !gecerli || typeof metin !== "string") throw new Error("Geçerli bir alıcı ve mesaj gir.");
      return sifreliGonder(tur, hedef, metin, true);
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
