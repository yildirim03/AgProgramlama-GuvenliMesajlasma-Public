const {
  createCipheriv, createDecipheriv, createHash, createPublicKey, diffieHellman,
  generateKeyPairSync, hkdfSync, randomBytes, randomUUID, sign, verify,
} = require("node:crypto");
const { kullaniciAdiniDogrula, ISTEMCI_SATIR_SINIRI } = require("../protocol");

const MESAJ_BAYT_SINIRI = ISTEMCI_SATIR_SINIRI;
const sha256 = (veri) => createHash("sha256").update(veri).digest("hex");
const kodla = (veri) => Buffer.from(JSON.stringify(veri), "utf8");
const b64 = (veri) => veri.toString("base64url");
const acikAnahtar = (key) => b64(key.export({ type: "spki", format: "der" }));
const gecerliAd = (ad) => typeof ad === "string" && kullaniciAdiniDogrula(ad) === ad;
// Eski grup adları imzalı zarflarda ve mevcut üyeliklerde geçerli kalır.
const gecerliGrup = (ad) => typeof ad === "string" && ad.length > 0 && ad.isWellFormed() && ad === ad.trim()
  && Buffer.byteLength(ad) <= 80 && !/[\p{Cc}\p{Cf}]/u.test(ad);
const GRUP_ADI_HATASI =
  "Grup adı en fazla 80 UTF-8 baytı olmalı, harf veya rakamla başlamalı ve yalnızca harf, rakam, nokta, alt çizgi veya tire içermeli.";
const gecerliYeniGrupAdi = (ad) => gecerliGrup(ad) && /^[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}._-]*$/u.test(ad);
const parmakIziMi = (deger) => typeof deger === "string" && /^[0-9a-f]{64}$/.test(deger);
const mesajKimligiMi = (deger) => typeof deger === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(deger);

function ikili(deger, alt, ust = alt) {
  if (typeof deger !== "string" || deger.length > Math.ceil(ust * 4 / 3)
    || !/^[a-zA-Z0-9_-]+$/.test(deger)) throw new Error("Geçersiz ikili alan.");
  const veri = Buffer.from(deger, "base64url");
  if (veri.length < alt || veri.length > ust || b64(veri) !== deger) {
    throw new Error("Geçersiz ikili alan.");
  }
  return veri;
}

function anahtariOku(deger, tur) {
  const key = createPublicKey({ key: ikili(deger, 44), type: "spki", format: "der" });
  if (key.asymmetricKeyType !== tur || acikAnahtar(key) !== deger) {
    throw new Error("Geçersiz açık anahtar.");
  }
  return key;
}

function kimlikOlustur() {
  return {
    imza: generateKeyPairSync("ed25519").privateKey,
    sifre: generateKeyPairSync("x25519").privateKey,
  };
}

// İmza anahtarı, kullanıcı adını ve iki açık anahtarı birbirine bağlar.
function demetOlustur(ad, kimlik) {
  const alanlar = [ad, acikAnahtar(createPublicKey(kimlik.imza)), acikAnahtar(createPublicKey(kimlik.sifre))];
  return [...alanlar, b64(sign(null, kodla(["kimlik-v1", ...alanlar]), kimlik.imza))];
}

function demetiDogrula(demet) {
  if (!Array.isArray(demet) || demet.length !== 4 || !gecerliAd(demet[0])) {
    throw new Error("Geçersiz anahtar demeti.");
  }
  const [ad, imza, sifre, kanit] = demet;
  const imzaKey = anahtariOku(imza, "ed25519");
  const sifreKey = anahtariOku(sifre, "x25519");
  const kimlik = kodla(["kimlik-v1", ad, imza, sifre]);
  if (!verify(null, kimlik, imzaKey, ikili(kanit, 64))) throw new Error("Anahtar imzası geçersiz.");
  return { ad, imzaKey, sifreKey, parmakIzi: sha256(kimlik) };
}

// Zarf alanlarının sırası, imza ve veritabanı hash'i için sabittir.
function imzalanan(paket) {
  return ["mesaj-v1", paket.h, paket.n, paket.c, paket.t];
}

function paketHashi(paket) {
  return sha256(kodla([...imzalanan(paket), paket.s]));
}

function paketiDogrula(paket, gonderen) {
  if (!paket || Object.keys(paket).length !== 5 || !Array.isArray(paket.h)
    || (paket.h.length !== 8 && paket.h.length !== 9)) {
    throw new Error("Geçersiz mesaj zarfı.");
  }
  const [id, kaynak, hedef, tur, grup, kaynakIz, hedefIz, gecici, zaman] = paket.h;
  if (!mesajKimligiMi(id) || kaynak !== gonderen.ad || !gecerliAd(hedef)
    || !["ozel", "yayin", "grup"].includes(tur) || (tur === "grup" ? !gecerliGrup(grup) : grup !== null)
    || kaynakIz !== gonderen.parmakIzi || !parmakIziMi(hedefIz)
    || (paket.h.length === 9 && (!Number.isSafeInteger(zaman) || zaman <= 0))) {
    throw new Error("Geçersiz mesaj başlığı.");
  }
  anahtariOku(gecici, "x25519");
  ikili(paket.n, 12);
  ikili(paket.c, 1, MESAJ_BAYT_SINIRI);
  ikili(paket.t, 16);
  if (!verify(null, kodla(imzalanan(paket)), gonderen.imzaKey, ikili(paket.s, 64))) {
    throw new Error("Mesaj imzası geçersiz.");
  }
}

function turetilmisAnahtar(ozel, acik, nonce, baslik) {
  const sir = diffieHellman({ privateKey: ozel, publicKey: acik });
  try {
    return Buffer.from(hkdfSync("sha256", sir, nonce, kodla(["aes-gcm-v1", baslik]), 32));
  } finally {
    sir.fill(0);
  }
}

// Her alıcıya yeni bir geçici X25519 anahtarı ve ayrı GCM zarfı üretilir.
function mesajiSifrele(metin, kaynak, kimlik, hedef, tur, grup) {
  if (typeof metin !== "string" || !metin.isWellFormed() || !metin.trim()
    || Buffer.byteLength(metin) > MESAJ_BAYT_SINIRI) {
    throw new Error(`Mesaj boş olamaz ve en fazla ${MESAJ_BAYT_SINIRI} UTF-8 baytı olabilir.`);
  }
  const { privateKey, publicKey } = generateKeyPairSync("x25519");
  const h = [
    randomUUID(), kaynak.ad, hedef.ad, tur, grup, kaynak.parmakIzi, hedef.parmakIzi, acikAnahtar(publicKey), Date.now(),
  ];
  const nonce = randomBytes(12);
  const key = turetilmisAnahtar(privateKey, hedef.sifreKey, nonce, h);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(kodla(h));
    const c = Buffer.concat([cipher.update(metin, "utf8"), cipher.final()]);
    const paket = { h, n: b64(nonce), c: b64(c), t: b64(cipher.getAuthTag()) };
    return { ...paket, s: b64(sign(null, kodla(imzalanan(paket)), kimlik.imza)) };
  } finally {
    key.fill(0);
  }
}

// İmza ve hedef kimliği geçerliyse GCM etiketi denetlenir ve metin açılır.
function mesajiAc(paket, kaynak, hedef, kimlik) {
  paketiDogrula(paket, kaynak);
  const { h } = paket;
  if (h[2] !== hedef.ad || h[6] !== hedef.parmakIzi) throw new Error("Mesaj bu anahtara ait değil.");
  const nonce = ikili(paket.n, 12);
  const key = turetilmisAnahtar(kimlik.sifre, anahtariOku(h[7], "x25519"), nonce, h);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAAD(kodla(h));
    decipher.setAuthTag(ikili(paket.t, 16));
    const veri = Buffer.concat([decipher.update(ikili(paket.c, 1, MESAJ_BAYT_SINIRI)), decipher.final()]);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(veri);
  } finally {
    key.fill(0);
  }
}

module.exports = {
  MESAJ_BAYT_SINIRI, sha256, gecerliAd, gecerliGrup, gecerliYeniGrupAdi, GRUP_ADI_HATASI, parmakIziMi, mesajKimligiMi,
  kimlikOlustur, demetOlustur, demetiDogrula, paketiDogrula, paketHashi, mesajiSifrele, mesajiAc,
};
