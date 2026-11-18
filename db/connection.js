const { Pool } = require("pg");

// PG* ortam değişkenlerinden havuz oluşturur. İlk bağlantı sorgu sırasında açılır.
function pgHavuzuOlustur() {
  // Şema yanlışlıkla işletim sistemi kullanıcısının varsayılan veritabanına kurulmasın.
  if (!process.env.PGDATABASE?.trim() || !process.env.PGUSER?.trim()) {
    throw Object.assign(new Error("PGDATABASE ve PGUSER ortam değişkenlerini tanımla."), {
      code: "EKSIK_AYAR",
    });
  }

  const havuz = new Pool({ connectionTimeoutMillis: 5000 });
  havuz.on("error", (hata) => {
    console.error(`Boştaki PostgreSQL bağlantısı kesildi (${hata.code ?? "bilinmeyen hata"}).`);
  });
  return havuz;
}

module.exports = { pgHavuzuOlustur };
