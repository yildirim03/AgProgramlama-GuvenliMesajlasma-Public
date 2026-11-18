const { generateKeyPairSync, randomBytes, sign } = require("node:crypto");

function der(etiket, ...alanlar) {
  const veri = Buffer.concat(alanlar);
  let boyut = Buffer.of(veri.length);
  if (veri.length >= 256) boyut = Buffer.of(0x82, veri.length >> 8, veri.length & 0xff);
  else if (veri.length >= 128) boyut = Buffer.of(0x81, veri.length);
  return Buffer.concat([Buffer.of(etiket), boyut, veri]);
}

const dizi = (...alanlar) => der(0x30, ...alanlar);
const oid = (hex) => der(0x06, Buffer.from(hex, "hex"));

function zaman(tarih) {
  return der(0x18, Buffer.from(tarih.toISOString().slice(0, 19).replace(/[-:T]/g, "") + "Z"));
}

// Testlere özel, bellekte üretilen kısa ömürlü X.509 sertifikası. Anahtar diske yazılmaz.
function testSertifikasiOlustur({ ipEkle = true } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const algoritma = dizi(oid("2a8648ce3d040302")); // ECDSA ve SHA-256.
  const ad = dizi(der(0x31, dizi(oid("550403"), der(0x0c, Buffer.from("localhost")))));
  const simdi = Date.now();
  const adresler = [der(0x82, Buffer.from("localhost"))];
  if (ipEkle) adresler.push(der(0x87, Buffer.of(127, 0, 0, 1)));
  const san = dizi(oid("551d11"), der(0x04, dizi(...adresler)));

  const govde = dizi(
    der(0xa0, der(0x02, Buffer.of(2))), // X.509 v3.
    der(0x02, Buffer.of(1), randomBytes(15)),
    algoritma,
    ad,
    dizi(zaman(new Date(simdi - 86_400_000)), zaman(new Date(simdi + 86_400_000))),
    ad,
    publicKey.export({ type: "spki", format: "der" }),
    der(0xa3, dizi(san)),
  );
  const imza = der(0x03, Buffer.of(0), sign("sha256", govde, privateKey));
  const base64 = dizi(govde, algoritma, imza).toString("base64").match(/.{1,64}/g).join("\n");
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }),
    cert: `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`,
  };
}

module.exports = { testSertifikasiOlustur };
