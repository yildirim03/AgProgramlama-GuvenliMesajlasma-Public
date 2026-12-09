// Tarayıcı ve birim testleri arasında paylaşılan saf doğrulama ve biçimlendirme yardımcıları.
const kodlayici = new TextEncoder();
const saatBicim = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const tarihBicim = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });
const kisaTarihBicim = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });

export const MESAJ_BAYT_SINIRI = 8192;
export const PAROLA_EN_AZ_KARAKTER = 7;

export function utf8BaytSayisi(metin) {
  return kodlayici.encode(typeof metin === "string" ? metin : "").length;
}

export function kayitParolasiniDenetle(parola, tekrar) {
  if (typeof parola !== "string" || parola !== tekrar) return "Hesap parolaları eşleşmiyor.";
  if ([...parola].length < PAROLA_EN_AZ_KARAKTER) return `Parola en az ${PAROLA_EN_AZ_KARAKTER} karakter olmalı.`;
  if (utf8BaytSayisi(parola) > 1024) return "Parola en fazla 1024 UTF-8 baytı olmalı.";
  return null;
}

export function parolaDegisiminiDenetle(eski, yeni, tekrar) {
  if (!eski) return "Mevcut parolayı gir.";
  if (typeof yeni !== "string" || yeni !== tekrar) return "Yeni parolalar eşleşmiyor.";
  if ([...yeni].length < PAROLA_EN_AZ_KARAKTER) return `Yeni parola en az ${PAROLA_EN_AZ_KARAKTER} karakter olmalı.`;
  if (utf8BaytSayisi(yeni) > 1024) return "Yeni parola en fazla 1024 UTF-8 baytı olmalı.";
  return null;
}

export function parmakIziGrupla(iz) {
  if (typeof iz !== "string" || !iz) return "";
  return iz.match(/.{1,4}/g)?.join(" ") ?? iz;
}

export function saatBicimle(zaman) {
  if (!zaman) return "";
  return saatBicim.format(new Date(zaman));
}

export function tarihAyraciEtiketi(zaman) {
  if (!zaman) return "";
  const gun = new Date(zaman);
  const bugun = new Date();
  const dun = new Date(bugun);
  dun.setDate(bugun.getDate() - 1);
  if (gun.toDateString() === bugun.toDateString()) return "Bugün";
  if (gun.toDateString() === dun.toDateString()) return "Dün";
  return tarihBicim.format(gun);
}

export function kisaZamanBicimle(zaman) {
  if (!zaman) return "";
  const gun = new Date(zaman);
  const bugun = new Date();
  return gun.toDateString() === bugun.toDateString() ? saatBicim.format(gun) : kisaTarihBicim.format(gun);
}

export function basHarf(ad) {
  return Array.from(ad ?? "").at(0)?.toLocaleUpperCase("tr") ?? "";
}
