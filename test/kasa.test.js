const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { kasayiAc } = require("../client/anahtar-kasasi");
const { demetOlustur, sha256 } = require("../e2e/kriptografi");

const ad = "Ada";
const parola = "Sentetik mevcut kasa parolası";
const yeniParola = "🔐".repeat(10);

async function geciciKasa(t) {
  const dizin = await fs.mkdtemp(join(tmpdir(), "bsm451-kasa-test-"));
  t.after(() => fs.rm(dizin, { recursive: true, force: true }));
  return { dizin, dosya: join(dizin, sha256(ad) + ".kasa") };
}

test("İki eşzamanlı yazardan yalnız biri kasayı açabilir", { timeout: 8_000 }, async (t) => {
  const { dizin } = await geciciKasa(t);
  const ikiIstemci = [0, 1].map(async (no) => {
    const kasa = await kasayiAc(ad, parola, dizin);
    await kasa.guncelle(({ gelen }) => gelen.push({ no }));
    return { kasa, no };
  });
  const sonuclar = await Promise.allSettled(ikiIstemci);
  const acilanlar = sonuclar.filter(({ status }) => status === "fulfilled");
  assert.equal(acilanlar.length, 1);
  assert.match(sonuclar.find(({ status }) => status === "rejected").reason.message, /kasa.*kilitli/i);
  const { kasa, no } = acilanlar[0].value;
  await kasa.kapat();
  await assert.rejects(kasa.guncelle(() => assert.fail("Kapanmış kasa yazılmamalı.")), /kapalı/);
  const yeni = await kasayiAc(ad, parola, dizin);
  assert.deepEqual(yeni.oku().gelen, [{ no }]);
  await yeni.kapat();
});

test("Ayrı süreç kilidi tutar ve zorla kapanınca kasa güvenli kurtarılır", { timeout: 10_000 }, async (t) => {
  const { dizin, dosya } = await geciciKasa(t);
  const kod = `const { kasayiAc } = require(process.argv[1]);
    (async () => {
      const kasa = await kasayiAc(${JSON.stringify(ad)}, ${JSON.stringify(parola)}, process.argv[2]);
      await kasa.guncelle(({ gelen }) => gelen.push({ id: "sentetik" }));
      process.stdout.write("hazır\\n");
      setInterval(() => {}, 1000);
    })().catch(() => { process.exitCode = 1; });`;
  const surec = spawn(process.execPath, ["-e", kod, require.resolve("../client/anahtar-kasasi"), dizin], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const kapandi = once(surec, "close");
  t.after(() => { if (surec.exitCode === null && surec.signalCode === null) surec.kill("SIGKILL"); });
  await Promise.race([
    once(surec.stdout, "data"),
    kapandi.then(() => assert.fail("Kasa yazarı hazır olmadan kapandı.")),
  ]);
  const disk = await fs.readFile(dosya);
  await assert.rejects(kasayiAc(ad, parola, dizin), /kasa.*kilitli/i);
  surec.kill("SIGKILL");
  await kapandi;
  await assert.rejects(kasayiAc(ad, parola, dizin), /kasa.*kilitli/i);
  assert.deepEqual(await fs.readFile(dosya), disk);
  await fs.rmdir(dosya + ".kilit");
  const kurtarilan = await kasayiAc(ad, parola, dizin);
  assert.deepEqual(kurtarilan.oku().gelen, [{ id: "sentetik" }]);
  await kurtarilan.kapat();
});

test("Kasa parolası atomik değişir ve özel anahtarlarla geçmiş korunur", { timeout: 10_000 }, async (t) => {
  const { dizin, dosya } = await geciciKasa(t);
  await assert.rejects(kasayiAc(ad, "🔐".repeat(9), dizin), /en az 10 karakter/);
  const kasa = await kasayiAc(ad, parola, dizin);
  const ilkAnahtarlar = demetOlustur(ad, kasa.kimlik);
  await kasa.guncelle(({ guven, gelen, giden }) => {
    guven.push(["Deniz", "a".repeat(64)]);
    gelen.push({ id: "gecmis", satir: "Sentetik yerel geçmiş" });
    giden.push({ id: "bekleyen", metin: "Sentetik bekleyen" });
  });
  const ilkDosya = await fs.readFile(dosya, "utf8");
  await assert.rejects(kasa.parolaDegistir(parola, "🔐".repeat(9)), /en az 10 karakter/);
  await assert.rejects(kasa.parolaDegistir("Yanlış sentetik parola", yeniParola), /parolası yanlış/);
  const rename = t.mock.method(fs, "rename", async () => { throw new Error("Sentetik yazma hatası"); });
  await assert.rejects(kasa.parolaDegistir(parola, yeniParola), /yazma hatası/);
  rename.mock.restore();
  assert.equal(await fs.readFile(dosya, "utf8"), ilkDosya);
  assert.deepEqual(await kasa.parolaDegistir(parola, yeniParola), { esitlendi: true });
  assert.equal(await kasa.parolayaEsitMi(yeniParola), true);
  assert.equal(await kasa.parolayaEsitMi(parola), false);
  await kasa.guncelle((durum) => { durum.gonderilen = [{ id: "sonraki", metin: "Sentetik gönderim" }]; });
  await kasa.kapat();
  const sonDosya = await fs.readFile(dosya, "utf8");
  assert.notEqual(JSON.parse(sonDosya).salt, JSON.parse(ilkDosya).salt);
  assert.doesNotMatch(sonDosya, /PRIVATE KEY|Sentetik yerel/);
  await assert.rejects(kasayiAc(ad, parola, dizin), /parolası yanlış/);
  const acilan = await kasayiAc(ad, yeniParola, dizin);
  assert.deepEqual(demetOlustur(ad, acilan.kimlik), ilkAnahtarlar);
  assert.deepEqual(acilan.oku().guven, [["Deniz", "a".repeat(64)]]);
  assert.equal(acilan.oku().gelen[0].satir, "Sentetik yerel geçmiş");
  assert.equal(acilan.oku().giden[0].id, "bekleyen");
  assert.equal(acilan.oku().gonderilen[0].id, "sonraki");
  await acilan.kapat();
});
