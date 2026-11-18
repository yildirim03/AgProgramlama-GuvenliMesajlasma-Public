const { readFile } = require("node:fs/promises");
const { join } = require("node:path");
const { pgHavuzuOlustur } = require("./connection");

// Şemayı tek sorguda uygular. Komut biterken bağlantı havuzunu her durumda kapatır.
async function semayiKur() {
  const sql = await readFile(join(__dirname, "schema.sql"), "utf8");
  const havuz = pgHavuzuOlustur();
  try {
    await havuz.query(sql);
  } finally {
    await havuz.end();
  }
}

semayiKur()
  .then(() => console.log("PostgreSQL tabloları hazır."))
  .catch((hata) => {
    if (hata.code === "EKSIK_AYAR") {
      console.error(hata.message);
    } else {
      // Bağlantı ayarları ve sorgu verileri hata çıktısına yazılmaz.
      console.error(`PostgreSQL şeması kurulamadı (${hata.code ?? "bilinmeyen hata"}).`);
      console.error("PostgreSQL hizmetini, PG* ortam değişkenlerini ve veritabanı izinlerini kontrol et.");
    }
    process.exitCode = 1;
  });
