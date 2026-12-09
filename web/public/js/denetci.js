import { parmakIziGrupla, saatBicimle, tarihAyraciEtiketi } from "./dogrulama.js";

function satirOlustur(etiket, deger, secenek = {}) {
  const kapsayici = document.createElement("div");
  kapsayici.className = "denetci-satir";
  const ad = document.createElement("span");
  ad.className = "denetci-etiket";
  ad.textContent = etiket;
  const icerik = document.createElement("div");
  icerik.className = "denetci-deger";
  const metin = document.createElement(secenek.kod ? "code" : "span");
  if (secenek.kod) metin.className = "kod-blok";
  metin.textContent = deger;
  icerik.append(metin);
  if (secenek.kopyala) {
    const dugme = document.createElement("button");
    dugme.type = "button";
    dugme.className = "mini-dugme";
    dugme.dataset.kopyala = secenek.kopyala;
    dugme.textContent = "Kopyala";
    icerik.append(dugme);
  }
  kapsayici.append(ad, icerik);
  return kapsayici;
}

/**
 * Sağ "Güvenlik & Zarf Denetçisi" panelini seçili sohbet, üyeler ve tıklanan mesaja göre çizer.
 */
export function denetciyiCiz({ kapsayici, secili, seciliMesaj, seciliAnahtar, seciliUyeler, kendiAd, kendiIz }) {
  const parca = document.createDocumentFragment();

  const zarfBolumu = document.createElement("section");
  zarfBolumu.className = "denetci-bolum";
  const zarfBaslik = document.createElement("h3");
  zarfBaslik.textContent = "Zarf Kriptografi Denetçisi";
  zarfBolumu.append(zarfBaslik);

  if (!seciliMesaj) {
    const bos = document.createElement("p");
    bos.className = "denetci-bos";
    bos.textContent = "SHA-256 hash, UUID ve imza bilgilerini incelemek için sohbette bir mesaja tıkla.";
    zarfBolumu.append(bos);
  } else {
    const zaman = seciliMesaj.zaman
      ? `${tarihAyraciEtiketi(seciliMesaj.zaman)} · ${saatBicimle(seciliMesaj.zaman)}`
      : "Bilinmiyor";
    const zarflar = seciliMesaj.aliciZarflari;
    const ilkZarf = zarflar?.[0];
    zarfBolumu.append(
      satirOlustur("Zarf UUID", ilkZarf?.id ?? seciliMesaj.id ?? "-", { kod: true, kopyala: ilkZarf?.id ?? seciliMesaj.id }),
      satirOlustur("DB SHA-256 Hash", ilkZarf?.hash ?? seciliMesaj.hash ?? "Yerel taslak / eski kayıt", {
        kod: true,
        kopyala: ilkZarf?.hash ?? seciliMesaj.hash,
      }),
      satirOlustur("Şifreleme", "X25519 + HKDF-SHA-256 + AES-256-GCM"),
      satirOlustur("İmza", seciliMesaj.bekliyor ? "İmzalandı · Gönderim bekliyor" : "Ed25519 · Doğrulandı"),
      satirOlustur(
        "Güven Durumu",
        seciliMesaj.guven === "dogrulanmamis" ? "Doğrulanmamış anahtar (TOFU)" : "Parmak izi doğrulandı",
      ),
      satirOlustur("Gönderim Zamanı", zaman),
    );
    if (zarflar?.length > 1) {
      zarfBolumu.append(satirOlustur("Zarf Sayısı", `${zarflar.length} alıcı (her biri ayrı şifreli)`));
      for (const zarf of zarflar) {
        zarfBolumu.append(satirOlustur(`${zarf.alici} · UUID`, zarf.id, { kod: true, kopyala: zarf.id }));
        zarfBolumu.append(satirOlustur(`${zarf.alici} · DB SHA-256`, zarf.hash, { kod: true, kopyala: zarf.hash }));
      }
    }
    if (seciliMesaj.gonderenIz) {
      zarfBolumu.append(satirOlustur("Gönderen Parmak İzi", parmakIziGrupla(seciliMesaj.gonderenIz), {
        kod: true,
        kopyala: seciliMesaj.gonderenIz,
      }));
    }
    if (seciliMesaj.dogrulanmamis?.length) {
      zarfBolumu.append(satirOlustur("Doğrulanmamış Alıcılar", seciliMesaj.dogrulanmamis.join(", ")));
    }
  }
  parca.append(zarfBolumu);

  const guvenBolumu = document.createElement("section");
  guvenBolumu.className = "denetci-bolum";
  const guvenBaslik = document.createElement("h3");
  guvenBaslik.textContent = secili?.tur === "ozel" ? "Kişi Güvenliği"
    : secili?.tur === "grup" ? "Grup Üyeleri ve Anahtarlar"
      : secili?.tur === "yayin" ? "Yayın Alıcıları" : "Kimlik Parmak İzin";
  guvenBolumu.append(guvenBaslik);

  if (!secili) {
    if (kendiIz) {
      guvenBolumu.append(satirOlustur("Hesap", kendiAd ?? "-"));
      guvenBolumu.append(satirOlustur("Parmak İzin", parmakIziGrupla(kendiIz), { kod: true, kopyala: kendiIz }));
    }
  } else if (secili.tur === "ozel") {
    const durum = seciliAnahtar?.dogrulandi ? "Parmak izi doğrulandı"
      : seciliAnahtar?.onceki ? "ANAHTAR DEĞİŞTİ (Engelli)" : "Doğrulanmadı (TOFU)";
    guvenBolumu.append(satirOlustur("Durum", durum));
    if (seciliAnahtar?.iz) {
      guvenBolumu.append(satirOlustur("Parmak İzi", parmakIziGrupla(seciliAnahtar.iz), {
        kod: true,
        kopyala: seciliAnahtar.iz,
      }));
      const dugme = document.createElement("button");
      dugme.type = "button";
      dugme.className = "sinirli tam-genislik";
      dugme.dataset.denetciDogrula = secili.ad;
      dugme.textContent = seciliAnahtar.dogrulandi ? "Parmak izini incele" : "Parmak izini doğrula";
      guvenBolumu.append(dugme);
    }
  } else {
    const liste = document.createElement("ul");
    liste.className = "denetci-uyeler";
    const uyeler = [...(seciliUyeler ?? [])].sort((a, b) => a.ad.localeCompare(b.ad, "tr"));
    if (!uyeler.length) {
      const bos = document.createElement("p");
      bos.className = "denetci-bos";
      bos.textContent = secili.tur === "yayin" ? "Kayıtlı başka kullanıcı yok." : "Üye bilgisi yükleniyor.";
      guvenBolumu.append(bos);
    } else {
      for (const uye of uyeler) {
        const satir = document.createElement("li");
        satir.className = "denetci-uye";
        const sol = document.createElement("div");
        const ad = document.createElement("strong");
        ad.textContent = uye.ad === kendiAd ? `${uye.ad} (Sen)` : uye.ad;
        const alt = document.createElement("small");
        const cevrim = secili.tur === "yayin" ? (uye.cevrimici ? "Çevrimiçi · " : "Çevrimdışı · ") : "";
        alt.textContent = uye.ad === kendiAd ? "Kendi anahtarın"
          : !uye.iz ? "Açık anahtar yayımlanmamış"
            : cevrim + (uye.dogrulandi ? "Doğrulandı" : uye.onceki ? "ANAHTAR DEĞİŞTİ" : "Doğrulanmadı");
        sol.append(ad, alt);
        satir.append(sol);
        if (uye.iz && uye.ad !== kendiAd) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "mini-dugme";
          btn.dataset.uye = uye.ad;
          btn.textContent = uye.dogrulandi ? "İz" : "Doğrula";
          satir.append(btn);
        }
        liste.append(satir);
      }
      guvenBolumu.append(liste);
    }
    if (secili.tur === "grup") {
      const ayril = document.createElement("button");
      ayril.type = "button";
      ayril.className = "sinirli ayril tam-genislik";
      ayril.id = "denetci-ayril";
      ayril.textContent = "Gruptan ayrıl";
      guvenBolumu.append(ayril);
    }
  }

  parca.append(guvenBolumu);
  kapsayici.replaceChildren(parca);
}
