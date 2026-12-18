<div align="center">

# 🔐 Güvenli Mesajlaşma Sistemi

**TCP/TLS tabanlı, uçtan uca şifreli mesajlaşma uygulaması**

*TCP soket programlama • Yerel Root CA TLS 1.2+/1.3 • Uçtan uca şifreleme (E2E) • PostgreSQL çevrimdışı kuyruk*

<p>
  <img alt="Node.js 22.9+" src="https://img.shields.io/badge/Node.js-22.9%2B-339933?logo=nodedotjs&logoColor=white">
  <img alt="PostgreSQL 18" src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white">
  <img alt="TLS 1.2+/1.3" src="https://img.shields.io/badge/TLS-1.2%2B%2F1.3%20Root%20CA-155e75">
  <img alt="E2E Kriptografi" src="https://img.shields.io/badge/E2E-X25519%20%2B%20Ed25519%20%2B%20AES--256--GCM-166534">
  <img alt="Bağımlılık" src="https://img.shields.io/badge/Ba%C4%9F%C4%B1ml%C4%B1l%C4%B1k-Yaln%C4%B1zca%20pg-0f766e">
</p>

[Özellikler](#ozellikler) · [Ekran Görüntüleri](#ekran-goruntuleri) · [Mimari](#mimari) · [Wireshark Doğrulaması](#wireshark) · [Proje Yapısı](#proje-yapisi) · [Hızlı Başlangıç](#hizli-baslangic) · [Testler ve Başarım](#testler) · [Belgeler ve Sınırlar](#belgeler)

</div>

> [!NOTE]
> Bu depo bir **üniversite ders projesidir**. Yerel ağda ve eğitim/test ortamında kullanılmak üzere geliştirilmiştir; üretim ortamı için güvenlik denetimi yapılmış ticari bir hizmet olarak sunulmaz. Depoda gerçek TLS sertifikası, özel anahtar, parola, `.env` dosyası veya istemci `.kasa` verisi yer almaz.

---

<a id="ozellikler"></a>
## ✨ Öne Çıkan Özellikler

Projede hazır sohbet çatıları (`Socket.IO`, `Express`) veya üçüncü parti E2E kütüphaneleri yerine `node:tls`, `node:crypto` (OpenSSL) ve tek harici paket olarak PostgreSQL istemcisi (`pg`) kullanılmıştır. Çerçeveleme protokolü, şifreli zarf formatı, kasa kilitleme, TOFU karantinası ve yerel Web köprüsü özgün olarak geliştirilmiştir.

| Alan | Uygulanan Mekanizma | Sağladığı Yetenek ve Güvenlik |
| :--- | :--- | :--- |
| 🔒 **Taşıma Güvenliği** | Node.js `node:tls` (TLS 1.2+ / 1.3), `tls/sertifika-uret.js` | Yerel Root CA (`ca-cert.pem`) + SAN IP/DNS doğrulaması; `rejectUnauthorized: true` ile MITM koruması |
| 📡 **TCP Çerçeveleme ve Sağlık** | `satirOkuyucu` (`protocol.js`), `setKeepAlive(true, 30_000)` | Bayt akışı tamponlama (`8 KiB` kimlik / `384 KiB` E2E), `512 KiB` yavaş istemci limiti ve 30 sn kopma tespiti |
| 💬 **Birebir, Grup ve Yayın** | `ozel`, `grup` (`revision` kilidi), `yayin` (`ALICI_SINIRI = 32`) | Birebir sohbet, üyelik revizyonu kilitli grup sohbeti ve açık anahtarı kayıtlı tüm kullanıcılara yayın |
| 📬 **Çevrimdışı Teslim** | PostgreSQL `offline_messages` + idempotent `teslim` | Alıcı çevrimdışıyken zarf + SHA-256 saklanır; alıcı açıp doğruladıktan sonra `delivered_at` işaretlenir |
| 🛡️ **Uçtan Uca Kriptografi** | Geçici X25519 + HKDF-SHA-256 + AES-256-GCM + Ed25519 | Sunucu yalnızca şifreli baytları ve yönlendirmeyi görür; açık mesaj metnine ve özel anahtarlara erişemez |
| 🔍 **TOFU ve Karantina** | Parmak izi sabitleme + karantina kartı + `/mesaj-gor` | İlk temasta doğrulanmamış gönderen karantinada açılır; sabitlenmiş parmak izi değişirse iletişim sert biçimde engellenir |
| 🔑 **Yerel Anahtar Kasası** | `~/.bsm451-mesajlasma/*.kasa` (`scrypt` + AES-256-GCM) | Hesap parolasından ayrı kasa parolası (`>= 7` karakter), `.kasa.kilit/` süreç kilidi ve `0600` atomik yazım |
| 🖥️ **3 Sütunlu Web Arayüzü & CLI** | Yerel köprü (`127.0.0.1:8787`), SSE, CSP + CSRF + CLI | Zarf Kriptografi Denetçisi (UUID, DB SHA-256, imza) ile tarayıcı arayüzü ve eşdeğer terminal istemcisi |

---

<a id="ekran-goruntuleri"></a>
## 🖼️ Uygulama Ekran Görüntüleri

Aşağıdaki görüntüler yerel test ortamında sentetik test hesapları (`Deniz`, `Ece`, `Can`) ile yakalanmıştır:

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/01-giris-ve-kasa.png" alt="Hesap girişi sonrası yerel anahtar kasası açma ekranı" width="100%"/>
      <br/><sub><b>1. Yerel Anahtar Kasası:</b> Hesap girişinden ayrı yerel parolayla Ed25519/X25519 anahtarlarını açma ekranı.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/02-karantina-tofu.png" alt="İlk temasta TOFU karantina kartı ve Kişi Güvenliği doğrulama paneli" width="100%"/>
      <br/><sub><b>2. TOFU Karantinası:</b> Doğrulanmamış ilk mesajların karantinada bekletilmesi ve sağda Kişi Güvenliği paneli.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/03-sohbet-ve-zarf-denetcisi.png" alt="Onaylı birebir sohbet ve Zarf Kriptografi Denetçisi" width="100%"/>
      <br/><sub><b>3. Zarf Kriptografi Denetçisi:</b> Mesajın zarf UUID'si, DB SHA-256 özeti ve Ed25519 imza doğrulaması.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/04-grup-ve-coklu-zarf.png" alt="Üç üyeli grup sohbetinde alıcı başına ayrı şifreli zarf üretimi" width="100%"/>
      <br/><sub><b>4. Grup ve Çoklu Zarf:</b> Her grup üyesi için ayrı geçici X25519 + AES-GCM zarfı üretiminin denetçide gösterimi.</sub>
    </td>
  </tr>
</table>

---

<a id="mimari"></a>
## 🧩 Sistem Mimarisi, Güvenlik Katmanları ve Kriptografi

Tarayıcı hiçbir zaman özel anahtarlara doğrudan erişmez; özel anahtarlar ve yerel sohbet geçmişi yalnızca istemcinin kendi cihazındaki yerel Web köprüsü veya CLI tarafından okunur. Merkezi TLS sunucusu ise şifre çözemeyen bir **kör yönlendirici ve çevrimdışı kuyruk** olarak çalışır.

```mermaid
flowchart LR
    subgraph IST1["Deniz'in cihazı (Web)"]
        WEB["Tarayıcı / 3 Sütunlu Web Arayüzü<br/>CSP · CSRF · Zarf Denetçisi"]
        KOPRU["Yerel Web Köprüsü (Node.js)<br/>X25519 · Ed25519 · AES-256-GCM"]
        KASA1["Şifreli Anahtar Kasası (.kasa)<br/>scrypt + AES-256-GCM"]
        WEB <-->|"HTTP + SSE (127.0.0.1)"| KOPRU
        KOPRU <-->|"0600 + atomik kilit"| KASA1
    end
    subgraph SUNUCU["Merkezi Sunucu"]
        TLS["TCP / TLS 1.2+/1.3 Sunucusu<br/>Root CA + SAN · Keep-Alive 30 sn"]
        PG[("PostgreSQL 18<br/>users · user_public_keys · groups<br/>offline_messages (Şifreli Zarf + SHA-256)")]
        TLS <-->|"SQL (pg havuzu)"| PG
    end
    subgraph IST2["Ece'nin cihazı (Web / CLI)"]
        CLI["Yerel Web Köprüsü / CLI<br/>Yalnız ca-cert.pem ile TLS Doğrular"]
        KASA2["Şifreli Anahtar Kasası (.kasa)<br/>Cihaz Dışına Çıkmaz"]
        CLI <-->|"Yerel okuma ve yazma"| KASA2
    end
    KOPRU <-->|"TCP + TLS / E2E şifreli zarf"| TLS
    CLI <-->|"TCP + TLS / LAN veya Tailscale"| TLS
```

### 🛡️ Güvenlik Katmanlarının Ayrımı ve Kriptografi Özeti

| Güvenlik Katmanı | Korunan Varlık | Mekanizma ve Kriptografik Primitifler | Sunucunun Erişebildiği Veri |
| :--- | :--- | :--- | :--- |
| **1. Aktarım Katmanı** | Ağ üzerindeki TCP bayt akışı | `TLS 1.2+/1.3`, Yerel Root CA (`ca-cert.pem`), `checkServerIdentity` (SAN) | TLS sonlandırma noktasıdır; taşıma akışını sonlandırır |
| **2. Kimlik Katmanı** | Hesap girişi ve anahtar sahipliği | `scrypt-v1` + `timingSafeEqual` (hesap), `user_public_keys` Ed25519 demeti + TOFU | Hesap girişini RAM'de doğrular; açık anahtarları DB'de saklar |
| **3. İçerik Katmanı** | Mesaj metni ve yerel sohbet geçmişi | Geçici `X25519` + `HKDF-SHA-256` + `AES-256-GCM` (`setAAD`) + `Ed25519` imza + `SHA-256` | **Erişemez.** Yalnızca şifreli zarfı, imzayı ve yönlendirmeyi görür |

> [!IMPORTANT]
> **İki temel güvenlik kuralı:**
> 1. **SHA-256** açık metne değil, imzalanmış **şifreli mesaj zarfının tamamına** uygulanır ve PostgreSQL'deki `offline_messages.sha256` sütununa yazılır.
> 2. **Hesap parolası ≠ Kasa parolası:** Hesap parolası `LOGIN` sırasında TLS içinden sunucuda doğrulanırken yerel `.kasa` dosyasını açan parola cihaz dışına hiç çıkmaz. Böylece sunucu ele geçirilse dahi yerel özel anahtarlar çözülemez.

### 🔁 Çevrimdışı Mesaj Teslimi Akışı

**Senaryo:** Deniz çevrimiçiyken o sırada çevrimdışı olan Ece'ye özel mesaj gönderir. Ece'nin daha önce yayımlanmış açık anahtar demeti veritabanında bulunduğundan mesaj cihazda şifrelenip imzalanır; Ece yeniden giriş yapıp yerel kasasını açtığında şifreyi çözer ve idempotent teslim onayını gönderir.

```mermaid
sequenceDiagram
    autonumber
    actor G as Deniz
    participant K as Yerel Web Köprüsü
    participant S as TCP/TLS Sunucusu
    participant DB as PostgreSQL
    participant A as Ece'nin İstemcisi

    Note over G,A: Ece çevrimdışı, Ed25519/X25519 açık anahtarı önceden kayıtlı

    G->>K: Ece'ye özel mesaj yaz
    K->>S: Ece'nin açık anahtarını iste
    S->>DB: Açık anahtar demeti ve parmak izi sorgusu
    DB-->>S: Açık anahtar demeti
    S-->>K: Hedef anahtar bilgisi
    Note over K: Parmak izini doğrula (veya TOFU),<br/>X25519 + AES-256-GCM ile şifrele, Ed25519 ile imzala
    K->>S: İmzalı, şifreli mesaj zarfı
    S->>S: İmza ve zarf başlığını doğrula
    S->>DB: Şifreli zarf + SHA-256 kaydet (delivered_at = NULL)
    DB-->>S: Kayıt başarılı
    S-->>K: Mesaj kabul edildi
    K-->>G: Gönderim onayı

    Note over A: Ece sonradan bağlanır
    A->>S: TLS CA doğrulaması ve LOGIN
    S-->>A: LOGIN_OK
    A->>A: Ayrı yerel parolayla anahtar kasasını aç
    A->>S: Açık anahtar demetini yayımla
    S-->>A: Anahtar kabul edildi
    A->>S: Bekleyen mesajları iste (sayfalı)
    S->>DB: delivered_at IS NULL zarfları oku
    DB-->>S: Şifreli zarf + SHA-256 hash
    S-->>A: Bekleyen zarf
    A->>A: SHA-256, Ed25519 imza ve AES-GCM ile şifreyi çöz
    A->>A: Mesajı yerel anahtar kasasına kaydet
    A->>S: Zarf UUID ve SHA-256 ile teslim onayı
    S->>DB: UPDATE delivered_at = NOW()
    DB-->>S: Onay kaydedildi
    S-->>A: Teslim onaylandı
```

**Düzenlenebilir Mermaid Diyagram Kaynakları:** [Sistem Mimarisi](diagrams/sistem-mimarisi.mmd) · [Veritabanı ER Şeması](diagrams/veritabani-er.mmd) · [Kimlik & Kasa Akışı](diagrams/kimlik-ve-kasa-akisi.mmd) · [Çevrimdışı Teslim Akışı](diagrams/cevrimdisi-mesaj.mmd)

---

<a id="wireshark"></a>
## 🔬 Ağ Katmanı ve Wireshark / `tshark` Doğrulaması

Uygulamanın katman 4–7 davranışı, yalıtılmış geri döngü (`lo0`, `127.0.0.1`) arayüzü üzerinde `tshark` paket yakalamalarıyla ve çapraz cihaz TLS testleriyle doğrulanmıştır:

- **TCP 3-Yönlü El Sıkışma & TLS 1.3 (`handshake.pcapng`, 30 paket):** `[SYN] → [SYN, ACK] → [ACK]` kurulumundan hemen sonra `Client Hello` ve sertifika doğrulamalı `TLSv1.3 Server Hello` gerçekleşir; `LOGIN`, açık anahtar yayımı ve `558 B` imzalı E2E zarf yükü şifreli `Application Data` olarak taşınır, oturum sonunda `socket.end()` ile `[FIN, ACK]` zarif kapanışı yapılır.
- **TCP Bayt Akışı Tamponlama (`framing.pcapng`, 24 paket):** Tek bir `564 B` E2E çerçevesi `4` ayrı `[PSH, ACK]` segmentine (`#1, #3, #5, #7`) bölünerek gönderildiğinde sunucu `\n` ayırıcısı gelmeden ilk `3` parçayı yalnızca TCP `[ACK]` ile tamponda bekletmiş, `4.` parça sonrası yanıt üretmiştir. Aynı yazmada birleşen `2` çerçeve (`#11`, `602 B`) ise `satirOkuyucu` `while` döngüsüyle ayrıştırılarak `2` ayrı yanıt (`#13`, `#15`) döndürülmüştür.
- **TCP Keep-Alive (30 sn):** `socket.setKeepAlive(true, 30_000)` ile boşta bekleyen istemci soketlerinde `30` saniyelik periyotlarla `[TCP Keep-Alive]` ve `[TCP Keep-Alive ACK]` yoklamaları gözlenmiştir.

<table>
  <tr>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/07-wireshark-tcp-tls-elsikisma.png" alt="Yalıtılmış loopback üzerinde yakalanan TCP ve TLS 1.3 el sıkışma paketi dökümü" width="100%"/>
      <br/><sub><b>TCP + TLS 1.3 El Sıkışma & Kapanış:</b> <code>lo0</code> yakalamasında <code>[SYN]/[SYN,ACK]/[ACK]</code>, <code>Client/Server Hello</code>, şifreli E2E yük ve <code>[FIN, ACK]</code>.</sub>
    </td>
    <td width="50%" align="center">
      <img src="assets/ekran-goruntuleri/08-wireshark-tcp-tamponlama-segment.png" alt="TCP segment bölünmesi ve birleşik çerçeve tamponlama kanıtı" width="100%"/>
      <br/><sub><b>Tamponlama ve Çerçeveleme:</b> 4 parçalı çerçeve yalnızca <code>\n</code> sonrası yanıt üretir; tek segmentteki 2 çerçeve ayrı yanıtlanır.</sub>
    </td>
  </tr>
</table>

---

<a id="proje-yapisi"></a>
## 📁 Proje Yapısı

```text
AgProgramlama-GuvenliMesajlasma/
├── protocol.js                 # TCP satır çerçeveleme (satirOkuyucu), soket yazma limiti ve mesaj ayrıştırıcı
├── server/                     # Çok istemcili TCP/TLS sohbet sunucusu, kimlik/hız sınırı, E2E yönlendirme ve DB deposu
├── client/                     # Terminal (CLI) istemcisi, TLS bağlantısı, TOFU oturum motoru ve yerel .kasa yönetimi
├── e2e/                        # X25519 + HKDF-SHA-256 + AES-256-GCM zarf kriptografisi, Ed25519 imza, taşıma sınırları
├── tls/                        # Yerel Root CA (ca.cnf) ve SAN destekli sunucu sertifikası üretim betiği (sertifika-uret.js)
├── db/                         # PostgreSQL şeması (schema.sql), v1 E2E geçişi (e2e-v1.sql) ve idempotent init.js
├── web/                        # Yerel HTTP/SSE köprüsü (kopru.js), oturum bağlayıcı (sohbet.js) ve 3 sütunlu Web arayüzü
├── test/                       # 75 birim ve protokol testi (TCP, TLS/SAN, E2E, kasa kilidi, hız sınırı, Web CSP/SSE)
├── integration/                # PostgreSQL entegrasyon testleri (kalıcı hash, grup revizyon kilidi, çevrimdışı kuyruk)
├── assets/                     # README için sentetik Web UI ve loopback tshark ekran görüntüleri
├── diagrams/                   # Sistem mimarisi, PostgreSQL ER, kimlik/kasa ve çevrimdışı mesaj Mermaid kaynakları
└── rehber/                     # Çoklu ortam kurulumu, PostgreSQL, TLS/SAN ve güvenlik ayrıntıları
```

---

<a id="hizli-baslangic"></a>
## 🚀 Hızlı Başlangıç

**Gereksinimler:** **Node.js 22.9+**, **PostgreSQL 18** (veya güncel sürüm) ve **OpenSSL**. İlk kurulum adımlarının tamamı ve macOS/Windows farkları [Kurulum ve Teknik Notlar](rehber/kurulum-ve-teknik-notlar.md) sayfasında yer alır.

```bash
# 1. Bağımlılıkları kur ve örnek ortam dosyasını kopyala
npm ci
cp .env.example .env

# 2. Yerel Root CA ve sunucu sertifika zincirini üret (certs/ içinde kalır)
npm run cert:gen

# 3. .env içindeki PostgreSQL ayarlarını doldurduktan sonra veritabanı şemasını kur
npm run db:init
```

**Uygulamayı ayrı terminallerde başlat:**

| Terminal | Komut | Görevi |
| :--- | :--- | :--- |
| **1. Sunucu** | `npm start` | TCP/TLS mesaj sunucusunu başlatır (`CHAT_BIND_HOST:CHAT_PORT`, varsayılan `127.0.0.1:3000`) |
| **2. Web Arayüzü** | `npm run ui` | Yerel Web köprüsünü ve arayüzü başlatır (<http://127.0.0.1:8787>) |
| **İsteğe bağlı CLI** | `npm run client -- Deniz` | Aynı kasayı/protokolü terminal üzerinden kullanır |

İlk kullanımda hesap oluşturup giriş yaptıktan sonra hesap parolasından **farklı** (en az **7 karakterli**) bir yerel kasa parolası belirleyin. Mesajlaşmadan önce karşılıklı **64 haneli parmak izlerini** ayrı bir kanaldan doğrulayın.

<details>
<summary><b>📟 Terminal istemcisi (CLI) temel komut örnekleri</b></summary>

```text
/kayit                      # Yeni hesap oluştur (parola gizli istemde sorulur)
/giris                      # Giriş yap ve ayrı kasa parolasıyla kasayı aç
/anahtar                    # Kendi 64 haneli Ed25519+X25519 parmak izini gör
/guven Ece <64-haneli-iz>   # Karşı tarafın parmak izini doğrula ve sabitle
@Ece Merhaba!               # Birebir uçtan uca şifreli özel mesaj gönder
/grup-olustur AgDersi       # Grup oluştur (/grup-katil, /grup-uyeler, /tum-gruplar)
/grup-mesaj AgDersi Selam   # Tüm grup üyelerine ayrı zarflarla şifreli mesaj gönder
/mesaj-gor <id>             # İlk temas (TOFU) karantinasındaki mesajı incele
/bekleyen                   # Çevrimdışı bekleyen mesajları yeniden çek
/gecmis                     # Yerel şifreli kasadaki geçmişi görüntüle
/yardim                     # Tüm komutları listele
```

</details>

---

<a id="testler"></a>
## 🧪 Testler ve Ölçülen Başarım

```bash
# Tüm birim ve protokol testleri (veritabanı gerektirmez)
npm test
```

PostgreSQL entegrasyon testleri için **ayrı ve adı `_test` ile biten** bir veritabanı üzerinde `TEST_DATABASE_URL` tanımlayarak `npm run test:db` çalıştırın ([ayrıntılar](rehber/kurulum-ve-teknik-notlar.md#testler)); canlı mesajlaşma veritabanını asla test hedefi olarak kullanmayın.

### Doğrulanan Testler ve Deneysel Ölçümler (macOS · Node.js v22.22.2 · PostgreSQL 18.7)

| Doğrulama / Ölçüm | Kapsam | Sonuç |
| :--- | :--- | :--- |
| `npm test` | Kripto/zarf, `.kasa` kilidi, `satirOkuyucu`, hız sınırları, TLS/SAN, CLI ve Web CSP/SSE | **75 / 75 başarılı**, `0` başarısız (`6.95 sn`) |
| `npm run db:init` (×2) + `npm run test:db` | Yalıtılmış `_test` veritabanında şema idempotency, hash, revizyon kilidi, çevrimdışı kuyruk | **5 / 5 başarılı**, `0` başarısız (`2.55 sn`) |
| KDF Maliyetleri (`N=10`) | `parolaHashle` (`scrypt-v1`) · `kasayiAc` (`scrypt N=65536` + GCM) | `110.60 ms` · `156.42–160.77 ms` |
| E2E Zarf & Yerel Ağ (`N=50` / `N=10`) | `256 B` zarf şifreleme/çözme · `TLSv1.3` el sıkışma · Tam `gönder→DB→teslim` RTT | `0.075 ms / 0.121 ms` · `1.45 ms` · `28.37 ms` |
| Çapraz Cihaz Canlı Test | İki farklı cihaz arasında TLS doğrulamalı canlı mesajlaşma | **Başarılı** *(Windows üzerinde otomatik suite koşulmadı)* |

---

<a id="belgeler"></a>
## 📄 Belgeler ve Güvenlik Sınırları

- **Kurulum ve Teknik Notlar:** [rehber/kurulum-ve-teknik-notlar.md](rehber/kurulum-ve-teknik-notlar.md)
- **Diyagram Kaynakları:** [Sistem Mimarisi](diagrams/sistem-mimarisi.mmd) · [Veritabanı ER](diagrams/veritabani-er.mmd) · [Kimlik & Kasa](diagrams/kimlik-ve-kasa-akisi.mmd) · [Çevrimdışı Teslim](diagrams/cevrimdisi-mesaj.mmd)

**Bilinen Tasarım Sınırları:** Sunucu içerik metnini okuyamasa da kimin kime/hangi gruba ne zaman mesaj gönderdiği bilgisini (metadata) görür ve `LOGIN` sırasında hesap parolasını RAM'de doğrular; ilk temasta ayrı kanaldan parmak izi kontrolü yapılmazsa aktif sunucu saldırısı önlenemez; harici CRL/OCSP sertifika iptali ve Double Ratchet / çoklu cihaz kasa eşitlemesi proje kapsamı dışındadır.
