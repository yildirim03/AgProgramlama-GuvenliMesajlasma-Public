# BSM-451 AĞ PROGRAMLAMA DERSİ PROJE RAPORU

**Sakarya Üniversitesi · Bilgisayar ve Bilişim Bilimleri Fakültesi**  
**Proje Konusu:** Konu 1 — TCP Soket Programlama Tabanlı, Uçtan Uca Şifreli, Sertifika Doğrulamalı ve Veritabanı Destekli Güvenli Mesajlaşma Uygulaması

---

## Kapak Bilgileri *(Teslimden önce doldurunuz)*

| Rol | Öğrenci Numarası | Ad Soyad | E-posta |
| --- | --- | --- | --- |
| Grup Üyesi 1 | `[Öğrenci Numarası 1]` | `[Ad Soyad 1]` | `[E-posta 1]` |
| Grup Üyesi 2 | `[Öğrenci Numarası 2]` | `[Ad Soyad 2]` | `[E-posta 2]` |
| Grup Üyesi 3 *(varsa)* | `[Öğrenci Numarası 3]` | `[Ad Soyad 3]` | `[E-posta 3]` |

- **Ders:** BSM-451 Ağ Programlama
- **Teslim Tarihi:** Aralık 2026

---

## 1. Proje Amacı ve Kapsamı

Bu proje, BSM-451 Ağ Programlama dersi 1 numaralı proje konusu kapsamında **Node.js (>= 22.9.0)** ve **PostgreSQL 18** kullanılarak geliştirilmiş, taşıma katmanında **TLS 1.2+ / 1.3**, uygulama katmanında **uçtan uca şifreleme (E2E)** sağlayan bir ağ mesajlaşma uygulamasıdır.

Ödev yönergesinde belirtilen tüm temel gereksinimler tek bir mimaride birleştirilmiştir:
1. **Sunucuya bağlı ve kayıtlı tüm kullanıcılara yayın (broadcast)** mesajı gönderimi (`tur = "yayin"`).
2. **Belirli bir gruba** sürüm kontrollü (`revision`) ve üyelik bazlı mesaj gönderimi (`tur = "grup"`).
3. **Tek bir kullanıcıya (birebir)** şifreli mesaj gönderimi (`tur = "ozel"`).
4. **Gerçek zamanlı iletim:** Sunucu, çevrimiçi alıcılara anlık `["bekleyen"]` bildirimi iletir; Web arayüzü **Server-Sent Events (`/api/olaylar`)** üzerinden canlı güncellenir.
5. **Sertifika yöntemiyle doğrulama:** Yerel **Root CA** (`certs/ca-cert.pem`) ve onunla imzalanmış, SAN (`DNS`/`IP`) doğrulamalı sunucu sertifikası (`certs/server-cert.pem`).
6. **Veritabanına SHA-256 hash kaydı ve çevrimdışı teslimat:** Çevrimiçi ve çevrimdışı gönderilen tüm şifreli zarflar `public.offline_messages` tablosuna **32 baytlık SHA-256 özetleri**, imzaları ve kimlikleriyle birlikte kaydedilir; çevrimdışı kullanıcı tekrar bağlandığında mesajları doğrulayarak çözer ve görüntüler.

---

## 2. Sistem Mimarisi ve Ağ Katmanları

Uygulama üç katmanlı bir ağ mimarisine sahiptir:

| Katman / Bileşen | Teknoloji & Dosya | Sorumluluk |
| --- | --- | --- |
| **Taşıma Güvenliği (TLS)** | `node:tls`, `tls/sertifika-uret.js`, `tls/ca.cnf` | TLS 1.2+/1.3 el sıkışması, Root CA zincir doğrulaması, `rejectUnauthorized: true`, SAN (`localhost`, `127.0.0.1` ve isteğe bağlı LAN IP/DNS) kontrolü. |
| **Çerçeveleme ve Satır Protokolü** | `protocol.js`, `e2e/tasima.js` | TCP bayt akışını `\n` ayırıcıyla tam satırlara bölme (`satirOkuyucu`), LF/CRLF desteği, kimlik doğrulama için 8 KiB, oturum içi `E2E|` çerçeveleri için 384 KiB sınır koruması. |
| **Merkezi TLS Sunucusu** | `server/server.js`, `server/sifreli-sohbet.js` | Kimlik doğrulama (`REGISTER` / `LOGIN` / `parola-degistir`), `scrypt-v1` parola hash'leme, IP/bağlantı/hesap hız sınırları, Ed25519 zarf imza kontrolü, yönlendirme ve JSON denetim logları (`server/loglayici.js`). |
| **Veritabanı Katmanı** | PostgreSQL (`db/schema.sql`, `db/e2e-v1.sql`, `server/mesaj-deposu.js`) | Kullanıcı hesapları (`users`), açık anahtar dizini (`user_public_keys`), gruplar/üyeler (`chat_groups`, `chat_group_members`) ve hash'li mesaj kuyruğu (`offline_messages`). |
| **İstemci Çekirdeği & Anahtar Kasası** | `client/client.js`, `client/sifreli-oturum.js`, `client/anahtar-kasasi.js` | Terminal (CLI) etkileşimi, yerel `scrypt + AES-256-GCM` şifreli anahtar kasası, `mkdir` atomik dosya kilidi, Ed25519 + X25519 anahtar yönetimi, giden kuyruğu (outbox) ve TOFU karantinası. |
| **Yerel Web Köprüsü ve 3 Sütunlu Arayüz** | `web/kopru.js`, `web/sohbet.js`, `web/public/` | Yalnızca `127.0.0.1` üzerinde çalışan HTTP + SSE köprüsü (`HttpOnly; SameSite=Strict`, CSRF, Origin/Host/CSP korumalı), 3 sütunlu Web arayüzü ve sağ **Güvenlik & Zarf Denetçisi** paneli. |

---

## 3. Uçtan Uca Şifreleme ve Güvenlik Tasarımı

### 3.1 Kriptografik Zarf Yapısı (`e2e/kriptografi.js`)
Gönderen istemci her alıcı için ayrı bir şifreli zarf üretir; dolayısıyla grup veya yayın mesajında $N$ alıcı varsa $N$ adet bağımsız zarf oluşturulur:
1. **Anahtar Anlaşması:** Gönderen, her mesaj ve her alıcı için tek kullanımlık geçici **X25519** anahtar çifti üretir ve alıcının uzun ömürlü X25519 açık anahtarıyla `diffieHellman` uygular.
2. **Anahtar Türetme:** Paylaşılan sır, 12 baytlık rastgele `nonce` (salt) ve zarf başlığı (`["aes-gcm-v1", baslik]`) bağlamı ile **HKDF-SHA-256** üzerinden 256-bit simetrik anahtara dönüştürülür.
3. **Kimlik Doğrulamalı Şifreleme:** Mesaj metni (en fazla 8192 UTF-8 baytı) **AES-256-GCM** ile şifrelenir; 9 elemanlı zarf başlığı (`[uuid, gönderen, alıcı, tür, grup, gönderenİz, alıcıİz, geçiciX25519, gönderimZamanı]`) AAD (Additional Authenticated Data) olarak bağlanır.
4. **Sayısal İmza ve Hash:** `["mesaj-v1", h, n, c, t]` yapısı gönderenin uzun ömürlü **Ed25519** özel anahtarıyla imzalanır (`s`). Sunucu ve alıcı bu tam imzalı paketin **SHA-256** özetini (`paketHashi`) hesaplar ve veritabanı tutarlılığını doğrular.

### 3.2 İlk Temas (TOFU), Karantina ve Anahtar Değişikliği Engeli
- Her hesabın Ed25519 + X25519 açık anahtar demeti sunucuda tekil olarak sabitlenir; sunucu aynı hesap için parmak izi değişimine izin vermez.
- İstemciler doğrulama yapılmış kişilere doğrudan, henüz doğrulanmamış kişilere ise **TOFU (Trust On First Use)** uyarısıyla şifreli mesaj gönderebilir.
- Alıcı tarafında doğrulanmamış gönderenden gelen mesajlar **karantinaya** alınır; Web arayüzünde uyarı kartı arkasında (**Mesajı gör** / **Doğrula**), CLI'da ise `/mesaj-gor <uuid>` arkasında gizlenir.
- Önceden doğrulanmış bir kişinin parmak izi değişirse gönderim ve alım **sert şekilde durdurulur**.

### 3.3 Parola, Kasa ve Web Güvenliği
- Hesap parolaları ve yerel anahtar kasası parolaları en az **7 Unicode kod noktası**, en fazla **1024 UTF-8 baytı** uzunluğunda olmalıdır ve iki parolanın aynı olması HMAC tabanlı karşılaştırıcı ile engellenir.
- Sunucu tarafında parolalar `scrypt-v1` ($N=32768, r=8, p=3$) ve 16 bayt rastgele tuz ile saklanır; eksik kullanıcıda dahi sahte scrypt + `timingSafeEqual` çalıştırılarak zamanlama sızıntısı önlenir.
- Yerel kasa (`~/.bsm451-mesajlasma/<sha256(ad)>.kasa`), `0600` izinle atomik geçici dosya + `rename` yöntemiyle yazılır ve eşzamanlı erişim `.kasa.kilit` dizin kilidiyle engellenir.
- Web köprüsü `Host`, `Origin`, `Sec-Fetch-Site`, `X-BSM451-UI`, `timingSafeEqual` CSRF belirteci, katı CSP (`default-src 'none'; script-src 'self'`) ve 20 dakikalık etkinlik zaman aşımı uygular.

---

## 4. Veritabanı Şeması (`db/schema.sql` & `db/e2e-v1.sql`)

| Tablo | Alanlar (Özet) | Görev |
| --- | --- | --- |
| `public.users` | `id`, `username` (UNIQUE), `password_hash`, `created_at` | Kullanıcı kayıt ve kimlik doğrulama bilgileri (`scrypt-v1`). |
| `public.user_public_keys` | `user_id` (PK/FK), `bundle` (JSONB), `fingerprint` (`CHAR(64)`) | Kullanıcıların Ed25519 + X25519 imzalı açık anahtar demeti. |
| `public.chat_groups` / `public.chat_group_members` | `name`, `revision` (UUID) / `(group_name, user_id)` | Grup tanımları, üye listesi ve her üyelik değişiminde yenilenen grup sürümü. |
| `public.offline_messages` | `id`, `message_uuid` (UNIQUE), `envelope_header`, `sender_id`, `recipient_id`, `nonce` (12B), `ciphertext`, `auth_tag` (16B), `signature` (64B), `sha256` (32B), `encryption_version`, `created_at`, `delivered_at` | Çevrimiçi ve çevrimdışı tüm mesaj zarflarının ve SHA-256 özetlerinin kalıcı kaydı; `delivered_at IS NULL` kısmi indeksiyle bekleyen teslimat sorgulanır. |

---

## 5. UML Sıralama Şemaları (Sequence Diagrams)

### 5.1 Kimlik Doğrulama, Kasa Açılışı ve Anahtar Yayımı (`diagrams/kimlik-ve-kasa-akisi.mmd`)

```mermaid
sequenceDiagram
    autonumber
    participant K as İstemci (Web Köprüsü / CLI)
    participant S as TLS Sunucusu
    participant DB as PostgreSQL
    participant V as Yerel Anahtar Kasası

    Note over K,S: TCP Keep-Alive + TLS 1.2+/1.3 el sıkışması (Yerel Root CA doğrulaması)

    K->>S: REGISTER|["kullaniciAdi","parola"]
    S->>S: Girdi doğrulama + scrypt-v1 (salt + özet)
    S->>DB: INSERT INTO users (username, password_hash)
    DB-->>S: Kayıt oluşturuldu
    S-->>K: REGISTER_OK

    K->>S: LOGIN|["kullaniciAdi","parola"]
    S->>DB: SELECT password_hash FROM users
    DB-->>S: scrypt-v1 özeti
    S->>S: timingSafeEqual ile parola doğrulama + hız sınırı sıfırlama
    S-->>K: LOGIN_OK

    K->>V: Hesap parolasından farklı yerel parola ile kasayı aç
    V->>V: scrypt + AES-256-GCM kilidini aç / ilk Ed25519 + X25519 üret
    V-->>K: Özel anahtarlar ve güven listesi hazır

    K->>S: E2E|[1,"anahtar-yayimla", imzaliDemet]
    S->>S: Ed25519 kimlik kanıtını doğrula
    S->>DB: INSERT/CHECK user_public_keys (fingerprint değişimi engelli)
    DB-->>S: Açık anahtar etkin
    S-->>K: Parmak izi onayı
```

### 5.2 Şifreli Mesaj Gönderimi, Veritabanı Hash Kaydı ve Çevrimdışı Teslimat (`diagrams/cevrimdisi-mesaj.mmd`)

```mermaid
sequenceDiagram
    autonumber
    participant A as Gönderen (Web / CLI)
    participant S as TLS Sunucusu
    participant DB as PostgreSQL
    participant B as Alıcı (Çevrimdışı → Çevrimiçi)

    Note over A,B: Alıcı çevrimdışı, Ed25519/X25519 açık anahtarı veritabanında kayıtlı

    A->>S: E2E hedefleri iste (birebir / grup / yayın)
    S->>DB: Açık anahtar demeti ve grup sürümünü sorgula
    DB-->>S: Açık anahtar(lar) ve parmak izi
    S-->>A: Hedef açık anahtar demeti

    Note over A: Sabitlenmiş iz değiştiyse engelle; yeni ise TOFU.<br/>Geçici X25519 + HKDF-SHA-256 + AES-256-GCM ile şifrele,<br/>Ed25519 ile imzala

    A->>S: Şifreli mesaj zarf(lar)ını gönder
    S->>S: Ed25519 imzasını ve zarf yönlendirmesini doğrula
    S->>DB: Zarfları ve SHA-256 özetini kaydet (delivered_at = NULL)
    DB-->>S: Kayıt başarılı
    S-->>A: Mesaj kabul edildi

    Note over B: Alıcı sonradan bağlanır, TLS CA doğrulanır, giriş yapar ve yerel kasasını açar

    B->>S: Bekleyen mesajları iste (teslim edilmemiş sayfa)
    S->>DB: delivered_at IS NULL zarfları ve SHA-256 özetini oku
    DB-->>S: Şifreli zarf + SHA-256 hash
    S-->>B: Bekleyen zarf

    B->>B: SHA-256, Ed25519 imza ve X25519/GCM ile aç;<br/>yerel şifreli kasaya yaz (doğrulanmamışsa karantinada tut)
    B->>S: Teslim onayı gönder (UUID + SHA-256)
    S->>DB: delivered_at zamanını güncelle
    DB-->>S: Onay kaydedildi
    S-->>B: Teslim onaylandı
```

---

## 6. Kurulum ve Çalıştırma Adımları

1. **Gereksinimler:** Node.js **22.9+**, PostgreSQL (14–18) ve OpenSSL.
2. **Bağımlılıklar ve Ortam:**
   ```bash
   npm ci
   cp .env.example .env   # Windows: Copy-Item .env.example .env
   ```
   `.env` dosyasında `PGDATABASE`, `PGUSER` ve `PGPASSWORD` alanlarını doldurun.
3. **Sertifika Zinciri Üretimi:**
   ```bash
   npm run cert:gen
   # LAN IP eklemek için: npm run cert:gen -- --ip 192.168.1.20 --days 180
   ```
4. **Veritabanı Şeması:** PostgreSQL veritabanını oluşturup tabloları kurun:
   ```bash
   npm run db:init
   ```
5. **Uygulamayı Başlatma:**
   - 1. Terminal (TLS Sohbet Sunucusu): `npm start`
   - 2. Terminal (Web Arayüzü Köprüsü): `npm run ui` → tarayıcıda `http://127.0.0.1:8787`
   - Alternatif Terminal İstemcisi (CLI): `npm run client -- KullaniciAdi`

---

## 7. Testler ve Doğrulama Sonuçları

- **Birim ve Yerel Köprü Testleri (`npm test`):** macOS, Node.js v22.22.2 üzerinde **75 / 75 başarılı, 0 başarısız, 0 atlanan**. Kapsam: kriptografi (AES-GCM, X25519, Ed25519, SHA-256), `scrypt` parola hash'leme, kasa atomik kilitleme, TLS Root CA doğrulaması, grup/yayın/birebir çevrimdışı teslimat, hız sınırları, CLI komutları, karantina ve Web köprüsü güvenlik başlıkları (CSRF, Origin, Host, CSP, SSE).
- **PostgreSQL Entegrasyon Testleri (`npm run db:init` + `npm run test:db`):** Geçici yalıtılmış PostgreSQL 18.7 üzerinde **5 / 5 başarılı, 0 başarısız**.
- **Not:** Doğrudan Windows üzerinde çalıştırma testi gerçekleştirilmemiştir.
