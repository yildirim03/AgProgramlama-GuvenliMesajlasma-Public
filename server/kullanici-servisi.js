const {
  GECERSIZ_KIMLIK: GECERSIZ_KIMLIK_MESAJI, YENI_PAROLA_HATASI,
  kullaniciAdiniDogrula, parolaGirdisiGecerliMi, yeniParolaGecerliMi,
} = require("../protocol");
const { parolaHashle, parolaDogrula } = require("./parola");

const GECERSIZ_GIRDI = Object.freeze({
  ok: false,
  kod: "GECERSIZ_GIRDI",
  mesaj: "Kullanıcı adını ve parola uzunluğunu kontrol et.",
});
const AD_KULLANIMDA = Object.freeze({
  ok: false,
  kod: "KULLANICI_ADI_KULLANIMDA",
  mesaj: "Kullanıcı adı zaten kullanımda.",
});
const GECERSIZ_KIMLIK = Object.freeze({
  ok: false,
  kod: "GECERSIZ_KIMLIK",
  mesaj: GECERSIZ_KIMLIK_MESAJI,
});
const SERVIS_HATASI = Object.freeze({
  ok: false,
  kod: "SERVIS_HATASI",
  mesaj: "İşlem şu anda tamamlanamadı.",
});
const GECERSIZ_YENI_PAROLA = Object.freeze({ ok: false, kod: "GECERSIZ_YENI_PAROLA", mesaj: YENI_PAROLA_HATASI });
const AYNI_PAROLA = Object.freeze({ ok: false, kod: "AYNI_PAROLA", mesaj: "Yeni hesap parolası eskisinden farklı olmalı." });

function kayitAdiniDogrula(ad) {
  return typeof ad === "string" ? kullaniciAdiniDogrula(ad) : null;
}

function basariliSonuc({ id, username, created_at }) {
  return { ok: true, kullanici: { id, username, created_at } };
}

// veritabani bir pg havuzu veya istemcisidir. Bağlantının ömrünü çağıran yönetir.
function kullaniciServisiOlustur(veritabani) {
  // Kullanıcı adı ve parola geçerliyse yalnızca sürümlü parola hash'ini saklar.
  async function kullaniciKaydet(kullaniciAdi, parola) {
    const ad = kayitAdiniDogrula(kullaniciAdi);
    if (ad === null) return GECERSIZ_GIRDI;

    try {
      const parolaHashi = await parolaHashle(parola);
      if (parolaHashi === null) return GECERSIZ_GIRDI;

      // Aynı adla eşzamanlı kayıtları tablonun UNIQUE kısıtı tek işlemde engeller.
      const { rows: [kayit] } = await veritabani.query(
        `INSERT INTO public.users (username, password_hash)
         VALUES ($1, $2)
         ON CONFLICT (username) DO NOTHING
         RETURNING id, username, created_at`,
        [ad, parolaHashi],
      );
      return kayit ? basariliSonuc(kayit) : AD_KULLANIMDA;
    } catch {
      // Veritabanı ayrıntıları ve parola verileri servis yanıtına taşınmaz.
      return SERVIS_HATASI;
    }
  }

  // Aday parolayı doğrular. Yanlış parola ve bulunamayan kullanıcı aynı yanıtı alır.
  async function kullaniciDogrula(kullaniciAdi, parola) {
    const ad = kayitAdiniDogrula(kullaniciAdi);
    if (ad === null) return GECERSIZ_KIMLIK;

    try {
      const { rows: [kayit] } = await veritabani.query(
        `SELECT id, username, password_hash, created_at
         FROM public.users
         WHERE username = $1`,
        [ad],
      );
      const gecerli = await parolaDogrula(parola, kayit?.password_hash);
      return gecerli ? basariliSonuc(kayit) : GECERSIZ_KIMLIK;
    } catch {
      return SERVIS_HATASI;
    }
  }

  // kullaniciAdi TLS oturumundan gelir. Hash koşulu eşzamanlı değişikliklerin üzerine yazmayı engeller.
  async function parolaDegistir(kullaniciAdi, eski, yeni) {
    const ad = kayitAdiniDogrula(kullaniciAdi);
    if (ad === null || !parolaGirdisiGecerliMi(eski)) return GECERSIZ_KIMLIK;
    if (!yeniParolaGecerliMi(yeni)) return GECERSIZ_YENI_PAROLA;
    if (eski === yeni) return AYNI_PAROLA;
    try {
      const { rows: [kayit] } = await veritabani.query(
        "SELECT id, password_hash FROM public.users WHERE username = $1", [ad],
      );
      if (!await parolaDogrula(eski, kayit?.password_hash)) return GECERSIZ_KIMLIK;
      const yeniHash = await parolaHashle(yeni);
      const { rowCount } = await veritabani.query(
        "UPDATE public.users SET password_hash = $1 WHERE id = $2 AND password_hash = $3",
        [yeniHash, kayit.id, kayit.password_hash],
      );
      return rowCount === 1 ? { ok: true } : GECERSIZ_KIMLIK;
    } catch {
      return SERVIS_HATASI;
    }
  }

  return { kullaniciKaydet, kullaniciDogrula, parolaDegistir };
}

module.exports = { kullaniciServisiOlustur };
