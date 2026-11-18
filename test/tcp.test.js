const assert = require("node:assert/strict");
const { once } = require("node:events");
const tls = require("node:tls");
const { StringDecoder } = require("node:string_decoder");
const { test } = require("node:test");
const { istemciBaslat } = require("../client/client");
const {
  ISTEMCI_SATIR_SINIRI,
  GIRIS_ONAYI,
  KIMLIK_HATASI,
  KIMLIK_KAPANISI,
  GIRIS_GEREKLI,
  GECERSIZ_KIMLIK,
  satirOkuyucu,
} = require("../protocol");
const {
  sertifika, testParolasi, dinle, baglan, katil, kimlikSatiri, satirlariOku, terminalIstemcisi,
} = require("../test-destek/oturum");

const testAyarlari = { timeout: 5000 };
const terminalMenusu = "Kayıt için /kayit, giriş için /giris yaz.";

test("Satır okuyucu bölünmüş UTF-8 metnini ve LF/CRLF satırlarını ayırır", () => {
  const satirlar = [];
  const coz = new StringDecoder("utf8");
  const oku = satirOkuyucu(16, (satir) => satirlar.push(satir), () => {
    assert.fail("Satır sınırı aşılmamalı.");
  });
  const veri = Buffer.from("Çağrı\r\nözel\nson");
  // İlk parça Ç'nin yalnızca ilk baytını içerir. Karakter ve satır sınırları ayrı ayrı bölünür.
  oku(coz.write(veri.subarray(0, 1)));
  oku(coz.write(veri.subarray(1, Buffer.byteLength("Çağrı\r"))));
  assert.deepEqual(satirlar, []);
  oku(coz.write(veri.subarray(Buffer.byteLength("Çağrı\r"))));
  assert.deepEqual(satirlar, ["Çağrı", "özel"]);
  oku(coz.write(Buffer.from("\n")));
  assert.deepEqual(satirlar, ["Çağrı", "özel", "son"]);
});

test("Satır sınırı UTF-8 baytlarına göre uygulanır ve CRLF satırı sınıra dahil edilmez", () => {
  const satirlar = [];
  let hataSayisi = 0;
  const oku = satirOkuyucu(4, (satir) => satirlar.push(satir), () => hataSayisi++);
  oku("öş\r");
  oku("\nöş");
  oku("x");
  oku("\ngeç\n");
  assert.deepEqual(satirlar, ["öş"]);
  assert.equal(hataSayisi, 1);
});

test("Giriş öncesi broadcast, özel mesaj ve grup işlemleri engellenir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const selin = await katil(t, port, "Selin");
  const aday = await baglan(t, port);

  aday.yaz("erken yayın\n@Ali erken özel\n/grup-olustur ders\n/grup-katil ders\n/grup-mesaj ders erken\n");
  for (let i = 0; i < 5; i++) await aday.oku(GIRIS_GEREKLI);

  ali.yaz("/grup-olustur ders\nbroadcast\n");
  await ali.oku("ders grubu oluşturuldu.");
  await selin.oku("Ali: broadcast");

  aday.yaz(kimlikSatiri("LOGIN", "Deniz"));
  await aday.oku(GIRIS_ONAYI);
  aday.yaz("@Ali geçerli özel mesaj\n");
  await ali.oku("[Özel] Deniz: geçerli özel mesaj");
});

test("Sunucu bölünmüş LOGIN ile tek yazımdaki birden fazla mesajı işler", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const alici = await katil(t, port, "Deniz");
  const gonderen = await baglan(t, port);
  const komut = Buffer.from(kimlikSatiri("LOGIN", "Çağrı").replace(/\n$/, "\r\n"));
  const kesim = Buffer.byteLength('LOGIN|["') + 1;

  gonderen.yaz(komut.subarray(0, kesim));
  gonderen.yaz(komut.subarray(kesim));
  await gonderen.oku(GIRIS_ONAYI);
  gonderen.yaz("ilk mesaj\r\n@Deniz ikinci mesaj\n");
  await alici.oku("Çağrı: ilk mesaj");
  await alici.oku("[Özel] Çağrı: ikinci mesaj");
});

test("Geçersiz, fazla uzun ve kullanımda olan adlar reddedilir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const gozlemci = await katil(t, port, "Deniz");
  await katil(t, port, "Işıl");

  for (const ad of ["", "iki kelime", "ad|soyad", "Ali\u0000", "a".repeat(33)]) {
    const istemci = await baglan(t, port);
    istemci.yaz(kimlikSatiri("LOGIN", ad));
    await istemci.oku(KIMLIK_HATASI + GECERSIZ_KIMLIK);
    istemci.socket.end();
    await istemci.kapandi;
  }

  const cakisan = await baglan(t, port);
  cakisan.yaz(kimlikSatiri("LOGIN", "Is\u0327ıl"));
  await cakisan.oku(KIMLIK_KAPANISI + "Bu hesabın zaten açık bir oturumu var.");
  await cakisan.kapandi;

  const gonderen = await katil(t, port, "Sonraki");
  gonderen.yaz("geçerli\n");
  await gozlemci.oku("Sonraki: geçerli");
});

test("Özel mesaj NFC biçiminden ve 32 karakterlik kullanıcı adından gönderilebilir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ad = "a".repeat(32);
  const gonderen = await katil(t, port, ad);
  const alici = await katil(t, port, "Çağrı");

  gonderen.yaz("@C\u0327ag\u0306rı selam\n");
  await alici.oku(`[Özel] ${ad}: selam`);
});

test("Grup oluşturma, katılma ve üye denetimi çalışır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ece = await katil(t, port, "Ece");
  const can = await katil(t, port, "Can");
  const ada = await katil(t, port, "Ada");

  ece.yaz("/grup-olustur ders\n");
  await ece.oku("ders grubu oluşturuldu.");
  can.yaz("/grup-olustur ders\n/grup-katil eksik\n/grup-mesaj ders izinsiz\n/grup-katil ders\n/grup-katil ders\n");
  await can.oku("Bu grup zaten var.");
  await can.oku("Böyle bir grup bulunamadı.");
  await can.oku("Bu grubun üyesi değilsin.");
  await can.oku("ders grubuna katıldın.");
  await can.oku("Zaten bu grubun üyesisin.");

  ece.yaz("/grup-mesaj ders ekip selam\n@Ada kişisel selam\n");
  await can.oku("[ders] Ece: ekip selam");
  await ada.oku("[Özel] Ece: kişisel selam");
});

test("Normal ve ani kopuş adları ve üyelikleri temizler, boş gruplar yeniden oluşturulur", testAyarlari, async (t) => {
  const { port, sunucu } = await dinle(t);
  const kurucu = await katil(t, port, "Ali");
  const uyeBaglantisi = once(sunucu, "secureConnection");
  const uye = await katil(t, port, "Ece");
  const [sunucuSoketi] = await uyeBaglantisi;
  kurucu.yaz("/grup-olustur ders\n");
  await kurucu.oku("ders grubu oluşturuldu.");
  uye.yaz("/grup-katil ders\n");
  await uye.oku("ders grubuna katıldın.");

  kurucu.socket.end();
  await kurucu.kapandi;
  const yeniden = await katil(t, port, "Ali");
  yeniden.yaz("/grup-mesaj ders eski üyelik\n");
  await yeniden.oku("Bu grubun üyesi değilsin.");

  // Yeni oturumdan önce TLS soketinin sunucuda kapandığını bekle.
  const sunucudaKapandi = new Promise((resolve) => sunucuSoketi.once("close", resolve));
  uye.socket.destroy();
  await sunucudaKapandi;
  const tekrarKatilan = await katil(t, port, "Ece");
  tekrarKatilan.yaz("/grup-katil ders\n/grup-olustur ders\n");
  await tekrarKatilan.oku("Böyle bir grup bulunamadı.");
  await tekrarKatilan.oku("ders grubu oluşturuldu.");
});

test("Oturum açıkken eski JOIN bağlantıyı kapatır ve arkadaki komut işlenmez", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const gozlemci = await katil(t, port, "Deniz");
  ali.yaz("JOIN|Yeni\n/grup-olustur ders\niletilmemeli\n");
  await ali.oku(KIMLIK_KAPANISI + "JOIN kaldırıldı. LOGIN ile giriş yap.");
  await ali.kapandi;

  const yeniden = await katil(t, port, "Ali");
  yeniden.yaz("/grup-katil ders\n@Deniz merhaba\n");
  await yeniden.oku("Böyle bir grup bulunamadı.");
  await gozlemci.oku("[Özel] Ali: merhaba");
});

test("Sonlandırılmamış büyük mesaj reddedilir ve kullanıcı adı serbest kalır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  ali.yaz("ş".repeat(ISTEMCI_SATIR_SINIRI / 2) + "a");
  await ali.oku(/bayt sınırını aştı/);
  await ali.kapandi;
  await katil(t, port, "Ali");
});

test("İstemci LOGIN onayından sonra gönderir, gelen satırları ayırır ve kapanır", testAyarlari, async (t) => {
  const { sunucu, port } = await dinle(t, tls.createServer(sertifika));
  const baglanti = once(sunucu, "secureConnection");
  const { giris, cikis, hataCikisi, sonuc } = terminalIstemcisi(t, "Çağrı", { port });
  const oku = satirlariOku(cikis);
  const [socket] = await baglanti;
  const istemcidenOku = satirlariOku(socket);
  await oku(terminalMenusu);

  giris.write("erken mesaj\r\n");
  await oku(GIRIS_GEREKLI);
  giris.write(`/giris\r\n${testParolasi}\r\n`);
  await oku("Parola: ");
  await istemcidenOku(kimlikSatiri("LOGIN", "Çağrı").slice(0, -1));

  const yanit = Buffer.from("LOGIN_OK\r\nÇağrı: bir\nikinci satır\r\n");
  socket.write(yanit.subarray(0, 10));
  socket.write(yanit.subarray(10));
  await oku("Çağrı olarak sunucuya katıldın.");
  await oku("Çağrı: bir");
  await oku("ikinci satır");

  giris.write("a".repeat(ISTEMCI_SATIR_SINIRI + 1) + "\n");
  await oku(/Mesaj en fazla 8192 bayt/);
  giris.write("geçerli mesaj\r\n");
  await istemcidenOku("geçerli mesaj");

  socket.end();
  await oku("Sunucu bağlantısı kapandı.");
  assert.equal(await sonuc, 0);
  assert.equal(hataCikisi.read(), null);
});

test("İstemci reddedilen oturum nedenini gösterir ve hata koduyla kapanır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  await katil(t, port, "Ali");
  const istemci = terminalIstemcisi(t, "Ali", { port });
  const oku = satirlariOku(istemci.cikis);
  await oku(terminalMenusu);
  istemci.giris.write(`/giris\n${testParolasi}\n`);
  assert.equal(await istemci.sonuc, 1);
  assert.match(istemci.hataCikisi.read().toString(), /zaten açık bir oturumu var/);
});

test("İstemci eksik kullanıcı adını ve bağlantı reddini anlaşılır bildirir", testAyarlari, async (t) => {
  const { sunucu, port } = await dinle(t);
  await new Promise((resolve) => sunucu.close(resolve));
  const eksik = terminalIstemcisi(t, undefined, { port });
  assert.equal(await eksik.sonuc, 1);
  assert.match(eksik.hataCikisi.read().toString(), /npm run client/);

  const kapali = terminalIstemcisi(t, "Ali", { port });
  assert.equal(await kapali.sonuc, 1);
  assert.match(kapali.hataCikisi.read().toString(), /Sunucuya bağlanılamadı/);
});
