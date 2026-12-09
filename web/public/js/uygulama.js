import { apiIstemcisiOlustur } from "./api.js";
import { denetciyiCiz } from "./denetci.js";
import {
  MESAJ_BAYT_SINIRI,
  basHarf,
  kayitParolasiniDenetle,
  kisaZamanBicimle,
  parmakIziGrupla,
  parolaDegisiminiDenetle,
  saatBicimle,
  tarihAyraciEtiketi,
  utf8BaytSayisi,
} from "./dogrulama.js";

const bul = (id) => document.getElementById(id);
const istemci = apiIstemcisiOlustur();
const { api } = istemci;

let gorunum = { durum: "giris" };
let komut = "giris";
let kenarSekmesi = "sohbetler";
let secili = null;
let seciliMesaj = null;
let seciliAnahtar = null;
let seciliUyeler = null;
let tumGruplar = [];
let tumKisiler = [];
let izHesabi = null;
let uyelereDon = false;
let yeniIslem = "ozel";
let mesajlar = [];
let once = null;
let eskiSayfaAcildi = false;
let mesajSurumu = -1;
let islemNesli = 0;
let islemde = false;
let yenileniyor = false;
let bagli = false;
let sonEtkinlik = -Infinity;
let sonYenile = -Infinity;
let etkinlikIstegi;
let denetciAcik = true;
const okunmamislar = new Map();
const oncekiSonMesaj = new Map();

const sohbetKimligi = ({ tur, ad }) => tur + ":" + (ad ?? "");
const sohbetAdi = ({ tur, ad }) => (tur === "yayin" ? "Herkese mesaj" : ad);
const oturumAktifMi = () => Boolean(istemci.csrf) && ["kasa", "sohbet"].includes(gorunum.durum);

function bildir(id, metin, hata = false) {
  const alan = bul(id);
  if (alan.textContent !== (metin ?? "")) alan.textContent = metin ?? "";
  alan.hidden = !metin;
  alan.classList.toggle("hata", hata);
}

function temaUygula(koyu) {
  document.documentElement.dataset.tema = koyu ? "koyu" : "acik";
  bul("tema-dugme").textContent = koyu ? "Açık tema" : "Koyu tema";
}

function denetciGorunumunuGuncelle() {
  bul("sohbet").classList.toggle("denetci-kapali", !denetciAcik);
  bul("denetci-dugme").setAttribute("aria-pressed", String(denetciAcik));
}

function sekmeBasliginiGuncelle() {
  let toplam = 0;
  for (const sayi of okunmamislar.values()) toplam += sayi;
  document.title = toplam > 0 ? `(${toplam}) Güvenli Mesajlaşma · BSM451` : "Güvenli Mesajlaşma · BSM451";
}

function avatarCiz(avatar, sohbet) {
  avatar.classList.toggle("kilit", !sohbet);
  avatar.classList.toggle("avatar-grup", sohbet?.tur === "grup");
  avatar.classList.toggle("avatar-yayin", sohbet?.tur === "yayin");
  avatar.textContent = sohbet?.tur === "grup" ? "#" : sohbet?.tur === "yayin" ? "◎" : basHarf(sohbet?.ad);
}

function mesajYazilabilir() {
  if (!secili) return false;
  if (secili.tur === "ozel" && seciliAnahtar?.onceki && !seciliAnahtar?.dogrulandi) return false;
  if (secili.tur === "grup" && seciliUyeler?.some((u) => u.onceki && !u.dogrulandi)) return false;
  return true;
}

function denetciyiYenile() {
  denetciyiCiz({
    kapsayici: bul("denetci-icerik"),
    secili,
    seciliMesaj,
    seciliAnahtar,
    seciliUyeler,
    kendiAd: gorunum.ad,
    kendiIz: gorunum.iz,
  });
}

function mesajBasligiCiz() {
  const secildi = Boolean(secili);
  bul("sohbet").classList.toggle("kisi-acik", secildi);
  bul("sohbet-bos").hidden = secildi;
  bul("mesaj-alani").hidden = !secildi;
  bul("mesaj-form").hidden = !secildi;
  bul("mesaj-arama").hidden = !secildi;
  bul("hedef-ad").textContent = secildi ? sohbetAdi(secili) : "Mesajlar";
  avatarCiz(bul("hedef-avatar"), secili);
  bul("hedef-iz").hidden = secili?.tur !== "ozel";
  bul("grup-uyeleri").hidden = secili?.tur !== "grup";
  bul("yayin-alicilar").hidden = secili?.tur !== "yayin";
  bul("hedef-iz").textContent = seciliAnahtar?.dogrulandi ? "Parmak izi" : "Parmak izini doğrula";

  let alt = "Uçtan uca şifreli";
  if (secili?.tur === "grup") alt = seciliUyeler ? `Grup · ${seciliUyeler.length} üye` : "Grup sohbeti";
  if (secili?.tur === "yayin") alt = "Tüm kayıtlı kullanıcılara (çevrimiçi ve çevrimdışı) şifreli gönderilir";
  if (secili?.tur === "ozel") {
    alt = seciliAnahtar?.dogrulandi ? "Parmak izi doğrulandı"
      : seciliAnahtar?.onceki ? "ANAHTAR DEĞİŞTİ · Gönderim durduruldu" : "İlk temas (TOFU) · Doğrulanmadı";
  }
  bul("hedef-alt").textContent = alt;
  const hazir = mesajYazilabilir();
  bul("mesaj").disabled = !hazir;
  bul("mesaj").placeholder = hazir
    ? "Mesaj yaz…"
    : "Anahtar değişikliği tespit edildi — önce parmak izini doğrula";
  bul("mesaj-form").querySelector("button").disabled = !hazir || islemde;
  denetciyiYenile();
}

function kenarSekmesiniCiz() {
  for (const btn of bul("kenar-sekmeler").children) {
    btn.setAttribute("aria-pressed", String(btn.dataset.sekme === kenarSekmesi));
  }
  const liste = bul("sohbet-listesi");
  const aranan = bul("kenar-arama").value.trim().toLocaleLowerCase("tr");
  const parca = document.createDocumentFragment();

  if (kenarSekmesi === "sohbetler") {
    const sohbetler = [...(gorunum.sohbetler ?? [])];
    const seciliKimlik = secili && sohbetKimligi(secili);
    if (secili?.tur === "ozel" && !sohbetler.some((s) => sohbetKimligi(s) === seciliKimlik)) sohbetler.unshift(secili);
    let adet = 0;
    for (const [tur, baslik] of [["yayin", null], ["grup", "Gruplar"], ["ozel", "Birebir"]]) {
      const kategori = sohbetler.filter((s) => s.tur === tur && (!aranan || sohbetAdi(s).toLocaleLowerCase("tr").includes(aranan)));
      if (!kategori.length) continue;
      if (baslik) {
        const etiket = document.createElement("h3");
        etiket.className = "sohbet-kategori";
        etiket.textContent = baslik;
        parca.append(etiket);
      }
      for (const sohbet of kategori) {
        adet++;
        const kimlik = sohbetKimligi(sohbet);
        const dugme = document.createElement("button");
        dugme.type = "button";
        dugme.className = "sohbet-kisi";
        dugme.dataset.ad = sohbet.ad ?? "";
        dugme.dataset.tur = tur;
        dugme.dataset.kimlik = kimlik;
        if (kimlik === seciliKimlik) dugme.setAttribute("aria-current", "true");

        const avatar = document.createElement("span");
        avatar.className = "avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatarCiz(avatar, sohbet);

        const metin = document.createElement("span");
        const ad = document.createElement("strong");
        ad.textContent = sohbetAdi(sohbet);
        const onizleme = document.createElement("span");
        onizleme.className = "onizleme";
        onizleme.dir = "auto";
        onizleme.textContent = sohbet.son ?? (tur === "yayin" ? "Tüm kullanıcılara" : tur === "grup" ? "Grup sohbeti" : "Birebir sohbet");
        metin.append(ad, onizleme);

        const meta = document.createElement("span");
        meta.className = "sohbet-meta";
        if (sohbet.zaman) {
          const z = document.createElement("span");
          z.textContent = kisaZamanBicimle(sohbet.zaman);
          meta.append(z);
        }
        const okunmamis = okunmamislar.get(kimlik) ?? 0;
        if (okunmamis > 0) {
          const rozet = document.createElement("span");
          rozet.className = "sayac-rozet";
          rozet.textContent = String(okunmamis);
          meta.append(rozet);
        } else if (sohbet.gizliSayisi > 0) {
          const rozet = document.createElement("span");
          rozet.className = "sayac-rozet gizli-rozet";
          rozet.textContent = String(sohbet.gizliSayisi);
          rozet.title = "Doğrulanmamış bekleyen mesaj";
          meta.append(rozet);
        }

        dugme.append(avatar, metin, meta);
        parca.append(dugme);
      }
    }
    liste.replaceChildren(parca);
    bul("liste-bos").hidden = adet > 0;
    return;
  }

  if (kenarSekmesi === "gruplar") {
    const suzulen = tumGruplar.filter((g) => !aranan || g.ad.toLocaleLowerCase("tr").includes(aranan));
    for (const g of suzulen) {
      const kart = document.createElement("div");
      kart.className = "kesif-kart";
      const bilgi = document.createElement("div");
      bilgi.className = "kesif-bilgi";
      const ad = document.createElement("strong");
      ad.textContent = `# ${g.ad}`;
      const alt = document.createElement("small");
      alt.textContent = `${g.uyeSayisi} üye · ${g.uye ? "Üyesin" : "Katılabilirsin"}`;
      bilgi.append(ad, alt);

      const islem = document.createElement("div");
      islem.className = "kesif-islem";
      if (g.uye) {
        const ac = document.createElement("button");
        ac.type = "button";
        ac.className = "mini-dugme";
        ac.dataset.grupAc = g.ad;
        ac.textContent = "Aç";
        const ayril = document.createElement("button");
        ayril.type = "button";
        ayril.className = "mini-dugme";
        ayril.dataset.grupAyril = g.ad;
        ayril.textContent = "Ayrıl";
        islem.append(ac, ayril);
      } else {
        const katil = document.createElement("button");
        katil.type = "button";
        katil.className = "mini-dugme";
        katil.dataset.grupKatil = g.ad;
        katil.textContent = "Katıl";
        islem.append(katil);
      }
      kart.append(bilgi, islem);
      parca.append(kart);
    }
    liste.replaceChildren(parca);
    bul("liste-bos").hidden = suzulen.length > 0;
    return;
  }

  const suzulen = tumKisiler.filter((k) => !aranan || k.ad.toLocaleLowerCase("tr").includes(aranan));
  for (const k of suzulen) {
    const kart = document.createElement("div");
    kart.className = "kesif-kart";
    const bilgi = document.createElement("div");
    bilgi.className = "kesif-bilgi";
    const ad = document.createElement("strong");
    const nokta = document.createElement("span");
    nokta.className = k.cevrimici ? "cevrim-nokta aktif" : "cevrim-nokta";
    ad.append(nokta, document.createTextNode(k.ad));
    const alt = document.createElement("small");
    alt.textContent = `${k.cevrimici ? "Çevrimiçi" : "Çevrimdışı"} · ${k.dogrulandi ? "Doğrulandı" : k.onceki ? "Anahtar değişti" : "Doğrulanmadı"}`;
    bilgi.append(ad, alt);

    const islem = document.createElement("div");
    islem.className = "kesif-islem";
    const yazBtn = document.createElement("button");
    yazBtn.type = "button";
    yazBtn.className = "mini-dugme";
    yazBtn.dataset.kisiAc = k.ad;
    yazBtn.textContent = "Sohbet";
    islem.append(yazBtn);
    if (k.iz && !k.dogrulandi) {
      const dogrula = document.createElement("button");
      dogrula.type = "button";
      dogrula.className = "mini-dugme";
      dogrula.dataset.kisiDogrula = k.ad;
      dogrula.textContent = "Doğrula";
      islem.append(dogrula);
    }
    kart.append(bilgi, islem);
    parca.append(kart);
  }
  liste.replaceChildren(parca);
  bul("liste-bos").hidden = suzulen.length > 0;
}

function mesajlariCiz(eski = false) {
  const alan = bul("mesaj-alani");
  const altBosluk = alan.scrollHeight - alan.clientHeight - alan.scrollTop;
  const oncekiYukseklik = alan.scrollHeight;
  const liste = bul("mesaj-listesi");
  const aranan = bul("mesaj-arama").value.trim().toLocaleLowerCase("tr");
  const gorunenler = aranan
    ? mesajlar.filter((m) => (m.metin ?? "").toLocaleLowerCase("tr").includes(aranan) || (m.gonderen ?? "").toLocaleLowerCase("tr").includes(aranan))
    : mesajlar;

  const parca = document.createDocumentFragment();
  bul("daha-eski").hidden = once === null;
  bul("mesaj-bos").hidden = gorunenler.length > 0;
  let sonTarih = "";

  for (const kayit of gorunenler) {
    const etiket = tarihAyraciEtiketi(kayit.zaman);
    if (etiket && etiket !== sonTarih) {
      sonTarih = etiket;
      const ayirici = document.createElement("li");
      ayirici.className = "tarih-ayraci";
      ayirici.textContent = etiket;
      parca.append(ayirici);
    }

    const { id, metin, gizli, guven, zaman, giden, bekliyor, gonderen } = kayit;
    const balon = document.createElement("li");
    balon.className = giden ? "balon giden" : gizli ? "balon karantina-kart" : "balon";
    if (seciliMesaj?.id === id) balon.classList.add("secili-balon");
    balon.dataset.mesajId = id ?? "";

    if (!giden && secili?.tur !== "ozel" && gonderen) {
      const ad = document.createElement("strong");
      ad.className = "balon-gonderen";
      ad.textContent = gonderen;
      balon.append(ad);
    }

    if (gizli) {
      const uyari = document.createElement("p");
      uyari.className = "karantina-uyari";
      uyari.textContent = `Doğrulanmamış gönderen (${gonderen}) — Parmak izi henüz doğrulanmadı.`;
      balon.append(uyari);
      const islemler = document.createElement("div");
      islemler.className = "balon-islem";
      const gor = document.createElement("button");
      gor.type = "button";
      gor.className = "sinirli";
      gor.dataset.mesajGor = id;
      gor.textContent = "Mesajı gör";
      const dogrula = document.createElement("button");
      dogrula.type = "button";
      dogrula.className = "sinirli";
      dogrula.dataset.mesajDogrula = gonderen;
      dogrula.textContent = "Doğrula";
      islemler.append(gor, dogrula);
      balon.append(islemler);
    } else {
      const yazi = document.createElement("p");
      yazi.dir = "auto";
      // Şifresi açılan kullanıcı metni HTML olarak yorumlanmaz.
      yazi.textContent = metin ?? "";
      balon.append(yazi);
    }

    const ayrinti = document.createElement("small");
    if (guven === "dogrulanmamis" && !gizli) {
      const tofu = document.createElement("span");
      tofu.className = "tofu-etiket";
      tofu.textContent = "Doğrulanmamış";
      ayrinti.append(tofu);
    }
    const zamanMetni = [saatBicimle(zaman), bekliyor ? "Gönderim bekliyor" : ""].filter(Boolean).join(" · ");
    if (zamanMetni) ayrinti.append(document.createTextNode(zamanMetni));
    if (ayrinti.childNodes.length) balon.append(ayrinti);

    if (bekliyor && id) {
      const islemler = document.createElement("div");
      islemler.className = "balon-islem";
      const dene = document.createElement("button");
      dene.type = "button";
      dene.className = "metin-dugme";
      dene.dataset.gidenDene = id;
      dene.textContent = "Tekrar dene";
      const sil = document.createElement("button");
      sil.type = "button";
      sil.className = "metin-dugme ayril";
      sil.dataset.gidenSil = id;
      sil.textContent = "Sil";
      islemler.append(dene, sil);
      balon.append(islemler);
    }

    parca.append(balon);
  }
  liste.replaceChildren(parca);
  if (eski) alan.scrollTop += alan.scrollHeight - oncekiYukseklik;
  else if (altBosluk < 120) alan.scrollTop = alan.scrollHeight;
}

async function gecmisiYukle(eski = false) {
  const sohbet = secili;
  if (!sohbet || (eski && once === null)) return;
  const surum = gorunum.surum;
  const sorgu = new URLSearchParams({ tur: sohbet.tur });
  if (sohbet.ad !== null) sorgu.set("ad", sohbet.ad);
  if (eski) sorgu.set("once", once);
  const sonuc = await api("gecmis?" + sorgu);
  if (secili !== sohbet || gorunum.durum !== "sohbet") return;
  const gelenIdler = new Set(sonuc.mesajlar.map(({ id }) => id));
  const kalanlar = mesajlar.filter(({ id }) => !gelenIdler.has(id));
  mesajlar = eski ? [...sonuc.mesajlar, ...kalanlar] : [...kalanlar, ...sonuc.mesajlar];
  if (seciliMesaj) seciliMesaj = mesajlar.find((m) => m.id === seciliMesaj.id) ?? seciliMesaj;
  if (eski || !eskiSayfaAcildi) once = sonuc.once;
  if (eski) eskiSayfaAcildi = true;
  else {
    mesajSurumu = surum;
    const kimlik = sohbetKimligi(sohbet);
    okunmamislar.delete(kimlik);
    sekmeBasliginiGuncelle();
  }
  mesajlariCiz(eski);
  denetciyiYenile();
}

function secimiTemizle() {
  secili = seciliMesaj = seciliAnahtar = seciliUyeler = once = null;
  eskiSayfaAcildi = false;
  mesajSurumu = -1;
  mesajlar = [];
  bul("mesaj").value = "";
  bul("mesaj").style.height = "";
  bul("mesaj-arama").value = "";
  baytSayaciniGuncelle();
  bul("mesaj-listesi").replaceChildren();
  mesajBasligiCiz();
}

function baytSayaciniGuncelle() {
  const alan = bul("mesaj");
  alan.style.height = "auto";
  alan.style.height = Math.min(alan.scrollHeight, 130) + "px";
  const sayi = utf8BaytSayisi(alan.value);
  const sayac = bul("bayt-sayaci");
  sayac.textContent = `${sayi} / ${MESAJ_BAYT_SINIRI} B`;
  sayac.classList.toggle("sinirda", sayi > MESAJ_BAYT_SINIRI - 256);
}

function oturumUyarisiCiz() {
  bul("oturum-uyarisi").hidden = !oturumAktifMi() || !(gorunum.kalanMs <= 120_000);
}

function etkinlikBildir() {
  if (etkinlikIstegi) return etkinlikIstegi;
  const belirtec = istemci.csrf;
  sonEtkinlik = performance.now();
  etkinlikIstegi = api("etkinlik", {}).then(({ kalanMs }) => {
    if (istemci.csrf === belirtec && oturumAktifMi()) {
      gorunum.kalanMs = kalanMs;
      oturumUyarisiCiz();
    }
  }).finally(() => { etkinlikIstegi = undefined; });
  return etkinlikIstegi;
}

function okunmamislariHesapla(yeni) {
  const seciliKimlik = secili && sohbetKimligi(secili);
  for (const sohbet of yeni.sohbetler ?? []) {
    const kimlik = sohbetKimligi(sohbet);
    const onceki = oncekiSonMesaj.get(kimlik);
    if (onceki !== undefined && sohbet.zaman > onceki && kimlik !== seciliKimlik) {
      okunmamislar.set(kimlik, (okunmamislar.get(kimlik) ?? 0) + 1);
    }
    oncekiSonMesaj.set(kimlik, sohbet.zaman ?? 0);
  }
  if (seciliKimlik) okunmamislar.delete(seciliKimlik);
  sekmeBasliginiGuncelle();
}

function durumuGoster(yeni) {
  const onceki = gorunum;
  gorunum = yeni;
  istemci.olaylariYonet(oturumAktifMi(), () => { void yenile(); }, (sseAcik) => {
    bul("sse-rozet").textContent = sseAcik ? "SSE Canlı" : "Yoklama";
  });
  oturumUyarisiCiz();

  const sohbet = yeni.durum === "sohbet";
  const kasa = yeni.durum === "kasa";
  bul("erisim").hidden = sohbet;
  bul("sohbet").hidden = !sohbet;
  bul("kimlik").hidden = kasa;
  bul("kasa").hidden = !kasa;
  bul("kimlik-onay").disabled = !istemci.csrf || islemde;
  bul("erisim-durum").textContent = yeni.durum === "kesildi" ? "TLS bağlantısı kesildi"
    : bagli ? "Yerel köprü hazır" : "Yerel köprüye bağlanılıyor";
  bul("erisim-durum").parentElement.classList.toggle("kesildi", yeni.durum === "kesildi" || !bagli);

  if (!sohbet) {
    if (onceki.durum === "sohbet") {
      secimiTemizle();
      bildir("sohbet-bildirim", "");
      okunmamislar.clear();
      oncekiSonMesaj.clear();
      sekmeBasliginiGuncelle();
      tumGruplar = [];
      tumKisiler = [];
      bul("sohbet-listesi").replaceChildren();
      bul("ben-ad").textContent = "";
      bul("ben-avatar").textContent = "";
      bul("ben-iz-kisa").textContent = "";
      document.querySelectorAll("dialog[open]").forEach((p) => p.close());
    }
    if (kasa) {
      bul("kasa-aciklama").textContent = `${yeni.ad} olarak giriş yaptın. Hesap parolandan farklı bir parola ile bu cihazdaki kasayı aç.`;
      if (onceki.durum !== "kasa") bul("kasa-parolasi").focus();
    }
    if (yeni.uyari) bildir("erisim-bildirim", yeni.uyari, true);
    return;
  }

  okunmamislariHesapla(yeni);
  bul("ben-ad").textContent = yeni.ad;
  bul("ben-avatar").textContent = basHarf(yeni.ad);
  bul("ben-iz-kisa").textContent = yeni.iz ? `${yeni.iz.slice(0, 8)}…${yeni.iz.slice(-6)}` : "";
  bul("sohbet-durum").textContent = `${yeni.tlsProtokol ?? "TLS"} · TLS Doğrulandı`;
  bul("tls-rozet").classList.remove("kesildi");
  bul("sse-rozet").textContent = istemci.sseAcik ? "SSE Canlı" : "Yoklama";
  bul("teslim-uyarisi").hidden = !yeni.uyari;
  bul("teslim-metni").textContent = yeni.uyari ?? "";
  if (secili?.tur === "grup" && !yeni.sohbetler.some(({ tur, ad }) => tur === "grup" && ad === secili.ad)) {
    secimiTemizle();
    bul("uyeler-pencere").close();
  }
  if (kenarSekmesi === "sohbetler" && (onceki.durum !== "sohbet" || onceki.surum !== yeni.surum)) kenarSekmesiniCiz();
  if (onceki.durum !== "sohbet") denetciyiYenile();
  mesajBasligiCiz();
}

async function kesifVerisiniYukle(sekme = kenarSekmesi) {
  if (sekme === "gruplar") tumGruplar = (await api("tum-gruplar", {})).gruplar;
  else if (sekme === "kisiler") tumKisiler = (await api("kullanicilar", {})).kullanicilar;
  if (kenarSekmesi === sekme) kenarSekmesiniCiz();
}

async function yenile() {
  if (yenileniyor || islemde) return;
  yenileniyor = true;
  sonYenile = Date.now();
  const nesil = islemNesli;
  try {
    let yeni;
    try {
      yeni = await api(istemci.csrf ? "durum" : "oturum");
    } catch (hata) {
      if (![401, 403].includes(hata.durum) || !istemci.csrf) throw hata;
      if (nesil !== islemNesli) return;
      istemci.csrf = undefined;
      yeni = await api("oturum");
      bildir("erisim-bildirim", "Web oturumu sona erdi. Yeniden giriş yap.");
    }
    if (nesil !== islemNesli) return;
    if (!bagli) bildir(yeni.durum === "sohbet" ? "sohbet-bildirim" : "erisim-bildirim", "");
    bagli = true;
    durumuGoster(yeni);
    if (secili && mesajSurumu !== yeni.surum) await gecmisiYukle();
  } catch (hata) {
    if (nesil !== islemNesli) return;
    bagli = false;
    if (gorunum.durum === "sohbet") {
      bul("sohbet-durum").textContent = "Yerel bağlantı kesildi";
      bul("tls-rozet").classList.add("kesildi");
    } else {
      bul("erisim-durum").textContent = "Yerel bağlantı kesildi";
      bul("erisim-durum").parentElement.classList.add("kesildi");
    }
    bildir(gorunum.durum === "sohbet" ? "sohbet-bildirim" : "erisim-bildirim", hata.message, true);
  } finally {
    yenileniyor = false;
  }
}

async function isle(dugme, bildirim, islem) {
  if (islemde) return;
  islemde = true;
  islemNesli++;
  if (dugme) dugme.disabled = true;
  bildir(bildirim, "");
  try {
    await islem();
  } catch (hata) {
    bildir(bildirim, hata.message, true);
  } finally {
    islemde = false;
    if (dugme) dugme.disabled = false;
    bul("kimlik-onay").disabled = !istemci.csrf;
    mesajBasligiCiz();
  }
}

function formIsle(id, bildirim, islem) {
  const form = bul(id);
  form.addEventListener("submit", (olay) => {
    olay.preventDefault();
    void isle(form.querySelector("button"), bildirim, islem);
  });
}

async function uyeleriYukle() {
  const sohbet = secili;
  if (!sohbet || !["grup", "yayin"].includes(sohbet.tur)) return;
  const sonuc = sohbet.tur === "grup"
    ? (await api("grup-uyeler", { ad: sohbet.ad })).uyeler
    : (await api("yayin-alicilar", {})).alicilar;
  if (secili === sohbet) {
    seciliUyeler = sonuc;
    uyeleriCiz();
    if (sohbet.tur === "yayin" && !sonuc.length) bildir("uyeler-bildirim", "Kayıtlı başka kullanıcı yok.");
    else bildir("uyeler-bildirim", "");
    mesajBasligiCiz();
  }
}

async function sohbeteGit(sohbet, oncedenBakilan) {
  secimiTemizle();
  bildir("sohbet-bildirim", "");
  secili = sohbet;
  seciliAnahtar = oncedenBakilan ?? null;
  kenarSekmesi = "sohbetler";
  kenarSekmesiniCiz();
  mesajBasligiCiz();
  await gecmisiYukle();
  if (sohbet.tur === "grup" || sohbet.tur === "yayin") {
    await uyeleriYukle();
  } else if (sohbet.tur === "ozel" && !oncedenBakilan) {
    const sonuc = await api("anahtar", { ad: sohbet.ad });
    if (secili === sohbet) seciliAnahtar = sonuc.anahtar;
  }
  mesajBasligiCiz();
}

function uyeleriCiz() {
  const liste = bul("uye-listesi");
  const parca = document.createDocumentFragment();
  const uyeler = [...(seciliUyeler ?? [])].sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
  for (const uye of uyeler) {
    const satir = document.createElement("li");
    satir.className = "uye";
    const icerik = document.createElement("div");
    const ad = document.createElement("strong");
    const durum = document.createElement("small");
    ad.textContent = uye.ad;
    const cevrim = secili?.tur === "yayin" ? (uye.cevrimici ? "Çevrimiçi · " : "Çevrimdışı · ") : "";
    durum.textContent = uye.ad === gorunum.ad ? "Sen" : !uye.iz ? "Açık anahtar yayımlanmamış"
      : cevrim + (uye.dogrulandi ? "Parmak izi doğrulandı" : uye.onceki ? "Parmak izi değişti" : "Doğrulama gerekli");
    icerik.append(ad, durum);
    satir.append(icerik);
    if (uye.iz && uye.ad !== gorunum.ad) {
      const dugme = document.createElement("button");
      dugme.type = "button";
      dugme.className = "sinirli";
      dugme.dataset.uye = uye.ad;
      dugme.textContent = uye.dogrulandi ? "Parmak izi" : "Doğrula";
      dugme.setAttribute("aria-label", uye.ad + " parmak izi");
      satir.append(dugme);
    }
    parca.append(satir);
  }
  liste.replaceChildren(parca);
}

function uyelerPenceresiniAc() {
  const yayinModu = secili?.tur === "yayin";
  bul("uyeler-baslik").textContent = yayinModu ? "Yayın alıcıları" : secili.ad + " · Üyeler";
  bul("gruptan-ayril").hidden = yayinModu;
  bildir("uyeler-bildirim", "");
  uyeleriCiz();
  bul("uyeler-pencere").showModal();
}

function izPenceresiniAc(ad, anahtar, gruptan = false) {
  izHesabi = ad;
  uyelereDon = gruptan;
  bul("iz-baslik").textContent = ad ? ad + " · Parmak izi" : "Parmak izim";
  bul("iz-aciklama").textContent = ad
    ? "Bu değeri karşı tarafın ayrı bir kanaldan verdiği parmak iziyle karşılaştır."
    : "Bu parmak izini karşı tarafa telefon veya yüz yüze görüşme gibi ayrı bir kanaldan ilet.";
  bul("iz-deger").dataset.hamIz = anahtar.iz;
  bul("iz-deger").textContent = parmakIziGrupla(anahtar.iz);
  bul("iz-form").hidden = !ad || anahtar.dogrulandi;
  bul("dogrulanacak-iz").value = "";
  bildir("eski-iz", anahtar.onceki && !anahtar.dogrulandi ? "Anahtar değişti. Önceki parmak izi: " + anahtar.onceki : "", true);
  bildir("iz-bildirim", "");
  bul("iz-pencere").showModal();
}

async function panoyaKopyala(metin, bildirimId) {
  try {
    if (typeof navigator === "object" && navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(metin);
      bildir(bildirimId, "Panoya kopyalandı.");
    } else {
      bildir(bildirimId, "Tarayıcı pano erişimini desteklemiyor.", true);
    }
  } catch {
    bildir(bildirimId, "Panoya kopyalanamadı.", true);
  }
}

function kimlikSekmesi(yeni) {
  komut = yeni;
  const giris = komut === "giris";
  bul("giris-sec").setAttribute("aria-pressed", String(giris));
  bul("kayit-sec").setAttribute("aria-pressed", String(!giris));
  bul("kimlik-baslik").textContent = giris ? "Hesabına giriş yap" : "Yeni hesap oluştur";
  bul("kimlik-onay").textContent = giris ? "Giriş yap" : "Kayıt ol";
  bul("parola").placeholder = giris ? "Parolanı gir" : "En az 7 karakter";
  bul("parola").value = "";
  bul("parola-tekrar-etiket").hidden = giris;
  const tekrar = bul("parola-tekrar");
  tekrar.value = "";
  tekrar.hidden = tekrar.disabled = giris;
  tekrar.required = !giris;
  bildir("erisim-bildirim", "");
}

function yeniIslemiSec(islem) {
  yeniIslem = islem;
  for (const dugme of bul("yeni-islemler").children) {
    dugme.setAttribute("aria-pressed", String(dugme.dataset.islem === islem));
  }
  const birebir = islem === "ozel";
  bul("kisi-etiket").textContent = birebir ? "Kullanıcı adı" : "Grup adı";
  bul("kisi-ad").placeholder = birebir ? "Kullanıcı adını gir" : islem === "olustur" ? "Örn. Ağ-Programlama" : "Mevcut grubun adını gir";
  bul("kisi-onay").textContent = birebir ? "Sohbeti aç" : islem === "olustur" ? "Grup oluştur" : "Gruba katıl";
  bul("kisi-ad").value = "";
  bildir("kisi-bildirim", "");
}

function yeniSohbet(varsayilan = "ozel") {
  yeniIslemiSec(varsayilan);
  bul("kisi-pencere").showModal();
  bul("kisi-ad").focus();
}

function parolaSekmesiniGoster(tur) {
  const hesap = tur === "hesap";
  bul("hesap-parolasi-form").reset();
  bul("kasa-parolasi-form").reset();
  bul("hesap-parolasi-paneli").hidden = !hesap;
  bul("kasa-parolasi-form").hidden = hesap;
  bul("hesap-parolasi-sec").setAttribute("aria-pressed", String(hesap));
  bul("kasa-parolasi-sec").setAttribute("aria-pressed", String(!hesap));
  bildir("ayarlar-bildirim", "");
}

function parolaDegisimiOku(tur) {
  const eski = bul(tur + "-eski-parola").value;
  const yeni = bul(tur + "-yeni-parola").value;
  const tekrar = bul(tur + "-yeni-tekrar").value;
  bul(tur + "-parolasi-form").reset();
  const hata = parolaDegisiminiDenetle(eski, yeni, tekrar);
  if (hata) throw new Error(hata);
  return { eski, yeni, tekrar };
}

async function girisEkraninaDon(mesaj) {
  istemci.csrf = undefined;
  durumuGoster({ durum: "giris" });
  kimlikSekmesi("giris");
  if (mesaj) bildir("erisim-bildirim", mesaj);
  durumuGoster(await api("oturum"));
  bul(mesaj ? "parola" : "kullanici").focus();
}

// Olay dinleyicileri
bul("giris-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("giris"); });
bul("kayit-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("kayit"); });
formIsle("kimlik-form", "erisim-bildirim", async () => {
  const parola = bul("parola").value;
  const parolaTekrar = bul("parola-tekrar").value;
  bul("parola").value = "";
  bul("parola-tekrar").value = "";
  if (komut === "kayit") {
    const hata = kayitParolasiniDenetle(parola, parolaTekrar);
    if (hata) {
      bul("parola").focus();
      throw new Error(hata);
    }
  }
  const sonuc = await api(komut, { ad: bul("kullanici").value, parola, ...(komut === "kayit" && { parolaTekrar }) });
  durumuGoster(sonuc);
  if (komut === "kayit") {
    kimlikSekmesi("giris");
    bildir("erisim-bildirim", "Hesap oluşturuldu. Şimdi giriş yap.");
    bul("parola").focus();
  }
});

formIsle("kasa-form", "erisim-bildirim", async () => {
  const parola = bul("kasa-parolasi").value;
  bul("kasa-parolasi").value = "";
  durumuGoster(await api("kasa", { parola }));
  bul("yeni-sohbet").focus();
});

bul("tema-dugme").addEventListener("click", () => {
  temaUygula(document.documentElement.dataset.tema !== "koyu");
});
bul("denetci-dugme").addEventListener("click", () => {
  denetciAcik = !denetciAcik;
  denetciGorunumunuGuncelle();
});
bul("denetci-kapat").addEventListener("click", () => {
  denetciAcik = false;
  denetciGorunumunuGuncelle();
});

bul("ayarlar-ac").addEventListener("click", () => {
  if (islemde) return;
  parolaSekmesiniGoster("hesap");
  bul("ayarlar-pencere").showModal();
  bul("hesap-eski-parola").focus();
});
for (const tur of ["hesap", "kasa"]) {
  bul(tur + "-parolasi-sec").addEventListener("click", () => { if (!islemde) parolaSekmesiniGoster(tur); });
}
bul("ayarlar-pencere").addEventListener("close", () => parolaSekmesiniGoster("hesap"));
formIsle("hesap-parolasi-form", "ayarlar-bildirim", async () => {
  await api("hesap-parolasi", parolaDegisimiOku("hesap"));
  await girisEkraninaDon("Hesap parolası değiştirildi. Yeni parolanla giriş yap.");
});
formIsle("kasa-parolasi-form", "ayarlar-bildirim", async () => {
  const sonuc = await api("kasa-parolasi", parolaDegisimiOku("kasa"));
  durumuGoster(sonuc);
  if (sonuc.esitlendi) {
    bul("ayarlar-pencere").close();
    bildir("sohbet-bildirim", "Kasa parolası değiştirildi.");
  } else {
    bildir("ayarlar-bildirim", "Yeni parola geçerli. Disk eşitlemesi doğrulanamadı.", true);
  }
});

for (const id of ["cikis", "kasa-cikis"]) {
  bul(id).addEventListener("click", () => void isle(bul(id), id === "cikis" ? "sohbet-bildirim" : "erisim-bildirim", async () => {
    await api("cikis", {});
    await girisEkraninaDon();
  }));
}

bul("yeni-sohbet").addEventListener("click", () => yeniSohbet(kenarSekmesi === "gruplar" ? "olustur" : "ozel"));
bul("bos-yeni-sohbet").addEventListener("click", () => yeniSohbet("ozel"));
bul("yeni-islemler").addEventListener("click", (olay) => {
  const islem = olay.target.closest("button[data-islem]")?.dataset.islem;
  if (islem && !islemde) {
    yeniIslemiSec(islem);
    bul("kisi-ad").focus();
  }
});
document.querySelectorAll("dialog .kapat").forEach((d) => d.addEventListener("click", () => d.closest("dialog").close()));

formIsle("kisi-form", "kisi-bildirim", async () => {
  const girdi = bul("kisi-ad").value.trim();
  if (yeniIslem !== "ozel") {
    const sonuc = await api("grup", { islem: yeniIslem, ad: girdi });
    durumuGoster(sonuc);
    if (!sonuc.uye) return bildir("kisi-bildirim", sonuc.bildirim, true);
    await sohbeteGit({ tur: "grup", ad: girdi });
    bul("kisi-pencere").close();
    bildir("sohbet-bildirim", sonuc.bildirim);
    return;
  }
  const ad = girdi.normalize("NFC");
  if (ad === gorunum.ad) throw new Error("Sohbet için başka bir kullanıcı adı gir.");
  const { anahtar } = await api("anahtar", { ad });
  await sohbeteGit({ tur: "ozel", ad }, anahtar);
  bul("kisi-pencere").close();
  bul("mesaj").focus();
});

bul("kenar-arama").addEventListener("input", () => kenarSekmesiniCiz());
bul("kenar-sekmeler").addEventListener("click", (olay) => {
  const sekme = olay.target.closest("button[data-sekme]")?.dataset.sekme;
  if (!sekme || islemde) return;
  kenarSekmesi = sekme;
  kenarSekmesiniCiz();
  if (sekme !== "sohbetler") void isle(null, "sohbet-bildirim", () => kesifVerisiniYukle(sekme));
});

bul("sohbet-listesi").addEventListener("click", (olay) => {
  const sohbetBtn = olay.target.closest("button[data-tur]");
  if (sohbetBtn) {
    return void isle(sohbetBtn, "sohbet-bildirim", () => sohbeteGit({ tur: sohbetBtn.dataset.tur, ad: sohbetBtn.dataset.ad || null }));
  }
  const grupAc = olay.target.closest("button[data-grup-ac]")?.dataset.grupAc;
  if (grupAc) return void isle(null, "sohbet-bildirim", () => sohbeteGit({ tur: "grup", ad: grupAc }));
  const grupKatil = olay.target.closest("button[data-grup-katil]")?.dataset.grupKatil;
  if (grupKatil) {
    return void isle(null, "sohbet-bildirim", async () => {
      const sonuc = await api("grup", { islem: "katil", ad: grupKatil });
      durumuGoster(sonuc);
      await sohbeteGit({ tur: "grup", ad: grupKatil });
      bildir("sohbet-bildirim", sonuc.bildirim);
    });
  }
  const grupAyril = olay.target.closest("button[data-grup-ayril]")?.dataset.grupAyril;
  if (grupAyril && confirm(`${grupAyril} grubundan ayrılmak istiyor musun?`)) {
    return void isle(null, "sohbet-bildirim", async () => {
      const sonuc = await api("grup", { islem: "ayril", ad: grupAyril });
      durumuGoster(sonuc);
      await kesifVerisiniYukle("gruplar");
      bildir("sohbet-bildirim", sonuc.bildirim);
    });
  }
  const kisiAc = olay.target.closest("button[data-kisi-ac]")?.dataset.kisiAc;
  if (kisiAc) return void isle(null, "sohbet-bildirim", () => sohbeteGit({ tur: "ozel", ad: kisiAc }));
  const kisiDogrula = olay.target.closest("button[data-kisi-dogrula]")?.dataset.kisiDogrula;
  if (kisiDogrula) {
    return void isle(null, "sohbet-bildirim", async () => {
      const { anahtar } = await api("anahtar", { ad: kisiDogrula });
      izPenceresiniAc(kisiDogrula, anahtar);
    });
  }
});

bul("sohbetlere-don").addEventListener("click", () => {
  if (islemde) return;
  secimiTemizle();
  kenarSekmesiniCiz();
});
bul("mesaj-arama").addEventListener("input", () => mesajlariCiz(false));
bul("kendi-izim").addEventListener("click", () => {
  if (gorunum.iz && !bul("iz-pencere").open) izPenceresiniAc(null, { iz: gorunum.iz });
});
bul("hedef-iz").addEventListener("click", () => void isle(bul("hedef-iz"), "sohbet-bildirim", async () => {
  if (secili?.tur !== "ozel") return;
  seciliAnahtar = (await api("anahtar", { ad: secili.ad })).anahtar;
  izPenceresiniAc(secili.ad, seciliAnahtar);
}));
bul("grup-uyeleri").addEventListener("click", () => {
  if (secili?.tur !== "grup" || islemde) return;
  uyelerPenceresiniAc();
  void isle(bul("uyeleri-yenile"), "uyeler-bildirim", uyeleriYukle);
});
bul("yayin-alicilar").addEventListener("click", () => {
  if (secili?.tur !== "yayin" || islemde) return;
  uyelerPenceresiniAc();
  void isle(bul("uyeleri-yenile"), "uyeler-bildirim", uyeleriYukle);
});
bul("uyeleri-yenile").addEventListener("click", () => void isle(bul("uyeleri-yenile"), "uyeler-bildirim", uyeleriYukle));
bul("uye-listesi").addEventListener("click", (olay) => {
  const uye = seciliUyeler?.find(({ ad }) => ad === olay.target.closest("button[data-uye]")?.dataset.uye);
  if (uye?.iz && !islemde) {
    bul("uyeler-pencere").close();
    izPenceresiniAc(uye.ad, uye, true);
  }
});
bul("gruptan-ayril").addEventListener("click", () => {
  if (secili?.tur !== "grup" || islemde || !confirm(secili.ad + " grubundan ayrılmak istiyor musun?")) return;
  void isle(bul("gruptan-ayril"), "uyeler-bildirim", async () => {
    const sonuc = await api("grup", { islem: "ayril", ad: secili.ad });
    durumuGoster(sonuc);
    if (sonuc.uye) return bildir("uyeler-bildirim", sonuc.bildirim, true);
    bul("uyeler-pencere").close();
    bildir("sohbet-bildirim", sonuc.bildirim);
  });
});

bul("denetci-icerik").addEventListener("click", (olay) => {
  const kopyala = olay.target.closest("button[data-kopyala]")?.dataset.kopyala;
  if (kopyala) return void panoyaKopyala(kopyala, "sohbet-bildirim");
  const dogrulaHedef = olay.target.closest("button[data-denetci-dogrula]")?.dataset.denetciDogrula;
  if (dogrulaHedef && seciliAnahtar) return izPenceresiniAc(dogrulaHedef, seciliAnahtar);
  const uyeAd = olay.target.closest("button[data-uye]")?.dataset.uye;
  if (uyeAd) {
    const uye = seciliUyeler?.find(({ ad }) => ad === uyeAd);
    if (uye?.iz) izPenceresiniAc(uye.ad, uye);
  }
  if (olay.target.closest("#denetci-ayril") && secili?.tur === "grup" && confirm(secili.ad + " grubundan ayrılmak istiyor musun?")) {
    void isle(null, "sohbet-bildirim", async () => {
      const sonuc = await api("grup", { islem: "ayril", ad: secili.ad });
      durumuGoster(sonuc);
      bildir("sohbet-bildirim", sonuc.bildirim);
    });
  }
});

bul("iz-pencere").addEventListener("close", () => {
  const geriDon = uyelereDon;
  izHesabi = null;
  uyelereDon = false;
  if (geriDon && ["grup", "yayin"].includes(secili?.tur) && gorunum.durum === "sohbet") uyelerPenceresiniAc();
});
bul("iz-kopyala").addEventListener("click", () => {
  const deger = bul("iz-deger").dataset.hamIz ?? "";
  if (deger) void panoyaKopyala(deger, "iz-bildirim");
});

formIsle("iz-form", "iz-bildirim", async () => {
  const iz = bul("dogrulanacak-iz").value.replace(/\s+/g, "").toLowerCase();
  if (!izHesabi || !/^[a-f0-9]{64}$/.test(iz)) throw new Error("64 onaltılık karakterden oluşan parmak izini gir.");
  const sonuc = await api("guven", { ad: izHesabi, iz });
  if (secili?.tur === "ozel" && secili.ad === izHesabi) seciliAnahtar = { iz, onceki: iz, dogrulandi: true };
  durumuGoster(sonuc);
  if (secili?.tur === "grup" || secili?.tur === "yayin") await uyeleriYukle();
  if (kenarSekmesi === "kisiler") await kesifVerisiniYukle("kisiler");
  bul("iz-pencere").close();
  bildir("sohbet-bildirim", "Parmak izi kaydedildi.");
  await gecmisiYukle();
});

bul("mesaj").addEventListener("input", () => baytSayaciniGuncelle());
bul("mesaj").addEventListener("keydown", (olay) => {
  if (olay.key === "Enter" && !olay.shiftKey) {
    olay.preventDefault();
    bul("mesaj-form").requestSubmit();
  }
});

formIsle("mesaj-form", "sohbet-bildirim", async () => {
  if (!mesajYazilabilir()) return;
  const taslak = bul("mesaj").value;
  if (!taslak.trim()) return;
  let sonuc;
  try {
    sonuc = await api("gonder", { ...secili, metin: taslak });
  } catch (hata) {
    if (/anahtar değişikliği/i.test(hata.message)) {
      seciliAnahtar = null;
      if (secili.tur === "grup" || secili.tur === "yayin") {
        seciliUyeler = null;
        await uyeleriYukle().catch(() => {});
      }
    }
    throw hata;
  }
  durumuGoster(sonuc);
  if (bul("mesaj").value === taslak) {
    bul("mesaj").value = "";
    baytSayaciniGuncelle();
  }
  if (!sonuc.bekliyor && !sonuc.aliciSayisi) {
    bildir("sohbet-bildirim", "Henüz açık anahtarı yayımlanmış başka kullanıcı yok.", true);
    return;
  }
  if (sonuc.bekliyor) bildir("sohbet-bildirim", "Mesaj kasada bekliyor. " + sonuc.neden, true);
  else if (sonuc.dogrulanmamis?.length) {
    bildir("sohbet-bildirim", `Mesaj ${sonuc.aliciSayisi} alıcı için kabul edildi (doğrulanmamış: ${sonuc.dogrulanmamis.join(", ")}).`);
  } else {
    bildir("sohbet-bildirim", secili?.tur === "ozel" ? "Mesaj kabul edildi." : `Mesaj ${sonuc.aliciSayisi} alıcı için kabul edildi.`);
  }
  await gecmisiYukle();
  bul("mesaj").focus();
});

bul("mesaj-listesi").addEventListener("click", (olay) => {
  const gorBtn = olay.target.closest("button[data-mesaj-gor]");
  if (gorBtn) {
    return void isle(gorBtn, "sohbet-bildirim", async () => {
      durumuGoster(await api("mesaj-gor", { id: gorBtn.dataset.mesajGor }));
      await gecmisiYukle();
    });
  }
  const dogrulaBtn = olay.target.closest("button[data-mesaj-dogrula]");
  if (dogrulaBtn) {
    const hedef = dogrulaBtn.dataset.mesajDogrula;
    return void isle(dogrulaBtn, "sohbet-bildirim", async () => {
      const { anahtar } = await api("anahtar", { ad: hedef });
      izPenceresiniAc(hedef, anahtar);
    });
  }
  const deneBtn = olay.target.closest("button[data-giden-dene]");
  if (deneBtn) {
    return void isle(deneBtn, "sohbet-bildirim", async () => {
      durumuGoster(await api("giden-dene", { id: deneBtn.dataset.gidenDene }));
      await gecmisiYukle();
      bildir("sohbet-bildirim", "Bekleyen mesaj gönderildi.");
    });
  }
  const silBtn = olay.target.closest("button[data-giden-sil]");
  if (silBtn) {
    return void isle(silBtn, "sohbet-bildirim", async () => {
      durumuGoster(await api("giden-sil", { id: silBtn.dataset.gidenSil }));
      await gecmisiYukle();
      bildir("sohbet-bildirim", "Bekleyen gönderim silindi.");
    });
  }
  const balon = olay.target.closest("li.balon");
  if (balon?.dataset.mesajId) {
    seciliMesaj = mesajlar.find((m) => m.id === balon.dataset.mesajId) ?? null;
    mesajlariCiz(false);
    denetciyiYenile();
  }
});

bul("daha-eski").addEventListener("click", () => void isle(bul("daha-eski"), "sohbet-bildirim", () => gecmisiYukle(true)));
bul("yeniden-al").addEventListener("click", () => void isle(bul("yeniden-al"), "sohbet-bildirim", async () => {
  durumuGoster(await api("bekleyen", {}));
  await gecmisiYukle();
}));

document.addEventListener("visibilitychange", () => void yenile());
for (const olay of ["pointerdown", "keydown", "wheel"]) {
  document.addEventListener(olay, (etkilesim) => {
    if (etkilesim.isTrusted && !document.hidden && oturumAktifMi() && performance.now() - sonEtkinlik >= 30_000) {
      void etkinlikBildir().catch(() => {});
    }
  }, { passive: true });
}
bul("oturumu-uzat").addEventListener("click", () => {
  if (oturumAktifMi()) void etkinlikBildir().catch(() => void yenile());
});

temaUygula(typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches);
denetciGorunumunuGuncelle();
void yenile();
setInterval(() => {
  const aralik = istemci.sseAcik ? 10_000 : 2_000;
  if (Date.now() - sonYenile >= aralik) void yenile();
}, 2000);
