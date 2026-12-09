// Yerel köprü HTTP JSON istekleri ve gerçek zamanlı SSE olay akışı istemcisi.
export function apiIstemcisiOlustur() {
  let csrf;
  let olayKaynagi = null;
  let olayAcik = false;

  async function api(yol, veri) {
    const headers = { "X-BSM451-UI": "1" };
    if (csrf) headers["X-CSRF-Token"] = csrf;
    if (veri !== undefined) headers["Content-Type"] = "application/json";
    let yanit;
    try {
      yanit = await fetch("/api/" + yol, {
        method: veri === undefined ? "GET" : "POST",
        headers,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        body: veri === undefined ? undefined : JSON.stringify(veri),
        signal: AbortSignal.timeout(45_000),
      });
    } catch {
      throw new Error("Yerel köprüye ulaşılamadı. npm run ui komutunu kontrol et.");
    }
    const sonuc = await yanit.json();
    if (!yanit.ok) throw Object.assign(new Error(sonuc.hata), { durum: yanit.status });
    if (sonuc.csrf) csrf = sonuc.csrf;
    return sonuc;
  }

  function olaylariYonet(etkin, degisimGeldi, durumDegisti = () => {}) {
    if (typeof EventSource !== "function" || !etkin || !csrf) {
      olayKaynagi?.close();
      olayKaynagi = null;
      if (olayAcik) {
        olayAcik = false;
        durumDegisti(false);
      }
      return;
    }
    if (olayKaynagi) return;
    const kaynak = new EventSource("/api/olaylar");
    olayKaynagi = kaynak;
    kaynak.onopen = () => {
      olayAcik = true;
      durumDegisti(true);
    };
    kaynak.addEventListener("degisim", () => { degisimGeldi(); });
    kaynak.onerror = () => {
      if (olayAcik) {
        olayAcik = false;
        durumDegisti(false);
      }
      if (kaynak.readyState === EventSource.CLOSED) olayKaynagi = null;
    };
  }

  return {
    api,
    olaylariYonet,
    get csrf() { return csrf; },
    set csrf(deger) { csrf = deger; },
    get sseAcik() { return olayAcik; },
  };
}
