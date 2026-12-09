const { execFileSync } = require("node:child_process");
const { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { isIP } = require("node:net");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

const DNS_KURALI = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

function gunuDogrula(gun) {
  const sayi = Number(gun);
  if (!Number.isSafeInteger(sayi) || sayi < 1 || sayi > 3650) {
    throw new Error("Geçerlilik günü 1 ile 3650 arasında bir tam sayı olmalıdır.");
  }
  return sayi;
}

function listeyiDogrula(liste, dogrula, hataMesaji) {
  const temiz = [];
  for (const oge of liste ?? []) {
    const deger = typeof oge === "string" ? oge.trim() : "";
    if (!deger || !dogrula(deger)) throw new Error(`${hataMesaji}: ${oge}`);
    if (!temiz.includes(deger)) temiz.push(deger);
  }
  return temiz;
}

function sanYapisiOlustur(ipler, dnsler) {
  const tumDns = ["localhost", ...dnsler.filter((ad) => ad !== "localhost")];
  const tumIp = ["127.0.0.1", ...ipler.filter((ip) => ip !== "127.0.0.1")];
  const satirlar = [
    "[server_ext]",
    "basicConstraints = critical, CA:FALSE",
    "keyUsage = critical, digitalSignature, keyEncipherment",
    "extendedKeyUsage = serverAuth",
    "subjectKeyIdentifier = hash",
    "authorityKeyIdentifier = keyid,issuer",
    "subjectAltName = @alt_names",
    "",
    "[alt_names]",
    ...tumDns.map((ad, sira) => `DNS.${sira + 1} = ${ad}`),
    ...tumIp.map((ip, sira) => `IP.${sira + 1} = ${ip}`),
    "",
  ];
  return satirlar.join("\n");
}

function opensslCalistir(args) {
  return execFileSync("openssl", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/**
 * Yerel Root CA ve onunla imzalanmış sunucu sertifika zincirini üretir.
 * gun: Sertifikaların geçerlilik süresi (1–3650).
 * ipler / dnsler: localhost ve 127.0.0.1 dışında SAN alanına eklenecek ek adresler.
 * Özel anahtarlar yalnızca 0600 izinle yazılır; geçici CSR/uzantı dosyaları silinir.
 */
function sertifikaZinciriUret({ dizin = "certs", gun = 180, ipler = [], dnsler = [] } = {}) {
  const sure = gunuDogrula(gun);
  const gecerliIpler = listeyiDogrula(ipler, (ip) => isIP(ip) !== 0, "Geçersiz IP adresi");
  const gecerliDnsler = listeyiDogrula(dnsler, (ad) => DNS_KURALI.test(ad), "Geçersiz DNS adı");

  const hedefDizin = resolve(dizin);
  mkdirSync(hedefDizin, { recursive: true, mode: 0o700 });

  const caAyar = join(__dirname, "ca.cnf");
  const sunucuAyar = join(__dirname, "localhost.cnf");
  const caAnahtar = join(hedefDizin, "ca-key.pem");
  const caSertifika = join(hedefDizin, "ca-cert.pem");
  const sunucuAnahtar = join(hedefDizin, "server-key.pem");
  const sunucuSertifika = join(hedefDizin, "server-cert.pem");
  const geciciDizin = mkdtempSync(join(tmpdir(), "bsm451-cert-"));

  try {
    const csr = join(geciciDizin, "server.csr");
    const ext = join(geciciDizin, "server-ext.cnf");
    const serial = join(geciciDizin, "ca.srl");
    writeFileSync(ext, sanYapisiOlustur(gecerliIpler, gecerliDnsler), "utf8");

    // 1. Yerel Root CA anahtarı ve öz-imzalı CA sertifikası
    opensslCalistir([
      "req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes",
      "-days", String(sure), "-config", caAyar,
      "-keyout", caAnahtar, "-out", caSertifika,
    ]);
    chmodSync(caAnahtar, 0o600);

    // 2. Sunucu anahtarı ve CSR
    opensslCalistir([
      "req", "-new", "-newkey", "rsa:2048", "-sha256", "-nodes",
      "-config", sunucuAyar, "-keyout", sunucuAnahtar, "-out", csr,
    ]);
    chmodSync(sunucuAnahtar, 0o600);

    // 3. Sunucu sertifikasını Root CA ile imzala
    opensslCalistir([
      "x509", "-req", "-in", csr, "-CA", caSertifika, "-CAkey", caAnahtar,
      "-CAcreateserial", "-CAserial", serial, "-out", sunucuSertifika,
      "-days", String(sure), "-sha256", "-extfile", ext, "-extensions", "server_ext",
    ]);

    // 4. Zinciri doğrula ve özet bilgileri oku
    opensslCalistir(["verify", "-CAfile", caSertifika, sunucuSertifika]);
    const parmakIziCiktisi = opensslCalistir([
      "x509", "-in", caSertifika, "-noout", "-fingerprint", "-sha256",
    ]).trim();
    const bitisCiktisi = opensslCalistir([
      "x509", "-in", sunucuSertifika, "-noout", "-enddate",
    ]).trim();
    const parmakIzi = parmakIziCiktisi.split("=").at(-1);
    const bitisTarihi = bitisCiktisi.split("=").slice(1).join("=");

    // Üretilen dosyaların okunabildiğini doğrula
    readFileSync(caSertifika);
    readFileSync(sunucuSertifika);

    return {
      caAnahtar,
      caSertifika,
      sunucuAnahtar,
      sunucuSertifika,
      parmakIzi,
      bitisTarihi,
    };
  } finally {
    rmSync(geciciDizin, { recursive: true, force: true });
  }
}

function argumanlariOku(argv) {
  const secenekler = { dizin: "certs", gun: 180, ipler: [], dnsler: [] };
  for (let i = 0; i < argv.length; i++) {
    const bayrak = argv[i];
    const deger = argv[++i];
    if (deger === undefined) throw new Error(`${bayrak} için değer belirtilmelidir.`);
    if (bayrak === "--out") secenekler.dizin = deger;
    else if (bayrak === "--days") secenekler.gun = deger;
    else if (bayrak === "--ip") secenekler.ipler.push(deger);
    else if (bayrak === "--dns") secenekler.dnsler.push(deger);
    else throw new Error(`Bilinmeyen seçenek: ${bayrak}`);
  }
  return secenekler;
}

if (require.main === module) {
  try {
    const sonuc = sertifikaZinciriUret(argumanlariOku(process.argv.slice(2)));
    console.log(`CA sertifikası: ${sonuc.caSertifika}`);
    console.log(`Sunucu sertifikası: ${sonuc.sunucuSertifika}`);
    console.log(`CA SHA-256: ${sonuc.parmakIzi}`);
    console.log(`Bitiş tarihi: ${sonuc.bitisTarihi}`);
  } catch (hata) {
    console.error(`Sertifika üretilemedi: ${hata.message}`);
    process.exitCode = 1;
  }
}

module.exports = { sertifikaZinciriUret };
