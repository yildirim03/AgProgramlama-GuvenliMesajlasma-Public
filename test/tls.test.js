const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { PassThrough } = require("node:stream");
const { before, test } = require("node:test");
const { istemciBaslat } = require("../client/client");
const { sunucuOlustur } = require("../server/server");

const openssl = process.env.OPENSSL_BIN || "openssl";
const opensslYok = spawnSync(openssl, ["version"], { timeout: 5000 }).error?.code === "ENOENT";
const tlsTesti = {
  timeout: 8000,
  skip: opensslYok && "Geçici sertifika üretmek için OpenSSL gerekli.",
};
let yerelSertifika;
let sadeceDnsSertifikasi;

// Her çalıştırmada yeni anahtar üretir. Test bitince geçici dosyalar silinir.
before((t) => {
  if (opensslYok) return;

  const klasor = fs.mkdtempSync(path.join(os.tmpdir(), "mesajlasma-tls-"));
  t.after(() => fs.rmSync(klasor, { recursive: true, force: true }));

  const ayar = path.join(__dirname, "..", "tls", "localhost.cnf");
  const sadeceDnsAyar = path.join(klasor, "sadece-dns.cnf");
  const icerik = fs.readFileSync(ayar, "utf8");
  fs.writeFileSync(sadeceDnsAyar, icerik.replace(/^IP\.1 = .*$/m, ""));

  function sertifikaOlustur(ad, ayarYolu) {
    const key = path.join(klasor, ad + "-key.pem");
    const cert = path.join(klasor, ad + "-cert.pem");
    const sonuc = spawnSync(openssl, [
      "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes", "-days", "1",
      "-config", ayarYolu, "-keyout", key, "-out", cert,
    ], { encoding: "utf8", timeout: 10000 });
    assert.ifError(sonuc.error);
    assert.equal(sonuc.status, 0, sonuc.stderr);
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  }

  yerelSertifika = sertifikaOlustur("yerel", ayar);
  sadeceDnsSertifikasi = sertifikaOlustur("dns", sadeceDnsAyar);
});

// TLS sırasında açılan TCP soketlerini de takip eder; başarısız el sıkışmaları test sonunda kapanır.
async function dinle(t, sunucu) {
  const soketler = new Set();
  sunucu.on("connection", (socket) => {
    soketler.add(socket);
    socket.once("close", () => soketler.delete(socket));
  });
  t.after(async () => {
    for (const socket of soketler) socket.destroy();
    if (sunucu.listening) await new Promise((resolve) => sunucu.close(resolve));
  });
  sunucu.listen(0, "127.0.0.1");
  await once(sunucu, "listening");
  return sunucu.address().port;
}

function istemciOlustur(t, ad, ayarlar) {
  const giris = new PassThrough();
  const cikis = new PassThrough();
  const hataCikisi = new PassThrough();
  const sonuc = istemciBaslat(ad, { ...ayarlar, giris, cikis, hataCikisi });
  t.after(() => giris.end());
  return { giris, cikis, hataCikisi, sonuc };
}

function satirOku(giris) {
  const rl = readline.createInterface({ input: giris, crlfDelay: Infinity });
  const satirlar = rl[Symbol.asyncIterator]();
  return async (beklenen) => {
    const { value, done } = await satirlar.next();
    assert.equal(done, false, "Beklenen satır gelmeden bağlantı kapandı.");
    assert.equal(value, beklenen);
  };
}

test("Güvenilen sertifika ile localhost ve 127.0.0.1 üzerinden mesajlaşılır", tlsTesti, async (t) => {
  const sunucu = sunucuOlustur(yerelSertifika);
  const port = await dinle(t, sunucu);
  const ayarlar = { port, ca: yerelSertifika.cert };
  const ali = istemciOlustur(t, "Ali", { ...ayarlar, host: "localhost" });
  const deniz = istemciOlustur(t, "Deniz", { ...ayarlar, host: "127.0.0.1" });
  const alidenOku = satirOku(ali.cikis);
  const denizdenOku = satirOku(deniz.cikis);

  await alidenOku("Ali olarak sunucuya katıldın.");
  await denizdenOku("Deniz olarak sunucuya katıldın.");
  ali.giris.write("herkese selam\n");
  await denizdenOku("Ali: herkese selam");
  deniz.giris.write("@Ali özel selam\n");
  await alidenOku("[Özel] Deniz: özel selam");

  ali.giris.write("/grup-olustur ders\n");
  await alidenOku("ders grubu oluşturuldu.");
  deniz.giris.write("/grup-katil ders\n");
  await denizdenOku("ders grubuna katıldın.");
  ali.giris.write("/grup-mesaj ders grup selamı\n");
  await denizdenOku("[ders] Ali: grup selamı");

  ali.giris.end();
  deniz.giris.end();
  assert.deepEqual(await Promise.all([ali.sonuc, deniz.sonuc]), [0, 0]);
  assert.equal(ali.hataCikisi.read(), null);
  assert.equal(deniz.hataCikisi.read(), null);
});

test("Güvenilmeyen sunucu sertifikası JOIN işlenmeden reddedilir", tlsTesti, async (t) => {
  const sunucu = sunucuOlustur(yerelSertifika);
  const port = await dinle(t, sunucu);
  const istemci = istemciOlustur(t, "Deniz", {
    host: "localhost", port, ca: sadeceDnsSertifikasi.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS bağlantısı kurulamadı \((DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)\)/);
});

test("Güvenilen sertifikadaki ad bağlanılan IP ile eşleşmelidir", tlsTesti, async (t) => {
  const sunucu = sunucuOlustur(sadeceDnsSertifikasi);
  const port = await dinle(t, sunucu);
  const istemci = istemciOlustur(t, "Deniz", {
    host: "127.0.0.1", port, ca: sadeceDnsSertifikasi.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS sertifikasındaki ad veya IP 127\.0\.0\.1 adresiyle eşleşmiyor/);
});

test("TLS istemcisi şifresiz sunucuya JOIN göndermez ve yeniden şifresiz bağlanmaz", tlsTesti, async (t) => {
  const gelenler = [];
  let baglantiSayisi = 0;
  const sunucu = net.createServer((socket) => {
    baglantiSayisi++;
    socket.on("error", () => socket.destroy());
    socket.once("data", (veri) => {
      gelenler.push(veri);
      socket.end("JOIN_OK\n");
    });
  });
  const port = await dinle(t, sunucu);
  const istemci = istemciOlustur(t, "Deniz", {
    host: "127.0.0.1", port, ca: yerelSertifika.cert,
  });

  assert.equal(await istemci.sonuc, 1);
  assert.equal(istemci.cikis.read(), null);
  assert.match(istemci.hataCikisi.read().toString(), /TLS bağlantısı kurulamadı/);
  assert.equal(baglantiSayisi, 1);
  assert.equal(gelenler.length, 1);
  assert.equal(gelenler[0].includes("JOIN|Deniz"), false);
});

test("TLS sunucusu doğrudan TCP ile gönderilen JOIN satırını işlemez", tlsTesti, async (t) => {
  const sunucu = sunucuOlustur(yerelSertifika);
  let guvenliBaglantiSayisi = 0;
  sunucu.on("secureConnection", () => guvenliBaglantiSayisi++);
  const tlsHatasi = once(sunucu, "tlsClientError");
  const port = await dinle(t, sunucu);
  const socket = net.createConnection({ host: "127.0.0.1", port });
  t.after(() => socket.destroy());
  socket.on("error", () => socket.destroy());
  const kapandi = new Promise((resolve) => socket.once("close", resolve));
  const gelenler = [];
  socket.on("data", (veri) => gelenler.push(veri));
  await once(socket, "connect");
  socket.write("JOIN|Deniz\n");

  await tlsHatasi;
  await kapandi;
  assert.equal(guvenliBaglantiSayisi, 0);
  assert.equal(Buffer.concat(gelenler).includes("JOIN_OK"), false);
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
