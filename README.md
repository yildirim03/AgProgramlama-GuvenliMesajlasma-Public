<div align="center">

# 🔐 Güvenli Mesajlaşma

**BSM451 Ağ Programlama · TCP/TLS tabanlı, uçtan uca şifreli mesajlaşma uygulaması**

Birebir sohbet • Grup mesajlaşması • Herkese yayın • Çevrimdışı teslim

<p>
  <img alt="Node.js 22.9+" src="https://img.shields.io/badge/Node.js-22.9%2B-339933?logo=nodedotjs&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white">
  <img alt="TCP ve TLS" src="https://img.shields.io/badge/TCP%20%2B%20TLS-g%C3%BCvenli%20ba%C4%9Flant%C4%B1-155e75">
  <img alt="Uçtan uca şifreleme" src="https://img.shields.io/badge/E2E-AES--256--GCM-166534">
</p>

[Özellikler](#ozellikler) · [Mimari](#mimari) · [UML diyagramı](#uml) · [Hızlı başlangıç](#hizli-baslangic) · [Teknik rehber](#teknik-rehber)

</div>

> [!NOTE]
> Bu depo bir **üniversite ders projesidir**. Yerel ağda ve eğitim/test ortamında kullanılmak üzere geliştirilmiştir; üretim ortamı için güvenlik değerlendirmesi yapılmış bir mesajlaşma hizmeti olarak sunulmaz.

<a id="ozellikler"></a>
## ✨ Neler yapabiliyor?

| Özellik | Açıklama |
| :--- | :--- |
| 🔒 **Güvenli bağlantı** | Node.js TCP soketleri üzerinde TLS 1.2+ ve sertifika doğrulaması |
| 💬 **Birebir mesaj** | Tek kullanıcıya uçtan uca şifreli özel mesaj |
| 👥 **Grup sohbeti** | Kalıcı grup üyeliği ve grup üyelerine ayrı şifreli zarflar |
| 📢 **Herkese mesaj** | O anda uygun ve çevrimiçi kullanıcılara yayın |
| 📬 **Çevrimdışı teslim** | Alıcı çevrimdışıyken gönderilen özel mesajın veritabanında beklemesi ve tekrar girişte alınması |
| 🛡️ **Anahtar güvenliği** | Ed25519 imza, X25519 anahtar anlaşması, parmak izi doğrulaması |
| 🔑 **Yerel şifreli kasa** | scrypt ve AES-256-GCM; özel anahtarlar istemci cihazında kalır |
| 🗃️ **Kalıcı kayıt** | PostgreSQL üzerinde şifreli mesaj zarfları, SHA-256 hash ve teslim durumu |
| 🖥️ **İki arayüz** | Tarayıcı üzerinden yerel web arayüzü ve terminal istemcisi |
| ⚙️ **Hesap yönetimi** | Hesap parolası ve anahtar kasası parolasını değiştirme |

<a id="mimari"></a>
## 🧩 Sistem mimarisi

Tarayıcı, aynı cihazdaki **yerel web köprüsü** üzerinden çalışır. Köprü ve terminal istemcisi, mesajları alıcının açık anahtarına göre şifreleyerek merkezi TLS sunucusuna iletir. **Sunucu açık metni çözmez**; yönlendirme ve şifreli kayıt işlemlerini yürütür.

```mermaid
flowchart LR
    subgraph BAT["Batuhan'ın cihazı"]
        WEB["Tarayıcı / Web arayüzü"]
        KOPRU["Yerel web köprüsü / Node.js"]
        KASA1["Şifreli anahtar kasası"]
        WEB <-->|"HTTP / localhost"| KOPRU
        KOPRU <-->|"Yerel okuma ve yazma"| KASA1
    end
    subgraph SUNUCU["Mesaj sunucusu"]
        TLS["TCP / TLS sohbet sunucusu"]
        PG[("PostgreSQL<br/>Şifreli zarflar ve SHA-256")]
        TLS <-->|"SQL"| PG
    end
    subgraph DENIZ["Deniz'in cihazı"]
        CLI["Terminal istemcisi / Node.js"]
        KASA2["Şifreli anahtar kasası"]
        CLI <-->|"Yerel okuma ve yazma"| KASA2
    end
    KOPRU <-->|"TCP + TLS / E2E şifreli zarf"| TLS
    CLI <-->|"TCP + TLS / E2E şifreli zarf"| TLS
```

### 🔐 Kriptografi özeti

| Amaç | Kullanılan yaklaşım |
| :--- | :--- |
| Taşıma kanalı | **TLS** ile TCP bağlantısı ve sertifika doğrulama |
| Gönderen doğrulaması | **Ed25519** dijital imza |
| Alıcıya özel anahtar türetimi | Geçici **X25519** + **HKDF-SHA-256** |
| Mesaj gizliliği ve bütünlüğü | **AES-256-GCM** |
| Şifreli mesaj kaydı | İmzalı zarfın **SHA-256 hash'i** |
| Yerel kasa | **scrypt** ile anahtar türetimi + **AES-256-GCM** |

> **Önemli:** SHA-256 açık mesaj metnine değil, imzalı **şifreli zarf** verisine uygulanır. Tarayıcı ile yerel köprü arasındaki bağlantı yalnızca `127.0.0.1` üzerinde kullanılır.

<a id="uml"></a>
## 🔁 UML Sequence Diagram: Çevrimdışı mesaj teslimi

**Senaryo:** Batuhan çevrimiçiyken Deniz'e özel mesaj gönderir. Deniz'in daha önce yayımlanmış açık anahtarı bulunduğundan mesaj onun için şifrelenebilir. Deniz giriş yaptığında şifreli mesajı alır, cihazında çözer ve teslimi onaylar.

```mermaid
sequenceDiagram
    autonumber
    actor B as Batuhan
    participant K as Yerel Web Köprüsü
    participant S as TCP/TLS Sunucusu
    participant DB as PostgreSQL
    participant D as Deniz İstemcisi

    Note over B,D: Deniz çevrimdışı, açık anahtarı önceden kayıtlı

    B->>K: Deniz'e özel mesaj yaz
    K->>S: Deniz'in açık anahtarını iste
    S->>DB: Açık anahtar sorgusu
    DB-->>S: Açık anahtar
    S-->>K: Hedef anahtar bilgisi
    Note over K: Parmak izini doğrula, mesajı şifrele ve imzala
    K->>S: İmzalı, şifreli mesaj zarfı
    S->>S: İmza ve zarf bilgilerini doğrula
    S->>DB: Şifreli zarfı ve SHA-256 hash'ini kaydet
    DB-->>S: Kayıt başarılı
    S-->>K: Mesaj kabul edildi
    K-->>B: Gönderim onayı

    Note over D: Deniz yeniden çevrimiçi olur
    D->>S: TLS bağlantısı ve LOGIN
    S-->>D: LOGIN_OK
    D->>D: Yerel anahtar kasasını aç
    D->>S: Açık anahtarını yayımla
    S-->>D: Anahtar kabul edildi
    D->>S: Bekleyen mesajları iste
    S->>DB: Teslim edilmemiş mesajları sorgula
    DB-->>S: Şifreli zarf ve hash
    S-->>D: Bekleyen mesaj
    D->>D: Hash ve imzayı doğrula, şifreyi çöz
    D->>D: Mesajı yerel kasaya kaydet
    D->>S: Mesaj kimliği ve hash ile teslim onayı
    S->>DB: Teslim zamanını kaydet
    DB-->>S: Onay başarılı
    S-->>D: Teslim onaylandı
```

**Akışın kritik noktaları:**

1. Gönderen istemci, alıcının **önceden doğruladığı açık anahtarına** göre mesajı şifreler ve imzalar.
2. Sunucu, mesajı alıcı çevrimiçi olmasa bile **PostgreSQL'e şifreli** kaydeder.
3. Alıcı yeniden giriş yapıp yerel kasasını açtığında bekleyen mesajları ister.
4. İstemci **hash/imza denetimi ve şifre çözme** sonrasında mesajı yerel kasaya yazar; ancak bundan sonra teslim onayı gönderir.
5. Sunucu teslim zamanını kaydeder; tekrarlanan teslimlerde istemci zarf kimliğiyle yinelenen mesajı ayırt eder.

Diyagramların düzenlenebilir Mermaid kaynakları: [Sistem mimarisi](diagrams/sistem-mimarisi.mmd) · [Çevrimdışı teslim](diagrams/cevrimdisi-mesaj-teslimi.mmd).

<a id="hizli-baslangic"></a>
## 🚀 Hızlı başlangıç

**Gereksinimler:** Node.js **22.9+**, PostgreSQL ve OpenSSL. İlk çalıştırmada veritabanı rolünü ve TLS sertifikasını oluşturmak gerekir; aşağıdaki [ayrıntılı teknik rehber](#teknik-rehber) macOS ve Windows komutlarını içerir.

```bash
# Proje klasöründe:
npm ci
cp .env.example .env
mkdir -p certs

# Yerel TLS sertifikası (OpenSSL):
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 30 -config tls/localhost.cnf -keyout certs/server-key.pem -out certs/server-cert.pem

# PostgreSQL kullanıcı/veritabanı kurulduktan ve .env ayarlandıktan sonra:
npm run db:init
```

**Uygulamayı ayrı terminallerde başlat:**

| Terminal | Komut | Ne yapar? |
| :--- | :--- | :--- |
| 1 | `npm start` | TCP/TLS mesaj sunucusunu çalıştırır |
| 2 | `npm run ui` | Yerel web arayüzünü başlatır |
| İsteğe bağlı | `npm run client -- Deniz` | Deniz terminal istemcisini başlatır |

**Web arayüzü:** <http://127.0.0.1:8787>

İlk kullanımda hesap oluştur / giriş yap, ardından hesap parolasından **farklı** bir kasa parolasıyla anahtar kasasını aç. Mesajlaşmadan önce karşılıklı parmak izlerini **ayrı bir kanaldan** doğrula. Her iki parola da en az **10 karakter** olmalıdır.

### 📟 Terminal komutlarından örnekler

```text
/giris
@Deniz Merhaba, bu özel mesajdır.
/grup-olustur AgDersi
/grup-katil AgDersi
/grup-mesaj AgDersi Herkese selam!
/bekleyen
/gecmis
```

Giriş ve anahtar kasası parolaları gizli istemde girilir. Yukarıdaki komutları kullanmadan önce gerekli giriş ve anahtar güven adımlarını tamamla.

<a id="testler"></a>
## 🧪 Testler

```bash
npm test
```

PostgreSQL entegrasyon testleri için **ayrı ve adı `_test` ile biten** bir veritabanı yapılandır; ardından ayrıntılı rehberdeki `TEST_DATABASE_URL` ayarını kullanarak `npm run test:db` çalıştır. Canlı mesaj veritabanını test hedefi olarak kullanma.

<a id="teknik-rehber"></a>
## 📚 Ayrıntılı kurulum ve teknik rehber

Aşağıdaki bölüm eski README'deki **kurulum, ortam değişkenleri, güvenlik sınırları, TLS protokolü ve veritabanı açıklamalarını** korur. İlk kez kuruyorsan özellikle PostgreSQL, sertifika ve parmak izi doğrulama adımlarını oku.

---

### Hazırlık

Node.js 22.9 veya üzeriyle proje kökünde `npm ci` çalıştır. Sertifika üretimi için `openssl version` komutunun çalıştığını kontrol et.

| İşlem | macOS | Windows PowerShell |
| --- | --- | --- |
| Sertifika dizini oluştur | `mkdir -p certs` | `New-Item -ItemType Directory -Force certs` |
| `.env` henüz yoksa oluştur | `cp .env.example .env` | `Copy-Item .env.example .env` |

Mevcut `.env` dosyasına eksik ayarları `.env.example` üzerinden ekle. Değerleri doğrudan ortam değişkenleriyle de verebilirsin. Git, `.env`, `certs/`, yaygın özel anahtar ve kasa uzantılarını yok sayar. `.env`, sunucu özel anahtarı ve kasa dizininin dosya erişimini ilgili işletim sistemi hesabıyla sınırla. Windows'ta bu izinleri dosyanın güvenlik ayarlarından denetle.

### TLS ile yerel mesajlaşma

Aşağıdaki komut macOS ve PowerShell'de çalışır. Şablon, SAN alanına `localhost` DNS adını ve `127.0.0.1` IP adresini ekler. Özel anahtar sunucuda kalır. [OpenSSL req belgeleri](https://docs.openssl.org/3.5/man1/openssl-req/)

```text
openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 30 -config tls/localhost.cnf -keyout certs/server-key.pem -out certs/server-cert.pem
```

| Ayar | Varsayılan | Kullanımı |
| --- | --- | --- |
| `CHAT_BIND_HOST` | `127.0.0.1` | Sunucunun dinlediği adres |
| `CHAT_HOST` | `127.0.0.1` | İstemcinin bağlandığı ve sertifikada doğrulanan adres |
| `CHAT_PORT` | `3000` | Sunucu ve istemci portu |
| `TLS_KEY_FILE` | `certs/server-key.pem` | Sunucunun özel anahtarı |
| `TLS_CERT_FILE` | `certs/server-cert.pem` | Sunucu sertifikası ve varsa ara sertifikalar |
| `TLS_CA_FILE` | `certs/server-cert.pem` | İstemcinin güvendiği sertifika. Yerel örnekte kendi imzalı sunucu sertifikası kullanılır. |

#### macOS ve Windows arasında bağlantı

İstemci TLS 1.2 veya üzeri kullanır. Sertifika zinciri ya da bağlanılan adres doğrulanamazsa bağlantıyı kapatır. Ortak örnek ayarlar yalnızca yerel erişim içindir.

1. Sunucunun yerel ağ adresini `CHAT_BIND_HOST` olarak ayarla. Örnek IP `192.168.1.20` ise `tls/localhost.cnf` dosyasını `certs/lan.cnf` olarak kopyala, `[addresses]` bölümüne `IP.2 = 192.168.1.20` ekle ve sertifikayı `-config certs/lan.cnf` ile üret. DNS adıyla bağlanacaksan adı SAN'a bir `DNS` satırı olarak ekle.
2. İstemcide bu adresi `CHAT_HOST`, aynı portu `CHAT_PORT` olarak ayarla. Yalnızca güvenilecek sertifikayı istemciye aktar ve `TLS_CA_FILE` ile göster. SHA-256 parmak izini sunucuyla karşılaştırmak için `openssl x509 -in certs/server-cert.pem -noout -fingerprint -sha256` kullan.
3. Sunucu güvenlik duvarında seçilen TCP portuna özel ağdan erişim ver.

### Yerel PostgreSQL kurulumu

1. PostgreSQL'i kur ve hizmeti başlat. [macOS paketleri](https://www.postgresql.org/download/macosx/), [Windows kurucusu](https://www.postgresql.org/download/windows/)
2. Yönetici rolüyle bağlan. Windows'ta Başlat menüsünden **SQL Shell (psql)** aç. macOS'ta PostgreSQL'in `bin` dizininden `./psql -h 127.0.0.1 -p 5432 -U postgres -d postgres` çalıştır. Kurulumda farklı değerler belirlediysen onları kullan.

   ```sql
   SET password_encryption = 'scram-sha-256';
   CREATE ROLE bsm451_app LOGIN;
   \password bsm451_app
   CREATE DATABASE bsm451_mesajlasma OWNER bsm451_app;
   ```

   `\password` ayrı bir parola istemi açar. Yerel TCP bağlantısının `pg_hba.conf` kuralında `scram-sha-256` kullan. [psql belgeleri](https://www.postgresql.org/docs/current/app-psql.html), [PostgreSQL parola doğrulaması](https://www.postgresql.org/docs/current/auth-password.html)

3. Yerel `.env` dosyasında `PGPASSWORD` değerini doldur. Gerekirse `PGHOST`, `PGPORT`, `PGDATABASE` ve `PGUSER` değerlerini düzenle.
4. `npm run db:init` ile tabloları ve indeksleri oluştur. Var olan kurulumda da sunucuyu yeniden başlatmadan önce bu komutu çalıştır. `db/e2e-v1.sql` eski satırları koruyan ve tekrar uygulanabilen geçişi içerir. v1 zarfı bulunmayan önceki satırlar teslim kuyruğuna alınmaz.

Bu kurulum PostgreSQL'i aynı makinede kullanır. Uzak PostgreSQL için veritabanı kanalında ayrıca güvenilir CA ve sunucu adı doğrulaması gerekir. Sohbet TLS ayarları yalnızca istemci ile sohbet sunucusu arasındaki bağlantıya uygulanır.

### Kayıt, giriş ve mesajlaşma

TLS, PostgreSQL ve şema geçişi hazırken aşağıdaki komutları ayrı terminallerde çalıştır. Sunucu başlangıçta `users` tablosuna erişimi denetler.

```text
npm start
npm run client -- Ali
```

- İlk kullanımda `/kayit`, ardından `/giris` yaz. Mevcut hesapla doğrudan `/giris` kullan. Parola, tek satırlık gizli istemde girilir. Parolayı komutun devamına veya kabuk argümanlarına ekleme.
- Girişten ve anahtar kasasını açtıktan sonra düz satırla herkese, `@Deniz merhaba` ile tek kişiye mesaj gönder. Grup komutları `/grup-olustur ders`, `/grup-katil ders` ve `/grup-mesaj ders merhaba` biçiminde çalışır.

#### Uçtan uca şifreleme ve ilk temas

1. Girişten sonra gizli **anahtar parolası** isteminde hesap parolasından farklı, en az 10 karakterli yerel bir parola gir. İlk açılışta istemci Ed25519 imza ve X25519 şifreleme kimlikleri üretir. Kasa varsayılan olarak ev dizinindeki `.bsm451-mesajlasma` klasöründe bulunur. `CHAT_KEY_DIR` ile ayrı sunucular için farklı yerel profil dizinleri seçebilirsin. Kasa scrypt ve AES-256-GCM ile korunur. Mevcut kasa aynı parolayla açılabilir.
2. `/anahtar` kendi parmak izini gösterir. Karşı tarafın kendi ekranından okuduğu izi telefon veya yüz yüze görüşme gibi ayrı bir kanaldan doğrula. `/anahtar Deniz` dizindeki adayı gösterir. Doğrulanan izi `/guven Deniz <64-haneli-iz>` ile kaydet. İki taraf da birbirini doğrular. Bilinmeyen veya değişen anahtar mesaj göndermeyi ve teslim onayını durdurur. Sunucu kaydedilmiş açık anahtarın oturum içinden değiştirilmesini reddeder.
3. Şifrelenen sohbet metni en fazla 8192 UTF-8 baytıdır. Her gönderim en çok 32 alıcıya gider. Broadcast, anahtarını yayımlamış çevrimiçi hesaplara gider. Özel mesaj çevrimdışı hesaba da gidebilir, ancak alıcının açık anahtarını en az bir kez yayımlamış olması gerekir.

Yeni grup adları boşluksuz ve en fazla 80 UTF-8 baytı olmalı. Harf veya rakamla başlayan adlarda harf, rakam, nokta, alt çizgi ve tire kullanılabilir. Eski boşluklu veya özel karakterli adları tüm grup komutlarında çift tırnakla belirt, örneğin `/grup-mesaj "Ağ Dersi" merhaba`. Ad içeride çift tırnak veya ters eğik çizgi taşıyorsa JSON kaçışlarını kullan.

Grup adını bilen herhangi bir oturum sahibi, davet veya yönetici onayı gerekmeksizin gruba katılabilir. Grup üyeliği hesaba bağlıdır ve yeniden bağlanınca korunur. `/grup-uyeler ders` dizindeki alıcıları ve güven durumlarını gösterir. `/grup-ayril ders` üyeliği kaldırır. Eski üye listesiyle hazırlanmış yeni gönderim reddedilir. Yeni üyeye geçmiş zarflar açılmaz. Ayrılan üyenin önceden kendisine şifrelenmiş mesajları erişilebilir kalır.

#### Anahtar kasası kilidi ve kurtarma

Güncel web ve terminal istemcileri aynı yerel kasayı açmadan önce yanında boş bir `.kasa.kilit` klasörü oluşturur. Kilit diğer istemcinin dosyayı okumasını ve üzerine yazmasını engeller. Normal çıkış kilidi kaldırır. Aynı yerel kasayı kullanan istemcileri birlikte güncelle.

Zorla kapanma sonrası kilit kaldıysa önce o kasayı kullanan terminal ve web köprüsü süreçlerinin tamamını kapat. Ardından kasa dizininde yalnız ilgili boş `<kimlik>.kasa.kilit` klasörünü kaldır ve kasayı yeniden aç. `<kimlik>.kasa` dosyası anahtarları ve geçmişi içerir. macOS'ta boş klasör için `rmdir`, Windows'ta Dosya Gezgini kullanılabilir.

#### Çevrimdışı teslim ve tekrar

Sunucu çevrimiçi alıcılar için de şifreli zarfı önce `offline_messages` tablosuna yazar. SHA-256, açık metnin değil imzalı zarfın hash'idir. Alıcının yeniden bağlantıda kasasını açması bekleyen mesajları getirir. İstemci, zarfı doğruladıktan ve yerel kasaya kaydettikten sonra teslim onayı verir. Onay kaybolursa aynı zarf yeniden gelir ve ikinci kez ekrana basılmaz.

- `/bekleyen` alımı yeniden dener. `/gecmis` yerel alım geçmişini açar. `/gecmis-temizle` görüntülenen içeriği temizler, tekrar teslim kontrollerini tutar.
- `/giden` kabul onayı bekleyen yerel gönderileri gösterir. İstemci yeniden bağlandığında aynı zarf kimlikleriyle tekrar dener. Elle `/giden-dene` kullanabilirsin. Grup listesi değiştiyse mesajı yeni alıcı listesiyle yeniden hazırla. `/giden-sil <kimlik>` yalnız yerel bekleyen kopyayı kaldırır.

#### Koruma sınırları

- Her alıcı için geçici X25519 anahtarı, HKDF-SHA-256 ve AES-256-GCM kullanılır. Ed25519 imzası göndereni, alıcıyı, grup bilgisini ve zarfı bağlar. Sunucu yalnız açık anahtarları, yönlendirme bilgilerini ve şifreli zarfları saklar. Özel anahtarlar ve kasa parolası istemcide kalır. İmzasız sunucu metni sohbetten ayrı bildirim olarak gösterilir.
- Sunucu hesapları, grupları, alıcı listesini, zamanı ve boyutu görür. Teslimi geciktirebilir veya kendi yönettiği grup listesinde yanlış bir alıcı gösterebilir. Grup yönlendirmesi sunucuya bağlıdır. İstemci yalnız önceden doğrulanmış alıcılara şifreler. Parmak izini aynı sunucu üzerinden karşılaştırmak ilk temas saldırısını önlemez.
- Alıcının uzun ömürlü X25519 anahtarı ele geçirilirse geçmiş zarflar açılabilir. Uç cihazın ele geçirilmesine karşı koruma ve ileri gizlilik yoktur. Otomatik anahtar rotasyonu ve çoklu cihaz eşitlemesi uygulanmadı. Kasa dosyasının ve parolasının kaybı geçmiş mesajlara erişimi engeller.
- Özel ağda kullan. Hesap bazlı deneme sınırı ve mesaj saklama kotası yoktur. Grup adını bilen oturum sahibi gruba katılabilir. Teslim onayı şifreli zarfı veritabanından silmez.

#### TLS üzerindeki satır protokolü

Çerçeveler UTF-8 kodludur ve LF veya CRLF ile biter. Kimlik satırı sınırı 8192 bayt, oturum sonrası `E2E|` satırı sınırı 384 KiB'dir. Sınırlara satır sonu dahil değildir. Kimlik yükü, kullanıcı adı ve paroladan oluşan iki elemanlı JSON dizisidir. JSON kaçışları ayraç, çift tırnak, ters eğik çizgi ve satır sonlarını korur.

```text
REGISTER|["<kullanıcı adı>","<parola>"]
LOGIN|["<kullanıcı adı>","<parola>"]
```

| Yanıt | Anlamı |
| --- | --- |
| `REGISTER_OK` | Hesap oluşturuldu. Ayrı bir `LOGIN` gönder. |
| `LOGIN_OK` | Oturum açıldı. Sohbet komutları kullanılabilir. |
| `AUTH_ERROR|<mesaj>` | İstek reddedildi. Kalan süre ve deneme hakkıyla tekrar dene. |
| `AUTH_CLOSE|<mesaj>` | Sunucu bağlantıyı kapatıyor. |

Kimlik isteklerini sırayla gönder. Yanlış parola ve bulunamayan kullanıcı aynı yanıtı alır. TLS sonrası giriş süresi 90 saniye, kayıt ve giriş için deneme sınırı bağlantı başına 5 ve kaynak IP başına 60 saniyede 20'dir. Eski `JOIN|ad` veya açık oturumda yeni bir kimlik isteği bağlantıyı kapatır ve sohbete iletilmez.

Oturum sonrası `E2E|[istekNo, işlem, ...alanlar]` kullanılır. `sonuc` ve `hata` yanıtları istek numarasını taşır. Sunucunun `bekleyen` bildirimi alımı tetikler. `gruplar`, oturum sahibinin üyelik listesini sayfalar. İlk çağrı `null`, sonraki çağrılar önceki sayfanın son grup adını alır. `grup-uyeler` bir grup adı alır ve yalnız üyeye kullanıcı adlarını ve varsa açık anahtar demetlerini döndürür. `gonder` tür, hedef, grup sürümü ve zarfları alır. `teslim` zarf kimliği ve SHA-256 hash ile yalnız oturum sahibine ait satırı onaylar.

`parola-degistir` yalnız giriş yapılmış TLS oturumunda mevcut ve yeni hesap parolasını alır. Sunucu hesabı oturumdan belirler. İlk denemeyle başlayan beş dakikalık sürede hesap başına beş denemeye izin verilir. Başarı, `["sonuc", istekNo, true]` çerçevesini ve ardından oturumun kapanmasını getirir. Tek sohbet sunucusunda hesap başına bir açık oturum bulunur.

### Yerel web arayüzü

TLS sohbet sunucusunu `npm start` ile başlat. Aynı projede ayrı bir terminalde `npm run ui` çalıştır ve tarayıcının adres çubuğuna `http://127.0.0.1:8787` yaz. Gerekirse `.env` içinde `WEB_PORT` değerini değiştir. Köprü `CHAT_HOST`, `CHAT_PORT`, `TLS_CA_FILE` ve `CHAT_KEY_DIR` için terminal istemcisinin ayarlarını kullanır.

Giriş yaptıktan sonra kasa parolasını gir. **+** menüsünden birebir sohbet açabilir, grup oluşturabilir veya adıyla bir gruba katılabilirsin. **Üyeler** seçeneği listedeki parmak izlerini açar ve gruptan ayrılmanı sağlar. Alıcıların parmak izlerini ayrı bir kanaldan karşılaştırıp doğrula. Alıcıların da senin izini doğrulaması gerekir.

Sol menüde **Herkese mesaj**, açık anahtarını yayımlamış çevrimiçi hesaplara yayın yapar. Gönderim, güncel alıcı listesindeki her hesap için ayrı zarf oluşturur. Doğrulanmamış iz varsa gönderim durur. Grup üyeliği gönderim sırasında değişirse sunucu eski alıcı listesini reddeder.

Sohbet geçmişi mevcut şifreli kasadan okunur. Web'den gönderilen yeni mesajlar da kasaya kaydedilir. Bekleyen grup ve birebir mesajları yeniden girişte kasa açılınca alınır. Gruptan ayrılınca grup web listesinden kalkar ve kasa kayıtları korunur. Eski kasa satırlarında `[Özel]` etiketi birebir olarak yorumlanır. Yeni kayıtlar aynı adlı grubu imzalı zarfın türüyle ayırır.

Web menüsündeki **Ayarlar** bölümünde **Hesap parolası** ve **Kasa parolası** ayrı sekmelerdedir. Her iki parola en az 10 Unicode karakter olmalı ve birbirinden farklı kalmalıdır. Yeni parolayı iki kez gir.

- Hesap parolası değişirken sunucu mevcut parolayı yeniden doğrular ve yeni salt ile scrypt hash'i üretir. Başarıdan sonra yeni hesap parolasıyla giriş yap.
- Kasa parolası değişirken mevcut parola yerelde doğrulanır ve aynı kasa yeni parolayla şifrelenir. Özel anahtarlar, doğrulanmış parmak izleri ve geçmiş korunur. Sonraki web veya terminal girişinde yeni kasa parolasını kullan.

Tarayıcı, mesaj metnini ve kasa parolasını yalnızca bu cihazdaki `127.0.0.1` köprüsüne iletir. Köprü, sohbet sunucusunun sertifikasını TLS el sıkışmasında doğrular. Özel anahtarlar ve kasa parolası köprüden merkezi sunucuya gitmez. Oturum bilgisi köprü belleğindedir. Tarayıcıda oturum çerezi kullanılır ve hassas veriler tarayıcı depolamasına yazılmaz. Oturum 20 dakika kullanıcı etkinliği olmadan kapanır. Otomatik durum sorguları süreyi uzatmaz. Son iki dakikada **Oturumu açık tut** düğmesi görünür. Köprüyü ağ üzerinden yayımlama.

### Veritabanı kapsamı

- `users` tablosu kullanıcı kimliğini, benzersiz kullanıcı adını, parola hash'ini ve oluşturulma zamanını tutar. Hesap parolası yerine salt ile türetilmiş scrypt özeti tutulur.
- `offline_messages` zarf kimliği, gönderen, alıcı, zaman, sürüm, şifreli içerik, nonce, etiket, imza ve SHA-256 hash tutar. `user_public_keys` anahtar dizini, `chat_groups` ve `chat_group_members` üyelik verileridir.

### Sunucu tarafı kullanıcı servisi

`server/kullanici-servisi.js` içindeki `kullaniciServisiOlustur(havuz)`, bir `pg` havuzu veya istemcisi alır. `kullaniciKaydet(ad, parola)` hesap oluşturur. `kullaniciDogrula(ad, parola)` aday parolayı denetler. Başarılı yanıtlar kimlik, kullanıcı adı ve kayıt tarihi içerir.

Kayıt parolası en az 10 Unicode kod noktası ve en fazla 1024 UTF-8 baytı olmalıdır. Saklanan değer `scrypt-v1$<salt>$<hash>` biçimindedir.

### Testler

- `npm test` protokol, TLS, kimlik, E2E, çevrimdışı teslim ve yerel web köprüsü testlerini çalıştırır. PostgreSQL sunucusu gerekmez. Test sertifikaları ve anahtarları Node.js ile bellekte üretilir.
- `npm run test:db` ayrı bir PostgreSQL test veritabanı gerektirir. Önce `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` ve `PGDATABASE` ayarlarının test ortamını gösterdiğini doğrula. Adı `_test` ile biten veritabanında `npm run db:init` çalıştır. Ardından `TEST_DATABASE_URL` ile aynı test veritabanını göster ve testleri başlat.
