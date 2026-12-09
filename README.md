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

[Özellikler](#ozellikler) · [Mimari](#mimari) · [UML diyagramı](#uml) · [Hızlı başlangıç](#hizli-baslangic) · [Kurulum notları](rehber/kurulum-ve-teknik-notlar.md) · [Proje raporu](rapor/BSM451_Proje_Raporu.pdf)

</div>

> [!NOTE]
> Bu depo bir **üniversite ders projesidir**. Yerel ağda ve eğitim/test ortamında kullanılmak üzere geliştirilmiştir; üretim ortamı için güvenlik değerlendirmesi yapılmış bir mesajlaşma hizmeti olarak sunulmaz.

<a id="ozellikler"></a>
## ✨ Neler yapabiliyor?

| Özellik | Açıklama |
| :--- | :--- |
| 🔒 **Güvenli bağlantı** | Node.js TCP soketleri üzerinde TLS 1.2+ ve Yerel Root CA sertifika doğrulaması |
| 💬 **Birebir mesaj** | Tek kullanıcıya uçtan uca şifreli özel mesaj |
| 👥 **Grup sohbeti** | Kalıcı grup üyeliği ve grup üyelerine ayrı şifreli zarflar |
| 📢 **Herkese mesaj** | Açık anahtarını yayımlamış tüm kayıtlı (çevrimiçi ve çevrimdışı) kullanıcılara yayın |
| 📬 **Çevrimdışı teslim** | Alıcı çevrimdışıyken gönderilen özel, grup ve yayın mesajlarının veritabanında beklemesi ve tekrar girişte alınması |
| 🛡️ **Anahtar güvenliği** | Ed25519 imza, X25519 anahtar anlaşması, ilk temas (TOFU) karantinası ve parmak izi doğrulaması |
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
    subgraph DENIZ["Ali'in cihazı"]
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

**Senaryo:** Batuhan çevrimiçiyken Ali'e özel mesaj gönderir. Ali'in daha önce yayımlanmış açık anahtarı bulunduğundan mesaj onun için şifrelenebilir. Ali giriş yaptığında şifreli mesajı alır, cihazında çözer ve teslimi onaylar.

```mermaid
sequenceDiagram
    autonumber
    actor B as Batuhan
    participant K as Yerel Web Köprüsü
    participant S as TCP/TLS Sunucusu
    participant DB as PostgreSQL
    participant D as Ali İstemcisi

    Note over B,D: Ali çevrimdışı, açık anahtarı önceden kayıtlı

    B->>K: Ali'e özel mesaj yaz
    K->>S: Ali'in açık anahtarını iste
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

    Note over D: Ali yeniden çevrimiçi olur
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

Diyagramların düzenlenebilir Mermaid kaynakları: [Sistem mimarisi](diagrams/sistem-mimarisi.mmd) · [Çevrimdışı teslim](diagrams/cevrimdisi-mesaj-teslimi.mmd) · [Kimlik & kasa akışı](diagrams/kimlik-ve-kasa-akisi.mmd).

<a id="hizli-baslangic"></a>
## 🚀 Hızlı başlangıç

**Gereksinimler:** Node.js **22.9+**, PostgreSQL ve OpenSSL. İlk çalıştırmada veritabanı rolünü ve TLS sertifikasını oluşturmak gerekir; [Kurulum ve Teknik Notlar](rehber/kurulum-ve-teknik-notlar.md) belgesinde macOS ve Windows adımlarını bulabilirsin.

```bash
# Proje klasöründe:
npm ci
cp .env.example .env
# Yerel Root CA ve sunucu sertifikası zinciri üretimi:
npm run cert:gen

# PostgreSQL kullanıcı/veritabanı kurulduktan ve .env ayarlandıktan sonra:
npm run db:init
```

**Uygulamayı ayrı terminallerde başlat:**

| Terminal | Komut | Ne yapar? |
| :--- | :--- | :--- |
| 1 | `npm start` | TCP/TLS mesaj sunucusunu çalıştırır |
| 2 | `npm run ui` | Yerel web arayüzünü başlatır |
| İsteğe bağlı | `npm run client -- Batuhan` | Batuhan terminal istemcisini başlatır |

**Web arayüzü:** <http://127.0.0.1:8787>

İlk kullanımda hesap oluştur / giriş yap, ardından hesap parolasından **farklı** bir kasa parolasıyla anahtar kasasını aç. Mesajlaşmadan önce karşılıklı parmak izlerini **ayrı bir kanaldan** doğrula. Her iki parola da en az **7 karakter** olmalıdır.

### 📟 Terminal komutlarından örnekler

```text
/giris
@Ali Merhaba, bu özel mesajdır.
/kisiler
/tum-gruplar
/grup-olustur AgDersi
/grup-katil AgDersi
/grup-mesaj AgDersi Herkese selam!
/bekleyen
/gecmis
/yardim
```

Giriş ve anahtar kasası parolaları gizli istemde girilir. Yukarıdaki komutları kullanmadan önce gerekli giriş ve anahtar güven adımlarını tamamla.

<a id="testler"></a>
## 🧪 Testler

```bash
npm test
```

PostgreSQL entegrasyon testleri için **ayrı ve adı `_test` ile biten** bir veritabanı yapılandır; ardından [teknik notlardaki](rehber/kurulum-ve-teknik-notlar.md#testler) `TEST_DATABASE_URL` ayarını kullanarak `npm run test:db` çalıştır. Canlı mesaj veritabanını test hedefi olarak kullanma.

---

### 📘 Daha fazla bilgi

Bu sayfa projeyi tanımak ve hızlıca çalıştırmak için yeterli olacak şekilde düzenlendi. İlk kurulumdaki **PostgreSQL kullanıcı oluşturma, TLS sertifikası, Mac–Windows bağlantısı** veya ayrıntılı güvenlik notları gerektiğinde [Kurulum ve Teknik Notlar](rehber/kurulum-ve-teknik-notlar.md) belgesine bakabilirsin.
