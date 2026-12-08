# AI Ofis: Tasarım Dokümanı

*Tarih: 2026-12-08 · Çalışma adı: "AI Ofis" (değiştirilebilir)*

## 1. Amaç ve neden

Bir arkadaş grubu var. Hepsi bir şeyler geliştiriyor ve her birinde farklı AI abonelikleri var: Claude (Claude Code), ChatGPT (Codex CLI), Gemini (Antigravity / Gemini CLI). Bugün bu modelleri birlikte kullanmak elle yapılıyor. Örnek akış şöyle: prompt'u Claude'dan istiyorlar, Codex'e yapıştırıyorlar, çıkan görseli tekrar Claude'a veriyorlar.

İstenen:

- **Claude lider olsun.** Kullanıcı sadece Claude Code'daki normal sohbette Claude ile konuşsun. Claude, kimse söylemeden, hangi işin hangi modele gideceğine kendisi karar versin ve diğer modelleri kendisi çalıştırsın.
- **Görünürlük olsun.** Ne olup bittiğini görmek için bir arayüz olsun: kim kime hangi görevi verdi, kim ne yapıyor, hangi skill'ler ve subagent'lar kullanılıyor, proje ne durumda. Bu arayüz **tatlı bir 3D ofis** olsun: ajanlar masalarında çalışan karakterler olarak görünsün, görevler masalar arasında taşınsın, konuşmalar balonlarla görünsün.
- **Ekipçe kullanılabilsin.** Bir GitHub reposu olsun. Arkadaşlar klonlayıp kendi bilgisayarlarına kolayca kursun.

Kullanıcıların önceliği "her şeyi kendimiz yazalım" değil, **ellerinde kendilerine ait, kullanışlı bir araç** olması.

## 2. Hedefler

1. Claude Code içinden Codex CLI ve Gemini CLI'ı (ve ileride başka CLI'ları) çalıştırabilen bir köprü olsun. Her kullanıcı kendi aboneliğiyle giriş yapmış olacak, **API anahtarı kullanılmayacak**.
2. Lider özerk olsun. Kimin neyde iyi olduğunu, hangi modellerin elde olduğunu, limitleri ve yeni modelleri lider kendi yönetsin. **Kullanıcılar ayar dosyasıyla uğraşmasın.**
3. Kimin neyde iyi olduğu dinamik olarak **öğrenilsin**. Modeller hızla değiştiği için sabit bir listeye güvenilmesin.
4. Limitler otomatik yönetilsin. Limiti dolan model dinlenmeye alınsın ve iş bir sonraki uygun modele aktarılsın. Gemini'de limitler modelden modele değişiyor, sistem bunu da gözetsin.
5. Liderin (Claude) kendi kotası korunsun. Ağır işler işçilere gitsin, lidere kısa özet dönsün.
6. Tüm olaylar canlı olarak 3D ofis görünümünde gösterilsin.
7. Kurulum tek komutla yapılabilsin, Windows'ta da çalışsın (kullanıcı Windows 10 kullanıyor).

## 3. Hedef dışı (şimdilik yapılmayacaklar)

- Claude Code'un yerine geçen ayrı bir sohbet uygulaması. Sohbet Claude Code'da kalır.
- İşçilerin lidere sormadan doğrudan birbirine iş vermesi. Bütün trafik liderden geçer.
- API anahtarlı, kullandıkça öde modeli.
- Birden fazla kullanıcının aynı ofisi uzaktan ortak izlemesi. Herkesin ofisi kendi bilgisayarında çalışır.

## 4. Anti-hedefler (çalışsa bile başarısızlık sayılacaklar)

- Liderin kullanıcının kotalarını kontrolsüzce tüketmesi.
- Kullanıcının "Codex'e sor" demek zorunda kalması, yani liderin diğer modelleri kendiliğinden kullanmaması.
- Kurulumun ya da günlük kullanımın ayar dosyası düzenlemeyi gerektirmesi.
- Lisansı yeniden dağıtıma izin vermeyen asset'lerin repoya girmesi. Kullanıcının elindeki craftpix ve Kenmi "Cute Fantasy" paketleri bu yüzden repoya giremez.
- Ofis görünümünün "sevimsiz" olması. Görünüm projenin kalbi, kullanıcı A taslağını özellikle "çok tatlı" diye seçti.

## 5. Kısıtlar ve bilinen ortam

- Kullanıcılar: Claude Code (desktop app ve CLI), Codex CLI (ChatGPT Plus), Gemini CLI / Antigravity (Gemini ücretsiz ya da Pro).
- Abonelikler değişecek. Örneğin kullanıcının Codex Plus'ı yaklaşık 5 gün içinde bitiyor, sonrasında Gemini Pro'ya geçecek. Sistem buna hiçbir ayar yapmadan uyum sağlamalı.
- Platform: en az Windows 10. macOS ve Linux da desteklenmeli, çünkü arkadaşlarda olabilir.
- Repo herkese açık olabilir. Asset lisansları bu yüzden önemli.

## 6. Değerlendirilen yaklaşımlar

| Yaklaşım | Özet | Artıları ve eksileri | Karar |
|---|---|---|---|
| 1. Hazır köprü ve hook'larla panel | all-agents-mcp, nexus-mcp gibi hazır bir MCP üzerine panel eklemek | Az kod yazılır. Ama başkasının koduna bağımlı kalınır. Windows desteği ve görsel teslimi doğrulanmamış. | Elendi |
| **2. Kendi küçük köprümüz ve panelimiz** | Kendi MCP sunucumuz, Claude Code hook'ları ve 3D ofis paneli | Tam kontrol sağlar, yeni model eklemek kolaydır. Başta biraz daha fazla iş çıkarır. | **Seçildi** |
| 3. oh-my-pi gibi ayrı bir araç | Claude Code yerine çok modelli başka bir ajan kullanmak | Claude Code merkezden çıkar ve çoğunlukla API anahtarı ister. | Elendi |

Görünüm için üç taslak gösterildi: 3D low-poly ofis, piksel ofis ve sade kontrol paneli. Kullanıcı **3D low-poly ofisi (A)** seçti. Karakterlerin ve tasarımın taslaktakinden daha tatlı olması isteniyor.

## 7. Kullanıcının kararları

- Claude lider olacak. Her şey liderden geçecek, işçiler birbirine doğrudan iş vermeyecek. Lider gerektiğinde bir "toplantı" yapabilir: aynı soruyu birden fazla işçiye sorar, birbirlerinin cevaplarını eleştirtir, kararı kendisi verir.
- Kullanıcılar sadece liderle konuşur. Model keşfi, puanlama ve limit yönetimi tamamen otomatik olacak.
- Sohbet Claude Code'da kalır. Sistem Claude Code'a takılan bir eklenti olacak. Ofis ayrı bir web sayfası olacak ve Claude desktop'ın tarayıcı panelinde sohbetin yanında açık tutulabilecek.
- API anahtarı yok. Her şey kullanıcıların abonelik girişiyle çalışan CLI'lar üzerinden yürüyecek.
- Görünüm: 3D low-poly ofis, daha tatlı karakterlerle.
- Görünürlük kapsamı sadece işçi çağrıları değil. Claude'un kendi skill'leri (örneğin graphify), subagent'ları ve araç kullanımı da ofiste görünecek.

## 8. Tasarım

### 8.1 Bileşenler

```
┌──────────────── Claude Code (lider) ────────────────┐
│  eklenti:  lider talimatları (skill)                │
│            MCP sunucusu "ofis" ──► işçi CLI'ları    │
│            hook'lar ──────────┐     (codex, gemini) │
└───────────────────────────────┼─────────────────────┘
                                ▼
                  olay günlüğü (yerel, JSONL)
                  + öğrenilmiş durum (puanlar, limitler)
                                ▼
                  ofis sunucusu (localhost) ──► 3D ofis (tarayıcı)
```

1. **Claude Code eklentisi (plugin).** Tek kurulum birimi. İçinde şunlar var:
   - **Lider talimatları (skill).** Claude'a ekip yönetimini anlatır: işi ne zaman devredeceği, kime vereceğini nasıl seçeceği (önce `ekip_durumu`), sonuçları nasıl puanlayacağı, kendi kotasını korumak için büyük çıktıları dosyada bırakıp özet isteme kuralı ve toplantı akışı. Bu skill'in her oturumda devrede olması gerekir. Session-start hook'u ile ya da her zaman yüklenen bir yolla bunun nasıl garanti edileceğine yapımcı karar verir.
   - **MCP sunucusu "ofis".** Lidere araç olarak sunulur.
   - **Hook'lar.** Claude Code'un olaylarını kaydeder: oturum başlangıcı, kullanıcı mesajı, araç kullanımı, skill açılması, subagent başlangıcı ve bitişi.
2. **İşçi adaptörleri.** Her CLI için küçük bir modül. Kurulu mu, giriş yapılmış mı, hangi modeller kullanılabilir gibi şeyleri tespit eder. Görevi etkileşimsiz modda çalıştırır (örneğin `codex exec`, `gemini -p`), çıktıyı ve üretilen dosyaları toplar, limit ve kota hatalarını tanır. Yeni bir CLI eklemek yeni bir adaptör yazmak demektir.
3. **Olay günlüğü ve durum deposu.** Kullanıcının makinesinde yerel olarak tutulur. Her olay bir kayıttır: zaman, kim, kime, ne, süre, sonuç dosyaları ve puan. Öğrenilmiş durum da burada tutulur: model ve görev türüne göre başarı oranı, ortalama süre, hata ve limit geçmişi, dinlenme bitiş zamanları.
4. **Ofis sunucusu ve 3D ofis.** Localhost'ta çalışan küçük bir sunucu. Günlüğü canlı olarak tarayıcıya akıtır. Tarayıcı tarafı three.js ile yapılmış 3D low-poly ofis olacak.

### 8.2 MCP araçları (lidere sunulanlar, ilk sürüm)

- `ekip_durumu`: Kullanılabilir işçiler ve modeller, her birinin durumu (müsait, çalışıyor, dinleniyor, yok), görev türlerine göre öğrenilmiş puanlar ve kota tahmini.
- `gorev_ver(isci?, model?, gorev, gorev_turu, dosyalar?, cikti_klasoru?)`: Görevi bir işçiye verir. İşçi belirtilmezse sistem öğrenilmiş puanlara ve limit durumuna göre kendisi seçer. Sonuç olarak kısa bir özet ve üretilen dosyaların yolları döner. Uzun çıktı dosyaya yazılır.
- `gorsel_uret(aciklama, hedef_yol, ...)`: Görsel üretebilen bir işçi ve model seçer, görseli doğrudan projeye kaydeder.
- `toplanti(soru, katilimcilar?, tur_sayisi?)`: Aynı soruyu birden fazla işçiye sorar, cevapları birbirine eleştirtir ve hepsini lidere toplu olarak döndürür.
- `puanla(gorev_id, puan, not?)`: Lider sonucu 1-5 arası puanlar. Bu puan öğrenmeyi besler.

Araç isimleri ve parametreler kesin değil, yapımcı netleştirebilir. Ama görevlerin sorumlulukları bunlar.

### 8.3 Dinamik öğrenme ve yönlendirme

- Başlangıçta yerleşik ve kaba bir varsayılan liste var (örneğin görsel → Codex, uzun okuma → Gemini). Bu liste kullanıcıdan saklanır, kullanıcı düzenlemez.
- Her görev bitince lider sonucu puanlar. Sistem görev türü ve model başına istatistik tutar.
- Seçim yaparken çoğunlukla en iyi puanlı müsait model seçilir. Zaman zaman, yaklaşık %10-15 ihtimalle, daha az denenmiş ya da yeni keşfedilmiş bir model denenir. Böylece gelişen modeller fark edilir.
- **Model keşfi.** Oturum başında, ve belirli aralıklarla, adaptörler hangi CLI'ların kurulu ve giriş yapılmış olduğunu, hangi modellerin kullanılabildiğini tespit eder. Abonelik bittiyse (örneğin Codex) o işçi "yok" olarak işaretlenir, ofiste masası boş ya da kapalı görünür.
- **Limitler.** Bir limit hatası yakalanınca model dinlenmeye alınır. CLI bir süre bildiriyorsa o süre kullanılır, bildirmiyorsa artan bekleme süreleri uygulanır. İş zincirdeki bir sonraki modele aktarılır (örneğin Gemini Pro → Gemini Flash → başka bir işçi). Her çağrının süresi ve tahmini maliyeti kaydedilir.
- **Liderin kotası.** İşçi çıktıları dosyaya yazılır, lidere en fazla kısa bir özet döner. Lider talimatları büyük okuma ve üretim işlerini devretmeyi teşvik eder.

### 8.4 Ofisteki görünüm (A taslağının geliştirilmiş hali)

- 3D low-poly, sıcak renkli, izometrik bir ofis. Kamera yavaşça döner, kullanıcı fareyle çevirebilir ya da yakınlaştırabilir.
- Her işçi (Claude lider, Codex, Gemini modelleri) bir masa ve bir karakterdir. Liderin ayırt edici bir işareti olur (taslakta taç vardı).
- Karakterlerin durumları animasyonla görünür: çalışıyor, düşünüyor, bekliyor, dinleniyor (limit dolu, "zzz" ve geri sayım), yok (abonelik yok).
- Görevler masalar arasında uçan paketler olarak görünür. Konuşmalar karakterlerin üstünde balon olarak çıkar. Toplantıda karakterler bir masa etrafında toplanır.
- Liderin skill'leri ofisteki nesneler olarak görünür. Örneğin graphify bir beyaz tahta olabilir, kullanıldığında parlar. Subagent'lar geçici "stajyer" karakterler olarak gelip gider.
- Bir karaktere ya da pakete tıklanınca bir ayrıntı çekmecesi açılır: görev metni, süre, sonuç dosyaları, puan. *(Bunu ben önerdim: sadece 3D sahnenin ayrıntı okumakta yetersiz kalmasını telafi etmek için.)*
- Ekranın kenarında küçük bir proje durumu bulunur: aktif görev, ilerleme, bu oturumda kullanılan skill'ler.
- **Karakterler ve sahne daha tatlı olacak.** Taslaktaki kapsül karakterler sadece yer tutucuydu. Bütün modeller kodla üretilir ya da lisansı uygun olur. Yeniden dağıtılamayan asset'ler repoya girmez.

### 8.5 Kurulum ve ekip kullanımı

- Arkadaşlar repoyu klonlar ve tek bir kurulum komutu çalıştırır. Bu komut eklentiyi Claude Code'a ekler, gereken bağımlılıkları kurar ve ofis sunucusunu başlatma yolunu hazırlar.
- Ofis sunucusu Claude Code oturumu başladığında otomatik açılır, adresi lider tarafından kullanıcıya verilir ya da tarayıcı panelinde açılır.
- Her kullanıcının işçi listesi kendi makinesindeki abonelik ve girişlere göre otomatik belirlenir.

## 9. Doğrulanması gereken riskler (ilk iş olarak denenmeli)

1. **CLI'lardan görsel üretimi.** Codex CLI ve Gemini CLI, abonelik girişiyle, etkileşimsiz modda görsel üretip dosyaya kaydedebiliyor mu? Bu tasarımın en kritik varsayımı. Doğrulanmadı, ilk spike bu olmalı.
2. **Model listesini öğrenmek.** CLI'lardan hangi modellerin kullanılabildiği programla öğrenilebiliyor mu? Öğrenilemiyorsa deneyerek ya da hata mesajından çıkarılacak.
3. **Limit sinyalleri.** Her CLI kota ya da limit dolduğunda tanınabilir bir hata veriyor mu, kalan süreyi söylüyor mu?
4. **Hook kapsamı.** Claude Code hook'ları skill açılması ve subagent başlangıç/bitiş olaylarını ofise yetecek ayrıntıda veriyor mu?
5. **Windows.** Etkileşimsiz CLI çağrıları Windows'ta sorunsuz çalışıyor mu (yollar, kodlama, süreç yönetimi)?

## 9.0 Kullanıcının son kararları

- **İşçilerin yetkisi.** İşçiler, Claude'un normalde tek başına yapabildiği her şeyi yapabilir: proje içinde dosya okuyup yazabilir, gerekli komutları çalıştırabilir. Bir karar gerektiğinde ya da emin olmadıkları bir durumda işçiler kullanıcıya değil **lidere** sorar. Lider bunu kendi bilgisiyle çözebiliyorsa cevaplar. Çözemiyorsa, Claude'un bugün yaptığı gibi, soruyu sohbette kullanıcıya iletir. Uygulama şöyle: etkileşimsiz çalışan bir işçi soru sormak istediğinde görevi "soru" durumuyla bitirir. Lider cevabı verir ve işçi aynı oturumdan devam ettirilir (ör. `codex exec resume`, `gemini --resume`; yapımcı doğrulayacak). Ofiste bu, işçinin liderin masasına gitmesi ya da bir soru balonu olarak görünür. *(Benim ekim: her işçi görevinden önce otomatik bir geri alma noktası kaydedilir, böylece bir işçinin yaptığı değişiklik tek adımda geri alınabilir.)*
- **İlk sürümün kapsamı.** Köprü ve **tatlı 3D ofis birlikte** ilk sürümde olacak. Codex aboneliği yaklaşık 5 gün sonra (2026-12-13 civarı) bitiyor. Bu yüzden Codex'e bağlı spike'lar (görsel üretimi, limit sinyalleri, resume) planın en başına alınır.
- **Sohbet yeri.** Kullanıcı lider ile her zaman Claude Code üzerinden konuşur (desktop app ya da terminalde `claude`). Ofis bunun yanında tarayıcıda açılan bir izleme ekranıdır, sohbet ofiste yapılmaz.

## 9.1 Benim kararlarım (kullanıcı düzeltebilir)

- **Görsel üretiminde yedek plan.** Görev sırası şöyle: önce Codex, Codex yoksa ya da görsel üretemiyorsa Gemini CLI (görsel modeli ya da eklentisiyle). İkisi de olmazsa lider prompt'u hazırlar ve kullanıcıdan görseli üretip projeye koymasını ister. Ofiste bu "elle yapılması gereken iş" olarak görünür. Kısacası `gorsel_uret` her durumda kalır, sadece arkasındaki işçi değişir.
- **Kota güvenlik sınırları (varsayılanlar).** Toplantılar en fazla 3 işçi ve 2 turla sınırlı. Daha az denenmiş modellerin denenmesi sadece küçük görevlerde yapılır. İşçi başına günlük çağrı sınırı konur ve kota tahmini %80'e ulaşınca o işçi sadece gerektiğinde kullanılır. Tek bir görev 5'ten fazla işçi çağrısı gerektiriyorsa lider önce kullanıcıya sorar. Kullanıcı bu sınırları liderle konuşarak değiştirebilir, dosya düzenlemesi gerekmez.
- **Antigravity.** Etkileşimsiz çalıştırılabilen bir CLI'ı olmadığı için işçi değil. Gemini işçisi Gemini CLI'dır. İleride betik çalıştırmaya izin veren bir yolu çıkarsa yeni bir adaptör olarak eklenir.
- **Ofis sayısı.** Her makinede tek bir ofis sunucusu, tek bir olay günlüğü ve tek bir öğrenilmiş puan tablosu olur. Olaylar oturum ve proje adıyla etiketlenir. Aynı anda birden fazla oturum açıksa ofiste ayrı "odalar" ya da masa grupları olarak görünürler. Durum kullanıcının ana dizininde tutulur, projeye yazılmaz.

## 10. Yapımcıya bırakılanlar

- Programlama dili ve yapı. Önerim TypeScript/Node, çünkü MCP SDK'sı, three.js ve CLI'lar aynı ekosistemde. Ama yapımcı karar verebilir.
- Olay şeması ve durum deposunun biçimi (JSONL, SQLite vb.).
- Ofis sunucusunun port'u ve açılma yöntemi.
- 3D karakterlerin kesin tasarımı ve animasyonları. Bunlar kullanıcıya taslak olarak gösterilerek ilerlenmeli.
- Toplantının tur sayısı ve sonlandırma kuralı.
- Varsayılan "kim neyde iyi" başlangıç listesinin içeriği.
- Projenin kesin adı.
