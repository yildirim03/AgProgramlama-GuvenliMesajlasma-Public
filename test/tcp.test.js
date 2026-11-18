const assert = require("node:assert/strict");
const { once } = require("node:events");
const net = require("node:net");
const readline = require("node:readline");
const { PassThrough } = require("node:stream");
const { StringDecoder } = require("node:string_decoder");
const { test } = require("node:test");
const { istemciBaslat } = require("../client/client");
const {
  ISTEMCI_SATIR_SINIRI,
  JOIN_ONAYI,
  JOIN_RED,
  KULLANICI_ADI_HATASI,
  satirOkuyucu,
} = require("../protocol");
const { sunucuOlustur } = require("../server/server");

// Bu testlerde doğrudan TCP kullanarak satır protokolünü TLS'ten bağımsız sınarız.
function testIstemcisiniBaslat(ad, ayarlar) {
  return istemciBaslat(ad, {
    ...ayarlar,
    host: "localhost",
    testIcinBaglantiKur: net.createConnection,
  });
}

const testAyarlari = { timeout: 5000 };
const onceJoin = "Önce JOIN işlemini tamamlamalısın.";

// t test bağlamıdır. Verilen sunucuyu localhost'ta işletim sisteminin seçtiği boş portta açar.
// Test sonunda açık soketleri kapatır ve sunucunun dinlemeyi bırakmasını bekler.
async function dinle(t, sunucu = sunucuOlustur({
  testIcinSunucuOlustur: (baglanti) => net.createServer(baglanti),
})) {
  const soketler = new Set();
  sunucu.on("connection", (socket) => {
    soketler.add(socket);
    socket.once("close", () => soketler.delete(socket));
  });
  t.after(async () => {
    for (const socket of soketler) socket.destroy();
    if (sunucu.listening) {
      await new Promise((resolve) => sunucu.close(resolve));
    }
  });
  sunucu.listen(0, "localhost");
  await once(sunucu, "listening");
  return { sunucu, soketler, port: sunucu.address().port };
}

// giris akışından sıradaki satırı okuyan bir doğrulayıcı döndürür.
// Beklenti olarak tam metin veya düzenli ifade alır.
function satirlariOku(giris) {
  const rl = readline.createInterface({ input: giris, crlfDelay: Infinity });
  const satirlar = rl[Symbol.asyncIterator]();
  return async (beklenen) => {
    const { value, done } = await satirlar.next();
    assert.equal(done, false, "Beklenen satır gelmeden akış kapandı.");
    if (beklenen instanceof RegExp) {
      assert.match(value, beklenen);
    } else {
      assert.equal(value, beklenen);
    }
  };
}

// Test için belirtilen porta ham TCP bağlantısı açar. JOIN öncesi senaryolar burada başlar.
async function baglan(t, port) {
  const socket = net.createConnection({ host: "localhost", port });
  const kapandi = new Promise((resolve) => socket.once("close", resolve));
  const oku = satirlariOku(socket);
  t.after(() => socket.destroy());
  await once(socket, "connect");
  return { socket, oku, kapandi, yaz: (veri) => socket.write(veri) };
}

// Test için belirtilen porta bağlanır, ad ile JOIN gönderir ve onay gelince istemciyi döndürür.
async function katil(t, port, ad) {
  const istemci = await baglan(t, port);
  istemci.yaz(`JOIN|${ad}\n`);
  await istemci.oku(JOIN_ONAYI);
  return istemci;
}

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

test("JOIN öncesi broadcast, özel mesaj ve grup işlemleri engellenir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const selin = await katil(t, port, "Selin");
  const aday = await baglan(t, port);

  aday.yaz("erken yayın\n@Ali erken özel\n/grup-olustur ders\n/grup-katil ders\n/grup-mesaj ders erken\n");
  for (let i = 0; i < 5; i++) await aday.oku(onceJoin);

  ali.yaz("/grup-olustur ders\nbroadcast\n");
  await ali.oku("ders grubu oluşturuldu.");
  await selin.oku("Ali: broadcast");

  aday.yaz("JOIN|Deniz\n");
  await aday.oku(JOIN_ONAYI);
  aday.yaz("@Ali geçerli özel mesaj\n");
  await ali.oku("[Özel] Deniz: geçerli özel mesaj");
});

test("TCP sunucusu bölünmüş JOIN ile tek yazımdaki birden fazla mesajı işler", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const alici = await katil(t, port, "Deniz");
  const gonderen = await baglan(t, port);
  const join = Buffer.from("JOIN|Çağrı\r");

  gonderen.yaz(join.subarray(0, 6));
  gonderen.yaz(join.subarray(6));
  gonderen.yaz("\nilk mesaj\r\n@Deniz ikinci mesaj\n");

  await gonderen.oku(JOIN_ONAYI);
  await alici.oku("Çağrı: ilk mesaj");
  await alici.oku("[Özel] Çağrı: ikinci mesaj");
});

test("Geçersiz, fazla uzun ve kullanımda olan adlar reddedilir", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const gozlemci = await katil(t, port, "Deniz");
  await katil(t, port, "Işıl");

  for (const ad of ["", "iki kelime", "ad|soyad", "Ali\u0000", "a".repeat(33)]) {
    const istemci = await baglan(t, port);
    istemci.yaz(`JOIN|${ad}\nJOIN|Sonraki\nkesinlikle iletilmemeli\n`);
    await istemci.oku(JOIN_RED + KULLANICI_ADI_HATASI);
    await istemci.kapandi;
  }

  const cakisan = await baglan(t, port);
  cakisan.yaz("JOIN|Is\u0327ıl\n");
  await cakisan.oku(JOIN_RED + "Kullanıcı adı zaten kullanımda.");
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
  const { port, soketler } = await dinle(t);
  const kurucu = await katil(t, port, "Ali");
  const uye = await katil(t, port, "Ece");
  kurucu.yaz("/grup-olustur ders\n");
  await kurucu.oku("ders grubu oluşturuldu.");
  uye.yaz("/grup-katil ders\n");
  await uye.oku("ders grubuna katıldın.");

  kurucu.socket.end();
  await kurucu.kapandi;
  const yeniden = await katil(t, port, "Ali");
  yeniden.yaz("/grup-mesaj ders eski üyelik\n");
  await yeniden.oku("Bu grubun üyesi değilsin.");

  // Yeniden JOIN denemesinden önce kopuşun sunucu tarafında işlendiğinden emin ol.
  const sunucuSoketi = [...soketler].find((socket) => socket.remotePort === uye.socket.localPort);
  assert.ok(sunucuSoketi);
  const sunucudaKapandi = new Promise((resolve) => sunucuSoketi.once("close", resolve));
  uye.socket.resetAndDestroy();
  await sunucudaKapandi;
  const tekrarKatilan = await katil(t, port, "Ece");
  tekrarKatilan.yaz("/grup-katil ders\n/grup-olustur ders\n");
  await tekrarKatilan.oku("Böyle bir grup bulunamadı.");
  await tekrarKatilan.oku("ders grubu oluşturuldu.");
});

test("Tekrarlanan JOIN bağlantıyı kapatır ve arkadaki komut işlenmez", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  const ali = await katil(t, port, "Ali");
  const gozlemci = await katil(t, port, "Deniz");
  ali.yaz("JOIN|Yeni\n/grup-olustur ders\niletilmemeli\n");
  await ali.oku(JOIN_RED + "JOIN işlemi zaten tamamlandı.");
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

test("İstemci JOIN onayından sonra gönderir, gelen satırları ayırır ve kapanır", testAyarlari, async (t) => {
  const { sunucu, port } = await dinle(t, net.createServer());
  // PassThrough akışları, terminal girişini ve çıktılarını testin yönetmesini sağlar.
  const giris = new PassThrough();
  const cikis = new PassThrough();
  const hataCikisi = new PassThrough();
  const oku = satirlariOku(cikis);

  const baglanti = once(sunucu, "connection");
  const sonuc = testIstemcisiniBaslat("Çağrı", { port, giris, cikis, hataCikisi });
  const [socket] = await baglanti;
  const istemcidenOku = satirlariOku(socket);
  await istemcidenOku("JOIN|Çağrı");

  giris.write("erken mesaj\r\n");
  await oku("Mesaj göndermek için JOIN onayını bekle.");
  const yanit = Buffer.from("JOIN_OK\r\nÇağrı: bir\nikinci satır\r\n");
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

test("İstemci reddedilen JOIN nedenini gösterir ve hata koduyla kapanır", testAyarlari, async (t) => {
  const { port } = await dinle(t);
  await katil(t, port, "Ali");
  const hataCikisi = new PassThrough();
  const sonuc = await testIstemcisiniBaslat("Ali", {
    port,
    giris: new PassThrough(),
    cikis: new PassThrough(),
    hataCikisi,
  });
  assert.equal(sonuc, 1);
  assert.match(hataCikisi.read().toString(), /Kullanıcı adı zaten kullanımda/);
});

test("İstemci eksik kullanıcı adını ve bağlantı reddini anlaşılır bildirir", testAyarlari, async (t) => {
  const { sunucu, port } = await dinle(t);
  await new Promise((resolve) => sunucu.close(resolve));
  const akislar = {
    port,
    giris: new PassThrough(),
    cikis: new PassThrough(),
    hataCikisi: new PassThrough(),
  };

  assert.equal(await testIstemcisiniBaslat(undefined, akislar), 1);
  assert.match(akislar.hataCikisi.read().toString(), /npm run client/);
  assert.equal(await testIstemcisiniBaslat("Ali", akislar), 1);
  assert.match(akislar.hataCikisi.read().toString(), /Sunucuya bağlanılamadı/);
});
