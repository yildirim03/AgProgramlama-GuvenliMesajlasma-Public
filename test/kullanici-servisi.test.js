const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parolaHashle, parolaDogrula } = require("../server/parola");
const { kullaniciServisiOlustur } = require("../server/kullanici-servisi");

const testParolasi = "  örnek doğrulama parolası  ";
const kullanici = { id: "1", username: "Işıl", created_at: new Date(0) };

test("Aynı parola için her kayıt farklı bir salt ve hash üretir", async () => {
  const [ilk, ikinci] = await Promise.all([parolaHashle(testParolasi), parolaHashle(testParolasi)]);
  assert.match(ilk, /^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.match(ikinci, /^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
  assert.notEqual(ilk.split("$")[1], ikinci.split("$")[1]);
  assert.notEqual(ilk.split("$")[2], ikinci.split("$")[2]);
  assert.equal(ilk.includes(testParolasi), false);
  assert.equal(await parolaDogrula(testParolasi, ilk), true);
  assert.equal(await parolaDogrula(testParolasi.trim(), ilk), false);
});

test("Parola sınırları karakter sayısını ve UTF-8 baytlarını ayrı denetler", async () => {
  for (const girdi of ["a".repeat(14), "🔑".repeat(257), "a".repeat(15) + "\uD800", null, 123]) {
    assert.equal(await parolaHashle(girdi), null);
  }
  const altSinir = "🔑".repeat(15);
  const ustSinir = "🔑".repeat(256);
  assert.equal(await parolaDogrula(altSinir, await parolaHashle(altSinir)), true);
  assert.equal(await parolaDogrula(ustSinir, await parolaHashle(ustSinir)), true);
});

test("Geçersiz hash biçimi ve eksik parola güvenli biçimde reddedilir", async () => {
  const kayit = await parolaHashle(testParolasi);
  for (const bozuk of [undefined, kayit.slice(0, -2), kayit.replace("v1", "v2"), kayit + "\n"]) {
    assert.equal(await parolaDogrula(testParolasi, bozuk), false);
  }
  assert.equal(await parolaDogrula("", kayit), false);
});

test("Kayıt normalleştirilmiş adı ve hash'i SQL parametreleri olarak gönderir", async () => {
  const sorgular = [];
  const servis = kullaniciServisiOlustur({
    async query(sql, parametreler) {
      sorgular.push({ sql, parametreler });
      return { rows: [kullanici] };
    },
  });

  assert.deepEqual(await servis.kullaniciKaydet(" Is\u0327ıl ", testParolasi), { ok: true, kullanici });
  assert.equal(sorgular.length, 1);
  const [{ sql, parametreler }] = sorgular;
  assert.match(sql, /VALUES \(\$1, \$2\)/);
  assert.match(sql, /ON CONFLICT \(username\) DO NOTHING/);
  assert.match(sql, /RETURNING id, username, created_at$/);
  assert.equal(parametreler[0], "Işıl");
  assert.equal(parametreler.length, 2);
  assert.equal(await parolaDogrula(testParolasi, parametreler[1]), true);
});

test("Geçersiz kayıt bilgileri ve geçersiz doğrulama adı sorguya gitmez", async () => {
  let sorguSayisi = 0;
  const servis = kullaniciServisiOlustur({
    async query() {
      sorguSayisi++;
      return { rows: [] };
    },
  });

  assert.equal((await servis.kullaniciKaydet("iki kelime", testParolasi)).kod, "GECERSIZ_GIRDI");
  assert.equal((await servis.kullaniciKaydet("Işıl", "kısa")).kod, "GECERSIZ_GIRDI");
  assert.equal((await servis.kullaniciDogrula(123, testParolasi)).kod, "GECERSIZ_KIMLIK");
  assert.equal(sorguSayisi, 0);
});

test("Çakışan kullanıcı adı ikinci bir kayıt oluşturmaz", async () => {
  const servis = kullaniciServisiOlustur({ query: async () => ({ rows: [] }) });
  const sonuc = await servis.kullaniciKaydet("Işıl", testParolasi);
  assert.equal(sonuc.ok, false);
  assert.equal(sonuc.kod, "KULLANICI_ADI_KULLANIMDA");
});

test("Kimlik doğrulama hash'i döndürmez ve olumsuz yanıtları ayırmaz", async () => {
  const password_hash = await parolaHashle(testParolasi);
  const kayitlar = new Map([
    ["Işıl", { ...kullanici, password_hash }],
    ["Bozuk", { ...kullanici, password_hash: "desteklenmeyen" }],
  ]);
  const sorgular = [];
  const servis = kullaniciServisiOlustur({
    async query(sql, parametreler) {
      sorgular.push({ sql, parametreler });
      const kayit = kayitlar.get(parametreler[0]);
      return { rows: kayit ? [kayit] : [] };
    },
  });

  assert.deepEqual(await servis.kullaniciDogrula("  Is\u0327ıl", testParolasi), { ok: true, kullanici });
  const yanlis = await servis.kullaniciDogrula("Işıl", "yanlış doğrulama parolası");
  const eksik = await servis.kullaniciDogrula("Eksik", testParolasi);
  const bozuk = await servis.kullaniciDogrula("Bozuk", testParolasi);
  assert.deepEqual(yanlis, { ok: false, kod: "GECERSIZ_KIMLIK", mesaj: "Kullanıcı adı veya parola hatalı." });
  assert.deepEqual(eksik, yanlis);
  assert.deepEqual(bozuk, yanlis);
  assert.deepEqual(sorgular.map(({ parametreler }) => parametreler), [["Işıl"], ["Işıl"], ["Eksik"], ["Bozuk"]]);
  assert.ok(sorgular.every(({ sql }) => /WHERE username = \$1$/.test(sql)));
});

test("Veritabanı hatası kullanıcıya ayrıntısız bir servis yanıtı verir", async () => {
  const servis = kullaniciServisiOlustur({
    async query() {
      throw new Error("İç veritabanı ayrıntısı");
    },
  });
  const beklenen = { ok: false, kod: "SERVIS_HATASI", mesaj: "İşlem şu anda tamamlanamadı." };
  assert.deepEqual(await servis.kullaniciKaydet("Işıl", testParolasi), beklenen);
  assert.deepEqual(await servis.kullaniciDogrula("Işıl", testParolasi), beklenen);
});
