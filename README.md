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

4. Sertifikalar hazır olduğunda [kayıt ve giriş adımlarına](#kayıt-giriş-ve-mesajlaşma) geç.

### macOS ve Windows arasında bağlantı

Sunucunun yerel ağ adresini `CHAT_BIND_HOST` olarak ayarla. Örneğin sunucunun adresi `192.168.1.20` ise `tls/localhost.cnf` dosyasını `certs/lan.cnf` olarak kopyala, `[addresses]` bölümüne `IP.2 = 192.168.1.20` ekle ve sertifika üretiminde `-config certs/lan.cnf` kullan. DNS adıyla bağlanacaksan o adı bir `DNS` satırına ekle.

İstemcide aynı adresi `CHAT_HOST`, aynı portu `CHAT_PORT` olarak ayarla. İstemciye yalnızca güvenilecek sertifikayı aktar ve `TLS_CA_FILE` ile göster. Aktarılan sertifikanın SHA-256 parmak izini sunucu ile karşılaştırmak için `openssl x509 -in certs/server-cert.pem -noout -fingerprint -sha256` kullanabilirsin. Sunucu güvenlik duvarı, seçilen TCP portuna özel ağdan erişime izin vermeli.

TLS, istemci ile sunucu arasındaki aktarımı korur. Sunucu mesajı okuyup alıcılara yönlendirir. TLS doğrulaması başarısız olursa bağlantı kapanır.

### TLS testleri

`npm test` protokol, TLS, parola ve oturum testlerini çalıştırır. TLS testleri geçici sertifika ve anahtarları Node.js ile bellekte üretir. Gerçek PostgreSQL gerektiren senaryolar ayrı `npm run test:db` komutundadır.

## Kayıt, giriş ve mesajlaşma

Önce TLS sertifikasını ve [yerel PostgreSQL şemasını](#yerel-postgresql-kurulumu) hazırla. Sunucu başlangıçta `users` tablosuna erişimi denetler. Sunucuyu ve istemciyi ayrı terminallerde çalıştır.

```text
npm start
npm run client -- Ali
```

- Yeni hesap için istemci terminaline `/kayit` yaz ve gizli parola istemini tamamla. Kayıt ayrı bir işlemdir. Sonrasında `/giris` yaz ve aynı parolayı gir.
- Mevcut hesapla doğrudan `/giris` kullan. Parolayı komutun devamına veya kabuk argümanlarına ekleme. Terminalde parola tek satır olarak alınır ve ekranda görünmez.
- Giriş onayından sonra düz bir satırla herkese, `@Deniz merhaba` ile tek kullanıcıya mesaj gönder. Grup komutları `/grup-olustur ders`, `/grup-katil ders` ve `/grup-mesaj ders merhaba` biçiminde çalışır.

### TLS üzerindeki satır protokolü

Her çerçeve UTF-8 kodlu bir satırdır ve LF veya CRLF ile biter. İstemci satırının üst sınırı satır sonu hariç 8192 bayttır. Kimlik komutunun yükü sırasıyla kullanıcı adı ve parola içeren iki elemanlı bir JSON dizisidir. JSON kaçışları, parola içindeki `|`, çift tırnak, ters eğik çizgi ve satır sonlarını korur. Aşağıdaki değerler yer tutucudur.

```text
REGISTER|["<kullanıcı adı>","<parola>"]
LOGIN|["<kullanıcı adı>","<parola>"]
```

| Yanıt | Anlamı |
| --- | --- |
| `REGISTER_OK` | Hesap oluşturuldu. Giriş için ayrı bir `LOGIN` gönder. |
| `LOGIN_OK` | Oturum açıldı. Sohbet komutları kullanılabilir. |
| `AUTH_ERROR|<mesaj>` | İstek reddedildi. Süre ve deneme sınırı içinde yeni istek gönderilebilir. |
| `AUTH_CLOSE|<mesaj>` | Sunucu bağlantıyı kapatıyor. |

Yeni kimlik isteği göndermeden önce öncekinin sonucunu bekle. Eski `JOIN|ad` isteği oturum açmaz ve bağlantı kapatılır. Yanlış parola ve bulunamayan kullanıcı aynı hata mesajını alır. TLS tamamlandıktan sonra giriş için 90 saniye, bağlantı başına 5 kayıt veya giriş denemesi ve kaynak IP başına 60 saniyede 20 deneme vardır. Açık oturumda yeni kimlik çerçevesi bağlantıyı kapatır ve sohbete iletilmez.


## Yerel PostgreSQL kurulumu

Şema kurulum komutu için Node.js 22.9 veya üzeri gerekir. Normal sunucu kayıt ve giriş için PostgreSQL kullanır. `npm test` bir PostgreSQL sunucusu gerektirmez.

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

PostgreSQL, TLS üzerinden gelen kayıt ve girişte kullanılır. Sohbet mesajları veritabanına yazılmaz. Çevrimdışı teslimat ve uçtan uca şifreleme sonraki aşamalara bırakıldı.

## Sunucu tarafı kullanıcı servisi

`server/kullanici-servisi.js` dosyasındaki `kullaniciServisiOlustur(havuz)`, bir `pg` havuzu veya istemcisi alır. `kullaniciKaydet(ad, parola)` kullanıcıyı ekler. `kullaniciDogrula(ad, parola)` aday parolayı denetler. İki işlev de başarı durumunda kullanıcı kimliğini, adını ve kayıt tarihini döndürür.

Kayıt parolası en az 15 Unicode kod noktası ve en fazla 1024 UTF-8 baytı olmalıdır. Özet alanı `scrypt-v1$<salt>$<hash>` biçimindedir. Yanlış parola ve bulunamayan kullanıcı aynı doğrulama sonucunu alır.

### Kimlik servisi testleri

- `npm test`, TCP protokolü, TLS bağlantısı ve kimlik servisi birim testlerini çalıştırır. PostgreSQL gerektirmez.
- `npm run test:db`, gerçek PostgreSQL gerektirir. Adı `_test` ile biten ayrı bir veritabanında `npm run db:init` ile şemayı kur. `TEST_DATABASE_URL` ortam değişkenini bu veritabanının bağlantı adresine ayarla ve entegrasyon testlerini çalıştır. Testler her senaryonun sonunda oluşturdukları sentetik kayıtları geri alır.
