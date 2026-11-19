# Kurulum ve Teknik Notlar

Bu belge, **Güvenli Mesajlaşma** projesinin ayrıntılı kurulum ve teknik açıklamalarını içerir. İlk kez kurulum yapacaklar veya bağlantı sorunlarını araştıracaklar için hazırlanmıştır.

**Günlük kullanım için:** [Ana sayfadaki kısa rehbere dön](../README.md#hizli-baslangic).

---

## Hazırlık

Node.js 22.9 veya üzeriyle proje kökünde `npm ci` çalıştır. Sertifika üretimi için `openssl version` komutunun çalıştığını kontrol et.

| İşlem | macOS | Windows PowerShell |
| --- | --- | --- |
| Sertifika dizini oluştur | `mkdir -p certs` | `New-Item -ItemType Directory -Force certs` |
| `.env` henüz yoksa oluştur | `cp .env.example .env` | `Copy-Item .env.example .env` |

Mevcut `.env` dosyasına eksik ayarları `.env.example` üzerinden ekle. Değerleri doğrudan ortam değişkenleriyle de verebilirsin. Git, `.env`, `certs/`, yaygın özel anahtar ve kasa uzantılarını yok sayar. `.env`, sunucu özel anahtarı ve kasa dizininin dosya erişimini ilgili işletim sistemi hesabıyla sınırla. Windows'ta bu izinleri dosyanın güvenlik ayarlarından denetle.

## TLS ile yerel mesajlaşma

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

### macOS ve Windows arasında bağlantı

İstemci TLS 1.2 veya üzeri kullanır. Sertifika zinciri ya da bağlanılan adres doğrulanamazsa bağlantıyı kapatır. Ortak örnek ayarlar yalnızca yerel erişim içindir.

1. Sunucunun yerel ağ adresini `CHAT_BIND_HOST` olarak ayarla. Örnek IP `192.168.1.20` ise `tls/localhost.cnf` dosyasını `certs/lan.cnf` olarak kopyala, `[addresses]` bölümüne `IP.2 = 192.168.1.20` ekle ve sertifikayı `-config certs/lan.cnf` ile üret. DNS adıyla bağlanacaksan adı SAN'a bir `DNS` satırı olarak ekle.
2. İstemcide bu adresi `CHAT_HOST`, aynı portu `CHAT_PORT` olarak ayarla. Yalnızca güvenilecek sertifikayı istemciye aktar ve `TLS_CA_FILE` ile göster. SHA-256 parmak izini sunucuyla karşılaştırmak için `openssl x509 -in certs/server-cert.pem -noout -fingerprint -sha256` kullan.
3. Sunucu güvenlik duvarında seçilen TCP portuna özel ağdan erişim ver.

## Yerel PostgreSQL kurulumu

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

## Kayıt, giriş ve mesajlaşma

TLS, PostgreSQL ve şema geçişi hazırken aşağıdaki komutları ayrı terminallerde çalıştır. Sunucu başlangıçta `users` tablosuna erişimi denetler.

```text
npm start
npm run client -- Ali
```

- İlk kullanımda `/kayit`, ardından `/giris` yaz. Mevcut hesapla doğrudan `/giris` kullan. Parola, tek satırlık gizli istemde girilir. Parolayı komutun devamına veya kabuk argümanlarına ekleme.
- Girişten ve anahtar kasasını açtıktan sonra düz satırla herkese, `@Ali merhaba` ile tek kişiye mesaj gönder. Grup komutları `/grup-olustur ders`, `/grup-katil ders` ve `/grup-mesaj ders merhaba` biçiminde çalışır.

### Uçtan uca şifreleme ve ilk temas

1. Girişten sonra gizli **anahtar parolası** isteminde hesap parolasından farklı, en az 10 karakterli yerel bir parola gir. İlk açılışta istemci Ed25519 imza ve X25519 şifreleme kimlikleri üretir. Kasa varsayılan olarak ev dizinindeki `.bsm451-mesajlasma` klasöründe bulunur. `CHAT_KEY_DIR` ile ayrı sunucular için farklı yerel profil dizinleri seçebilirsin. Kasa scrypt ve AES-256-GCM ile korunur. Mevcut kasa aynı parolayla açılabilir.
2. `/anahtar` kendi parmak izini gösterir. Karşı tarafın kendi ekranından okuduğu izi telefon veya yüz yüze görüşme gibi ayrı bir kanaldan doğrula. `/anahtar Ali` dizindeki adayı gösterir. Doğrulanan izi `/guven Ali <64-haneli-iz>` ile kaydet. İki taraf da birbirini doğrular. Bilinmeyen veya değişen anahtar mesaj göndermeyi ve teslim onayını durdurur. Sunucu kaydedilmiş açık anahtarın oturum içinden değiştirilmesini reddeder.
3. Şifrelenen sohbet metni en fazla 8192 UTF-8 baytıdır. Her gönderim en çok 32 alıcıya gider. Broadcast, anahtarını yayımlamış çevrimiçi hesaplara gider. Özel mesaj çevrimdışı hesaba da gidebilir, ancak alıcının açık anahtarını en az bir kez yayımlamış olması gerekir.

Yeni grup adları boşluksuz ve en fazla 80 UTF-8 baytı olmalı. Harf veya rakamla başlayan adlarda harf, rakam, nokta, alt çizgi ve tire kullanılabilir. Eski boşluklu veya özel karakterli adları tüm grup komutlarında çift tırnakla belirt, örneğin `/grup-mesaj "Ağ Dersi" merhaba`. Ad içeride çift tırnak veya ters eğik çizgi taşıyorsa JSON kaçışlarını kullan.

Grup adını bilen herhangi bir oturum sahibi, davet veya yönetici onayı gerekmeksizin gruba katılabilir. Grup üyeliği hesaba bağlıdır ve yeniden bağlanınca korunur. `/grup-uyeler ders` dizindeki alıcıları ve güven durumlarını gösterir. `/grup-ayril ders` üyeliği kaldırır. Eski üye listesiyle hazırlanmış yeni gönderim reddedilir. Yeni üyeye geçmiş zarflar açılmaz. Ayrılan üyenin önceden kendisine şifrelenmiş mesajları erişilebilir kalır.

### Anahtar kasası kilidi ve kurtarma

Güncel web ve terminal istemcileri aynı yerel kasayı açmadan önce yanında boş bir `.kasa.kilit` klasörü oluşturur. Kilit diğer istemcinin dosyayı okumasını ve üzerine yazmasını engeller. Normal çıkış kilidi kaldırır. Aynı yerel kasayı kullanan istemcileri birlikte güncelle.

Zorla kapanma sonrası kilit kaldıysa önce o kasayı kullanan terminal ve web köprüsü süreçlerinin tamamını kapat. Ardından kasa dizininde yalnız ilgili boş `<kimlik>.kasa.kilit` klasörünü kaldır ve kasayı yeniden aç. `<kimlik>.kasa` dosyası anahtarları ve geçmişi içerir. macOS'ta boş klasör için `rmdir`, Windows'ta Dosya Gezgini kullanılabilir.

### Çevrimdışı teslim ve tekrar

Sunucu çevrimiçi alıcılar için de şifreli zarfı önce `offline_messages` tablosuna yazar. SHA-256, açık metnin değil imzalı zarfın hash'idir. Alıcının yeniden bağlantıda kasasını açması bekleyen mesajları getirir. İstemci, zarfı doğruladıktan ve yerel kasaya kaydettikten sonra teslim onayı verir. Onay kaybolursa aynı zarf yeniden gelir ve ikinci kez ekrana basılmaz.

- `/bekleyen` alımı yeniden dener. `/gecmis` yerel alım geçmişini açar. `/gecmis-temizle` görüntülenen içeriği temizler, tekrar teslim kontrollerini tutar.
- `/giden` kabul onayı bekleyen yerel gönderileri gösterir. İstemci yeniden bağlandığında aynı zarf kimlikleriyle tekrar dener. Elle `/giden-dene` kullanabilirsin. Grup listesi değiştiyse mesajı yeni alıcı listesiyle yeniden hazırla. `/giden-sil <kimlik>` yalnız yerel bekleyen kopyayı kaldırır.

### Koruma sınırları

- Her alıcı için geçici X25519 anahtarı, HKDF-SHA-256 ve AES-256-GCM kullanılır. Ed25519 imzası göndereni, alıcıyı, grup bilgisini ve zarfı bağlar. Sunucu yalnız açık anahtarları, yönlendirme bilgilerini ve şifreli zarfları saklar. Özel anahtarlar ve kasa parolası istemcide kalır. İmzasız sunucu metni sohbetten ayrı bildirim olarak gösterilir.
- Sunucu hesapları, grupları, alıcı listesini, zamanı ve boyutu görür. Teslimi geciktirebilir veya kendi yönettiği grup listesinde yanlış bir alıcı gösterebilir. Grup yönlendirmesi sunucuya bağlıdır. İstemci yalnız önceden doğrulanmış alıcılara şifreler. Parmak izini aynı sunucu üzerinden karşılaştırmak ilk temas saldırısını önlemez.
- Alıcının uzun ömürlü X25519 anahtarı ele geçirilirse geçmiş zarflar açılabilir. Uç cihazın ele geçirilmesine karşı koruma ve ileri gizlilik yoktur. Otomatik anahtar rotasyonu ve çoklu cihaz eşitlemesi uygulanmadı. Kasa dosyasının ve parolasının kaybı geçmiş mesajlara erişimi engeller.
- Özel ağda kullan. Hesap bazlı deneme sınırı ve mesaj saklama kotası yoktur. Grup adını bilen oturum sahibi gruba katılabilir. Teslim onayı şifreli zarfı veritabanından silmez.

### TLS üzerindeki satır protokolü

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

## Yerel web arayüzü

TLS sohbet sunucusunu `npm start` ile başlat. Aynı projede ayrı bir terminalde `npm run ui` çalıştır ve tarayıcının adres çubuğuna `http://127.0.0.1:8787` yaz. Gerekirse `.env` içinde `WEB_PORT` değerini değiştir. Köprü `CHAT_HOST`, `CHAT_PORT`, `TLS_CA_FILE` ve `CHAT_KEY_DIR` için terminal istemcisinin ayarlarını kullanır.

Giriş yaptıktan sonra kasa parolasını gir. **+** menüsünden birebir sohbet açabilir, grup oluşturabilir veya adıyla bir gruba katılabilirsin. **Üyeler** seçeneği listedeki parmak izlerini açar ve gruptan ayrılmanı sağlar. Alıcıların parmak izlerini ayrı bir kanaldan karşılaştırıp doğrula. Alıcıların da senin izini doğrulaması gerekir.

Sol menüde **Herkese mesaj**, açık anahtarını yayımlamış çevrimiçi hesaplara yayın yapar. Gönderim, güncel alıcı listesindeki her hesap için ayrı zarf oluşturur. Doğrulanmamış iz varsa gönderim durur. Grup üyeliği gönderim sırasında değişirse sunucu eski alıcı listesini reddeder.

Sohbet geçmişi mevcut şifreli kasadan okunur. Web'den gönderilen yeni mesajlar da kasaya kaydedilir. Bekleyen grup ve birebir mesajları yeniden girişte kasa açılınca alınır. Gruptan ayrılınca grup web listesinden kalkar ve kasa kayıtları korunur. Eski kasa satırlarında `[Özel]` etiketi birebir olarak yorumlanır. Yeni kayıtlar aynı adlı grubu imzalı zarfın türüyle ayırır.

Web menüsündeki **Ayarlar** bölümünde **Hesap parolası** ve **Kasa parolası** ayrı sekmelerdedir. Her iki parola en az 10 Unicode karakter olmalı ve birbirinden farklı kalmalıdır. Yeni parolayı iki kez gir.

- Hesap parolası değişirken sunucu mevcut parolayı yeniden doğrular ve yeni salt ile scrypt hash'i üretir. Başarıdan sonra yeni hesap parolasıyla giriş yap.
- Kasa parolası değişirken mevcut parola yerelde doğrulanır ve aynı kasa yeni parolayla şifrelenir. Özel anahtarlar, doğrulanmış parmak izleri ve geçmiş korunur. Sonraki web veya terminal girişinde yeni kasa parolasını kullan.

Tarayıcı, mesaj metnini ve kasa parolasını yalnızca bu cihazdaki `127.0.0.1` köprüsüne iletir. Köprü, sohbet sunucusunun sertifikasını TLS el sıkışmasında doğrular. Özel anahtarlar ve kasa parolası köprüden merkezi sunucuya gitmez. Oturum bilgisi köprü belleğindedir. Tarayıcıda oturum çerezi kullanılır ve hassas veriler tarayıcı depolamasına yazılmaz. Oturum 20 dakika kullanıcı etkinliği olmadan kapanır. Otomatik durum sorguları süreyi uzatmaz. Son iki dakikada **Oturumu açık tut** düğmesi görünür. Köprüyü ağ üzerinden yayımlama.

## Veritabanı kapsamı

- `users` tablosu kullanıcı kimliğini, benzersiz kullanıcı adını, parola hash'ini ve oluşturulma zamanını tutar. Hesap parolası yerine salt ile türetilmiş scrypt özeti tutulur.
- `offline_messages` zarf kimliği, gönderen, alıcı, zaman, sürüm, şifreli içerik, nonce, etiket, imza ve SHA-256 hash tutar. `user_public_keys` anahtar dizini, `chat_groups` ve `chat_group_members` üyelik verileridir.

## Sunucu tarafı kullanıcı servisi

`server/kullanici-servisi.js` içindeki `kullaniciServisiOlustur(havuz)`, bir `pg` havuzu veya istemcisi alır. `kullaniciKaydet(ad, parola)` hesap oluşturur. `kullaniciDogrula(ad, parola)` aday parolayı denetler. Başarılı yanıtlar kimlik, kullanıcı adı ve kayıt tarihi içerir.

Kayıt parolası en az 10 Unicode kod noktası ve en fazla 1024 UTF-8 baytı olmalıdır. Saklanan değer `scrypt-v1$<salt>$<hash>` biçimindedir.

## Testler

- `npm test` protokol, TLS, kimlik, E2E, çevrimdışı teslim ve yerel web köprüsü testlerini çalıştırır. PostgreSQL sunucusu gerekmez. Test sertifikaları ve anahtarları Node.js ile bellekte üretilir.
- `npm run test:db` ayrı bir PostgreSQL test veritabanı gerektirir. Önce `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD` ve `PGDATABASE` ayarlarının test ortamını gösterdiğini doğrula. Adı `_test` ile biten veritabanında `npm run db:init` çalıştır. Ardından `TEST_DATABASE_URL` ile aynı test veritabanını göster ve testleri başlat.
