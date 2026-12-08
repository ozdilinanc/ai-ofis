# AI Ofis

Claude Code için bir eklenti. Claude ekibin lideri olur. Sen yalnızca Claude ile konuşursun; Claude gerektiğinde işin bir kısmını Codex'e ya da Gemini'ye verir, sonucu kontrol eder ve sana döner. Görsel lazımsa Codex çizer, uzun bir dokümanı Gemini okur, ikinci görüş gerekiyorsa ikisini toplantıya çağırır. Kimi çağıracağını sen söylemezsin.

Herkes kendi aboneliğini kullanır. API anahtarı yok: eklenti bilgisayarında kurulu `codex` ve `agy` (Antigravity CLI) komutlarını, senin giriş yaptığın hesapla çalıştırır. Kimin hangi aboneliği varsa o işçi ekipte olur, yoksa lider onsuz devam eder.

Olan biteni küçük bir 3D ofiste izlersin: kim hangi masada çalışıyor, lider kime ne verdi, kim kime soru sordu, hangi skill kullanıldı.

![AI Ofis](docs/img/ofis.jpg)

## Kurulum

Gerekenler: Node.js 20 veya üstü, Git ve Claude Code.

```powershell
git clone https://github.com/ozdilinanc/ai-ofis
```

```powershell
cd ai-ofis
```

```powershell
npm run setup
```

`npm run setup` bağımlılıkları kurar, projeyi derler, eklentiyi Claude Code'a eklemeyi dener ve hangi işçilerin hazır olduğunu yazar. Terminalde `claude` komutu yoksa (örneğin yalnızca masaüstü uygulamasını kullanıyorsan), kurulum sana Claude Code'a yazacağın iki satırı verir:

```
/plugin marketplace add <ai-ofis klasörünün tam yolu>
/plugin install ai-ofis@ai-ofis
```

Sonra yeni bir Claude Code oturumu aç.

### İşçiler

Kurulum betiği giriş yapmaz; bunu sen yaparsın, bir kez.

| İşçi | Abonelik | Kurulum | Giriş |
|---|---|---|---|
| Codex | ChatGPT (Plus veya üstü) | `npm i -g @openai/codex` | `codex login` |
| Gemini | Google hesabı veya Google AI aboneliği | Antigravity CLI: PowerShell’de `irm https://antigravity.google/cli/install.ps1 | iex` | `agy` yaz, Google OAuth seç ve hesabınla gir |

Gemini işçisi Antigravity CLI (`agy`) üzerinden çalışır. Google, kişisel hesaplar için eski Gemini CLI’ı kapattı; `gemini` komutu artık “This client is no longer supported” hatası veriyor. Antigravity masaüstü uygulamasında giriş yaptıysan `agy` aynı girişi kullanır. Kurulum `agy`’yi PATH’e eklemez; eklenti onu kendi klasöründe (`%LOCALAPPDATA%agyin`) bulur.

### İsteğe bağlı: AI Studio (Gemini API anahtarı)

Google AI Studio’dan ücretsiz bir API anahtarı alıp ofise ek bir işçi olarak bağlayabilirsin. Bu işçi sadece API’dir: proje dosyalarını göremez, yalnızca araştırma ve görsel işi alır. Codex ve Antigravity limite takıldığında yedek kota olarak işe yarar.

Ücretsiz anahtarla yalnızca flash modelleri metin üretir; pro modelleri ve görsel üretimi ücretli plan ister (ücretsiz kotaları 0). İşçi bunu ilk denemede kendisi öğrenir, kullanamadığı modeli listeden çıkarır ve görsel işini diğer işçilere bırakır.

1. https://aistudio.google.com/apikey adresinden bir anahtar oluştur.
2. Anahtarı şu yollardan birine koy (eklenti anahtarı hiçbir yere yazmaz, loglamaz):
   - ortam değişkeni `GEMINI_API_KEY` (ya da `GOOGLE_API_KEY`), veya
   - `~/.ai-ofis/gemini-api-key` dosyası (içinde yalnızca anahtar olsun).
3. Claude Code’u yeniden başlat. `ekip_durumu` çıktısında “AI Studio” görünür.

Gizlilik: ücretsiz katmanda gönderdiğin içerik Google tarafından ürün geliştirmek için kullanılabilir. Lider bu işçiye gizli kod ya da kişisel veri göndermez; sen de hassas işler için kullanma.

Abonelik bitince ya da yenisi gelince bir şey yapmana gerek yok. Lider her oturumda kimin kurulu olduğuna, hangi modellerin açık olduğuna ve limitlere kendisi bakar. Bir model limite takılırsa bir süre dinlendirir ve işi başka modele verir.

## Kullanım

Claude ile her zamanki gibi konuş. Örnekler:

- "Bu projeye sevimli bir robot maskot görseli ekle." Lider görseli Codex'e çizdirir, dosyayı projeye koyar.
- "Bu README'yi Gemini ve Codex tartışsın, sonra özetle." Ofiste toplantı masası dolar.
- "Ekipte kim var, kim ne durumda?"

İşçiler projende dosya değiştirebilir ve komut çalıştırabilir. Bir karar gerekirse önce lidere sorarlar; lider çözemezse sana sorar. Bir görev 5'ten fazla işçi çağrısı isteyecekse lider önce senden onay alır.

### Ofis

Her oturumun başında lider ofisin adresini bir kez söyler (genelde `http://127.0.0.1:4777`). Tarayıcıda ya da Claude uygulamasının tarayıcı panelinde aç. Bir karakterin isim etiketine tıklayınca o işçinin görevleri, puanları ve ürettiği dosyalar açılır.

Birden fazla projede çalışıyorsan hepsi aynı ofisi paylaşır. Sol üstteki seçiciden “Tüm projeler”i ya da tek bir projeyi seçebilirsin; tüm projeler görünümünde çalışan işçinin etiketinde hangi projede olduğu yazar. Limitler ve puanlar hesaplarına ait olduğu için bütün projelerde ortaktır.

Ofis yalnızca senin bilgisayarında, `127.0.0.1` üzerinde çalışır; dışarıya açık değildir.

### Geri alma

Her işçi görevinden önce projenin bir kopyası saklanır (git'te `refs/ai-ofis/...` altında; çalışma dalına commit atılmaz). Bir işçinin yaptığı değişikliği beğenmezsen lidere "son değişikliği geri al" demen yeterli.

### Güncelleme

```powershell
git pull
```

```powershell
npm run setup
```

## Görseller ve lisanslar

Repoya yalnızca kendi ürettiğimiz ya da açıkça yeniden dağıtılabilir lisanslı (CC0, MIT gibi) dosyalar girer. Satın alınmış asset paketleri (craftpix, Cute Fantasy ve benzerleri) kişisel lisanslıdır; repoya koyma. Ofisteki karakterler ve mobilyalar koddan çiziliyor, dışarıdan asset kullanmıyor.

## Geliştirme

```powershell
npm test
```

`npm run build` TypeScript'i `dist/` klasörüne, ofisi `web/dist/` klasörüne derler. Ofisi sahte olaylarla denemek için `node scripts/demo-events.mjs` çalıştır, sonra `node dist/office/server.js` ile sunucuyu aç.

Veriler (olay günlüğü, puanlar, limitler) `~/.ai-ofis` klasöründe durur. `AI_OFIS_HOME` ile başka bir yere, `AI_OFIS_PORT` ile başka bir porta alabilirsin.

Tasarım belgesi: [docs/superpowers/specs/2026-12-08-ai-ofis-design.md](docs/superpowers/specs/2026-12-08-ai-ofis-design.md).

## Lisans

MIT
