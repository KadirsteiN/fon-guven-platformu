/**
 * Kullanıcıya açık metinlerde (DB'den gelen yasal metinler, duyuru, marka alt başlığı vb.)
 * proje/destek ifadelerini nötr "Yatırımcı Araştırması" diline çevirir.
 * Veritabanı kayıtları ve anahtar adları (ör. legal_tubitak_consent) DEĞİŞTİRİLMEZ;
 * yalnızca ekranda gösterilen metin dönüştürülür.
 */
export function sanitizePublicText(input: unknown): string {
  let s = String(input ?? "");
  const rules: Array<[RegExp, string]> = [
    [
      /T[ÜU]B[İI]TAK\s*2209-?A\s+[ÜU]niversite\s+[ÖO][ğg]rencileri\s+Ara[şs]t[ıi]rma\s+Projeleri\s+Destekleme\s+Program[ıi]/gi,
      "Yatırımcı Araştırması",
    ],
    [
      /T[ÜU]B[İI]TAK\s*2209-?A\s+(akademik\s+)?ara[şs]t[ıi]rma\s+projesi/gi,
      "yatırımcı araştırması",
    ],
    [
      /T[ÜU]B[İI]TAK\s*2209-?A\s+proje\s+sonu[çc]\s+raporu/gi,
      "araştırma sonuç raporu",
    ],
    [/T[ÜU]B[İI]TAK\s*2209-?A\s+Ara[şs]t[ıi]rma\s+Platformu/gi, "Yatırımcı Araştırma Platformu"],
    [/T[ÜU]B[İI]TAK\s*2209-?A/gi, "Yatırımcı Araştırması"],
    [/T[ÜU]B[İI]TAK/gi, "Araştırma"],
    [/\bK-2209-/g, "K-"],
    [/\b2209-?A\b/gi, "Araştırma"],
    [/proje\s+ba[şs]vurusu/gi, "araştırma"],
    [/fon\s+deste[ğg]i/gi, "araştırma kapsamı"],
  ];
  for (const [re, rep] of rules) s = s.replace(re, rep);
  return s;
}
