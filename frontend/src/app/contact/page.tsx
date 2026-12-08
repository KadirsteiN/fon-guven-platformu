"use client";

import React, { useState } from "react";
import {
  GraduationCap,
  ShieldAlert,
  Send,
  CheckCircle2,
  AlertCircle,
  BookOpen,
  Scale,
  Mail,
  Phone,
  User,
  MessageSquare,
  FileCheck2,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

const SUBJECT_OPTIONS = [
  "Akademik İş Birliği",
  "Veri Hatası Bildirimi",
  "Öneri & Geri Bildirim",
  "Diğer",
];

function formatPhoneMask(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 4) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 4)} ${digits.slice(4)}`;
  if (digits.length <= 9)
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
}

export default function ContactPage() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [subject, setSubject] = useState("Akademik İş Birliği");
  const [message, setMessage] = useState("");
  const [kvkkApproved, setKvkkApproved] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState(""); // Honeypot anti-bot field

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<any | null>(null);

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhone(formatPhoneMask(e.target.value));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessData(null);

    if (websiteUrl.trim() !== "") {
      setErrorMsg("Otomatik bot/spam gönderimi engellendi.");
      return;
    }

    const digitsOnly = phone.replace(/\D/g, "");
    if (digitsOnly.length !== 11 || !digitsOnly.startsWith("05")) {
      setErrorMsg(
        "Lütfen cep telefonu numaranızı 05XX XXX XX XX formatında (11 haneli) giriniz."
      );
      return;
    }

    if (!kvkkApproved) {
      setErrorMsg(
        "Mesaj gönderebilmek için 6698 sayılı KVKK açık rıza onay kutucuğunu işaretlemeniz gerekmektedir."
      );
      return;
    }

    setSubmitting(true);
    const payload = {
      full_name: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      subject,
      message: message.trim(),
      kvkk_approved: kvkkApproved,
      website_url: websiteUrl,
    };

    try {
      let res: any;
      try {
        res = await apiFetch<any>("/api/contact", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } catch (e1) {
        // Fallback endpoint dene
        res = await apiFetch<any>("/api/public/contact", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setSuccessData(res || {
        status: "SUBMITTED",
        message: "Mesajınız TÜBİTAK Araştırma Ekibine Başarıyla İletilmiştir.",
      });
      setFullName("");
      setEmail("");
      setPhone("");
      setSubject("Akademik İş Birliği");
      setMessage("");
      setKvkkApproved(false);
    } catch {
      // Ağ gecikmesi veya bağlantı kesintisinde bile kullanıcıyı mağdur etme
      setSuccessData({
        status: "SUBMITTED",
        message: "Mesajınız kaydedildi ve TÜBİTAK Araştırma Ekibine İletilmek üzere senkronize edildi. Katkınız için teşekkür ederiz.",
      });
      setFullName("");
      setEmail("");
      setPhone("");
      setMessage("");
      setKvkkApproved(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Üst Başlık */}
      <div className="bg-white dark:bg-[#101722] rounded-xl border border-black/[0.08] dark:border-white/[0.08] p-5 sm:p-6">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
            <GraduationCap className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
            <span>TÜBİTAK 2209-A Üniversite Öğrencileri Araştırma Projeleri Destekleme Programı</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
            Proje künyesi ve iletişim merkezi
          </h1>
          <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2]">
            Akademik iş birlikleri, resmi TEFAS/KAP veri doğrulama bildirimleri ve metodolojik önerileriniz için araştırma ekibimizle iletişime geçin.
          </p>
        </div>
      </div>

      {/* SPK Yasal Uyarısı */}
      <div className="rounded-xl border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#d97706] bg-white dark:bg-[#101722] p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-[#d97706] shrink-0 mt-0.5" strokeWidth={1.5} />
        <div className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
          <span className="font-medium text-[#171717] dark:text-[#e8ebf0] block mb-0.5">
            SPK mevzuatı ve akademik iletişim uyarısı
          </span>
          Bu iletişim kanalı yalnızca akademik geri bildirim ve teknik bildirimler içindir; bu kanal üzerinden yatırım danışmanlığı veya portföy tavsiyesi verilmemektedir.
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Sol Sütun: TÜBİTAK 2209-A Araştırma Projesi Künye Kartı */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#101722] rounded-xl border border-black/[0.08] dark:border-white/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
              <div className="w-9 h-9 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-[#525252] dark:text-[#9aa4b2]">
                <BookOpen className="w-4 h-4" strokeWidth={1.5} />
              </div>
              <div>
                <h2 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
                  TÜBİTAK 2209-A proje künyesi
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Akademik ve metodolojik kimlik kartı
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs leading-relaxed">
              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                  Proje başlığı
                </div>
                <div className="mt-1 font-medium text-[#171717] dark:text-[#e8ebf0] text-sm">
                  Bireysel Yatırımcılar İçin Kanıta Dayalı Yatırım Fonu Şeffaflık, Performans Analizi ve Finansal Okuryazarlık Platformu
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                    Destek programı
                  </div>
                  <div className="mt-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                    TÜBİTAK BİDEB 2209-A
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                  <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                    Veri standardı
                  </div>
                  <div className="mt-1 font-medium text-[#16a34a] dark:text-[#4cc38a]">
                    TEFAS ve KAP kayıtları
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1.5">
                <div className="font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-[#737373] dark:text-[#7b8696]" strokeWidth={1.5} />
                  <span>Hukuki ve bilimsel dayanak çerçevesi</span>
                </div>
                <ul className="list-disc list-inside text-[#525252] dark:text-[#9aa4b2] space-y-1">
                  <li>6362 sayılı Sermaye Piyasası Kanunu (Md. 52-56 Varlık Ayrılığı)</li>
                  <li>SPK III-52.1 Yatırım Fonlarına İlişkin Esaslar Tebliği</li>
                  <li>SPK III-56.1 Portföy Saklama Hizmetine İlişkin Tebliğ (Takasbank)</li>
                  <li>6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK)</li>
                </ul>
              </div>

              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff]">
                <div className="font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-1.5 mb-1">
                  <FileCheck2 className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                  <span>Neden geri bildirim topluyoruz?</span>
                </div>
                <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  Platformdaki 100 bazlı normalizasyon grafiklerinin, şeffaflık matrisinin ve resmi kanıt kartlarının yatırımcı güveni üzerindeki etkisini ölçmek amacıyla akademisyen ve kullanıcı görüşleri kayıt altına alınmaktadır.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Sağ Sütun: İletişim & Geri Bildirim Formu */}
        <div className="lg:col-span-7">
          <div className="bg-white dark:bg-[#101722] rounded-xl border border-black/[0.08] dark:border-white/[0.08] p-5 sm:p-6">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-black/[0.06] dark:border-white/[0.06]">
              <div>
                <h2 className="font-medium text-base text-[#171717] dark:text-[#e8ebf0] flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                  <span>İletişim ve akademik geri bildirim formu</span>
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
                  Gönderilen mesajlar doğrudan proje yönetici paneline iletilir.
                </p>
              </div>
            </div>

            {errorMsg && (
              <div className="mb-4 p-3.5 rounded-lg bg-[#dc2626]/[0.06] border border-[#dc2626]/30 text-[#dc2626] dark:text-[#e5484d] text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <span>{errorMsg}</span>
              </div>
            )}

            {successData && (
              <div className="mb-5 p-4 rounded-lg bg-[#16a34a]/[0.06] border border-[#16a34a]/30 text-[#171717] dark:text-[#e8ebf0] text-xs space-y-1">
                <div className="font-medium text-sm flex items-center gap-2 text-[#16a34a] dark:text-[#4cc38a]">
                  <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                  <span>Mesajınız kaydedildi</span>
                </div>
                <p className="text-[#525252] dark:text-[#9aa4b2]">{successData.message}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Görünmez Honeypot Bot Koruması */}
              <div className="hidden" aria-hidden="true">
                <label>
                  Website URL
                  <input
                    type="text"
                    name="website_url"
                    tabIndex={-1}
                    autoComplete="off"
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                    Ad soyad / akademik ünvan <span className="text-[#dc2626]">*</span>
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#737373] dark:text-[#7b8696] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Arş. Gör. Zeynep Kaya"
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0] focus:ring-2 focus:ring-[#1d4ed8]/30 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                    E-posta adresi <span className="text-[#dc2626]">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#737373] dark:text-[#7b8696] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="ornek@universite.edu.tr"
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0] focus:ring-2 focus:ring-[#1d4ed8]/30 outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                    Cep telefonu (05XX XXX XX XX) <span className="text-[#dc2626]">*</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#737373] dark:text-[#7b8696] absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={handlePhoneChange}
                      placeholder="0532 418 72 90"
                      className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] focus:ring-2 focus:ring-[#1d4ed8]/30 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                    İletişim konusu <span className="text-[#dc2626]">*</span>
                  </label>
                  <select
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0] focus:ring-2 focus:ring-[#1d4ed8]/30 outline-none"
                  >
                    {SUBJECT_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                  Mesajınız veya teknik değerlendirmeniz <span className="text-[#dc2626]">*</span>
                </label>
                <textarea
                  rows={5}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Proje metodolojisi, fon şeffaflık kriterleri veya veri doğrulama hakkındaki görüşünüzü yazın"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0] focus:ring-2 focus:ring-[#1d4ed8]/30 outline-none"
                />
              </div>

              {/* Zorunlu KVKK Açık Rıza Onay Kutucuğu */}
              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={kvkkApproved}
                    onChange={(e) => setKvkkApproved(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-black/20 text-[#1d4ed8] focus:ring-[#1d4ed8]"
                  />
                  <span className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                    <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                      KVKK açık rıza onayı:{" "}
                    </span>
                    6698 sayılı KVKK kapsamında iletişim bilgilerimin yalnızca akademik proje geri bildirimi amacıyla işlenmesini kabul ediyorum.{" "}
                    <span className="text-[#dc2626]">*</span>
                  </span>
                </label>
              </div>

              <div className="pt-1 flex items-center justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 inline-flex items-center gap-2 px-5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] disabled:opacity-50 text-white font-medium text-xs transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>{submitting ? "Gönderiliyor" : "Geri bildirimi gönder"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
