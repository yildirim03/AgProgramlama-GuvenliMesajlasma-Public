const { randomUUID } = require("node:crypto");
const { paketHashi } = require("../e2e/kriptografi");
const { ALICI_SINIRI, SAYFA_SINIRI, GRUP_SAYFA_SINIRI } = require("../e2e/tasima");

// Ağ testlerinde PostgreSQL yerine aynı depolama sözleşmesini bellekte uygular.
function bellekDeposuOlustur() {
  const anahtarlar = new Map();
  const gruplar = new Map();
  const satirlar = new Map();
  const sirala = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
  return {
    satirlar,
    async anahtarYayimla(ad, demet, iz) {
      if (anahtarlar.has(ad) && anahtarlar.get(ad).iz !== iz) return false;
      anahtarlar.set(ad, { demet, iz });
      return true;
    },
    async anahtarlariBul(adlar) {
      return adlar.filter((ad) => anahtarlar.has(ad)).map((ad) => anahtarlar.get(ad).demet);
    },
    async tumAnahtarlariBul(haricAd, sinir = ALICI_SINIRI) {
      return [...anahtarlar.keys()]
        .filter((ad) => ad !== haricAd)
        .sort(sirala)
        .slice(0, sinir)
        .map((ad) => anahtarlar.get(ad).demet);
    },
    async tumGruplariBul(ad) {
      return [...gruplar.entries()]
        .sort(([a], [b]) => sirala(a, b))
        .slice(0, GRUP_SAYFA_SINIRI)
        .map(([grup, kayit]) => ({ ad: grup, uyeSayisi: kayit.uyeler.size, uye: kayit.uyeler.has(ad) }));
    },
    async grupUyeleri(grup) {
      const kayit = gruplar.get(grup);
      return kayit ? { surum: kayit.surum, uyeler: [...kayit.uyeler] } : null;
    },
    async gruplariBul(ad, onceki) {
      const karsilastir = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
      return [...gruplar].filter(([grup, kayit]) => kayit.uyeler.has(ad)
        && (onceki === null || karsilastir(grup, onceki) > 0))
        .map(([grup]) => grup).sort(karsilastir).slice(0, GRUP_SAYFA_SINIRI);
    },
    async grupIsle(islem, grup, ad) {
      let kayit = gruplar.get(grup);
      if (islem === "olustur") {
        if (kayit) return "Bu grup zaten var.";
        kayit = { uyeler: new Set(), surum: randomUUID() };
        gruplar.set(grup, kayit);
      } else if (!kayit) {
        return "Böyle bir grup bulunamadı.";
      }
      if (islem === "ayril") {
        if (!kayit.uyeler.delete(ad)) return "Bu grubun üyesi değilsin.";
        kayit.surum = randomUUID();
        if (!kayit.uyeler.size) gruplar.delete(grup);
        return `${grup} grubundan ayrıldın.`;
      }
      if (kayit.uyeler.has(ad)) return "Zaten bu grubun üyesisin.";
      kayit.uyeler.add(ad);
      kayit.surum = randomUUID();
      return islem === "olustur" ? `${grup} grubu oluşturuldu.` : `${grup} grubuna katıldın.`;
    },
    async kayitDurumu(ad, paketler) {
      const mevcut = paketler.map((p) => satirlar.get(p.h[0])).filter((r) => r?.paket.h[1] === ad);
      if (!mevcut.length) return false;
      if (paketler.some((p) => satirlar.get(p.h[0])?.hash !== paketHashi(p))) throw new Error("Mesaj kimliği çakıştı.");
      return true;
    },
    async ekle(paketler, grup, surum) {
      if (grup !== null && gruplar.get(grup)?.surum !== surum) throw new Error("Grup üyeleri değişti.");
      for (const paket of paketler) {
        satirlar.set(paket.h[0], { paket, hash: paketHashi(paket), sira: satirlar.size + 1, teslim: false });
      }
    },
    async getir(ad, son) {
      const sayfa = [...satirlar.values()]
        .filter((r) => r.sira > Number(son) && !r.teslim && r.paket.h[2] === ad).slice(0, SAYFA_SINIRI);
      return {
        paketler: sayfa.map(({ paket, hash }) => ({ paket, hash })),
        bozuk: 0, sonraki: sayfa.length === SAYFA_SINIRI ? String(sayfa.at(-1).sira) : null,
      };
    },
    async onayla(ad, id, hash) {
      const kayit = satirlar.get(id);
      if (kayit?.paket.h[2] !== ad || kayit.hash !== hash) return false;
      kayit.teslim = true;
      return true;
    },
  };
}

module.exports = { bellekDeposuOlustur };
