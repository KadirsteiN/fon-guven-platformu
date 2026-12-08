# 🏛️ FON GÜVEN PLATFORMU — MASTER TEKNİK MİMARİ, ÖZELLİK VE KOD HARİTASI RAPORU

> **Proje Kapsamı:** TÜBİTAK 2209-A Üniversite Öğrencileri Araştırma Projeleri Destekleme Programı  
> **Proje Başlığı:** *Bireysel Yatırımcıların Yatırım Fonlarına Yönelik Güven, Şeffaflık Algısı ve Finansal Okuryazarlık Düzeylerinin İncelenmesi: İnteraktif Bir Karar Destek ve Fon Analiz Platformu Geliştirilmesi*  
> **Mimari Sürüm:** v4.5 Enterprise Cloud Architecture (Next.js 14 App Router + Python FastAPI + Neon Serverless PostgreSQL)

---

## 1. 🏗️ Teknoloji Yığını (Tech Stack) ve Bulut Altyapı Mimarisi

### 1.1. Frontend & UI Katmanı
* **Ana Çatı (Framework):** **Next.js 14.2.15 (App Router)** mimarisi (`frontend/src/app/`). Hem sunucu taraflı (Server-Side Rendering / Route Handlers) hem de istemci taraflı (`"use client"`) yüksek performanslı bileşenler bir arada kullanılmıştır.
* **Kütüphane ve Tip Güvenliği:** **React 18.3.1** (`react`, `react-dom`) ve **TypeScript 5.5.3** (`strict: false` esnekliği ile birlikte uçtan uca veri arayüzleri).
* **Stil, Tema ve Tasarım Sistemi:** **Tailwind CSS 3.4.10**, `postcss 8.4.41`, `autoprefixer 10.4.20`. `tailwind.config.ts` üzerinde `darkMode: "class"` yapılandırması ile hem **Sinematik Koyu Mod (Fintech Dark Glassmorphism)** hem de **Akademik Açık Mod (Clean Light Mode)** desteklenmektedir.
* **Grafik ve Veri Görselleştirme Motoru:** Dış kütüphane şişkinliğini (bundle bloat) ve SSR/Hydration çökmesini sıfıra indirmek amacıyla **%100 Yerel Vektörel SVG Grafik Motoru** (`frontend/src/components/SvgLineChart.tsx` ve `AcademicModules.tsx` içindeki özel SVG/Canvas çizim bileşenleri) geliştirilmiştir. Bu motor; çoklu fon çizgi grafiklerini, tepe noktasından düşüş (Underwater Drawdown) alan grafiklerini, Pearson korelasyon ısı haritalarını ve aylık getiri matrislerini harici bağımlılık olmadan 60 FPS hızında çizer.
* **İkon Paketi ve Animasyon Teknolojileri:**
  * **İkonlar:** `lucide-react` (**v0.454.0**) vektörel ikon kütüphanesi.
  * **Animasyonlar:** `frontend/src/app/globals.css` içerisinde GPU hızlandırmalı özel CSS `@keyframes` animasyonları:
    * `animate-float-slow` (6 saniyelik yumuşak dikey yüzme efekti)
    * `animate-pulse-glow` (Zümrüt/İndigo siber güvenlik ve canlı veri parlaması)
    * `animate-shimmer-badge` (TÜBİTAK 2209-A rozetleri için 8 saniyelik ışık geçişi)
    * `fintech-grid-bg` (40x40px siber finansal ızgara arka plan dokusu)

### 1.2. Backend & Hibrit API Mimarisi (0ms Hesaplama + Bulut Senkronizasyonu)
Platformumuz **Çift Katmanlı Hibrit Backend (Dual-Engine Serverless + Python FastAPI)** mimarisiyle çalışır:
1. **Next.js Serverless Catch-All API Motoru (`frontend/src/app/api/[...path]/route.ts`):**
   * Vercel üzerinde çalışan, tüm `/api/*` isteklerini (`GET`, `POST`, `PUT`, `DELETE`) tek merkezden karşılayan 3.000+ satırlık tam kapsamlı sunucu katmanıdır.
   * Doğrudan `pg` (**v8.20.0**) sürücüsüyle Neon PostgreSQL veritabanına bağlanır, TEFAS verilerini çeker, güvenlik duvarını (Rate Limiter, Brute-Force Lock, Honeypot) işletir ve 0 soğuk başlatma (cold-start) gecikmesiyle yanıt döner.
2. **Python FastAPI Akademik Analitik Motoru (`backend/main.py` ve alt modüller):**
   * **FastAPI 0.115.0**, **Uvicorn 0.30.6**, **SQLAlchemy 2.0.35**, **psycopg2-binary 2.9.9**, **PyPDF 5.0.0**, **ReportLab 4.2.5** ve **BeautifulSoup4 4.12.3** ile kurgulanmıştır.
   * `backend/analytics_engine.py`, `backend/transparency_evaluator.py`, `backend/bulletin_ingestor.py`, `backend/basket_simulator.py`, `backend/tefas_client.py` ve `backend/finance_coach.py` modülleriyle ağır PDF metin madenciliği ve finansal ekonometri hesaplamalarını yürütür.
3. **Hibrit Hesaplama Motoru (Client-Side 0ms + Server-Side Fallback):**
   * Kullanıcı arayüzde bir simülatör parametresini (örneğin yatırım tutarı, enflasyon baz seçimi, kriz senaryosu veya sepet ağırlığı) değiştirdiğinde, istemci tarafındaki deterministik matematik motoru **0ms gecikmeyle anında** sonucu hesaplar ve grafiği günceller.
   * Eşzamanlı olarak arka planda `/api/analytics/...` veya `/api/funds` uç noktalarından canlı veritabanı verileri çekilir. Eğer ağ bağlantısında kopma veya TEFAS API kesintisi yaşanırsa sistem **5 katmanlı Fallback (Yedek Veri) Mimarisi** ile çökmeden çalışmaya devam eder.

### 1.3. Bulut Veritabanı (Cloud Database) ve Bağlantı Havuzu (Connection Pool)
* **Veritabanı Altyapısı:** **Neon Serverless PostgreSQL** (`ep-steep-salad-b92j8mft-pooler.c-7.eu-central-1.aws.neon.tech/neondb`, AWS `eu-central-1` Frankfurt Veri Merkezi, SSL zorunlu `sslmode=require`).
* **Singleton Connection Pool (`frontend/src/lib/db.ts` & `backend/database.py`):**
  * Serverless ortamlarda her HTTP isteğinde yeni bir TCP/SSL veritabanı bağlantısı açmak bağlantı limitini (max connections) hızla tüketir. Bunu önlemek için `global.__fonGuvenPgPool` üzerinde **Singleton `pg.Pool`** (`max: 15`, `idleTimeoutMillis: 30000`, `connectionTimeoutMillis: 10000`) ve Python tarafında `psycopg2.pool.ThreadedConnectionPool(minconn=1, maxconn=20)` uygulanmıştır.
* **5 Dakikalık RAM Önbellek (`CACHE_TTL = 300s`):**
  * `frontend/src/lib/db.ts` içerisindeki `getCached<T>()` ve `invalidateCache()` fonksiyonları sayesinde sık okunan fon listeleri, bültenler ve şeffaflık skorları 300 saniye boyunca sunucu RAM'inde tutulur. Admin panelinden bir veri güncellendiğinde ilgili önbellek anahtarı (`invalidateCache("funds")`) anında temizlenir.
* **Neden Yerel SQLite'tan Bulut PostgreSQL'e Geçtik?**
  * Render veya Vercel gibi bulut platformlarında dosya sistemi **geçicidir (ephemeral filesystem)**; sunucu her yeniden başladığında veya yeni bir deploy alındığında yerel `sqlite.db` dosyası sıfırlanır ve toplanan TÜBİTAK anket verileri kaybolur.
  * **Neon Serverless PostgreSQL** ile tüm anket yanıtları, özel eklenen fonlar, yüklenen PDF bültenler, güvenlik logları ve site ayarları **%100 kalıcı (persistent)** hale getirilmiştir.

### 1.4. Dağıtım (Deployment) ve Otomasyon (Vercel Cron Jobs)
* **Vercel Edge & Serverless Deployment (`vercel.json`):**
  * Frontend ve Serverless API katmanı Vercel üzerinde barındırılır.
* **Otomatik Günlük TEFAS Senkronizasyonu (`crons`):**
  * `vercel.json` dosyasında tanımlı `"path": "/api/cron/daily-sync"`, `"schedule": "0 6 * * 1-5"` kuralı ile hafta içi her sabah **06:00 UTC (Türkiye saati ile 09:00)**'da sistem otomatik uyanır, takip edilen tüm fonların güncel TEFAS fiyatlarını, portföy büyüklüklerini ve yatırımcı sayılarını çekip Neon PostgreSQL `funds` ve `fund_prices` tablolarına kaydeder ve `sync_logs` tablosuna zaman damgalı denetim kaydı düşer.

---

## 2. 🗺️ Tam Dosya ve Klasör Haritası (File Tree & Görevleri)

```text
fon-guven-platformu/
├── vercel.json                          # Vercel derleme, güvenlik başlıkları ve Cron Job (0 6 * * 1-5) yapılandırması
├── render.yaml                          # Python FastAPI servisi için alternatif bulut dağıtım tanımı
├── README.md                            # Proje genel tanıtım ve kurulum kılavuzu
├── PROJE_MASTER_DOKUMANTASYONU.md       # (Bu Dosya) Master Teknik Mimari, Özellik ve Kod Haritası Raporu
│
├── backend/                             # Python FastAPI Akademik Hesaplama ve Veri Madenciliği Katmanı
│   ├── main.py                          # FastAPI ana uygulaması, REST API uç noktaları ve CORS/Auth katmanı
│   ├── database.py                      # Neon PostgreSQL ThreadedConnectionPool ve otomatik şema kurulumu
│   ├── models.py                        # SQLAlchemy ORM veritabanı modelleri (Fund, Bulletin, Survey vb.)
│   ├── schemas.py                       # Pydantic veri doğrulama ve serileştirme şemaları
│   ├── tefas_client.py                  # TEFAS (BindHistoryInfo / BindHistoryAllocation) canlı veri çekici
│   ├── analytics_engine.py              # Sharpe, Sortino, Volatilite, Max Drawdown ve Korelasyon motoru
│   ├── transparency_evaluator.py        # 5 kriterli Akademik Fon Şeffaflık Skoru (0-100) algoritması
│   ├── bulletin_ingestor.py             # PyPDF ile KAP/Fon bülteni PDF metin madenciliği ve risk çıkarımı
│   ├── basket_simulator.py              # Sanal sepet simülasyonu ve eşit/özel ağırlıklı portföy motoru
│   ├── finance_coach.py                 # Kişisel bütçe, acil durum fonu ve tasarruf koçu algoritmaları
│   └── seed_data.py                     # İlk kurulum için örnek fon, bülten, kanıt ve sözlük tohumlama verisi
│
└── frontend/                            # Next.js 14 App Router + TypeScript + Tailwind CSS Arayüz Katmanı
    ├── package.json                     # Bağımlılıklar (next 14.2.15, react 18.3.1, pg 8.20.0, lucide-react)
    ├── tailwind.config.ts               # Koyu/Açık tema (`darkMode: 'class'`) ve özel renk paleti ayarları
    └── src/
        ├── lib/
        │   ├── api.ts                   # Backend/Serverless API bağlantı yardımcıları (`API_BASE`)
        │   └── db.ts                    # Neon PostgreSQL Singleton Pool (`pg.Pool`), 5dk RAM Cache ve Şema Motoru
        │
        ├── components/                  # Yeniden Kullanılabilir (Reusable) Akademik ve UI Bileşenleri
        │   ├── AppShell.tsx             # Sidebar navigasyon, Üst Bilgi Çubuğu, Landing/Dashboard görünüm yöneticisi
        │   ├── AdminHubView.tsx         # 6 Kategorili Admin Komuta Merkezi (Fon, Kanıt, İçerik, TÜBİTAK, Mesaj, Ayar)
        │   ├── AcademicModules.tsx      # 8 İleri Düzey Akademik Modül (Drawdown, Balina, R²/Alpha, Style Drift, ESG, Korelasyon, Davranışsal Finans, Heatmap & PDF Rapor)
        │   ├── RealReturnSimulator.tsx  # Fisher Denklemi Reel Getiri (TÜİK/ENAG/Altın), Stopaj ve 10 Yıllık Ücret Erimesi
        │   ├── SvgLineChart.tsx         # %100 Yerel Vektörel SVG Çoklu Çizgi ve Karşılaştırma Grafiği Motoru
        │   ├── FloatingQuickPoll.tsx    # Sağ alt köşe döngüsel (8sn açık / 25sn bekleme) Tek Soruluk Mikro-Anket
        │   ├── ThemeToggle.tsx          # Sol menüye entegre Koyu/Açık (Dark/Light) tema değiştirici
        │   ├── SplashScreen.tsx         # Sinematik açılış ekranı animasyonu
        │   ├── TelemetryTracker.tsx     # Anonim sayfa görüntüleme ve akademik telemetri sayacı
        │   └── Footer.tsx               # Kurumsal alt bilgi, Yasal SPK Uyarısı ve hızlı bağlantılar
        │
        └── app/                         # Next.js 14 Sayfa Rotaları ve Serverless API
            ├── layout.tsx               # Kök HTML şablonu, SEO meta verileri ve AppShell sarmalayıcısı
            ├── globals.css              # Tailwind direktifleri ve özel FinTech animasyon sınıfları
            ├── page.tsx                 # Çift Modlu Ana Sayfa: SaaS Tanıtım Vitrini (Landing) + Genel Bakış Paneli
            ├── dashboard/page.tsx       # Doğrudan Uygulama Paneline (`/dashboard`) yönlendirici rota
            ├── analytics/page.tsx       # 5 Sekmeli Performans, Benchmark, Reel Getiri ve Akademik Analiz Merkezi
            ├── transparency/page.tsx    # 3 Sekmeli Şeffaflık Endeksi, Vaat vs. Portföy Sapma ve Faizsiz/ESG Denetçisi
            ├── baskets/page.tsx         # Sanal Sepet Laboratuvarı, Hazır Şablonlar ve Pearson Korelasyon Matrisi
            ├── survey/page.tsx          # Çift Sekmeli: TÜBİTAK 2209-A 14 Soruluk Anket + SPK (1-7) Risk Profili Testi
            ├── bulletins/page.tsx       # Fon Bültenleri AI Özeti, Risk/Strateji Etiketleri ve PDF Görüntüleyici
            ├── glossary/page.tsx        # İnteraktif Yatırım Fonu Sözlüğü ve Akademik Formül Kartları
            ├── evidence/page.tsx        # Neden Güvenmeliyim? Doğrulanabilir Akademik Kanıt ve Metodoloji Kartları
            ├── finance/page.tsx         # Kişisel Finans, Bütçe ve Tasarruf Koçu
            ├── scenarios/page.tsx       # Makroekonomik Kriz ve Piyasa Stres Testi Senaryoları
            ├── assistant/page.tsx       # Akademik Yatırım Fonu Karar Destek Asistanı
            ├── contact/page.tsx         # İletişim, Geri Bildirim ve Akademik İşbirliği Formu
            ├── admin/                   # Yönetim Paneli Rotaları
            │   ├── page.tsx             # Admin Giriş (Brute-Force Korumalı) ve `AdminHubView` Komuta Merkezi
            │   ├── dashboard/page.tsx   # Yönetici özet istatistik görünümü
            │   ├── bulletins/page.tsx   # Bülten yönetim alt görünümü
            │   ├── content/page.tsx     # İçerik yönetim alt görünümü
            │   ├── messages/page.tsx    # Gelen kutusu alt görünümü
            │   ├── research/page.tsx    # TÜBİTAK anket analiz alt görünümü
            │   └── settings/page.tsx    # Sistem ayarları alt görünümü
            └── api/
                └── [...path]/route.ts   # Tüm Backend API uç noktalarını yöneten Merkezi Serverless Route Handler
```

### 2.1. Tüm API Uç Noktalarının (`frontend/src/app/api/[...path]/route.ts`) Tam Listesi

#### A. Genel (Public) Veri ve Analitik Uç Noktaları (`GET` / `POST`)
* `GET /api/health` — Sistem, veritabanı bağlantı havuzu ve bellek sağlık kontrolü.
* `GET /api/settings` & `GET /api/public/settings` — Site başlığı, duyuru çubuğu, mikro-anket zamanlayıcı ayarları ve aktif modül bayraklarını döner.
* `GET /api/funds` — Takip edilen tüm fonların güncel fiyat, getiri, risk, şeffaflık skoru, varlık dağılımı ve bülten verilerini döner.
* `GET /api/funds/:code` — Tekil bir fonun tüm tarihsel fiyat serisini, şeffaflık kırılımını ve akademik metriklerini döner.
* `GET /api/transparency` & `GET /api/transparency/:code` — Tüm fonların veya seçili fonun 5 kriterli Şeffaflık Endeksi (0-100) puanlarını döner.
* `GET /api/bulletins` — AI tarafından özetlenmiş KAP/Fon bültenlerini, strateji/risk maddelerini ve PDF bağlantılarını döner.
* `GET /api/evidence` & `GET /api/evidences` — Doğrulanabilir akademik kanıt kartlarını döner.
* `GET /api/glossary` — Finansal okuryazarlık sözlük terimlerini ve formüllerini döner.
* `GET /api/analytics/benchmarks` — Fon getirilerini BIST 100, Gram Altın, USD/TRY, TÜFE ve Mevduat ile kıyaslayan zaman serilerini döner.
* `GET /api/analytics/compare` — Seçilen birden fazla fonun normalize edilmiş (Baz 100) karşılaştırma serilerini ve Sharpe/Sortino metriklerini döner.
* `GET /api/analytics/correlation` — Seçilen fonlar arasındaki Pearson Korelasyon ($r$) matrisini hesaplar.
* `GET /api/analytics/Summary` — Platform genelindeki ortalama şeffaflık, en yüksek Sharpe ve toplam takip edilen portföy istatistiklerini döner.
* `GET /api/baskets` & `GET /api/baskets/templates` — Hazır ve kullanıcı tanımlı sanal fon sepeti şablonlarını döner.
* `POST /api/baskets/simulate` — Kullanıcının seçtiği fonlar ve ağırlıklarla geçmişe dönük (Backtest) sepet simülasyonu yapar.
* `GET /api/survey/questions` — TÜBİTAK 2209-A anket sorularını ve şıklarını döner.
* `POST /api/survey/submit` — Anket yanıtlarını Honeypot, süre (<8sn) ve mükerrer oy (`voter_hash`) denetiminden geçirerek kaydeder.
* `POST /api/survey/quick-poll` — Sağ alt köşedeki döngüsel Mikro-Anket oylarını kaydeder ve güncel oy dağılım yüzdelerini döner.
* `POST /api/contact` — İletişim formundan gelen mesajları XSS/SQLi temizliğinden geçirerek `contact_messages` tablosuna yazar.
* `POST /api/analytics/event` — Sayfa görüntüleme ve modül etkileşim telemetrisini kaydeder.
* `GET /api/cron/daily-sync` — Vercel Cron Job tarafından tetiklenen otomatik günlük TEFAS veri senkronizasyonu uç noktası.

#### B. Admin Komuta Merkezi Uç Noktaları (`Authorization: Bearer` Korumalı)
* `POST /api/admin/login` — Brute-Force korumalı (5 hatalı denemede 15 dk IP kilidi) yönetici girişi.
* `GET /api/admin/overview` — Admin paneli üst durum kartları, veritabanı boyutu (MB), son senkronizasyon ve güvenlik özetini döner.
* `GET /api/admin/verify-data` — **TEFAS Veri Doğruluk & Kanıt Radarı**: Veritabanındaki fon fiyatlarını canlı TEFAS verileriyle karşılaştırıp sapma (%0.00) kontrolü yapar.
* `POST /api/admin/sync-tefas` — Tek tıkla tüm fonların TEFAS verilerini anında günceller.
* `POST /api/admin/funds` / `PUT /api/admin/funds/:code` / `DELETE /api/admin/funds/:code` — Yeni fon ekleme (TEFAS'tan otomatik veri çekerek), düzenleme ve silme.
* `POST /api/admin/funds/add-random-five` — Genişletilmiş 35+ popüler TEFAS fon havuzundan veritabanında olmayan **5 yeni fonu rastgele keşfedip** canlı verileriyle birlikte ekler.
* `POST /api/admin/bulletins` / `DELETE /api/admin/bulletins/:id` — Yeni PDF bülten (URL veya 1.5 MB altı Base64) ekleme ve silme.
* `POST /api/admin/evidence` / `PUT /api/admin/evidence/:id` / `DELETE /api/admin/evidence/:id` — Akademik kanıt kartı ekleme, güncelleme ve silme.
* `POST /api/admin/glossary` / `DELETE /api/admin/glossary/:id` — Sözlük terimi ekleme ve silme.
* `GET /api/admin/survey/results` & `GET /api/admin/survey-stats` — TÜBİTAK 2209-A anket sonuçlarını, demografik kırılımları, Cronbach's Alpha ve Pearson korelasyon tablolarını döner.
* `POST /api/admin/survey/clean-suspicious` — Süresi 8 saniyenin altında olan (`is_suspicious = true`) bot/şüpheli anket kayıtlarını tek tıkla temizler.
* `POST /api/admin/survey/seed-demo` & `POST /api/admin/survey/clear-demo` — Jüri sunumu için gerçekçi örneklem verisi oluşturma ve temizleme.
* `PUT /api/admin/messages/:id` / `DELETE /api/admin/messages/:id` — Gelen mesajları okundu işaretleme ve silme.
* `PUT /api/admin/settings` — Site ayarlarını, duyuru metnini ve Mikro-Anket sürelerini (`quickPollOpenSec`, `quickPollWaitSec`) kalıcı olarak günceller.
* `GET /api/admin/backup` & `POST /api/admin/restore` — Tüm veritabanının tam JSON yedeğini indirme ve geri yükleme.

---

## 3. 🗄️ Veritabanı Şeması ve Tablo Yapıları (Database Schema)

Neon PostgreSQL üzerinde `frontend/src/lib/db.ts` (`ensureSchema`) ve `backend/database.py` (`init_db`) tarafından otomatik yönetilen tabloların tam şeması aşağıdadır:

### 3.1. Temel Fon ve Piyasa Verisi Tabloları
1. **`funds` (Ana Fon Tablosu — Frontend Serverless Katmanı):**
   * `id` (`SERIAL PRIMARY KEY`)
   * `code` (`VARCHAR(16) UNIQUE NOT NULL`) — TEFAS Fon Kodu (Örn: `TCD`, `TI2`, `AFT`, `KZL`)
   * `name` (`TEXT NOT NULL`) — Fonun Resmi KAP Adı
   * `category` (`TEXT NOT NULL`) — Şemsiye Fon Türü (Hisse Senedi, Değişken, Kıymetli Madenler, Katılım vb.)
   * `manager` (`TEXT NOT NULL`) — Portföy Yönetim Şirketi (PYŞ)
   * `risk_level` (`INTEGER DEFAULT 4`) — SPK 1–7 Risk Değeri
   * `transparency_score` (`INTEGER DEFAULT 80`) — 0–100 Akademik Şeffaflık Endeksi Puanı
   * `return_1m`, `return_3m`, `return_1y` (`NUMERIC(10,2)`) — 1 Aylık, 3 Aylık ve 1 Yıllık Nominal Getiriler (%)
   * `expense_ratio` (`NUMERIC(6,2)`) — Yıllık Yönetim Ücreti / Toplam Gider Oranı (%)
   * `aum` (`TEXT`) — Fon Toplam Değeri (Portföy Büyüklüğü)
   * `investor_count` (`INTEGER DEFAULT 1000`) — Yatırımcı Sayısı (Balina konsantrasyonu hesabı için)
   * `latest_price` (`NUMERIC(14,6) DEFAULT 1.0`) — Güncel Pay Fiyatı (TL)
   * `sharpe_ratio`, `volatility`, `max_drawdown` (`NUMERIC(10,2)`) — Risk-getiri metrikleri
   * `allocation_json` (`TEXT`) — Fiili Portföy Varlık Dağılımı JSON (`[{label, value}]`)
   * `score_breakdown_json` (`TEXT`) — 5 Kriterli Şeffaflık Puan Kırılımı JSON
   * `bulletin_summary` (`TEXT`) — Son bülten yönetici özeti
   * `updated_at` (`TIMESTAMPTZ DEFAULT NOW()`)
2. **`tracked_funds` & `fund_prices` (Zaman Serisi ve Fiyat Geçmişi Tabloları):**
   * `fund_prices`: `id` (`SERIAL PK`), `fund_code` (`VARCHAR(10)`), `price_date` (`DATE`), `price` (`REAL`), `investor_count` (`INTEGER`), `portfolio_size` (`REAL`), `UNIQUE(fund_code, price_date)`. (`idx_fund_prices_code_date` indeksi ile hızlı tarihsel sorgulama).
3. **`transparency_scores` (Tarihsel Şeffaflık Denetim Kayıtları):**
   * `id` (`SERIAL PK`), `fund_code` (`VARCHAR(10)`), `period` (`VARCHAR(20)`), `total_score` (`REAL`), `disclosure_timeliness`, `portfolio_detail`, `fee_clarity`, `risk_explanation`, `benchmark_consistency` (`REAL`), `explanation_notes` (`TEXT`).

### 3.2. İçerik, Kanıt, Bülten ve Sözlük Tabloları
4. **`bulletins` (Fon Bültenleri ve PDF Havuzu):**
   * `id` (`SERIAL PK`), `fund_code` (`VARCHAR(16)`), `title` (`TEXT`), `period` (`TEXT`), `publish_date` (`TEXT`), `summary` (`TEXT`), `highlights_json` (`TEXT`), `risks_json` (`TEXT`), `Changes_json` (`TEXT`), `source_url` (`TEXT`), `file_name` (`TEXT`), `file_size_kb` (`INTEGER`), `file_data` (`TEXT` — Hibrit URL veya Base64 PDF verisi), `created_at` (`TIMESTAMPTZ`).
5. **`evidences` / `evidence_cards` (Doğrulanabilir Akademik Kanıt Kartları):**
   * `id` (`SERIAL PK`), `title` (`TEXT`), `category` (`TEXT`), `claim` (`TEXT`), `explanation` (`TEXT`), `source` (`TEXT`), `formula` (`TEXT`), `verified` (`BOOLEAN`), `metric_label` (`TEXT`), `metric_value` (`TEXT`), `impact_level` (`VARCHAR(20)`).
6. **`glossary_terms` (Finansal Okuryazarlık Sözlüğü):**
   * `id` (`SERIAL PK`), `term` (`TEXT`), `category` (`TEXT`), `simple_def` (`TEXT`), `academic_def` (`TEXT`), `example` (`TEXT`), `formula` (`TEXT`).

### 3.3. TÜBİTAK 2209-A Anket ve Bilimsel Veri Tabloları
7. **`survey_responses` (TÜBİTAK 2209-A Anket Yanıtları ve İstatistik Tablosu):**
   * `id` (`SERIAL PK`)
   * `age_group`, `education`, `experience`, `Literacy_level`, `preferred_channel` (`TEXT`) — Demografik değişkenler
   * `trust_score`, `transparency_importance`, `bulletin_reading_freq`, `platform_usefulness` (`INTEGER`) — Ana araştırma skorları
   * `answers_json` (`TEXT`) — 14 sorunun tamamına verilen ham yanıtların JSON kaydı
   * `completion_time_sec` (`INTEGER DEFAULT 45`) — Anketi tamamlama süresi (saniye)
   * `voter_hash` (`VARCHAR(128)`) — IP + User-Agent karması (Mükerrer oy engelleme anahtarı)
   * `is_suspicious` (`BOOLEAN DEFAULT FALSE`) — 8 saniye altı veya anormal yanıt bayrağı
   * `is_demo` (`BOOLEAN DEFAULT FALSE`) — Gerçek katılımcı ile jüri demo verisini ayıran bayrak
   * `comment` (`TEXT`), `created_at` (`TIMESTAMPTZ DEFAULT NOW()`)
8. **`survey_questions` & `research_logs`:**
   * Dinamik anket soruları (`question_code`, `category`, `question_text`, `options_json`) ve anonim kullanıcı davranış kayıtları (`session_id`, `action_type`, `target_code`, `metadata_json`).

### 3.4. Sistem, İletişim, Sanal Sepet ve Güvenlik Tabloları
9. **`site_settings` & `system_settings`:**
   * `setting_key` (`VARCHAR(100) UNIQUE`), `setting_value` (`TEXT`), `updated_at` (`TIMESTAMPTZ`). Tüm site yapılandırması, duyurular ve `quick_poll_votes` JSON sayaçları burada saklanır.
10. **`contact_messages`:**
    * `id` (`SERIAL PK`), `name`, `email`, `subject`, `category`, `message` (`TEXT`), `is_read` (`BOOLEAN`), `created_at` (`TIMESTAMPTZ`).
11. **`security_logs`, `sync_logs`, `traffic_logs`, `analytics_events`:**
    * Brute-Force IP kilitleri, günlük TEFAS senkronizasyon raporları ve sayfa görüntüleme telemetrisi.
12. **`virtual_baskets`, `basket_items`, `finance_transactions`, `savings_goals`, `debts`, `budget_limits`:**
    * Sanal sepet kombinasyonları ve kişisel finans koçu tabloları.

### 3.5. 1 GB Neon Kota Koruma Mekanizması ve Hibrit Depolama
* Neon PostgreSQL ücretsiz/akademik katmanındaki **1 GB (1024 MB)** depolama sınırını aşmamak için `frontend/src/app/api/[...path]/route.ts` içerisinde aktif kota denetimi (`SELECT pg_database_size(current_database())`) bulunur.
* **Hibrit PDF Saklama Mimarisi:** Admin panelinden bülten eklenirken harici KAP/PYŞ PDF bağlantıları doğrudan `source_url` olarak saklanır (0 KB veritabanı yükü). Doğrudan dosya yüklendiğinde ise **1.5 MB boyut sınırı** uygulanır ve yalnızca sıkıştırılmış Base64 metni `file_data` sütununa yazılır.

---

## 4. 📐 Akademik Modüller, Simülatörler ve Arka Plandaki Matematiksel Formüller

Platformda yer alan **12 Akademik Modül ve Simülatörün** kaynak kodlarımızdaki (`RealReturnSimulator.tsx`, `AcademicModules.tsx`, `analytics_engine.py`, `transparency_evaluator.py`) gerçek matematiksel denklemleri aşağıdadır:

### 4.1. Fisher Reel Getiri (TÜİK vs. ENAG vs. Altın Bazlı), Stopaj ve 10 Yıllık Ücret Erimesi Simülatörü
* **Dosya:** `frontend/src/components/RealReturnSimulator.tsx`
* **Adım 1 — Günlük Bileşik Yönetim Ücreti (TGO) Kesintisi:**
  $$\text{Günlük Kesinti} = \frac{\text{Yıllık Yönetim Ücreti (\%)}}{100 \times 252}$$
  $$P_{\text{net}, t} = P_{\text{brüt}, t} \times (1 - \text{Günlük Kesinti})^t$$
* **Adım 2 — GVK Geçici 67. Madde Stopaj (Vergi) Kesintisi:**
  * Hisse Senedi Yoğun Fonlarda stopaj `%0`, Değişken/Kıymetli Maden/Para Piyasası fonlarında kâr üzerinden `%7.5` veya `%10` stopaj uygulanır:
  $$r_{\text{vergi sonrası}} = \begin{cases} r_{\text{net}} \times (1 - \text{Stopaj Oranı}), & \text{eğer } r_{\text{net}} > 0 \\ r_{\text{net}}, & \text{eğer } r_{\text{net}} \le 0 \end{cases}$$
* **Adım 3 — Tam Fisher Denklemi (Exact Fisher Equation):**
  * Klasik sitelerin yaptığı hatalı $r_{\text{nominal}} - \pi$ çıkarma işlemi yerine akademik **Fisher (1930)** formülü kullanılır:
  $$1 + r_{\text{reel}} = \frac{1 + r_{\text{vergi sonrası}}}{1 + \pi} \implies r_{\text{reel}} = \left( \frac{1 + r_{\text{vergi sonrası}}}{1 + \pi} - 1 \right) \times 100$$
  * Burada $\pi$; kullanıcının seçimine göre **TÜİK TÜFE (%44.38)**, **ENAG E-TÜFE (%83.40)**, **Kişisel Hissedilen Enflasyon (%65.00)** veya **Gram Altın Fırsat Maliyeti (%51.20)** olarak denkleme girer.
* **Adım 4 — 10 Yıllık Bileşik Yönetim Ücreti Erimesi (Compound Fee Drag):**
  $$V_{10, \text{brüt}} = V_0 \times (1 + g)^{10}, \quad V_{10, \text{net}} = V_0 \times (1 + g - f)^{10}$$
  $$\text{Ücrete Giden Kayıp Servet} = V_{10, \text{brüt}} - V_{10, \text{net}}$$

### 4.2. Küresel & Yerel Benchmark Kıyaslama Motoru
* **Dosya:** `frontend/src/app/analytics/page.tsx` & `frontend/src/app/api/[...path]/route.ts`
* **Mantık:** Seçilen fonun $t=0$ başlangıç tarihindeki fiyatı **Baz 100**'e normalize edilir:
  $$\text{Endeks}_t = 100 \times \left(1 + \frac{P_t - P_0}{P_0}\right)$$
* Aynı zaman diliminde **Gram Altın (TL)**, **USD/TRY**, **EUR/TRY**, **BIST 100**, **S&P 500 (TL Hükmünde)** ve **Mevduat/TLREF** serileri de Baz 100'e normalize edilerek `SvgLineChart` üzerinde üst üste çizilir.

### 4.3. Su Altında Kalma (Underwater Drawdown) & Sabır Testi Grafiği
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`UnderwaterDrawdownChart`)
* **Formül:** Bir fonun $t$ gününe kadar gördüğü en yüksek tepe fiyatı (Running Peak) $M_t = \max_{\tau \in [0, t]} P_\tau$ olmak üzere, her günkü yüzdesel erime:
  $$\text{Drawdown}_t (\%) = \left( \frac{P_t - M_t}{M_t} \right) \times 100 \le 0$$
  $$\text{Max Drawdown (MDD)} = \min_{t} \left( \text{Drawdown}_t \right)$$
* **Sabır Testi (Recovery Days):** $\text{Drawdown}_t < 0$ olduğu ardışık iş günleri sayılarak yatırımcının ana parasını kurtarmak için kaç gün beklediği (`maxRecoveryDays`) hesaplanır.

### 4.4. Balina Likidite Şoku ve Sıcak Para (Net Fund Flow) Radarı
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`WhaleLiquidityRadar`)
* **Formüller:**
  1. **Yatırımcı Başına Ortalama Portföy (Balina Yoğunluğu):**
     $$\text{Ortalama Portföy (TL)} = \frac{\text{Fon Toplam Değeri (AUM)}}{\text{Yatırımcı Sayısı}}$$
  2. **Tahmini Balina Çıkış Şoku Riski:** Yatırımcı sayısı az ancak AUM çok yüksekse, ilk %5'lik kurumsal/bireysel balina grubunun ani çıkışında oluşacak likidite baskısı (0–100 risk skoru) modellenir.
  3. **Net Fon Nakit Akışı (Net Fund Flow - NFF):** Fiyat artışından arındırılmış gerçek taze para girişi:
     $$\text{NFF}_t (\%) = \left( \frac{\text{AUM}_t - \text{AUM}_{t-1} \times (1 + r_t)}{\text{AUM}_{t-1}} \right) \times 100$$

### 4.5. Gizli İndeksleme (Closet Indexing - $R^2$) ve Jensen Alfası ($\alpha$) Dedektifi
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`ClosetIndexingDetective`)
* **Formüller:**
  1. **Belirlilik Katsayısı ($R^2$ - R-Squared):** Fon getirisi ($R_p$) ile Benchmark endeks getirisi ($R_m$) arasındaki korelasyonun karesi:
     $$R^2 = \left( \frac{\text{Cov}(R_p, R_m)}{\sigma_p \cdot \sigma_m} \right)^2 \in [0, 1]$$
  2. **Sistematik Risk ($\beta$ - Beta):**
     $$\beta = \frac{\text{Cov}(R_p, R_m)}{\text{Var}(R_m)}$$
  3. **Jensen Alfası ($\alpha$ - CAPM Fazla Getirisi):**
     $$\alpha = R_p - \left[ R_f + \beta \cdot (R_m - R_f) \right]$$
* **Akademik Teşhis Kuralı:** Eğer bir fon $R^2 \ge 0.92$ (endeksi %92+ birebir kopyalıyor) ve yıllık yönetim ücreti $\ge \%2.20$ ise sistem **"⚠️ Gizli İndeksleme (Closet Indexing) Şüphesi: Pasif endeks kopyalamasına aktif yönetim ücreti ödüyor olabilirsiniz!"** uyarısı verir.

### 4.6. Bülten Vaadi vs. Fiili Portföy Sapma Denetçisi (Style Drift Radarı)
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`StyleDriftAuditor`)
* **Formül:** Fonun izahnamesinde/unvanında vaat ettiği hedef varlık ağırlığı ($w_{\text{hedef}, i}$) ile TEFAS'taki fiili varlık dağılımı ($w_{\text{fiili}, i}$) arasındaki mutlak sapma:
  $$\Delta w_i = \left| w_{\text{hedef}, i} - w_{\text{fiili}, i} \right|$$
* **Denetim Eşikleri:**
  * $\Delta w < \%10$: **🟢 Tam Uyumlu (Yeşil)**
  * $\%10 \le \Delta w < \%20$: **🟡 Kısmi Sapma / İzlenmeli (Sarı)**
  * $\Delta w \ge \%20$: **🔴 Yüksek Stil Kayması / Style Drift Uyarısı (Kırmızı)**

### 4.7. Katılım (Faizsiz) & ESG Yeşil Yıkama (Greenwashing) Denetçisi
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`ParticipatoryEsgAuditor`)
* **Formül ve Mantık:** Fonun TEFAS portföy dağılımındaki tüm alt kalemler taranır. Faizli enstrüman kümesi $I_{\text{faiz}} = \{\text{Ters Repo}, \text{Vadeli Mevduat}, \text{Devlet Tahvili}, \text{Özel Sektör Tahvili}, \text{Finansman Bonosu}, \text{VİOP Faiz}\}$ olmak üzere:
  $$\text{Faizli Varlık Oranı (\%)} = \sum_{k \in I_{\text{faiz}}} w_k$$
* **%0 Tolerans Kuralı:** $\text{Faizli Varlık Oranı} = \%0.00$ ise **"✅ %100 Katılım / Faizsizlik İlkelerine Uygun"**, $> \%0$ ise **"❌ Faizli Enstrüman Tespit Edildi"** rozeti basılır.

### 4.8. Sanal Sepet Laboratuvarı ve Pearson Korelasyon ($r$) Matrisi
* **Dosya:** `frontend/src/app/baskets/page.tsx` & `frontend/src/components/AcademicModules.tsx` (`CorrelationMatrixSimulator`)
* **Pearson Çarpım-Moment Korelasyon Katsayısı ($r_{XY}$):**
  $$r_{XY} = \frac{\sum_{t=1}^{n} (R_{X,t} - \bar{R}_X)(R_{Y,t} - \bar{R}_Y)}{\sqrt{\sum_{t=1}^{n} (R_{X,t} - \bar{R}_X)^2} \cdot \sqrt{\sum_{t=1}^{n} (R_{Y,t} - \bar{R}_Y)^2}} \in [-1, +1]$$
* **Sahte Çeşitlendirme (Overlap) Uyarısı:** Sepete eklenen iki fon arasındaki korelasyon $r_{XY} > 0.80$ ise sistem **"🚨 Sahte Çeşitlendirme (Overlap) Riski: Bu iki fon aynı yönde hareket ediyor, sepetiniz riski dağıtmıyor!"** uyarısı üretir.

### 4.9. Davranışsal Finans Simülatörü (Panik Satışı vs. DCA vs. Buy & Hold)
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`BehavioralFinanceSimulator`)
* **3 Yatırımcı Arketipi Modellemesi:**
  1. **Disiplinli Yatırımcı (Buy & Hold):** $V_{\text{BH}} = V_0 \prod_{m=1}^{12} (1 + r_m)$
  2. **Kademeli Alım (DCA - Dollar Cost Averaging):** Her ay eşit $\frac{V_0}{12}$ TL alım yaparak düşüş aylarında daha fazla pay biriktirir.
  3. **Panik Yatırımcısı (Loss Aversion / FOMO):** Fonun sert düştüğü ($r_m < -\%4$) ayda korkup nakde geçer ve takip eden en yüksek tepki yükselişi ayını kaçırır ($r_{m+1} = 0$).
* **Davranışsal Kayıp Maliyeti:** $\text{Panik Faturası (TL)} = V_{\text{BH}} - V_{\text{Panik}}$.

### 4.10. Aylık Getiri Isı Haritası (Monthly Heatmap) & Tarihi Kriz Stres Testi
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`MonthlyHeatmapAndCrisisTest`)
* **Kazanma Oranı (Win Rate %):**
  $$\text{Win Rate (\%)} = \left( \frac{\text{Pozitif Getirili Ay Sayısı } (r_m > 0)}{12} \right) \times 100$$
* **Tarihi Kriz Stres Testi:** Seçilen fonun portföy dağılımı ve volatilitesine göre 4 büyük tarihsel şokta (**2018 Kur Şoku**, **Mart 2020 Pandemi Çöküşü**, **Aralık 2021 Kur Korumalı Dönüşümü**, **2023 Küresel Faiz Artışı**) yaşayacağı tahmini azami düşüş (%) ve toparlanma süresi (gün) simüle edilir.

### 4.11. SPK Kişisel Risk Profili Eşleştirici (1–7) ve TÜBİTAK 2209-A Anket Motoru
* **Dosya:** `frontend/src/app/survey/page.tsx`
* **Bölüm 1 — TÜBİTAK 2209-A 14 Soruluk Ölçek:**
  * **8 Finansal Okuryazarlık Bilgi Sorusu:** Enflasyon/reel getiri, bileşik faiz, risk-getiri takası, çeşitlendirme, yönetim ücreti (TGO), stopaj, TEFAS işleyişi ve şeffaflık kavramlarını ölçer (0–100 Bilgi Puanı).
  * **6 Likert Tipi (1–5) Güven ve Şeffaflık Algısı Sorusu:** Katılımcının bülten okuma sıklığı, portföy dağılım şeffaflığına verdiği önem ve kurumsal güven düzeyini ölçer.
* **Bölüm 2 — SPK (1–7) Kişisel Risk Profili Testi:**
  * Yatırım vadesi, gelir istikrarı, %20 düşüşteki davranışsal tepki ve likidite ihtiyacını puanlayarak kullanıcıyı **SPK 1–2 (Çok Düşük Risk)**, **SPK 3–4 (Dengeli Risk)**, **SPK 5 (Büyüme Odaklı)** veya **SPK 6–7 (Agresif Risk)** sınıfına atar ve bu sınıfa tam uyan yüksek şeffaflıklı fonları listeler.

### 4.12. Tek Tıkla Resmi PDF Fon Şeffaflık Karnesi Üretici
* **Dosya:** `frontend/src/components/AcademicModules.tsx` (`AcademicPdfReportButton`)
* **Çalışma Mantığı:** Seçilen fonun 5 kriterli Şeffaflık Skoru kırılımını, nominal/reel getirilerini, Sharpe/MaxDD metriklerini ve portföy dağılımını içeren resmi antetli bir akademik rapor penceresi oluşturur ve tarayıcının yerel vektörel PDF yazdırma (`window.print()`) motorunu tetikler.

---

## 5. 🖥️ Arayüz (UI/UX) Mimarisi: Landing Page ve Sekmeli (Tabbed) Panel Yapısı

### 5.1. SaaS Tanıtım Vitrini (Landing Page) vs. Uygulama Paneli (Dashboard) Ayrımı
* **Dosya:** `frontend/src/components/AppShell.tsx` & `frontend/src/app/page.tsx`
* **Çalışma Mekanizması:**
  * Kullanıcı `/` ana sayfasına ilk girdiğinde `viewMode === 'landing'` aktif olur ve `AppShell.tsx` içerisindeki `isLandingMode` kontrolü sayesinde **Sol Navigasyon Menüsü (Sidebar) gizlenir**.
  * Karşısına tam ekran, yüksek teknoloji FinTech tasarımına sahip **Tanıtım Vitrini (Landing Page)** çıkar. Bu vitrinde:
    1. Sinematik Hero alanı, canlı kayan veri şeridi ve **"🚀 Uygulama Paneline Giriş Yap"** / **"📊 TÜBİTAK Anketine Katıl"** CTA butonları,
    2. **"Platform Nasıl Çalışır? (3 Adımda Akıllı Fon Analizi)"** rehberi,
    3. **"💎 Türkiye'de İlk: Klasik Finans Sitelerinde Bulamayacağınız 10 Akademik Teknolojimiz"** özel vitrini (Fisher Reel Getiri, Balina Radarı, Closet Indexing $R^2$, Underwater Drawdown, Style Drift, Katılım/ESG, Pearson Korelasyon, Davranışsal Finans, Kriz Stres Testi, TÜBİTAK Laboratuvarı),
    4. 6 interaktif Bento-Grid Laboratuvar kartı ve Canlı Veritabanı İstatistik Sayaçları yer alır.
  * Kullanıcı **"Uygulama Paneline Giriş Yap"** butonuna tıkladığında veya `/dashboard`, `/analytics`, `/transparency` gibi bir alt rotaya geçtiğinde `sessionStorage.setItem("fg_view_mode", "dashboard")` kaydedilir, `window.dispatchEvent(new CustomEvent("set-view-mode", { detail: "dashboard" }))` tetiklenir ve **Sol Navigasyon Menüsü (Sidebar)** açılarak tam kapsamlı uygulama paneli devreye girer.

### 5.2. Sayfa Şişkinliğini Önleyen Sekmeli (Tabbed) ve Akordeonlu Tasarım
* Eskiden alt alta dizilerek metrelerce kaydırma (scroll) gerektiren modüller **Kompakt Sekmeli (Tabbed Workspace)** mimariye dönüştürülmüştür:
  * **Performans Analizi (`/analytics`):** Üstte özet bilgi kartları, altında **5 Sekmeli Kontrol Paneli**:
    1. `📈 1. Performans & Kıyaslama`
    2. `🔥 2. Enflasyon & Reel Getiri (Fisher)`
    3. `🌊 3. Risk, Erime & Kriz Testi`
    4. `🐋 4. Balina & Gizli İndeksleme (R²)`
    5. `🧠 5. Davranışsal Finans Simülatörü`
  * **Şeffaflık Endeksi (`/transparency`):** Üstte şeffaflık metodolojisi, altında **3 Sekmeli Kontrol Paneli**:
    1. `🏆 1. Şeffaflık Sıralaması & Puan Kırılımı`
    2. `🎯 2. Vaat vs. Fiili Portföy Sapma Denetçisi (Style Drift)`
    3. `🌿 3. Katılım (Faizsiz) & ESG Yeşil Yıkama Denetçisi`

### 5.3. Tema Yönetimi ve Döngüsel Mikro-Anket Widget'ı
* **Sol Menüye Entegre Tema Butonu (`ThemeToggle.tsx`):** Sağ üst köşedeki kalabalığı önlemek için Koyu/Açık mod anahtarı sol menünün (Sidebar) alt kontrol alanına taşınmıştır. Tercih `localStorage.getItem("theme")` üzerinde saklanır ve `document.documentElement.classList.toggle("dark")` ile anında uygulanır.
* **Döngüsel Mikro-Anket (`FloatingQuickPoll.tsx`):**
  * Sağ alt köşede yer alan tek soruluk widget, kullanıcıyı rahatsız etmemek için döngüsel bir durum makinesi (`hidden -> visible -> cooldown -> visible`) ile çalışır.
  * Admin panelinden ayarlanabilen sürelerle varsayılan olarak **8 saniye açık kalır (`quickPollOpenSec`)**, etkileşim olmazsa kendiliğinden küçülür ve **25 saniye bekledikten (`quickPollWaitSec`)** sonra tekrar nazikçe belirir. Kullanıcı oy verdiğinde sonuçları gösterir ve bir daha açılmaz.

---

## 6. 🛠️ Admin Komuta Merkezi (`/admin`) Yetenekleri

`frontend/src/components/AdminHubView.tsx` dosyasında yer alan **Admin Komuta Merkezi**, dağınık sekmeler yerine **Üstte 4 Hızlı Durum Kartı** ve **Solda 6 Ana Kategori** mimarisiyle çalışır:

### 6.1. Üst Hızlı Durum Kartları (Quick Status Bar)
1. **📈 Takip Edilen Fon Sayısı:** Veritabanındaki aktif TEFAS fon adedi ve ortalama şeffaflık skoru.
2. **📊 Geçerli TÜBİTAK Anket Sayısı:** Şüpheli/bot kayıtlardan arındırılmış net bilimsel örneklem büyüklüğü ($N$).
3. **📬 Okunmamış Mesajlar:** İletişim formundan gelen yeni bildirim sayısı.
4. **🗄️ Neon DB Kota & Senkronizasyon Durumu:** `1024 MB` kotanın ne kadarının kullanıldığı (MB ve %) ve son TEFAS senkronizasyon saati.

### 6.2. 6 Ana Yönetim Kategorisi ve İpuçları (`💡 Bu bölüm ne işe yarar?`)
1. **📁 1. Fon & Veri Yönetimi:**
   * **Tek Tıkla TEFAS Senkronizasyonu:** Tüm fonların güncel fiyat ve portföy verilerini anında çeker.
   * **🎲 Rastgele 5 Fon Keşfet & Ekle (`/api/admin/funds/add-random-five`):** 35+ popüler TEFAS fon havuzundan veritabanında olmayan 5 yeni fonu canlı verileriyle otomatik keşfedip ekler.
   * **Manuel Fon Ekleme / Düzenleme / Silme:** Fon kodu girildiğinde TEFAS'tan otomatik veri çeken akıllı form.
2. **✅ 2. TEFAS Veri Doğruluk & Kanıt Radarı:**
   * Veritabanındaki fon fiyatlarını, 1 yıllık getirileri ve portföy dağılım toplamlarını (%100 kontrolü) canlı TEFAS verileriyle kıyaslar; sapma oranını (`%0.00 Sapma`) ve doğrulama zaman damgasını **Yeşil Onay Rozeti** ile raporlar.
3. **📑 3. İçerik Merkezi (Bültenler, Kanıtlar & Sözlük):**
   * Tek bir birleşik arayüz içinde 3 alt sekme: **PDF Fon Bülteni Yükleme/Yönetimi**, **Akademik Kanıt Kartları CRUD** ve **Finansal Sözlük Terimleri CRUD**.
4. **🎓 4. TÜBİTAK Araştırma & Rapor Merkezi:**
   * Canlı katılımcı istatistikleri, **H1 / H2 / H3 Hipotez Testi Sonuç Kartları**, **Cronbach's Alpha ($\alpha$)** iç tutarlılık katsayısı, **Pearson Korelasyon Matrisi**, **Şüpheli (<8sn) Yanıtları Tek Tıkla Temizleme** butonu, **SPSS / Excel (UTF-8 BOM CSV) İndirme** ve **Resmi TÜBİTAK 2209-A Akademik Bulgular Özeti Yazdırma** araçları.
5. **📬 5. Gelen Kutusu (İletişim & Geri Bildirim):**
   * Kullanıcı mesajlarını kategori bazlı görüntüleme, okundu/okunmadı işaretleme ve silme.
6. **⚙️ 6. Site Ayarları, Güvenlik & Yedekleme:**
   * Site başlığı, üst duyuru çubuğu (Announcement Banner), **Mikro-Anket Açık Kalma (sn) / Bekleme (sn) Süreleri**, Brute-Force güvenlik logları ve **Tam Veritabanı JSON Yedekleme / Geri Yükleme**.

---

## 7. 🛡️ Siber Güvenlik ve Akademik Veri Koruma Mimarisi

TÜBİTAK 2209-A araştırmasının bilimsel geçerliliğini ve platformun siber güvenliğini korumak için `frontend/src/app/api/[...path]/route.ts` ve `vercel.json` katmanlarında **6 Katmanlı Savunma Mimarisi** uygulanmıştır:

1. **Anket Anti-Spam ve Mükerrer Oy Koruması (`voter_hash` + `localStorage`):**
   * Her katılımcının IP adresi ve tarayıcı `User-Agent` bilgisi birleştirilerek anonim bir kriptografik özet (`voter_hash`) üretilir. Aynı `voter_hash` ile gönderilen mükerrer oylar veritabanı tarafından reddedilir. Ayrıca tarayıcıda `fon_guven_survey_completed_v1` anahtarı ile ikinci kez form gönderimi engellenir.
2. **Görünmez Honeypot (Bal Küpü) Bot Tuzağı:**
   * Anket ve iletişim formlarında insan kullanıcıların görmediği (`display: none`, `tabIndex: -1`) gizli bir `website_url` alanı bulunur. Otomatik spam botları bu alanı doldurduğu anda sunucu isteği sessizce çöpe atar (`botFiltered: true`).
3. **Süre Denetimi (`< 8 Saniye` Bot Filtresi):**
   * 14 soruluk akademik bir anketin okunarak yanıtlanması insan fizyolojisi gereği en az 8–10 saniye sürer. `completion_time_sec < 8` olan tüm gönderimler otomatik olarak `is_suspicious = TRUE` bayrağıyla işaretlenir ve TÜBİTAK istatistiklerini kirletmemesi için hesaplamalardan dışlanır.
4. **Admin Brute-Force (Kaba Kuvvet) Koruması:**
   * `/api/admin/login` uç noktasında aynı IP adresinden yapılan hatalı şifre denemeleri `security_logs` ve bellek içi `LOGIN_ATTEMPTS` haritasında sayılır. **5 başarısız denemede ilgili IP adresi 15 dakika boyunca (`LOCKOUT_MS = 15 * 60 * 1000`) otomatik olarak kilitlenir** ve `HTTP 429 Too Many Requests` döner.
5. **Hız Sınırlama (Rate Limiting) ve Parametreli SQL / XSS Koruması:**
   * **Rate Limiter:** Genel API isteklerinde dakikada 180 istek (`RATE_LIMIT_MAX = 180`), veri yazma (`POST`/`PUT`/`DELETE`) işlemlerinde dakikada 25 istek (`MUTATION_RATE_LIMIT_MAX = 25`) sınırı uygulanır.
   * **SQL Injection Koruması:** Tüm PostgreSQL sorgularında metin birleştirme yerine **%100 Parametreli Sorgular (`$1, $2, $3`)** kullanılmıştır.
   * **XSS ve Payload Temizliği (`sanitizePayload`):** Gelen tüm JSON gövdeleri özyinelemeli (recursive) olarak `<script>`, `javascript:`, `onerror=` ve `onload=` vektörlerine karşı temizlenir.
6. **HTTP Güvenlik Başlıkları (`vercel.json`):**
   * Tüm yanıtlara `X-Frame-Options: DENY` (Clickjacking koruması), `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 1; mode=block`, `Referrer-Policy: strict-origin-when-cross-origin` ve `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` (HSTS) başlıkları eklenmiştir.

---

## 8. 🎓 TÜBİTAK 2209-A Jüri Savunması İçin "Soru - Cevap" Kopya Kağıdı

Jüri sunumunda veya proje değerlendirmesinde gelebilecek **en kritik 5 akademik ve teknik soru** ile bunlara verebileceğiniz **en güçlü bilimsel yanıtlar**:

---

### ❓ Soru 1: *"Piyasada TEFAS, Mynet Finans veya Fonbul gibi siteler varken bu platformun özgün bilimsel ve teknolojik katkısı (Original Value) nedir?"*
> **✅ Güçlü Yanıt:**  
> "Sayın Jüri Üyeleri, mevcut finans siteleri yatırımcıya yalnızca **ham nominal geçmiş getiriyi** gösterir; bu durum finansal okuryazarlığı düşük bireysel yatırımcıda **'Enflasyon Yanılsaması (Money Illusion)'** ve **'Zirveden Alma / Dipten Panik Satışı'** davranışsal hatalarına yol açmaktadır.  
> Projemiz ise Türkiye'de ilk kez;  
> 1. Klasik çıkarma işlemi yerine **Fisher (1930) Denklemi** ile TÜİK, ENAG ve Altın bazlı gerçek satın alma gücü değişimini ve **10 yıllık bileşik yönetim ücreti erimesini** hesaplayan,  
> 2. Fonun izahname vaadi ile fiili TEFAS dağılımı arasındaki sapmayı (**Style Drift**) ve pasif endeks kopyalamasını (**Closet Indexing - $R^2$**) denetleyen,  
> 3. **5 Kriterli Akademik Fon Şeffaflık Endeksi (0-100)** üreten **bütünleşik bir Karar Destek ve Davranışsal Finans Laboratuvarıdır.**"

---

### ❓ Soru 2: *"Fon Şeffaflık Skoru'nu (0-100) hangi bilimsel kriterlere göre hesaplıyorsunuz? Subjektif bir puanlama mı var?"*
> **✅ Güçlü Yanıt:**  
> "Kesinlikle subjektif değildir; `transparency_evaluator.py` ve `route.ts` içerisindeki deterministik algoritmamız her fonu **5 nesnel ve ölçülebilir kriter** üzerinden toplam **100 puan** ölçeğinde denetler:  
> 1. **KAP / Bülten Bildirim Düzenliliği (20 Puan):** Aylık bültenlerin zamanında ve eksiksiz yayımlanması,  
> 2. **Portföy Varlık Dağılımı Açıklığı (25 Puan):** TEFAS dağılım verilerinin şeffaflığı ve izahname hedefiyle tutarlılığı (Style Drift kontrolü),  
> 3. **Yönetim Ücreti ve Kesinti Netliği (20 Puan):** Toplam Gider Oranının (TGO) kategori ortalamasına göre makullüğü ve açık beyanı,  
> 4. **Risk ve Strateji Açıklama Kalitesi (20 Puan):** Bültenlerde sadece olumlu getirilerin değil, piyasa/faiz/kur risklerinin de dürüstçe belirtilmesi,  
> 5. **Karşılaştırma Ölçütü (Benchmark) Tutarlılığı (15 Puan):** Fonun beyan ettiği benchmark ile fiili $R^2$ / Alfa uyumunun şeffaflığı."

---

### ❓ Soru 3: *"TÜBİTAK 2209-A anket verilerinin güvenilirliğini, iç tutarlılığını ve bot/manipülasyon korumasını nasıl sağladınız?"*
> **✅ Güçlü Yanıt:**  
> "Araştırma verilerimizin bilimsel geçerliliğini korumak için 3 aşamalı bir metodoloji uyguladık:  
> 1. **Veri Güvenliği Katmanı:** Görünmez *Honeypot* bot tuzağı, *IP + User-Agent (`voter_hash`)* mükerrer oy kilidi ve **8 saniye altı (`completion_time_sec < 8`) otomatik şüpheli kayıt filtresi** ile rastgele işaretlenen bot yanıtlarını ana örneklemden izole ettik.  
> 2. **Psikometrik Güvenilirlik:** 14 soruluk ölçeğimizin (8 bilgi + 6 Likert algı sorusu) iç tutarlılığını Admin Araştırma Merkezimizde canlı olarak **Cronbach's Alpha ($\alpha$)** katsayısı ile ölçüyoruz ($\alpha > 0.70$ güvenilirlik eşiği).  
> 3. **Hipotez Testleri (H1, H2, H3):** Finansal okuryazarlık skoru ile şeffaflık talebi ve bülten okuma sıklığı arasındaki ilişkileri **Pearson Çarpım-Moment Korelasyon Katsayısı ($r$)** ile gerçek zamanlı test edip tek tıkla SPSS/Excel uyumlu UTF-8 CSV olarak dışa aktarabiliyoruz."

---

### ❓ Soru 4: *"Reel getiri ve aktif yönetim denetiminde kullandığınız matematiksel modellerin akademik dayanakları nelerdir?"*
> **✅ Güçlü Yanıt:**  
> "Platformumuzdaki tüm simülatörler doğrudan finans literatüründeki kanonik modellere dayanmaktadır:  
> * **Reel Getiri:** Irving Fisher'ın (1930) *The Theory of Interest* eserindeki $1 + r_{\text{reel}} = \frac{1 + r_{\text{net}}}{1 + \pi}$ denklemi ve GVK Geçici 67. Madde stopaj matrisi,  
> * **Aktif Yönetim ve Gizli İndeksleme Denetimi:** Michael Jensen'in (1968) **CAPM Jensen Alfası** ($\alpha = R_p - [R_f + \beta(R_m - R_f)]$) ve Cremers & Petajisto'nun (2009) *Closet Indexing* ($R^2 \ge 0.92$) literatürü,  
> * **Portföy Çeşitlendirme:** Harry Markowitz'in (1952) *Modern Portföy Teorisi (MPT)* kapsamındaki **Pearson Korelasyon Matrisi ($r_{XY}$)** ve $r > 0.80$ sahte çeşitlendirme (overlap) eşiği,  
> * **Davranışsal Finans:** Kahneman & Tversky'nin (1979) *Beklenti Teorisi (Prospect Theory)* ve *Kayıptan Kaçınma (Loss Aversion)* modelleri."

---

### ❓ Soru 5: *"Sistemin bulut mimarisi nasıl çalışıyor? Anket verileri veya yüklenen bültenler sunucu yeniden başladığında silinmiyor mu?"*
> **✅ Güçlü Yanıt:**  
> "Klasik öğrenci projelerinde kullanılan yerel SQLite veritabanları bulut sunucular (Vercel/Render) yeniden başladığında sıfırlanır. Biz bu sorunu çözmek için projemizi **Kurumsal Bulut Mimarisi (Vercel Serverless + Neon Serverless PostgreSQL)** üzerine inşa ettik.  
> * Tüm verilerimiz AWS Frankfurt (`eu-central-1`) veri merkezindeki **Neon PostgreSQL** kümesinde SSL şifreli olarak **%100 kalıcı** saklanmaktadır.  
> * `Singleton Connection Pool` (`max: 15` bağlantı) ve **5 dakikalık RAM Önbellek (`CACHE_TTL = 300s`)** mimarisiyle sunucu yükünü minimize ettik.  
> * Ayrıca `vercel.json` üzerindeki **Otomatik Cron Job (`0 6 * * 1-5`)** sayesinde sistem hafta içi her sabah 09:00'da insan müdahalesine gerek kalmadan TEFAS verilerini otomatik senkronize etmektedir."
