const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { testCaZinciriOlustur, testSertifikasiOlustur } = require("../test-destek/sertifika");
const { sertifikaZinciriUret } = require("../tls/sertifika-uret");
const {
  sertifika, testParolasi, testKasaParolasi, testSunucusu, dinle, kimlikSatiri, satirlariOku, terminalIstemcisi,
} = require("../test-destek/oturum");

const tlsTesti = { timeout: 8000 };
const sadeceDnsSertifikasi = testSertifikasiOlustur({ ipEkle: false });

test("Güvenilen sertifika ile localhost ve 127.0.0.1 üzerinden mesajlaşılır", tlsTesti, async (t) => {
  const sunucu = testSunucusu();
  const { port } = await dinle(t, sunucu);
  const ayarlar = { port, ca: sertifika.cert };
  const ali = terminalIstemcisi(t, "Ali", { ...ayarlar, host: "localhost" });
  const deniz = terminalIstemcisi(t, "Deniz", { ...ayarlar, host: "127.0.0.1" });
  const alidenOku = satirlariOku(ali.cikis);
  const denizdenOku = satirlariOku(deniz.cikis);

  await alidenOku("Kayıt için /kayit, giriş için /giris yaz.");
  await denizdenOku("Kayıt için /kayit, giriş için /giris yaz.");
  ali.giris.write(`/giris\n${testParolasi}\n`);
  deniz.giris.write(`/giris\n${testParolasi}\n`);
  await alidenOku("Parola: ");
  await denizdenOku("Parola: ");
  await alidenOku("Ali olarak sunucuya katıldın.");
  await denizdenOku("Deniz olarak sunucuya katıldın.");
  for (const [istemci, oku] of [[ali, alidenOku], [deniz, denizdenOku]]) {
    istemci.giris.write(`${testKasaParolasi}\n`);
    await oku("Anahtar parolası: ");
    await oku("Şifreli oturum hazır.");
    await oku(/^Parmak izin /);
  }
  ali.giris.write("herkese selam\n");
  await denizdenOku("Ali: herkese selam");
  deniz.giris.write("@Ali özel selam\n");
  await alidenOku("[Özel] Deniz: özel selam");

  ali.giris.write("/grup-olustur ders\n");
  await alidenOku("Sunucu bildirimi: ders grubu oluşturuldu.");
  deniz.giris.write("/grup-katil ders\n");
  await denizdenOku("Sunucu bildirimi: ders grubuna katıldın.");
  ali.giris.write("/grup-mesaj ders grup selamı\n");
  await denizdenOku("[ders] Ali: grup selamı");

  ali.giris.end();
  deniz.giris.end();
  assert.deepEqual(await Promise.all([ali.sonuc, deniz.sonuc]), [0, 0]);
  assert.equal(ali.hataCikisi.read(), null);
  assert.equal(deniz.hataCikisi.read(), null);
});

test("Güvenilmeyen sunucu sertifikası kimlik bilgileri gönderilmeden reddedilir", tlsTesti, async (t) => {
  const sunucu = testSunucusu();
  const { port } = await dinle(t, sunucu);
  const istemci = terminalIstemcisi(t, "Deniz", {
    host: "localhost", port, ca: sadeceDnsSertifikasi.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS bağlantısı kurulamadı \((DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)\)/);
});

test("Güvenilen sertifikadaki ad bağlanılan IP ile eşleşmelidir", tlsTesti, async (t) => {
  const sunucu = testSunucusu(sadeceDnsSertifikasi);
  const { port } = await dinle(t, sunucu);
  const istemci = terminalIstemcisi(t, "Deniz", {
    host: "127.0.0.1", port, ca: sadeceDnsSertifikasi.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS sertifikasındaki ad veya IP 127\.0\.0\.1 adresiyle eşleşmiyor/);
});

test("TLS istemcisi şifresiz sunucuya kimlik bilgisi göndermez ve yeniden şifresiz bağlanmaz", tlsTesti, async (t) => {
  const gelenler = [];
  let baglantiSayisi = 0;
  const sunucu = net.createServer((socket) => {
    baglantiSayisi++;
    socket.on("error", () => socket.destroy());
    socket.once("data", (veri) => {
      gelenler.push(veri);
      socket.end("LOGIN_OK\n");
    });
  });
  const { port } = await dinle(t, sunucu);
  const istemci = terminalIstemcisi(t, "Deniz", {
    host: "127.0.0.1", port, ca: sertifika.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS bağlantısı kurulamadı/);
  assert.equal(baglantiSayisi, 1);
  assert.equal(gelenler.length, 1);
  assert.equal(gelenler[0].includes("LOGIN|"), false);
});

test("TLS sunucusu doğrudan TCP ile gönderilen LOGIN satırını işlemez", tlsTesti, async (t) => {
  const sunucu = testSunucusu();
  let guvenliBaglantiSayisi = 0;
  sunucu.on("secureConnection", () => guvenliBaglantiSayisi++);
  const tlsHatasi = once(sunucu, "tlsClientError");
  const { port } = await dinle(t, sunucu);
  const socket = net.createConnection({ host: "127.0.0.1", port });
  t.after(() => socket.destroy());
  socket.on("error", () => socket.destroy());
  const kapandi = new Promise((resolve) => socket.once("close", resolve));
  const gelenler = [];
  socket.on("data", (veri) => gelenler.push(veri));
  await once(socket, "connect");
  socket.write(kimlikSatiri("LOGIN", "Deniz"));

  await tlsHatasi;
  await kapandi;
  assert.equal(guvenliBaglantiSayisi, 0);
  assert.equal(Buffer.concat(gelenler).includes("LOGIN_OK"), false);
});

test("Sertifika dosyası eksikse normal sunucu komutu hata ile kapanır", () => {
  const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "mesajlasma-ayar-"));
  try {
    const sonuc = spawnSync(process.execPath, [path.join(__dirname, "..", "server", "server.js")], {
      cwd: klasor,
      env: { ...process.env, CHAT_PORT: "3000", TLS_KEY_FILE: path.join(klasor, "eksik.pem") },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.ifError(sonuc.error);
    assert.equal(sonuc.status, 1);
    assert.match(sonuc.stderr, /TLS_KEY_FILE için TLS dosyası okunamadı/);
    assert.equal(sonuc.stdout, "");
  } finally {
    fs.rmSync(klasor, { recursive: true, force: true });
  }
});

test("Yerel Root CA zinciri güvenilen CA ile doğrulanır, farklı CA ile reddedilir", tlsTesti, async (t) => {
  const zincir = testCaZinciriOlustur();
  const baskaZincir = testCaZinciriOlustur();
  const sunucu = testSunucusu({ key: zincir.key, cert: zincir.cert });
  const { port } = await dinle(t, sunucu);

  const guvenilen = terminalIstemcisi(t, "Ali", { host: "127.0.0.1", port, ca: zincir.caCert });
  const oku = satirlariOku(guvenilen.cikis);
  await oku("Kayıt için /kayit, giriş için /giris yaz.");
  guvenilen.giris.end();
  assert.equal(await guvenilen.sonuc, 0);

  const guvensiz = terminalIstemcisi(t, "Deniz", { host: "127.0.0.1", port, ca: baskaZincir.caCert });
  assert.equal(await guvensiz.sonuc, 1);
  assert.match(guvensiz.hataCikisi.read().toString(), /TLS bağlantısı kurulamadı/);
});

test("sertifikaZinciriUret geçici dizinde geçerli Root CA ve LAN SAN sertifikası üretir", (t) => {
  if (spawnSync("openssl", ["version"], { encoding: "utf8" }).status !== 0) {
    t.skip("OpenSSL komutu bulunamadı.");
    return;
  }
  const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "bsm451-ca-"));
  t.after(() => fs.rmSync(klasor, { recursive: true, force: true }));

  const sonuc = sertifikaZinciriUret({ dizin: klasor, gun: 90, ipler: ["192.168.1.50"], dnsler: ["sohbet.local"] });
  assert.ok(fs.existsSync(sonuc.caSertifika));
  assert.ok(fs.existsSync(sonuc.sunucuSertifika));
  assert.match(sonuc.parmakIzi, /^[0-9A-F:]+$/);

  const san = spawnSync("openssl", ["x509", "-in", sonuc.sunucuSertifika, "-noout", "-ext", "subjectAltName"], {
    encoding: "utf8",
  });
  assert.equal(san.status, 0);
  assert.match(san.stdout, /DNS:localhost/);
  assert.match(san.stdout, /DNS:sohbet\.local/);
  assert.match(san.stdout, /IP Address:127\.0\.0\.1/);
  assert.match(san.stdout, /IP Address:192\.168\.1\.50/);
});
