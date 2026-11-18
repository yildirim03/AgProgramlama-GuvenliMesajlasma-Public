# AgProgramlama-GuvenliMesajlasma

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

- `npm test`, TCP testlerini ve kimlik servisi birim testlerini çalıştırır. PostgreSQL gerektirmez.
- `npm run test:db`, gerçek PostgreSQL gerektirir. Adı `_test` ile biten ayrı bir veritabanında `npm run db:init` ile şemayı kur. `TEST_DATABASE_URL` ortam değişkenini bu veritabanının bağlantı adresine ayarla ve entegrasyon testlerini çalıştır. Testler her senaryonun sonunda oluşturdukları sentetik kayıtları geri alır.
