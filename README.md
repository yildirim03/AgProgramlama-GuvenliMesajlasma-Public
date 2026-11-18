# AgProgramlama-GuvenliMesajlasma

## TLS ile yerel mesajlaşma

Node.js 22.9 veya üzeriyle `npm ci` çalıştır. Sertifika üretmek için terminalde `openssl version` komutunun çalıştığını kontrol et.

1. Proje kökünde yerel sertifika dizinini oluştur.

   | Sistem | Komut |
   | --- | --- |
   | macOS | `mkdir -p certs` |
   | Windows PowerShell | `New-Item -ItemType Directory -Force certs` |

2. Aynı OpenSSL komutunu macOS terminalinde veya PowerShell'de çalıştır. Örnek ayar, sertifikanın SAN alanına `localhost` DNS adını ve `127.0.0.1` IP adresini yazar.

   ```text
   openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 30 -config tls/localhost.cnf -keyout certs/server-key.pem -out certs/server-cert.pem
   ```

   Özel anahtarı sunucu bilgisayarında tut. `certs/` ve yaygın anahtar uzantıları Git tarafından yok sayılır. [OpenSSL req belgeleri](https://docs.openssl.org/3.5/man1/openssl-req/)

3. Projede `.env` varsa `.env.example` içindeki TLS değişkenlerini ekle. Yeni ayar dosyası için macOS'ta `cp .env.example .env`, PowerShell'de `Copy-Item .env.example .env` kullan. Aynı değerleri doğrudan ortam değişkeni olarak da verebilirsin.

   | Değişken | Varsayılan | Kullanımı |
   | --- | --- | --- |
   | `CHAT_BIND_HOST` | `127.0.0.1` | Sunucunun dinlediği ağ adresi |
   | `CHAT_HOST` | `127.0.0.1` | İstemcinin bağlandığı, sertifikada doğrulanan adres |
   | `CHAT_PORT` | `3000` | Sunucu ve istemcinin kullandığı port |
   | `TLS_KEY_FILE` | `certs/server-key.pem` | Sunucunun özel anahtarı |
   | `TLS_CERT_FILE` | `certs/server-cert.pem` | Sunucu sertifikası ve varsa ara sertifikalar |
   | `TLS_CA_FILE` | `certs/server-cert.pem` | İstemcinin güvendiği sertifika. Örnek kendi imzalı sertifikada sunucu sertifikasını kullan |

4. Sunucu için bir terminalde `npm start`, istemci için ayrı bir terminalde `npm run client -- Ali` çalıştır. Başka bir istemci farklı bir kullanıcı adıyla katılabilir.

### macOS ve Windows arasında bağlantı

Sunucunun yerel ağ adresini `CHAT_BIND_HOST` olarak ayarla. Örneğin sunucunun adresi `192.168.1.20` ise `tls/localhost.cnf` dosyasını `certs/lan.cnf` olarak kopyala, `[addresses]` bölümüne `IP.2 = 192.168.1.20` ekle ve sertifika üretiminde `-config certs/lan.cnf` kullan. DNS adıyla bağlanacaksan o adı bir `DNS` satırına ekle.

İstemcide aynı adresi `CHAT_HOST`, aynı portu `CHAT_PORT` olarak ayarla. İstemciye yalnızca güvenilecek sertifikayı aktar ve `TLS_CA_FILE` ile göster. Aktarılan sertifikanın SHA-256 parmak izini sunucu ile karşılaştırmak için `openssl x509 -in certs/server-cert.pem -noout -fingerprint -sha256` kullanabilirsin. Sunucu güvenlik duvarı, seçilen TCP portuna özel ağdan erişime izin vermeli.

TLS, istemci ile sunucu arasındaki aktarımı korur. Sunucu mesajı okuyup alıcılara yönlendirir. TLS doğrulaması başarısız olursa bağlantı kapanır.

### TLS testleri

`npm test` mevcut 21 testi ve TLS testlerini çalıştırır. TLS senaryoları geçici sertifikaları OpenSSL ile üretir. OpenSSL komutu bulunamazsa sertifika gerektiren beş senaryo atlanır. OpenSSL yolunu `OPENSSL_BIN` ile verebilirsin. Yerel protokol testleri açık TCP taşımasını doğrudan test kodundan seçer.

## Yerel PostgreSQL kurulumu

Şema kurulum komutu için Node.js 22.9 veya üzeri gerekir. TCP uygulamasını ve `npm test` komutunu PostgreSQL olmadan da çalıştırabilirsin.

1. [macOS PostgreSQL paketlerinden](https://www.postgresql.org/download/macosx/) veya [Windows PostgreSQL kurucusundan](https://www.postgresql.org/download/windows/) PostgreSQL'i kur ve yerel hizmeti başlat.
2. Yönetici rolüyle `psql` oturumu aç. Windows'ta Başlat menüsünden **SQL Shell (psql)** açabilirsin. macOS'ta PostgreSQL'in `bin` dizininden `./psql -h 127.0.0.1 -p 5432 -U postgres -d postgres` komutunu kullanabilirsin. Bu örnek kurucunun varsayılan portunu ve yönetici rolünü kullanır. Kurulumda farklı değerler belirlediysen onları gir.

   ```sql
   SET password_encryption = 'scram-sha-256';
   CREATE ROLE bsm451_app LOGIN;
   \password bsm451_app
   CREATE DATABASE bsm451_mesajlasma OWNER bsm451_app;
   ```

   `\password` parola belirlemen için ayrı bir istem açar. Yerel TCP bağlantısının `pg_hba.conf` kuralında `scram-sha-256` kullan. [psql belgeleri](https://www.postgresql.org/docs/current/app-psql.html), [PostgreSQL parola doğrulaması](https://www.postgresql.org/docs/current/auth-password.html)

3. Proje kökünde örnek ayar dosyasını kopyala.

   | Sistem | Komut |
   | --- | --- |
   | macOS | `cp .env.example .env` |
   | Windows PowerShell | `Copy-Item .env.example .env` |

   `PGPASSWORD` değerini yerel `.env` dosyanda doldur. Gerekiyorsa `PGHOST`, `PGPORT`, `PGDATABASE` ve `PGUSER` değerlerini kendi kurulumuna göre düzenle. Ayarları doğrudan ortam değişkenleriyle de verebilirsin. `.env` Git tarafından yok sayılır.

4. Bağımlılıkları yükle ve tabloları oluştur.

   ```text
   npm ci
   npm run db:init
   ```

   `db:init` mevcut veritabanında tabloları ve indeksi oluşturur. Aynı şemayı ikinci kez uygulayabilirsin. Şema değişiklikleri için ileride ayrı geçiş dosyaları gerekir.

## Veritabanı kapsamı

- `users` tablosu kullanıcı kimliği, benzersiz kullanıcı adı, parola hash'i ve oluşturulma zamanını tutmak için hazırlandı.
- `offline_messages` tablosu gönderen ve alıcı kimliklerini, tarihleri ve önceden şifrelenmiş yük için `ciphertext`, `nonce`, `auth_tag` ve `encryption_version` alanlarını tanımlar. PostgreSQL veri tipini ve kısıtları denetler. İçeriğin gerçekten şifrelenmiş olmasını ileride uygulama sağlamalıdır.

TCP mesaj akışı veritabanına yazmıyor. TCP üzerinden kayıt ve giriş, çevrimdışı teslimat ve uçtan uca şifreleme sonraki geliştirmelerin konusu.

## Sunucu tarafı kullanıcı servisi

`server/kullanici-servisi.js` dosyasındaki `kullaniciServisiOlustur(havuz)`, bir `pg` havuzu veya istemcisi alır. `kullaniciKaydet(ad, parola)` kullanıcıyı ekler. `kullaniciDogrula(ad, parola)` aday parolayı denetler. İki işlev de başarı durumunda kullanıcı kimliğini, adını ve kayıt tarihini döndürür.

Kayıt parolası en az 15 Unicode kod noktası ve en fazla 1024 UTF-8 baytı olmalıdır. Özet alanı `scrypt-v1$<salt>$<hash>` biçimindedir. Yanlış parola ve bulunamayan kullanıcı aynı doğrulama sonucunu alır.

### Kimlik servisi testleri

- `npm test`, TCP protokolü, TLS bağlantısı ve kimlik servisi birim testlerini çalıştırır. PostgreSQL gerektirmez.
- `npm run test:db`, gerçek PostgreSQL gerektirir. Adı `_test` ile biten ayrı bir veritabanında `npm run db:init` ile şemayı kur. `TEST_DATABASE_URL` ortam değişkenini bu veritabanının bağlantı adresine ayarla ve entegrasyon testlerini çalıştır. Testler her senaryonun sonunda oluşturdukları sentetik kayıtları geri alır.
