const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const tls = require("node:tls");
const { StringDecoder } = require("node:string_decoder");
const { test } = require("node:test");
const { loglayiciOlustur } = require("../server/loglayici");
const {
  ISTEMCI_SATIR_SINIRI,
  GIRIS_ONAYI,
  KIMLIK_HATASI,
  KIMLIK_KAPANISI,
  GIRIS_GEREKLI,
  GECERSIZ_KIMLIK,
  soketeSatirYaz,
  satirOkuyucu,
} = require("../protocol");
const {
  sertifika, testParolasi, testKasaParolasi, dinle, baglan, katil, kimlikSatiri, satirlariOku, terminalIstemcisi, testKimligi,
} = require("../test-destek/oturum");

const { demetOlustur, demetiDogrula, mesajiAc } = require("../e2e/kriptografi");
const { cerceveOku, cerceveYaz } = require("../e2e/tasima");

const testAyarlari = { timeout: 5000 };
const terminalMenusu = "Kayıt için /kayit, giriş için /giris yaz.";

test("Soket yazma sınırı sıradaki satırın UTF-8 baytlarını ve LF'yi sayar", () => {
  const yazilanlar = [];
  const socket = {
    destroyed: false,
    writableEnded: false,
    writableLength: 512 * 1024 - 3,
    write: (satir) => yazilanlar.push(satir),
    destroy() { this.destroyed = true; },
  };

  assert.equal(soketeSatirYaz(socket, "ğ"), true);
  assert.deepEqual(yazilanlar, ["ğ\n"]);
  socket.writableLength++;
  assert.equal(soketeSatirYaz(socket, "ğ"), false);
  assert.equal(socket.destroyed, true);
  assert.deepEqual(yazilanlar, ["ğ\n"]);
});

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

  await ali.sohbet("/grup-olustur ders");
  await ali.oku("ders grubu oluşturuldu.");
  await ali.sohbet("broadcast");
  await selin.oku("Ali: broadcast");

  aday.yaz(kimlikSatiri("LOGIN", "Deniz"));
  await aday.oku(GIRIS_ONAYI);
  await aday.hazirla("Deniz");
  await aday.sohbet("@Ali geçerli özel mesaj");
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
  await gonderen.hazirla("Çağrı");
  await gonderen.sohbet("ilk mesaj");
  await gonderen.sohbet("@Deniz ikinci mesaj");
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
  await gonderen.sohbet("geçerli");
  await gozlemci.oku("Sonraki: geçerli");
});

test("Özel mesaj NFC biçiminden ve 32 karakterlik kullanıcı adından gönderilebilir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ad = "a".repeat(32);
  const gonderen = await katil(t, port, ad);
  const alici = await katil(t, port, "Çağrı");

  await gonderen.sohbet("@C\u0327ag\u0306rı selam");
  await alici.oku(`[Özel] ${ad}: selam`);
});

test("Grup oluşturma, katılma ve üye denetimi çalışır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ece = await katil(t, port, "Ece");
  const can = await katil(t, port, "Can");
  const ada = await katil(t, port, "Ada");

  await ece.sohbet("/grup-olustur ders");
  await ece.oku("ders grubu oluşturuldu.");
  for (const komut of ["/grup-olustur ders", "/grup-katil eksik", "/grup-mesaj ders izinsiz", "/grup-katil ders", "/grup-katil ders"]) {
    await can.sohbet(komut);
  }
  await can.oku("Bu grup zaten var.");
  await can.oku("Böyle bir grup bulunamadı.");
  await can.oku("Bu grubun üyesi değilsin.");
  await can.oku("ders grubuna katıldın.");
  await can.oku("Zaten bu grubun üyesisin.");

  await ece.sohbet("/grup-mesaj ders ekip selam");
  await ece.sohbet("@Ada kişisel selam");
  await can.oku("[ders] Ece: ekip selam");
  await ada.oku("[Özel] Ece: kişisel selam");
});

test("Normal ve ani kopuş oturumu temizler, grup üyeliği açık ayrılmaya kadar korunur", testAyarlari, async (t) => {
  const { port, sunucu } = await dinle(t);
  const kurucu = await katil(t, port, "Ali");
  const uyeBaglantisi = once(sunucu, "secureConnection");
  const uye = await katil(t, port, "Ece");
  const [sunucuSoketi] = await uyeBaglantisi;
  await kurucu.sohbet("/grup-olustur ders");
  await kurucu.oku("ders grubu oluşturuldu.");
  await uye.sohbet("/grup-katil ders");
  await uye.oku("ders grubuna katıldın.");

  kurucu.socket.end();
  await kurucu.kapandi;
  const yeniden = await katil(t, port, "Ali");
  await yeniden.sohbet("/grup-katil ders");
  await yeniden.oku("Zaten bu grubun üyesisin.");

  // Yeni oturumdan önce TLS soketinin sunucuda kapandığını bekle.
  const sunucudaKapandi = new Promise((resolve) => sunucuSoketi.once("close", resolve));
  uye.socket.destroy();
  await sunucudaKapandi;
  const tekrarKatilan = await katil(t, port, "Ece");
  await tekrarKatilan.sohbet("/grup-katil ders");
  await tekrarKatilan.oku("Zaten bu grubun üyesisin.");
  await yeniden.sohbet("/grup-ayril ders");
  await yeniden.oku("ders grubundan ayrıldın.");
  await tekrarKatilan.sohbet("/grup-ayril ders");
  await tekrarKatilan.oku("ders grubundan ayrıldın.");
  await tekrarKatilan.sohbet("/grup-olustur ders");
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
  await yeniden.sohbet("/grup-katil ders");
  await yeniden.oku("Böyle bir grup bulunamadı.");
  await yeniden.sohbet("@Deniz merhaba");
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
  await oku("Anahtar parolası: Sunucu bildirimi: Çağrı: bir");
  await oku("Sunucu bildirimi: ikinci satır");
  giris.write(`${testParolasi}\r\n`);
  await oku("");
  await oku(/Anahtar parolası hesap parolasından farklı olmalı/);
  giris.write(`${testKasaParolasi}\r\n`);
  await oku("Anahtar parolası: ");

  async function istekBekle(komut) {
    let istek;
    await istemcidenOku((satir) => { istek = cerceveOku(satir); });
    assert.equal(istek[1], komut);
    return istek;
  }
  function cevap(id, veri) {
    socket.write(cerceveYaz(["sonuc", id, veri]) + "\n");
  }
  const [anahtarId, , demet] = await istekBekle("anahtar-yayimla");
  const kaynak = demetiDogrula(demet);
  cevap(anahtarId, kaynak.parmakIzi);
  await oku("Şifreli oturum hazır.");
  await oku(/^Parmak izin /);
  const [bekleyenId] = await istekBekle("bekleyen");
  cevap(bekleyenId, { paketler: [], sonraki: null });
  socket.write("Deniz: imzasız sahte mesaj\n");
  await oku("Sunucu bildirimi: Deniz: imzasız sahte mesaj");

  giris.write("a".repeat(ISTEMCI_SATIR_SINIRI + 1) + "\n");
  await oku(/Mesaj en fazla 8192 bayt/);
  giris.write("geçerli mesaj\r\n");
  const [hedefId] = await istekBekle("hedefler");
  const deniz = testKimligi("Deniz");
  const denizDemeti = demetOlustur("Deniz", deniz);
  cevap(hedefId, { demetler: [denizDemeti], surum: null });
  const [mesajId, , , , , paketler] = await istekBekle("gonder");
  assert.equal(mesajiAc(paketler[0], kaynak, demetiDogrula(denizDemeti), deniz), "geçerli mesaj");
  cevap(mesajId, "Mesaj kabul edildi.");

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

test("Satır okuyucu şifreli önek bölündüğünde geniş sınırı yalnız o çerçeveye uygular", () => {
  const satirlar = [];
  let asildi = 0;
  const oku = satirOkuyucu(8, (satir) => satirlar.push(satir), () => asildi++, { onek: "E2E|", sinir: 16 });
  oku("E2");
  oku("E|uzunmetin\n123456789\n");
  assert.deepEqual(satirlar, ["E2E|uzunmetin"]);
  assert.equal(asildi, 1);
});

test("Yapılandırılmış loglayıcı denetim ve hata kayıtlarını dosyalara yazar, sunucu bağlantı sınırını uygular", testAyarlari, async (t) => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), "bsm451-log-"));
  t.after(() => fs.rmSync(dizin, { recursive: true, force: true }));
  const loglayici = loglayiciOlustur({ dizin, konsol: false });
  const { sunucu, port } = await dinle(t, require("../test-destek/oturum").testSunucusu({
    maxBaglanti: 42, loglayici,
  }));
  assert.equal(sunucu.maxConnections, 42);

  const ali = await katil(t, port, "Ali");
  ali.socket.end();
  await ali.kapandi;
  loglayici.hata("ornek_hata", { kod: "TEST" });
  await loglayici.kapat();

  const audit = fs.readFileSync(path.join(dizin, "audit.log"), "utf8").trim().split("\n").map(JSON.parse);
  const error = fs.readFileSync(path.join(dizin, "error.log"), "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(audit.some((k) => k.olay === "giris_basarili" && k.kullanici === "Ali"));
  assert.ok(audit.some((k) => k.olay === "oturum_kapandi" && k.kullanici === "Ali"));
  assert.equal(error[0].olay, "ornek_hata");
  assert.equal(error[0].kod, "TEST");
});
