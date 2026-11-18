# Geliştirme Günlüğü

Yeni görevleri sona ekle. Geçmiş gerekirse ilgili kaydı veya son bölümü incele. Teknik ayrıntılar için [README](../README.md) ve kaynak kod yorumlarını kullan.

```markdown
## YYYY-MM-DD · Görev adı

- **Dal** Git dalı
- **Değişiklikler** Değişen dosyalar ve önemli etkileri
- **Testler** Bu görevde çalıştırılan komutlar ve sonuçları
- **Açık işler** Bilinen hatalar, eksik testler, doğrulanmamış veya tamamlanmamış işler
```

## 2026-11-18 · TCP altyapısının tamamlanması

**Git dalı** `feature/tcp-iyilestirmeler`. Pull Request #1, `main` dalına birleştirildi (`4c08e89`).

### Değişen dosyalar ve eklenen fonksiyonlar

- `server/server.js` dosyasında `sunucuOlustur()` TCP sunucusunu oluşturur. `mesajiIsle()` JOIN isteğini değerlendirir ve mesajları yönlendirir. `baglantiyiTemizle()` kapanan soketin kullanıcı kaydını ve grup üyeliklerini kaldırır, boş grupları siler.
- `client/client.js` dosyasındaki `istemciBaslat()`, sunucuya bağlanır, JOIN onayını bekler, terminal girdisini gönderir ve bağlantı hatalarını bildirir.
- `protocol.js` dosyasında `kullaniciAdiniDogrula()` kullanıcı adını denetler ve Unicode NFC biçimine getirir. `satirOkuyucu()` parçalı veya birleşik TCP verisini tam satırlara ayırır ve bayt sınırını uygular.
- `test/tcp.test.js` dosyasında satır ayrıştırma ve gerçek TCP bağlantıları için 13 otomatik test eklendi. `dinle()` test sunucusunu boş bir yerel portta açar, `baglan()` TCP bağlantısı kurar, `katil()` JOIN onayını bekler.
- `package.json` dosyasında `npm test` komutu `node --test` olarak tanımlandı. `AGENTS.md` dosyasına Türkçe kod yorumları için proje kuralları eklendi.

### Test sonuçları

- `npm test`, macOS üzerinde Node.js v25.9.0 ile çalıştırıldı. **13 başarılı, 0 başarısız.** Kapsamda JOIN öncesi engelleme, geçersiz ve çakışan adlar, broadcast, özel ve grup mesajları, UTF-8 ve LF/CRLF, satır boyutu sınırı, bağlantı kopuşu ve temizlik var.
- TCP görevi sırasında iki komut satırı istemcisiyle mesajlaşma, port çakışması ve JOIN zaman aşımı ayrı bir uçtan uca çalıştırmada doğrulandı. Port çakışması ve JOIN zaman aşımı otomatik test paketine dahil değil.

### Açık işler ve sıradaki adımlar

- Bu doğrulamalarda açık bir hata saptanmadı. Windows satır sonu olan CRLF test edildi. Windows üzerinde doğrudan çalıştırma ve uçtan uca doğrulama bekliyor.
- JOIN zaman aşımı ve sunucu portu çakışması için otomatik testler eklenebilir.
- Şifreleme, veritabanı ve grafik arayüz henüz geliştirilmedi.

### Proje Takip Özeti

TCP altyapısı `feature/tcp-iyilestirmeler` dalından PR #1 ile `main` dalına alındı. İstemci JOIN onayından sonra mesaj gönderiyor. Sunucu satırları ayırıyor, mesajları yönlendiriyor ve kapanan bağlantıları temizliyor. macOS’ta 13 otomatik test geçti. Windows üzerinde doğrudan doğrulama ve iki otomatik hata senaryosu açık.

### Hocam sorarsa nasıl açıklarım?

- **TCP ve tamponlama.** `node:net` her bağlantı için bir soket sağlar. TCP bir bayt akışı taşır. `satirOkuyucu()` tamamlanmamış satırı tamponda saklar, satır sonu geldiğinde mesajı teslim eder. Bir veri parçasında birden çok satır varsa onları sırayla işler.
- **JOIN ve yönlendirme.** `mesajiIsle()` önce kullanıcı adını bir soketle eşleştirir. Broadcast mesajını katılan diğer soketlere ayrı ayrı yazar. Özel mesajı hedef sokete, grup mesajını ise üyelik kontrolünden sonra diğer grup üyelerine iletir.
- **Hata ve kapanış.** Soket hata verdiğinde veya kapandığında `baglantiyiTemizle()` kullanıcı adını serbest bırakır ve eski üyelikleri kaldırır. Böylece kullanıcı aynı adla yeniden katılabilir.
- **Otomatik test.** `node:test` senaryoları çalıştırır, `node:assert/strict` alınan yanıtları beklenen değerlerle karşılaştırır. Entegrasyon testleri localhost üzerinde gerçek TCP soketleri kullanır.

## 2026-11-18 · Kalıcı geliştirme günlüğünün eklenmesi

**Git dalı** `docs/gelistirme-gunlugu`.

### Değişen dosyalar ve eklenen fonksiyonlar

- `AGENTS.md` dosyasına Türkçe günlük kaydı ve görev sonu raporu için kalıcı proje kuralları eklendi.
- `docs/GELISTIRME_GUNLUGU.md` oluşturuldu. Birleştirilen TCP çalışması ilk kayıt olarak belgelendi.
- Yeni uygulama fonksiyonu ve otomatik test senaryosu yok.

### Test sonuçları

- `npm test` macOS üzerinde Node.js v25.9.0 ile tekrar çalıştırıldı. **13 başarılı, 0 başarısız.**
- Dokümantasyonda kayıt sırası, zorunlu başlıklar ve mevcut Türkçe yorum kurallarının korunduğu kontrol edildi.

### Açık işler ve sıradaki adımlar

- Bu dokümantasyon görevi tamamlandı. İlk kayıttaki Windows doğrulaması ve otomatik test eksikleri açık.
- Bir sonraki önemli görevden sonra tarih, dal, değişiklikler, test ve açık iş bilgileriyle yeni kayıt ekle.

### Proje Takip Özeti

`docs/gelistirme-gunlugu` dalında görev kapanışı kuralları ve geliştirme günlüğü eklendi. Günlük, PR #1 ile birleştirilen TCP altyapısını ve bilinen doğrulama eksiklerini belgeliyor. Mevcut 13 test tekrar geçti.

### Hocam sorarsa nasıl açıklarım?

`AGENTS.md` her görevde hangi bilgilerin kaydedileceğini tarif eder. Geliştirme günlüğü, değişiklikleri ve test sonuçlarını görev bazında saklar. Git dalını kaydetmek, bir çalışmanın hangi kod sürümünde yapıldığını bulmayı kolaylaştırır.

## 2026-11-18 · PostgreSQL veritabanı altyapısının kurulması

**Git dalı** `feature/postgresql-altyapi`.

### Değişen dosyalar ve eklenen fonksiyonlar

- `db/connection.js` içindeki `pgHavuzuOlustur()`, standart `PG*` ortam değişkenlerini kullanan bir `pg` bağlantı havuzu oluşturur. Bağlantı ilk sorgu sırasında açılır.
- `db/init.js` içindeki `semayiKur()`, SQL dosyasını uygular ve işlem tamamlandığında havuzu kapatır. `db/schema.sql`, tek bir işlem içinde `users`, `offline_messages` ve teslim edilmemiş mesajların alıcıya göre aranmasını destekleyen indeksi oluşturur.
- `package.json` ve `package-lock.json` ile `pg` bağımlılığı ve `npm run db:init` komutu eklendi. `.env.example` yalnızca örnek bağlantı değerleri ve boş parola alanı içeriyor. Mevcut Git dışlama kuralı yerel `.env` dosyasını kapsıyor.
- `README.md` dosyasına macOS ve Windows kurulum adımları eklendi. Bu günlük, doğrulamaları ve açık işleri kaydediyor.

### Test sonuçları

- `npm test`, macOS üzerinde Node.js v25.9.0 ile, PostgreSQL çalışmazken yürütüldü. **13 başarılı, 0 başarısız.**
- Geçici PostgreSQL 18.6 örneğinde `npm run db:init` başarılı oldu. Yerel `.env` ile ve doğrudan ortam değişkenleriyle bağlantı, ilk kurulum, ikinci çalıştırma, hatada geri alma, kullanıcı adı benzersizliği, yabancı anahtarlar, ikili veri alanları ve bekleyen mesaj indeksi kontrol edildi. Bu kontroller varsayılan TCP test paketinden ayrı yürütüldü.

### Açık işler ve sıradaki adımlar

- Windows kurulum adımları belgelendi. Windows üzerinde doğrudan çalıştırma doğrulanmadı.
- Kayıt, giriş, çevrimdışı teslimat ve uçtan uca şifreleme henüz uygulanmadı. TCP mesaj akışı veritabanına yazmıyor. İleride mesajlar saklanmadan önce şifreleme uygulama tarafında yapılacak.

### Proje Takip Özeti

`feature/postgresql-altyapi` dalına isteğe bağlı PostgreSQL kurulumu, benzersiz kullanıcı adları ve parola hash'leri için kullanıcı tablosu ile şifreli çevrimdışı mesaj yapısı eklendi. PostgreSQL kapalıyken 13 TCP testi geçti. Şema ayrıca PostgreSQL 18.6 üzerinde doğrulandı.

### Hocam sorarsa nasıl açıklarım?

- **Bağlantı havuzu.** `pgHavuzuOlustur()`, sorguların tekrar kullanabileceği bağlantıları yönetir. Şema kurulumu gerektiğinde `semayiKur()` bu havuzu kullanır ve işi bitince kapatır.
- **Şema ve veri bütünlüğü.** `UNIQUE` aynı kullanıcı adının iki kez eklenmesini engeller. Yabancı anahtarlar, gönderen ve alıcının mevcut kullanıcılar olmasını sağlar. Şema tek bir işlemde kurulduğu için hata olursa kısmi kurulum kalmaz.
- **Parola ve mesaj alanları.** Kullanıcı tablosu parola hash'i için bir alan ayırır. Mesaj tablosu önceden şifrelenmiş ikili yük için tasarlandı. Şema, gelen baytların gerçekten şifreli olduğunu doğrulayamaz. Şifreleme ayrı bir uygulama adımıdır.

## 2026-11-18 · Kullanıcı kaydı ve parola doğrulama servisleri

**Git dalı** `feature/kullanici-kimlik-dogrulama`.

### Değişen dosyalar ve eklenen fonksiyonlar

- `server/parola.js` dosyasındaki `parolaHashle()`, her kayıt için rastgele 16 bayt salt üretir ve yerleşik `crypto.scrypt` ile sürümlü bir özet oluşturur. `parolaDogrula()`, aday parolanın özetini `timingSafeEqual()` ile karşılaştırır. Kayıt için en az 15 Unicode kod noktası ve en fazla 1024 UTF-8 baytı kabul edilir.
- `server/kullanici-servisi.js` dosyasındaki `kullaniciServisiOlustur()` bir PostgreSQL havuzu veya istemcisi kullanır. `kullaniciKaydet()` parola hash'ini parametreli sorguyla ekler. `kullaniciDogrula()` aynı kullanıcı adı denetimini uygular ve yanlış parola ile bulunamayan kullanıcıya aynı yanıtı verir. Başarılı sonuçlarda parola hash'i dönmez.
- `test/kullanici-servisi.test.js` veritabanı gerektirmeyen 8 birim testi içerir. `integration/kullanici-servisi.pg.js` gerçek PostgreSQL gerektiren 2 senaryo içerir. `package.json` dosyasına ayrı `test:db` komutu eklendi.
- `README.md` servis arayüzünü, parola sınırlarını ve test komutlarını açıklar. Bu günlüğe değişiklik ve doğrulama sonuçları eklendi.

### Test sonuçları

- `npm test`, macOS üzerinde Node.js v25.9.0 ile çalıştırıldı. **21 başarılı, 0 başarısız.** Mevcut 13 TCP testi ve 8 yeni birim testi geçti.
- `npm run test:db`, çalışma veritabanından ayrı geçici PostgreSQL 18.7 örneğinde çalıştırıldı. **2 başarılı, 0 başarısız.** Hash kaydı, ad çakışması, doğru ve yanlış parola ile bulunamayan kullanıcı kontrol edildi. Test kayıtlarının geri alındığı ve adı `_test` ile bitmeyen bir veritabanında yazma yapılmadan komutun durduğu doğrulandı.

### Açık işler ve sıradaki adımlar

- Kayıt ve parola doğrulama sunucu fonksiyonları olarak hazır. TCP kayıt ve giriş komutları, parola aktarımı ve oturum yönetimi ileriki aşamalara bırakıldı.
- Otomatik testler macOS üzerinde doğrulandı. Windows üzerinde doğrudan çalıştırma bekliyor.

### Proje Takip Özeti

Kullanıcı kayıt ve parola doğrulama servisleri eklendi. Parolalar rastgele salt ile scrypt kullanılarak özetleniyor. PostgreSQL kullanıcı adı çakışmalarını atomik olarak engelliyor. 13 TCP testi, 8 birim testi ve 2 ayrı PostgreSQL entegrasyon testi geçti.

### Hocam sorarsa nasıl açıklarım?

- **Salt ve scrypt.** Salt her kayıtta üretilen rastgele bir değerdir. Aynı parola iki kez kullanılsa bile ayrı salt değerleri farklı hash'ler üretir. Doğrulama sırasında saklanan salt ile aday parolanın hash'i tekrar hesaplanır.
- **Parametreli SQL ve benzersizlik.** `kullaniciKaydet()`, SQL komutunu ve değerlerini ayrı gönderir. PostgreSQL bir kullanıcı adı ilk kez eklenirken kaydı oluşturur, çakışma varsa `ON CONFLICT DO NOTHING` ile ikinci kaydı atlar.
- **Doğrulama yanıtı.** `kullaniciDogrula()`, yanlış parola ve bulunamayan kullanıcı için aynı hata mesajını verir. Geçerli biçimdeki aday parola iki durumda da scrypt işleminden geçer. Böylece yanıt ve hesaplama maliyeti hesap varlığını doğrudan ele vermez.

## 2026-11-18 · TLS ile güvenli TCP bağlantısı

**Git dalı** `feature/tls-guvenli-baglanti`.

### Değişen dosyalar ve eklenen fonksiyonlar

- `server/server.js` dosyasında `tlsSunucusuOlustur()`, sertifika ve özel anahtarı kullanarak TLS sunucusu oluşturur. Yalnızca el sıkışmayı tamamlayan soketler JOIN işleyicisine ulaşır. Broadcast içeriğinin sunucu konsoluna yazılması kaldırıldı.
- `client/client.js` dosyasındaki `tlsBaglantisiKur()`, sunucu sertifikasını güven dosyasına ve `CHAT_HOST` adresine göre doğrular. `istemciBaslat()` JOIN satırını güvenli bağlantı hazır olduktan sonra gönderir. Sunucu ve istemci en az TLS 1.2 kullanır.
- `tls/ayar.js` dosyasındaki `sohbetPortunuOku()` portu doğrular. `tlsDosyasiOku()` yapılandırılan sertifika veya anahtar dosyasını yükler. `.env.example` adres, port ve dosya yolu örneklerini içerir. `package.json` normal sunucu ve istemci komutlarının `.env` ayarlarını okumasını sağlar.
- `tls/localhost.cnf`, `localhost` DNS adı ve `127.0.0.1` IP adresi için yerel OpenSSL şablonudur. `.gitignore` üretilen sertifika dizinini ve yaygın özel anahtar uzantılarını dışlar. `README.md` macOS, Windows ve yerel ağ kullanımını açıklar.
- `test/tcp.test.js` içindeki mevcut protokol testleri açık TCP taşımasını yalnızca test kodundan seçer. `test/tls.test.js` geçici sertifikalarla yeni TLS senaryolarını çalıştırır.

### Test sonuçları

- `npm test`, macOS üzerinde Node.js v25.9.0 ile çalıştırıldı. **27 başarılı, 0 başarısız.** Mevcut 21 test korunuyor. Altı yeni test güvenilen ve güvenilmeyen sertifikaları, IP uyuşmazlığını, şifresiz bağlantının iki yönde reddini ve eksik sertifika dosyasıyla başlangıç hatasını kapsıyor.
- TLS testleri macOS'un yerleşik LibreSSL komutuyla da geçti. OpenSSL bulunmadığında sertifika üreten beş test atlanır ve mevcut 21 test çalışmaya devam eder.
- Geçici bir `.env`, farklı bir port ve yerel test sertifikasıyla normal sunucu ve istemci komutları ayrıca çalıştırıldı. İki istemcinin JOIN ve yayın akışı doğrulandı.

### Açık işler ve sıradaki adımlar

- macOS ve Windows arasında gerçek bir yerel ağ bağlantısı henüz sınanmadı. Kurulum ve sertifika adresi eşleştirme adımları README'de yer alıyor.
- TLS, istemci ile sunucu arasındaki aktarımı koruyor. TCP üzerinden kayıt, giriş ve uçtan uca şifreleme sonraki aşamalara bırakıldı.

### Proje Takip Özeti

Normal sunucu ve istemci bağlantıları artık TLS gerektiriyor. İstemci güven zincirini ve adresi doğruladıktan sonra JOIN gönderiyor. Geçersiz sertifika veya başarısız el sıkışmada bağlantı kapanıyor. Altı yeni testle birlikte 27 otomatik test geçti.

### Hocam sorarsa nasıl açıklarım?

- **TLS el sıkışması.** `node:tls` önce güvenli kanalı kurar. Sunucu sertifikasını sunar. İstemci sertifikaya güvenip güvenmediğini ve bağlandığı DNS adı veya IP'nin sertifikayla eşleşip eşleşmediğini kontrol eder.
- **TLS ve JOIN.** `tlsBaglantisiKur()` doğrulama tamamlanınca JOIN satırının gönderilmesine izin verir. `tlsSunucusuOlustur()` da yalnızca el sıkışmayı tamamlayan bağlantıları mesaj işleyicisine verir. Satır ayrıştırma ve mesaj yönlendirme aynı protokolü kullanır.
- **Koruma sınırı.** TLS ağdaki aktarımı şifreler. Sunucu mesajı çözümleyip yönlendirdiği için bu aşamadaki kanal istemci ile sunucu arasındadır.

## 2026-11-18 · TLS üzerinden kullanıcı kaydı ve giriş

**Git dalı** `feature/tls-kullanici-giris`.

### Değişen dosyalar ve eklenen fonksiyonlar

- `protocol.js` içindeki `kimlikKomutunuAyir()` ve `kimlikBilgileriniOku()` kayıt ve giriş komutlarını sohbetten ayırır, JSON yükünü denetler. Mevcut bayt sınırı ve LF/CRLF ayrıştırması korunur.
- `server/server.js` içindeki `kimligiIsle()` mevcut kayıt ve parola doğrulama servisini çağırır. `LOGIN_OK` öncesinde mesajlaşma kapalıdır ve eski JOIN komutu bağlantıyı kapatır. UTF-8 hataları, yarım kalmış istekler ve gecikerek dönen doğrulama sonuçları denetlenir. `server/kimlik-siniri.js` aynı adresten yeniden bağlanıldığında deneme sayısının sıfırlanmasını engeller.
- `db/connection.js` havuz ayarlarını çağırandan alır. `sunucuyuBaslat()` tek bir PostgreSQL havuzuyla kullanıcı tablosunu denetler, sorgu bekleme sürelerini sınırlar ve kapanışta havuzu kapatır. Mevcut şema ve parametreli sorgular kullanılır.
- `client/client.js`, sertifika doğrulandıktan sonra `/kayit` ve `/giris` seçeneklerini açar. Terminalde parola yankılanmaz ve giriş geçmişine yazılmaz. `server/parola.js`, istemciyle aynı UTF-8 bayt sınırını kullanarak mevcut scrypt doğrulamasını sürdürür.
- TCP protokolü ve TLS testleri yeni oturum kurallarına uyarlandı. `test/kimlik.test.js` sekiz yeni senaryo içerir. `test-destek/` test sertifikalarını ve sentetik hesapları sağlar. `integration/kullanici-servisi.pg.js` gerçek PostgreSQL ile TLS akışını ayrıca sınar. `README.md` terminal ve protokol kullanımını açıklar.

### Test sonuçları

- `npm test`, macOS'ta Node.js v25.9.0 ile çalıştırıldı. **35 başarılı, 0 başarısız.** Mevcut 27 senaryo ve 8 yeni test geçti. Yeni testler parolasız JOIN, kayıt ve giriş ayrımı, deneme sınırları, zaman aşımı, bozuk UTF-8, satır boyutu ve gizli terminal girişini kapsıyor.
- `npm run test:db`, yalıtılmış PostgreSQL 18.7 örneğinde çalıştırıldı. **3 başarılı, 0 başarısız.** Yeni TLS senaryosu kayıt, yanlış ve doğru parola, başarılı girişten sonra özel mesaj ve veritabanında hash saklanmasını doğruladı. Test kayıtlarının geri alındığı kontrol edildi.
- Normal sunucu ve istemci komutları geçici PostgreSQL ve gerçek bir macOS terminaliyle ayrıca sınandı. Parola yankısı, veritabanına ulaşılamadığında başlangıç hatası ve sinyalle güvenli kapanış kontrol edildi.

### Açık işler ve sıradaki adımlar

- Windows'ta doğrudan terminal çalıştırması ve macOS ile Windows arasında gerçek ağ denemesi henüz doğrulanmadı.
- Çevrimdışı teslimat ve uçtan uca şifreleme ileriki aşamalara bırakıldı.

### Proje Takip Özeti

TLS doğrulaması üzerinden kayıt ve parola ile giriş eklendi. Sohbet yalnız açık oturumda çalışır. Sunucu PostgreSQL havuzunu kullanır, kimlik denemelerini ve bekleme süresini sınırlar. Mevcut 27 senaryo, 8 yeni test ve 3 ayrı veritabanı testi geçti.

### Hocam sorarsa nasıl açıklarım?

- **TLS ve hesap doğrulama.** TLS, istemci ile sunucu arasındaki kanalı korur ve istemciye sunucu sertifikasını doğrulatır. `LOGIN` ise veritabanındaki hesap için aday parolayı denetler. Sunucu sadece doğru parola onaylandığında o soketi hesaba bağlar.
- **Satır protokolü.** JSON dizisi, parola içindeki ayraçları ve satır sonlarını kaçış karakterleriyle temsil eder. Tam UTF-8 satırı gelmeden kayıt veya giriş çalışmaz.
- **PostgreSQL ve hash.** Sunucu bağlantı havuzu üzerinden hazır kullanıcı servisini çağırır. Veritabanı, parola yerine mevcut scrypt modülünün ürettiği salt ve hash kaydını tutar.

## 2026-11-18 · Talimat ve dokümantasyon sadeleştirmesi

- **Dal** `main`
- **Değişiklikler** `AGENTS.md` kısaltıldı. Günlüğe kısa kayıt şablonu eklendi. `README.md` ortak kurulum ve test adımlarını birleştiriyor.
- **Testler** `npm test` ile 35/35 geçti. Ayrı PostgreSQL testleri bu görevde çalıştırılmadı.
- **Açık işler** Bu görevden kalan iş yok.

## 2026-11-18 · E2E mesajlaşma ve çevrimdışı teslim

- **Dal** `main`
- **Değişiklikler** İstemci kasası ve parmak izi doğrulaması, alıcıya özel imzalı E2E zarfları, kalıcı grup üyeliği ve SHA-256 denetimli teslim kuyruğu eklendi. `db/e2e-v1.sql` geçişi eski satırları korur. Hesap parolası alt sınırı 10 karaktere indirildi. README, protokol ve koruma sınırlarını açıklar. AGENTS.md kısaltıldı.
- **Testler** macOS'ta `npm test` 44/44, yalıtılmış PostgreSQL 18.7 ile `npm run test:db` 4/4 geçti. Geçiş iki kez uygulandı. Normal istemci kasası, alıcının yeniden bağlanması, teslim onayı ve SIGTERM ile kapanış ayrıca doğrulandı.
- **Açık işler** Windows'ta doğrudan çalıştırma doğrulanmadı. İleri gizlilik, otomatik anahtar rotasyonu ve çoklu cihaz eşitlemesi uygulanmadı. Mevcut çalışma veritabanına geçiş uygulanmadı.

## 2026-11-18 · Grup adı kurallarının tutarlı hale getirilmesi

- **Dal** `feature/backend-tamamlama`
- **Değişiklikler** Yeni grup adları istemcide ve sunucuda doğrulanır. Mevcut boşluklu adlar çift tırnakla kullanılabilir, eski imzalı zarflar doğrulanmaya devam eder.
- **Testler** `npm test` 47/47 geçti. PostgreSQL testleri bu görevde çalıştırılmadı.
- **Açık işler** Bu düzeltmeden kalan iş yok.

## 2026-11-18 · Son kod temizliği ve güvenlik incelemesi

- **Dal** `main`
- **Değişiklikler** TLS sunucusunun yanıtları ortak bayt sınırına alındı ve reddedilen bağlantıların kapanışı süreyle sınırlandırıldı. İstemci kasası AES-GCM alanlarının biçimini ve boyutunu doğruluyor. Yinelenen hata metni ve kullanılmayan test içe aktarımı temizlendi. Örnek bağlantı yerel adrese döndürüldü, README güncellendi.
- **Testler** macOS'ta `npm test` 48/48, yalnız Unix soketinden erişilen geçici PostgreSQL 18.7 örneğinde `npm run test:db` 4/4 geçti. Test veritabanı `_test` son ekini taşıdı. `npm audit` bilinen bağımlılık açığı bildirmedi.
- **Açık işler** Hesap bazlı deneme sınırı ve mesaj saklama kotası yok. Gruplara adını bilen oturum sahipleri katılabiliyor. İleri gizlilik yok. Kasa başına tek istemci kullanılmalı. Windows ve makineler arası bağlantı bu incelemede denenmedi.
