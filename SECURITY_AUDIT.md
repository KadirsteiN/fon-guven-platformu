# Fon Güven Platformu — Siber Güvenlik Denetim ve Sertleştirme Raporu (OWASP Top 10)

**Denetim Tarihi:** 2026-12-17  
**Kapsam:** `frontend/` (Next.js App Router + Route Handlers), `backend/main.py` (FastAPI), veritabanı sorgu katmanı, kimlik doğrulama, CORS/CSRF, HTTP güvenlik başlıkları ve bağımlılık taraması.

---

## 1. Bulunan Riskler ve Durum Özeti

| Seviye | Bulgu | Etki Alanı | Durum |
|---|---|---|---|
| **Kritik** | `next@14.2.15` & `postcss` bağımlılık zafiyetleri (`npm audit`) | `frontend/package.json` | **Kırıcı değişiklik — Bilinçli olarak bırakıldı** (`next@16.5.2` major sürüm gerektirdiği için dokunulmadı) |
| **Kritik** | Kaynak kodda hardcoded veritabanı bağlantı dizesi ve varsayılan yönetici parolası/token fallback'leri | `frontend/src/lib/db.ts`, `route.ts`, `backend/*.py` | **Kısmen Sertleştirildi / Operasyonel Aksiyon** (Mevcut çalışan bağlantıyı bozmamak için fallback korundu; prod ortamında Vercel env tanımlıysa şifre/token/DB credential döndürülmeli) |
| **Yüksek** | Yönetim CSV/yedek indirmelerinde `?token=` query string üzerinden token sızıntısı + `urlToken` kabulü | `route.ts`, `AdminHubView.tsx` | **Kapatıldı** (`Authorization: Bearer` header + `HttpOnly` cookie `fg_admin_session` kullanılıyor; `?token=` kaldırıldı) |
| **Yüksek** | `/api/cron/daily-sync` ve `/api/system/health-detail` uçlarında yetki kontrolü eksikliği | `frontend/src/app/api/[...path]/route.ts` | **Kapatıldı** (`isCronAuthorized` ve `isAuthorizedAdmin` koruması eklendi) |
| **Yüksek** | Parola ve admin token kontrollerinde zamanlama saldırısı (`===` / `!=`) riski | `route.ts`, `backend/main.py` | **Kapatıldı** (`crypto.timingSafeEqual` + SHA-256 ve Python `hmac.compare_digest` ile değiştirildi) |
| **Yüksek** | HTML/PDF rapor penceresinde `win.document.write(...)` ile olası DOM XSS | `frontend/src/components/AcademicModules.tsx` | **Kapatıldı** (`escHtml()` HTML escaping + `win.opener = null` + `noopener,noreferrer`) |
| **Yüksek** | `backend/main.py` üzerinde wildcard CORS (`allow_origins=["*"]`, `allow_origin_regex=".*"`) | `backend/main.py` | **Kapatıldı** (`ALLOWED_ORIGINS` env tabanlı açık izin listesi uygulandı) |
| **Orta** | State-değiştiren API uçlarında CSRF Origin/Host ve `Sec-Fetch-Site` kontrolü eksikliği | `frontend/src/lib/security.ts`, `route.ts` | **Kapatıldı** (`isAllowedOrigin(req)` ile cross-site mutasyonlar `403` ile engelleniyor) |
| **Orta** | JSON gövde boyutu sınırı olmaması (bellek şişirme / DoS riski) ve tüm yazma uçlarında kapsamlı rate-limit eksikliği | `frontend/src/lib/rateLimit.ts`, `route.ts` | **Kapatıldı** (`readJsonBodyLimited` 64 KB / 2.5 MB sınırları ve 5 ayrı bucket için IP rate limiter + `Retry-After`) |
| **Orta** | Bilinmeyen rastgele fon kodlarıyla herkese açık GET uçlarından DB şişirme (`ensureFundInNeon`) + sıkı girdi/ID/tarih doğrulaması eksikliği | `route.ts`, `TrustCenterView.tsx` | **Kapatıldı** (`isValidFundCode`, `isValidIsoDate`, tam sayı ID doğrulaması, `allowCreateUnknown` ayrımı, `isSafeHttpUrl`) |
| **Orta** | CSV dışa aktarımlarında CSV Formula Injection (`=`, `+`, `-`, `@`) riski | `route.ts` | **Kapatıldı** (`escapeCsvCell()` eklendi) |
| **Orta** | `Content-Security-Policy` eksikliği ve `X-Powered-By` bilgi sızıntısı | `frontend/next.config.mjs` | **Kapatıldı** (`CSP`, `poweredByHeader: false`, güçlendirilmiş `Permissions-Policy`) |
| **Orta** | Logo yüklemede SVG (potansiyel script içeren SVG) ve MIME kontrolü eksikliği | `route.ts` | **Kapatıldı** (Yalnızca `PNG`, `JPEG`, `WEBP`, `GIF` ve güvenli `http/https` URL izinli) |
| **Düşük** | Hata (`catch`) bloklarında `err?.message` ile sunucu detaylarının istemciye dönmesi ve `voter_hash` içinde ham IP saklanması | `route.ts` | **Kapatıldı** (Genel hata mesajı döndürülüyor; `clientIp` tek yönlü SHA-256 `hashForPrivacy()` ile anonimleştiriliyor) |

---

## 2. Uygulanan Savunma Katmanları

1. **Kimlik Doğrulama & Oturum Sertleştirme:**
   - [security.ts](frontend/src/lib/security.ts): `safeSecretEqual()` (SHA-256 + `crypto.timingSafeEqual`).
   - `/api/admin/login`: `12` saatlik `HttpOnly`, `SameSite=Lax`, prod ortamında `Secure` cookie (`fg_admin_session`) ve `/api/admin/logout` çerez temizleme ucu eklendi.
   - URL query üzerinden `?token=` geçişi tamamen kapatıldı; `AdminHubView.tsx` içindeki CSV/yedek indirmeleri `Authorization: Bearer` başlığı ile `Blob` indirmeye geçirildi.
   - Mevcut 5 hatalı denemede 15 dakikalık brute-force IP kilidi korundu ve üzerine `auth_login` (10 istek/dk) rate limit eklendi.

2. **Kapsamlı Rate Limiting & Payload Sınırları:**
   - [rateLimit.ts](frontend/src/lib/rateLimit.ts): `auth_login` (10/dk), `public_write` (20/dk), `telemetry` (90/dk), `admin_write` (60/dk), `general_read` (180/dk) kovaları ve bellek sızıntısını önlemek için 5000 kayıt üst sınırı.
   - `readJsonBodyLimited()`: Public JSON istekleri `64 KB`, admin dosya/yedekleme istekleri `2.5 MB` ile sınırlandırıldı.

3. **SQLi, Girdi Doğrulama & DB Koruması:**
   - Tüm PostgreSQL sorgularının `$1, $2, ...` parametreli çalıştığı doğrulandı (`route.ts` içinde string birleştirmeli SQL enjeksiyonu bulunmadı).
   - Fon kodları `^[A-Z0-9]{2,6}$`, tarihler `YYYY-MM-DD`, tablo ID'leri pozitif tam sayı, dizi uzunlukları (`fund_codes <= 65`, `allocations <= 25`), metin alanları uzunluk üst sınırlarıyla doğrulanıyor.
   - `ensureFundInNeon(..., allowCreateUnknown)` yalnızca admin uçları ve rate-limitli `/api/funds/fetch` için yeni kod üretebilir; herkese açık `GET` uçları rastgele kodlarla veritabanını şişiremez.

4. **XSS, URL & CSV Güvenliği:**
   - `AcademicModules.tsx` PDF karne çıktısında tüm dinamik alanlar `escHtml()` ile kaçışlanıyor, pencere `noopener,noreferrer` ve `win.opener = null` ile açılıyor.
   - `TrustCenterView.tsx` ve `AdminHubView.tsx` dış bağlantıları `https?://` protokol kontrolünden geçiyor ve `rel="noopener noreferrer"` taşıyor.
   - Tüm CSV dışa aktarımları `escapeCsvCell()` ile formül enjeksiyonuna karşı korunuyor.

5. **HTTP Güvenlik Başlıkları (`frontend/next.config.mjs`):**
   - `poweredByHeader: false`
   - `X-Frame-Options: DENY`
   - `X-Content-Type-Options: nosniff`
   - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
   - `Referrer-Policy: strict-origin-when-cross-origin`
   - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`
   - `Content-Security-Policy` (grafikler, Tailwind, Google Fonts/self ve Base64 görsellerle tam uyumlu).

---

## 3. Bilinçli Olarak Dokunulmayan (Kırıcı / Operasyonel) Maddeler

1. **`next@14.2.15` → `next@16.5.2` Major Sürüm Güncellemesi:**
   - `npm audit --omit=dev` çıktısı `2 vulnerabilities (1 high, 1 critical)` (`next` ve `next` içindeki `postcss`) bildirmiştir; yama yalnızca `npm audit fix --force` ile `next@16.5.2` kırıcı sürüm yükseltmesiyle mevcuttur. Mevcut Next.js 14 App Router mimarisini bozmamak için dokunulmamıştır.
2. **Hardcoded Fallback Değerlerin Rotasyonu (Operasyonel Tavsiye):**
   - Mevcut canlı Neon PostgreSQL bağlantısını ve admin girişini kesintiye uğratmamak için koddaki fallback'lere dokunulmamıştır. Vercel Project Settings → Environment Variables altında güçlü `ADMIN_PASSWORD`, `ADMIN_SECRET_TOKEN`, `CRON_SECRET` ve `DATABASE_URL` tanımlanıp ardından Neon DB parolasının rotasyonu önerilir.
