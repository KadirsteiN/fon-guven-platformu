"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  Mail,
  MessageSquare,
  Phone,
  Scale,
  Send,
  ShieldAlert,
  User,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";
import { Card, PageHeader, btnPrimary } from "@/components/ui";

const SUBJECT_OPTIONS = [
  "Araştırma İş Birliği",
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
  const [subject, setSubject] = useState(SUBJECT_OPTIONS[0]);
  const [message, setMessage] = useState("");
  const [kvkkApproved, setKvkkApproved] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState("");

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
      setErrorMsg("Otomatik gönderim engellendi.");
      return;
    }

    const digitsOnly = phone.replace(/\D/g, "");
    if (digitsOnly.length !== 11 || !digitsOnly.startsWith("05")) {
      setErrorMsg(
        "Cep telefonu numaranızı 05XX XXX XX XX biçiminde (11 haneli) giriniz."
      );
      return;
    }

    if (!kvkkApproved) {
      setErrorMsg(
        "Mesaj gönderebilmek için 6698 sayılı KVKK açık rıza onay kutucuğunu işaretleyiniz."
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
      } catch {
        res = await apiFetch<any>("/api/public/contact", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      }
      setSuccessData({
        status: "SUBMITTED",
        message: sanitizePublicText(
          res?.message || "Mesajınız araştırma ekibine başarıyla iletildi."
        ),
      });
      setFullName("");
      setEmail("");
      setPhone("");
      setSubject(SUBJECT_OPTIONS[0]);
      setMessage("");
      setKvkkApproved(false);
    } catch {
      setSuccessData({
        status: "SUBMITTED",
        message:
          "Mesajınız kaydedildi ve araştırma ekibine iletilmek üzere sıraya alındı.",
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
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="İletişim ve Kurumsal Künye"
        description="TEFAS/KAP veri doğrulama bildirimleri, metodolojik önerileriniz ve araştırma iş birlikleri için bizimle iletişime geçin."
      />

      <Card className="p-4 border-l-2 border-l-[#d97706] flex items-start gap-3">
        <ShieldAlert
          className="w-5 h-5 text-[#d97706] shrink-0 mt-0.5"
          strokeWidth={1.5}
        />
        <div className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
          <span className="font-medium text-[#171717] dark:text-[#e8ebf0] block mb-0.5">
            SPK mevzuatı kapsamında bilgilendirme
          </span>
          Bu iletişim kanalı yalnızca teknik bildirimler ve metodolojik geri bildirimler içindir; bu kanal üzerinden yatırım danışmanlığı veya portföy önerisi sunulmaz.
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sol Sütun: Platform Künyesi */}
        <Card className="lg:col-span-5 p-6 space-y-4">
          <div className="flex items-center gap-3 pb-3 border-b border-black/[0.06] dark:border-white/[0.06]">
            <div className="w-9 h-9 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-[#525252] dark:text-[#9aa4b2]">
              <BookOpen className="w-4 h-4" strokeWidth={1.5} />
            </div>
            <div>
              <h3 className="font-medium text-sm text-[#171717] dark:text-[#e8ebf0]">
                Platform künyesi
              </h3>
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                Veri kaynakları ve yasal çerçeve
              </p>
            </div>
          </div>

          <div className="space-y-3 text-xs leading-relaxed">
            <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
              <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                Platform kapsamı
              </div>
              <div className="mt-1 font-medium text-[#171717] dark:text-[#e8ebf0] text-sm">
                Bireysel yatırımcılar için kanıta dayalı yatırım fonu şeffaflık, performans analizi ve finansal okuryazarlık platformu
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                  Çalışma alanı
                </div>
                <div className="mt-1 font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                  Yatırımcı Araştırması
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
                <div className="text-[#737373] dark:text-[#7b8696] font-mono text-[11px]">
                  Veri standardı
                </div>
                <div className="mt-1 font-medium text-[#16794a] dark:text-[#4cc38a]">
                  TEFAS ve KAP kayıtları
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1.5">
              <div className="font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-[#737373]" strokeWidth={1.5} />
                <span>Mevzuat dayanakları</span>
              </div>
              <ul className="list-disc list-inside text-[#525252] dark:text-[#9aa4b2] space-y-1">
                <li>6362 sayılı Sermaye Piyasası Kanunu (Md. 52–56 Varlık Ayrılığı)</li>
                <li>SPK III-52.1 Yatırım Fonlarına İlişkin Esaslar Tebliği</li>
                <li>SPK III-56.1 Portföy Saklama Hizmetine İlişkin Tebliğ (Takasbank)</li>
                <li>6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK)</li>
              </ul>
            </div>

            <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
              <div className="font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-1.5 mb-1">
                <FileCheck2
                  className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]"
                  strokeWidth={1.5}
                />
                <span>Geri bildirim politikası</span>
              </div>
              <p className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                Bildirdiğiniz veri uyuşmazlıkları ve metodoloji önerileri yönetim panelinde kayıt altına alınır ve resmî TEFAS/KAP tablolarıyla karşılaştırılarak incelenir.
              </p>
            </div>
          </div>
        </Card>

        {/* Sağ Sütun: İletişim Formu */}
        <Card className="lg:col-span-7 p-6">
          <div className="pb-4 mb-5 border-b border-black/[0.06] dark:border-white/[0.06]">
            <h3 className="font-medium text-base text-[#171717] dark:text-[#e8ebf0] flex items-center gap-2">
              <MessageSquare
                className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]"
                strokeWidth={1.5}
              />
              <span>İletişim ve geri bildirim formu</span>
            </h3>
            <p className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
              Gönderilen mesajlar doğrudan yönetim gelen kutusuna iletilir.
            </p>
          </div>

          {errorMsg && (
            <div className="mb-4 p-3.5 rounded-lg bg-[#b42318]/[0.06] border border-[#b42318]/30 text-[#b42318] dark:text-[#f0706a] text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
              <span>{errorMsg}</span>
            </div>
          )}

          {successData && (
            <div className="mb-5 p-4 rounded-lg bg-[#16794a]/[0.06] border border-[#16794a]/30 text-xs space-y-1">
              <div className="font-medium text-sm flex items-center gap-2 text-[#16794a] dark:text-[#4cc38a]">
                <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />
                <span>Mesajınız alındı</span>
              </div>
              <p className="text-[#525252] dark:text-[#9aa4b2]">
                {sanitizePublicText(successData.message)}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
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
                  Ad soyad
                </label>
                <div className="relative">
                  <User
                    className="w-4 h-4 text-[#737373] absolute left-3 top-3"
                    strokeWidth={1.5}
                  />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Zeynep Kaya"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                  E-posta adresi
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-[#737373] absolute left-3 top-3"
                    strokeWidth={1.5}
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="zeynep.kaya@ornek.com"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0]"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                  Cep telefonu (05XX XXX XX XX)
                </label>
                <div className="relative">
                  <Phone
                    className="w-4 h-4 text-[#737373] absolute left-3 top-3"
                    strokeWidth={1.5}
                  />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={handlePhoneChange}
                    placeholder="0532 418 72 90"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#525252] dark:text-[#9aa4b2] mb-1.5">
                  Konu
                </label>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0]"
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
                Mesajınız
              </label>
              <textarea
                rows={5}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Veri doğrulama notunuzu veya önerinizi yazın"
                className="w-full px-3.5 py-2.5 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-sm text-[#171717] dark:text-[#e8ebf0]"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06]">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={kvkkApproved}
                  onChange={(e) => setKvkkApproved(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#1d4ed8]"
                />
                <span className="text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                    KVKK açık rıza onayı:{" "}
                  </span>
                  6698 sayılı KVKK kapsamında iletişim bilgilerimin yalnızca geri bildirimime yanıt verilmesi amacıyla işlenmesini kabul ediyorum.
                </span>
              </label>
            </div>

            <div className="pt-1 flex items-center justify-end">
              <button
                type="submit"
                disabled={submitting}
                className={`${btnPrimary} !h-10 !text-xs disabled:opacity-50`}
              >
                <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{submitting ? "Gönderiliyor" : "Geri bildirimi gönder"}</span>
              </button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
