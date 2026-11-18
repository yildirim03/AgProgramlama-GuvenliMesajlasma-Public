"use strict";

const bul = (id) => document.getElementById(id);
const saat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const tarih = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
let csrf;
let gorunum = { durum: "giris" };
let komut = "giris";
let secili = null;
let seciliAnahtar = null;
let seciliUyeler = null;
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
let etkinlikIstegi;

const oturumAktifMi = () => Boolean(csrf) && ["kasa", "sohbet"].includes(gorunum.durum);

function bildir(id, metin, hata = false) {
  const alan = bul(id);
  if (alan.textContent !== (metin ?? "")) alan.textContent = metin ?? "";
  alan.hidden = !metin;
  alan.classList.toggle("hata", hata);
}

async function api(yol, veri) {
  const headers = { "X-BSM451-UI": "1" };
  if (csrf) headers["X-CSRF-Token"] = csrf;
  if (veri !== undefined) headers["Content-Type"] = "application/json";
  let yanit;
  try {
    yanit = await fetch("/api/" + yol, {
      method: veri === undefined ? "GET" : "POST",
      headers, credentials: "same-origin", cache: "no-store", redirect: "error",
      body: veri === undefined ? undefined : JSON.stringify(veri),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new Error("Yerel köprüye ulaşılamadı. npm run ui komutunu kontrol et.");
  }
  const sonuc = await yanit.json();
  if (!yanit.ok) throw Object.assign(new Error(sonuc.hata), { durum: yanit.status });
  if (sonuc.csrf) csrf = sonuc.csrf;
  return sonuc;
}

function kimlikSekmesi(yeni) {
  komut = yeni;
  const giris = komut === "giris";
  bul("giris-sec").setAttribute("aria-pressed", String(giris));
  bul("kayit-sec").setAttribute("aria-pressed", String(!giris));
  bul("kimlik-baslik").textContent = giris ? "Hesabına giriş yap" : "Yeni hesap oluştur";
  bul("kimlik-onay").textContent = giris ? "Giriş yap" : "Kayıt ol";
  bul("parola").placeholder = giris ? "Parolanı gir" : "En az 10 karakter";
  bul("parola").value = "";
  bul("parola-tekrar-etiket").hidden = giris;
  const tekrar = bul("parola-tekrar");
  tekrar.value = "";
  tekrar.hidden = tekrar.disabled = giris;
  tekrar.required = !giris;
  bildir("erisim-bildirim", "");
}

function basHarf(ad) {
  return Array.from(ad ?? "").at(0)?.toLocaleUpperCase("tr") ?? "";
}

const sohbetKimligi = ({ tur, ad }) => tur + ":" + (ad ?? "");
const sohbetAdi = ({ tur, ad }) => tur === "yayin" ? "Herkese mesaj" : ad;

function avatarCiz(avatar, sohbet) {
  avatar.classList.toggle("kilit", !sohbet);
  avatar.classList.toggle("avatar-grup", sohbet?.tur === "grup");
  avatar.classList.toggle("avatar-yayin", sohbet?.tur === "yayin");
  avatar.textContent = sohbet?.tur === "grup" ? "#" : sohbet?.tur === "yayin" ? "◎" : basHarf(sohbet?.ad);
}

function mesajYazilabilir() {
  if (secili?.tur === "yayin") return true;
  if (secili?.tur === "grup") return Boolean(seciliUyeler?.every((uye) => uye.ad === gorunum.ad || uye.dogrulandi));
  return Boolean(seciliAnahtar?.dogrulandi);
}

function mesajBasligiCiz() {
  const secildi = Boolean(secili);
  bul("sohbet").classList.toggle("kisi-acik", secildi);
  bul("sohbet-bos").hidden = secildi;
  bul("mesaj-alani").hidden = !secildi;
  bul("mesaj-form").hidden = !secildi;
  bul("hedef-ad").textContent = secildi ? sohbetAdi(secili) : "Mesajlar";
  avatarCiz(bul("hedef-avatar"), secili);
  bul("hedef-iz").hidden = secili?.tur !== "ozel";
  bul("grup-uyeleri").hidden = secili?.tur !== "grup";
  bul("hedef-iz").textContent = seciliAnahtar?.dogrulandi ? "Parmak izi" : "Parmak izini doğrula";
  let alt = "Uçtan uca şifreli";
  if (secili?.tur === "grup") alt = seciliUyeler ? `Grup · ${seciliUyeler.length} üye` : "Grup sohbeti";
  if (secili?.tur === "yayin") alt = "Uygun çevrimiçi kullanıcılara gönderilir";
  if (secili?.tur === "ozel") {
    alt = seciliAnahtar?.dogrulandi ? "Parmak izi doğrulandı"
      : seciliAnahtar?.onceki ? "Parmak izi değişti" : "Parmak izi doğrulaması gerekli";
  }
  bul("hedef-alt").textContent = alt;
  const hazir = mesajYazilabilir();
  bul("mesaj").disabled = !hazir;
  bul("mesaj").placeholder = hazir ? "Bir mesaj yaz…" : secili?.tur === "grup"
    ? "Grup üyelerini ve parmak izlerini kontrol et" : "Mesaj göndermek için parmak izini doğrula";
  bul("mesaj-form").querySelector("button").disabled = !hazir || islemde;
}

function sohbetListesiniCiz() {
  const liste = bul("sohbet-listesi");
  const odak = liste.contains(document.activeElement) ? document.activeElement.dataset.kimlik : null;
  const sohbetler = [...(gorunum.sohbetler ?? [])];
  const seciliKimlik = secili && sohbetKimligi(secili);
  if (secili?.tur === "ozel" && !sohbetler.some((sohbet) => sohbetKimligi(sohbet) === seciliKimlik)) sohbetler.unshift(secili);
  const parca = document.createDocumentFragment();
  for (const [tur, baslik] of [["yayin", null], ["grup", "Gruplar"], ["ozel", "Birebir"]]) {
    const kategori = sohbetler.filter((sohbet) => sohbet.tur === tur);
    if (baslik && kategori.length) {
      const etiket = document.createElement("h3");
      etiket.className = "sohbet-kategori";
      etiket.textContent = baslik;
      parca.append(etiket);
    }
    for (const sohbet of kategori) {
      const dugme = document.createElement("button");
      dugme.type = "button";
      dugme.className = "sohbet-kisi";
      dugme.dataset.ad = sohbet.ad ?? "";
      dugme.dataset.tur = tur;
      dugme.dataset.kimlik = sohbetKimligi(sohbet);
      if (dugme.dataset.kimlik === seciliKimlik) dugme.setAttribute("aria-current", "true");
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
      onizleme.textContent = sohbet.son ?? (tur === "yayin" ? "Çevrimiçi alıcılara" : tur === "grup" ? "Grup sohbeti" : "Birebir sohbet");
      metin.append(ad, onizleme);
      dugme.append(avatar, metin);
      parca.append(dugme);
    }
  }
  liste.replaceChildren(parca);
  if (odak) Array.from(liste.children).find((dugme) => dugme.dataset.kimlik === odak)?.focus({ preventScroll: true });
  bul("liste-bos").hidden = sohbetler.some(({ tur }) => tur !== "yayin");
}

function mesajlariCiz(eski = false) {
  const alan = bul("mesaj-alani");
  const altBosluk = alan.scrollHeight - alan.clientHeight - alan.scrollTop;
  const oncekiYukseklik = alan.scrollHeight;
  const liste = bul("mesaj-listesi");
  const parca = document.createDocumentFragment();
  bul("daha-eski").hidden = once === null;
  bul("mesaj-bos").hidden = mesajlar.length > 0;
  for (const { metin, zaman, giden, bekliyor, gonderen } of mesajlar) {
    const balon = document.createElement("li");
    balon.className = giden ? "balon giden" : "balon";
    if (!giden && secili?.tur !== "ozel" && gonderen) {
      const ad = document.createElement("strong");
      ad.className = "balon-gonderen";
      ad.textContent = gonderen;
      balon.append(ad);
    }
    const yazi = document.createElement("p");
    yazi.dir = "auto";
    // Şifresi açılan kullanıcı metni HTML olarak yorumlanmaz.
    yazi.textContent = metin;
    balon.append(yazi);
    const ayrinti = document.createElement("small");
    const gun = new Date(zaman);
    const bugun = new Date();
    let zamanYazisi = "";
    if (zaman) zamanYazisi = gun.toDateString() === bugun.toDateString() ? saat.format(gun)
      : tarih.format(gun) + " · " + saat.format(gun);
    ayrinti.textContent = [zamanYazisi, bekliyor ? "Gönderim bekliyor" : ""].filter(Boolean).join(" · ");
    if (ayrinti.textContent) balon.append(ayrinti);
    parca.append(balon);
  }
  liste.replaceChildren(parca);
  if (eski) alan.scrollTop += alan.scrollHeight - oncekiYukseklik;
  else if (altBosluk < 100) alan.scrollTop = alan.scrollHeight;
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
  if (eski || !eskiSayfaAcildi) once = sonuc.once;
  if (eski) eskiSayfaAcildi = true;
  else mesajSurumu = surum;
  mesajlariCiz(eski);
}

function secimiTemizle() {
  secili = seciliAnahtar = seciliUyeler = once = null;
  eskiSayfaAcildi = false;
  mesajSurumu = -1;
  mesajlar = [];
  bul("mesaj").value = "";
  bul("mesaj-listesi").replaceChildren();
  mesajBasligiCiz();
}

function oturumUyarisiCiz() {
  bul("oturum-uyarisi").hidden = !oturumAktifMi() || !(gorunum.kalanMs <= 120_000);
}

// Sadece kullanıcı etkileşimi POST gönderir. Okuma amaçlı iki saniyelik sorgu süreyi uzatmaz.
function etkinlikBildir() {
  if (etkinlikIstegi) return etkinlikIstegi;
  const belirtec = csrf;
  sonEtkinlik = performance.now();
  etkinlikIstegi = api("etkinlik", {}).then(({ kalanMs }) => {
    if (csrf === belirtec && oturumAktifMi()) {
      gorunum.kalanMs = kalanMs;
      oturumUyarisiCiz();
    }
  }).finally(() => { etkinlikIstegi = undefined; });
  return etkinlikIstegi;
}

function durumuGoster(yeni) {
  const onceki = gorunum;
  gorunum = yeni;
  oturumUyarisiCiz();
  const sohbet = yeni.durum === "sohbet";
  const kasa = yeni.durum === "kasa";
  bul("erisim").hidden = sohbet;
  bul("sohbet").hidden = !sohbet;
  bul("kimlik").hidden = kasa;
  bul("kasa").hidden = !kasa;
  bul("kimlik-onay").disabled = !csrf || islemde;
  bul("erisim-durum").textContent = yeni.durum === "kesildi" ? "TLS bağlantısı kesildi"
    : bagli ? "Yerel köprü hazır" : "Yerel köprüye bağlanılıyor";
  bul("erisim-durum").parentElement.classList.toggle("kesildi", yeni.durum === "kesildi" || !bagli);
  if (!sohbet) {
    if (onceki.durum === "sohbet") {
      secimiTemizle();
      bul("sohbet-listesi").replaceChildren();
      bul("ben-ad").textContent = "";
      bul("ben-avatar").textContent = "";
      bul("iz-deger").textContent = "";
      bul("uye-listesi").replaceChildren();
      document.querySelectorAll("dialog[open]").forEach((pencere) => pencere.close());
    }
    if (kasa) {
      bul("kasa-aciklama").textContent = `${yeni.ad} olarak giriş yaptın. Hesap parolandan farklı bir parola ile bu cihazdaki kasayı aç.`;
      if (onceki.durum !== "kasa") bul("kasa-parolasi").focus();
    }
    if (yeni.uyari) bildir("erisim-bildirim", yeni.uyari, true);
    return;
  }
  bul("ben-ad").textContent = yeni.ad;
  bul("ben-avatar").textContent = basHarf(yeni.ad);
  bul("sohbet-durum").textContent = "TLS bağlı";
  bul("sohbet-durum").parentElement.classList.remove("kesildi");
  bul("teslim-uyarisi").hidden = !yeni.uyari;
  bul("teslim-metni").textContent = yeni.uyari ?? "";
  if (secili?.tur === "grup" && !yeni.sohbetler.some(({ tur, ad }) => tur === "grup" && ad === secili.ad)) {
    secimiTemizle();
    bul("uyeler-pencere").close();
  }
  if (onceki.durum !== "sohbet" || onceki.surum !== yeni.surum) sohbetListesiniCiz();
  mesajBasligiCiz();
}

// Ekran yenilemesi yeni bir kullanıcı işleminin sonucunu ezmemeli.
async function yenile() {
  if (yenileniyor || islemde) return;
  yenileniyor = true;
  const nesil = islemNesli;
  try {
    let yeni;
    try {
      yeni = await api(csrf ? "durum" : "oturum");
    } catch (hata) {
      if (![401, 403].includes(hata.durum) || !csrf) throw hata;
      if (nesil !== islemNesli) return;
      csrf = undefined;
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
      bul("sohbet-durum").parentElement.classList.add("kesildi");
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
  dugme.disabled = true;
  bildir(bildirim, "");
  try {
    await islem();
  } catch (hata) {
    bildir(bildirim, hata.message, true);
  } finally {
    islemde = false;
    dugme.disabled = false;
    bul("kimlik-onay").disabled = !csrf;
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

async function sohbeteGit(sohbet, oncedenBakilan) {
  secimiTemizle();
  bildir("sohbet-bildirim", "");
  secili = sohbet;
  seciliAnahtar = oncedenBakilan ?? null;
  sohbetListesiniCiz();
  mesajBasligiCiz();
  await gecmisiYukle();
  if (sohbet.tur === "grup") {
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
    durum.textContent = uye.ad === gorunum.ad ? "Sen" : !uye.iz ? "Açık anahtar yayımlanmamış"
      : uye.dogrulandi ? "Parmak izi doğrulandı" : uye.onceki ? "Parmak izi değişti" : "Doğrulama gerekli";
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

async function uyeleriYukle() {
  const sohbet = secili;
  if (sohbet?.tur !== "grup") return;
  const { uyeler } = await api("grup-uyeler", { ad: sohbet.ad });
  if (secili === sohbet) {
    seciliUyeler = uyeler;
    uyeleriCiz();
    mesajBasligiCiz();
  }
}

function uyelerPenceresiniAc() {
  bul("uyeler-baslik").textContent = secili.ad + " · Üyeler";
  bildir("uyeler-bildirim", "");
  uyeleriCiz();
  bul("uyeler-pencere").showModal();
}

function izPenceresiniAc(ad, anahtar, gruptan = false) {
  izHesabi = ad;
  uyelereDon = gruptan;
  bul("iz-baslik").textContent = ad ? ad + " · Parmak izi" : "Parmak izim";
  bul("iz-aciklama").textContent = ad ? "Bu değeri karşı tarafın ayrı bir kanaldan verdiği parmak iziyle karşılaştır."
    : "Bu parmak izini karşı tarafa telefon veya yüz yüze görüşme gibi ayrı bir kanaldan ilet.";
  bul("iz-deger").textContent = anahtar.iz;
  bul("iz-form").hidden = !ad || anahtar.dogrulandi;
  bul("dogrulanacak-iz").value = "";
  bildir("eski-iz", anahtar.onceki && !anahtar.dogrulandi ? "Anahtar değişti. Önceki parmak izi: " + anahtar.onceki : "", true);
  bildir("iz-bildirim", "");
  bul("iz-pencere").showModal();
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

function yeniSohbet() {
  yeniIslemiSec("ozel");
  bul("kisi-pencere").showModal();
  bul("kisi-ad").focus();
}

bul("giris-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("giris"); });
bul("kayit-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("kayit"); });
formIsle("kimlik-form", "erisim-bildirim", async () => {
  const parola = bul("parola").value;
  const parolaTekrar = bul("parola-tekrar").value;
  bul("parola").value = "";
  bul("parola-tekrar").value = "";
  if (komut === "kayit" && parola !== parolaTekrar) {
    bul("parola").focus();
    throw new Error("Hesap parolaları eşleşmiyor.");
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
  if (yeni !== tekrar) throw new Error("Yeni parolalar eşleşmiyor.");
  if ([...yeni].length < 10) throw new Error("Yeni parola en az 10 karakter olmalı.");
  return { eski, yeni, tekrar };
}

async function girisEkraninaDon(mesaj) {
  csrf = undefined;
  durumuGoster({ durum: "giris" });
  kimlikSekmesi("giris");
  if (mesaj) bildir("erisim-bildirim", mesaj);
  durumuGoster(await api("oturum"));
  bul(mesaj ? "parola" : "kullanici").focus();
}

bul("ayarlar-ac").addEventListener("click", () => {
  if (islemde) return;
  parolaSekmesiniGoster("hesap");
  bul("ayarlar-pencere").showModal();
  bul("hesap-eski-parola").focus();
});
for (const tur of ["hesap", "kasa"]) {
  bul(tur + "-parolasi-sec").addEventListener("click", () => {
    if (!islemde) parolaSekmesiniGoster(tur);
  });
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
    bildir("ayarlar-bildirim", "Yeni parola geçerli. Disk eşitlemesi doğrulanamadı. Yeniden açabildiğini kontrol edene kadar eski parolanı da koru.", true);
  }
});

for (const id of ["cikis", "kasa-cikis"]) {
  bul(id).addEventListener("click", () => void isle(bul(id),
    id === "cikis" ? "sohbet-bildirim" : "erisim-bildirim", async () => {
      await api("cikis", {});
      await girisEkraninaDon();
    }));
}

for (const id of ["yeni-sohbet", "bos-yeni-sohbet"]) bul(id).addEventListener("click", yeniSohbet);
bul("yeni-islemler").addEventListener("click", (olay) => {
  const islem = olay.target.closest("button[data-islem]")?.dataset.islem;
  if (islem && !islemde) {
    yeniIslemiSec(islem);
    bul("kisi-ad").focus();
  }
});
document.querySelectorAll("dialog .kapat").forEach((dugme) =>
  dugme.addEventListener("click", () => dugme.closest("dialog").close()));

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
  if (!anahtar.dogrulandi) izPenceresiniAc(ad, anahtar);
  else bul("mesaj").focus();
});
bul("sohbet-listesi").addEventListener("click", (olay) => {
  const dugme = olay.target.closest("button[data-tur]");
  if (dugme) void isle(dugme, "sohbet-bildirim", () =>
    sohbeteGit({ tur: dugme.dataset.tur, ad: dugme.dataset.ad || null }));
});
bul("sohbetlere-don").addEventListener("click", () => {
  if (islemde) return;
  secimiTemizle();
  sohbetListesiniCiz();
  bul("yeni-sohbet").focus();
});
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
    bul("yeni-sohbet").focus();
  });
});
bul("iz-pencere").addEventListener("close", () => {
  const geriDon = uyelereDon;
  izHesabi = null;
  uyelereDon = false;
  if (geriDon && secili?.tur === "grup" && gorunum.durum === "sohbet") uyelerPenceresiniAc();
});
formIsle("iz-form", "iz-bildirim", async () => {
  const iz = bul("dogrulanacak-iz").value.trim().toLowerCase();
  if (!izHesabi || !/^[a-f0-9]{64}$/.test(iz)) throw new Error("64 onaltılık karakterden oluşan parmak izini gir.");
  const sonuc = await api("guven", { ad: izHesabi, iz });
  if (secili?.tur === "ozel" && secili.ad === izHesabi) seciliAnahtar = { iz, onceki: iz, dogrulandi: true };
  durumuGoster(sonuc);
  if (uyelereDon) await uyeleriYukle();
  bul("iz-pencere").close();
  bildir("sohbet-bildirim", "Parmak izi kaydedildi.");
  await gecmisiYukle();
  bul("mesaj").focus();
});
formIsle("mesaj-form", "sohbet-bildirim", async () => {
  if (!mesajYazilabilir()) return;
  const taslak = bul("mesaj").value;
  let sonuc;
  try {
    sonuc = await api("gonder", { ...secili, metin: taslak });
  } catch (hata) {
    if (/anahtar değişikliği|onaysız anahtar/i.test(hata.message)) {
      seciliAnahtar = null;
      if (secili.tur === "grup") {
        seciliUyeler = null;
        await uyeleriYukle().catch(() => {});
      }
      hata.message = hata.message.replace("Ayrı kanaldan doğrulayıp /guven kullan.",
        "Parmak izini ayrı bir kanaldan doğrula ve bu kullanıcı için birebir sohbeti aç.");
    }
    throw hata;
  }
  durumuGoster(sonuc);
  if (!sonuc.bekliyor && !sonuc.aliciSayisi) {
    bildir("sohbet-bildirim", secili?.tur === "yayin" ? "Uygun çevrimiçi alıcı bulunamadı." : "Uygun alıcı bulunamadı.", true);
    return;
  }
  if (bul("mesaj").value === taslak) bul("mesaj").value = "";
  if (sonuc.bekliyor) bildir("sohbet-bildirim", "Mesaj kasada bekliyor. " + sonuc.neden, true);
  else bildir("sohbet-bildirim", secili?.tur === "ozel" ? "Mesaj kabul edildi." : `Mesaj ${sonuc.aliciSayisi} alıcı için kabul edildi.`);
  await gecmisiYukle();
  bul("mesaj").focus();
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
void yenile();
setInterval(() => void yenile(), 2000);
