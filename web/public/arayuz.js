"use strict";

const bul = (id) => document.getElementById(id);
const saat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const tarih = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
let csrf;
let gorunum = { durum: "giris" };
let komut = "giris";
let secili = null;
let seciliAnahtar = null;
let mesajlar = [];
let once = null;
let eskiSayfaAcildi = false;
let mesajSurumu = -1;
let islemNesli = 0;
let islemde = false;
let yenileniyor = false;
let bagli = false;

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
  bildir("erisim-bildirim", "");
}

function basHarf(ad) {
  return Array.from(ad ?? "").at(0)?.toLocaleUpperCase("tr") ?? "";
}

function mesajBasligiCiz() {
  const secildi = Boolean(secili);
  bul("sohbet").classList.toggle("kisi-acik", secildi);
  bul("sohbet-bos").hidden = secildi;
  bul("mesaj-alani").hidden = !secildi;
  bul("mesaj-form").hidden = !secildi;
  bul("hedef-ad").textContent = secili ?? "Mesajlar";
  bul("hedef-avatar").textContent = basHarf(secili);
  bul("hedef-avatar").classList.toggle("kilit", !secildi);
  bul("hedef-iz").hidden = !secildi;
  const dogrulandi = seciliAnahtar?.dogrulandi;
  bul("hedef-iz").textContent = dogrulandi ? "Parmak izi" : "Parmak izini doğrula";
  bul("hedef-alt").textContent = !secildi ? "Uçtan uca şifreli" : dogrulandi ? "Parmak izi doğrulandı"
    : seciliAnahtar?.onceki ? "Parmak izi değişti" : "Parmak izi doğrulaması gerekli";
  bul("mesaj").disabled = !dogrulandi;
  bul("mesaj").placeholder = dogrulandi ? "Bir mesaj yaz…" : "Mesaj göndermek için parmak izini doğrula";
  bul("mesaj-form").querySelector("button").disabled = !dogrulandi || islemde;
}

function sohbetListesiniCiz() {
  const liste = bul("sohbet-listesi");
  const odak = liste.contains(document.activeElement) ? document.activeElement.dataset.ad : null;
  const sohbetler = [...(gorunum.sohbetler ?? [])];
  if (secili && !sohbetler.some(({ ad }) => ad === secili)) sohbetler.unshift({ ad: secili });
  const parca = document.createDocumentFragment();
  for (const { ad, son } of sohbetler) {
    const dugme = document.createElement("button");
    dugme.type = "button";
    dugme.className = "sohbet-kisi";
    dugme.dataset.ad = ad;
    if (ad === secili) dugme.setAttribute("aria-current", "true");
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = basHarf(ad);
    const metin = document.createElement("span");
    const baslik = document.createElement("strong");
    baslik.textContent = ad;
    const onizleme = document.createElement("span");
    onizleme.className = "onizleme";
    onizleme.dir = "auto";
    onizleme.textContent = son ?? "Birebir sohbet";
    metin.append(baslik, onizleme);
    dugme.append(avatar, metin);
    parca.append(dugme);
  }
  liste.replaceChildren(parca);
  if (odak) Array.from(liste.children).find((dugme) => dugme.dataset.ad === odak)?.focus({ preventScroll: true });
  bul("liste-bos").hidden = sohbetler.length > 0;
}

function mesajlariCiz(eski = false) {
  const alan = bul("mesaj-alani");
  const altBosluk = alan.scrollHeight - alan.clientHeight - alan.scrollTop;
  const oncekiYukseklik = alan.scrollHeight;
  const liste = bul("mesaj-listesi");
  const parca = document.createDocumentFragment();
  bul("daha-eski").hidden = once === null;
  bul("mesaj-bos").hidden = mesajlar.length > 0;
  for (const { metin, zaman, giden, bekliyor } of mesajlar) {
    const balon = document.createElement("li");
    balon.className = giden ? "balon giden" : "balon";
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
  const ad = secili;
  if (!ad || (eski && once === null)) return;
  const surum = gorunum.surum;
  const sorgu = new URLSearchParams({ ad });
  if (eski) sorgu.set("once", once);
  const sonuc = await api("gecmis?" + sorgu);
  if (secili !== ad || gorunum.durum !== "sohbet") return;
  const gelenIdler = new Set(sonuc.mesajlar.map(({ id }) => id));
  const kalanlar = mesajlar.filter(({ id }) => !gelenIdler.has(id));
  mesajlar = eski ? [...sonuc.mesajlar, ...kalanlar] : [...kalanlar, ...sonuc.mesajlar];
  if (eski || !eskiSayfaAcildi) once = sonuc.once;
  if (eski) eskiSayfaAcildi = true;
  else mesajSurumu = surum;
  mesajlariCiz(eski);
}

function secimiTemizle() {
  secili = seciliAnahtar = once = null;
  eskiSayfaAcildi = false;
  mesajSurumu = -1;
  mesajlar = [];
  bul("mesaj").value = "";
  bul("mesaj-listesi").replaceChildren();
  mesajBasligiCiz();
}

function durumuGoster(yeni) {
  const onceki = gorunum;
  gorunum = yeni;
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

async function sohbeteGit(ad, oncedenBakilan) {
  secimiTemizle();
  bildir("sohbet-bildirim", "");
  secili = ad;
  seciliAnahtar = oncedenBakilan ?? null;
  sohbetListesiniCiz();
  mesajBasligiCiz();
  await gecmisiYukle();
  if (!oncedenBakilan) {
    const sonuc = await api("anahtar", { ad });
    if (secili !== ad) return;
    seciliAnahtar = sonuc.anahtar;
    mesajBasligiCiz();
  }
}

function izPenceresiniAc(ad, anahtar) {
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

function yeniSohbet() {
  bul("kisi-ad").value = "";
  bildir("kisi-bildirim", "");
  bul("kisi-pencere").showModal();
  bul("kisi-ad").focus();
}

bul("giris-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("giris"); });
bul("kayit-sec").addEventListener("click", () => { if (!islemde) kimlikSekmesi("kayit"); });
formIsle("kimlik-form", "erisim-bildirim", async () => {
  const parola = bul("parola").value;
  bul("parola").value = "";
  const sonuc = await api(komut, { ad: bul("kullanici").value, parola });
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

for (const id of ["cikis", "kasa-cikis"]) {
  bul(id).addEventListener("click", () => void isle(bul(id),
    id === "cikis" ? "sohbet-bildirim" : "erisim-bildirim", async () => {
      await api("cikis", {});
      csrf = undefined;
      durumuGoster({ durum: "giris" });
      kimlikSekmesi("giris");
      durumuGoster(await api("oturum"));
      bul("kullanici").focus();
    }));
}

for (const id of ["yeni-sohbet", "bos-yeni-sohbet"]) bul(id).addEventListener("click", yeniSohbet);
document.querySelectorAll("dialog .kapat").forEach((dugme) =>
  dugme.addEventListener("click", () => dugme.closest("dialog").close()));

formIsle("kisi-form", "kisi-bildirim", async () => {
  const ad = bul("kisi-ad").value.trim().normalize("NFC");
  if (ad === gorunum.ad) throw new Error("Sohbet için başka bir kullanıcı adı gir.");
  const { anahtar } = await api("anahtar", { ad });
  await sohbeteGit(ad, anahtar);
  bul("kisi-pencere").close();
  if (!anahtar.dogrulandi) izPenceresiniAc(ad, anahtar);
  else bul("mesaj").focus();
});
bul("sohbet-listesi").addEventListener("click", (olay) => {
  const dugme = olay.target.closest("button[data-ad]");
  if (dugme) void isle(dugme, "sohbet-bildirim", () => sohbeteGit(dugme.dataset.ad));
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
  if (!secili) return;
  seciliAnahtar = (await api("anahtar", { ad: secili })).anahtar;
  izPenceresiniAc(secili, seciliAnahtar);
}));
formIsle("iz-form", "iz-bildirim", async () => {
  const iz = bul("dogrulanacak-iz").value.trim().toLowerCase();
  if (!secili || !/^[a-f0-9]{64}$/.test(iz)) throw new Error("64 onaltılık karakterden oluşan parmak izini gir.");
  const sonuc = await api("guven", { ad: secili, iz });
  seciliAnahtar = { iz, onceki: iz, dogrulandi: true };
  durumuGoster(sonuc);
  bul("iz-pencere").close();
  bildir("sohbet-bildirim", "Parmak izi kaydedildi.");
  await gecmisiYukle();
  bul("mesaj").focus();
});
formIsle("mesaj-form", "sohbet-bildirim", async () => {
  if (!seciliAnahtar?.dogrulandi) return;
  const taslak = bul("mesaj").value;
  let sonuc;
  try {
    sonuc = await api("gonder", { ad: secili, metin: taslak });
  } catch (hata) {
    if (/anahtar değişikliği|onaysız anahtar/i.test(hata.message)) seciliAnahtar = null;
    throw hata;
  }
  if (bul("mesaj").value === taslak) bul("mesaj").value = "";
  durumuGoster(sonuc);
  if (sonuc.bekliyor) bildir("sohbet-bildirim", "Mesaj kasada bekliyor. Yeniden girişte tekrar gönderilecek.");
  await gecmisiYukle();
  bul("mesaj").focus();
});
bul("daha-eski").addEventListener("click", () => void isle(bul("daha-eski"), "sohbet-bildirim", () => gecmisiYukle(true)));
bul("yeniden-al").addEventListener("click", () => void isle(bul("yeniden-al"), "sohbet-bildirim", async () => {
  durumuGoster(await api("bekleyen", {}));
  await gecmisiYukle();
}));

document.addEventListener("visibilitychange", () => void yenile());
void yenile();
setInterval(() => void yenile(), 2000);
