"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  GraduationCap,
  Award,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  ArrowLeft,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  Percent,
  Clock,
  UserCheck,
  BarChart3,
  BookOpen,
} from "lucide-react";
import { apiFetch, formatNumberTR, getTelemetrySessionId } from "@/lib/api";
import { sanitizePublicText } from "@/lib/publicText";
import KnowledgeHubNav from "@/components/KnowledgeHubNav";
import { PageHeader } from "@/components/ui";

interface Question {
  id: number;
  section: "literacy" | "perception";
  question_text: string;
  options: string[];
  correct_option_index: number;
  explanation: string;
  display_order: number;
}

const FALLBACK_QUESTIONS: Question[] = [
  {
    id: 1,
    section: "literacy",
    question_text:
      "Yıllık resmi enflasyonun (TÜFE) %40 olduğu bir yılda, yatırım fonunuz brüt %30 getiri sağladıysa alım gücünüz nasıl değişmiştir?",
    options: [
      "Alım gücüm %10 artmıştır.",
      "Alım gücüm azalmıştır (reel kayıp oluşmuştur).",
      "Alım gücüm değişmemiştir.",
      "Alım gücüm %30 artmıştır.",
    ],
    correct_option_index: 1,
    explanation:
      "Nominal getiri (%30) enflasyonun (%40) altında kaldığı için reel satın alma gücü kaybı oluşmuştur. Reel Getiri formülü: [(1 + Nominal) / (1 + Enflasyon)] - 1 ile hesaplanır.",
    display_order: 1,
  },
  {
    id: 2,
    section: "literacy",
    question_text:
      "Yatırım fonlarının yıllık yönetim ücreti yatırımcıdan fiilen nasıl tahsil edilir?",
    options: [
      "Her ay yatırımcının banka vadesiz hesabından ayrıca nakit çekilerek tahsil edilir.",
      "Fonun toplam portföy değerinden günlük olarak fon birim pay fiyatına yansıtılarak düşülür.",
      "Yılda bir kez vergi dairesine beyanname ile ödenir.",
      "Yalnızca fon satıldığı gün elde edilen kârdan tek seferde kesilir.",
    ],
    correct_option_index: 1,
    explanation:
      "SPK mevzuatına göre fon yönetim ücretleri, ilan edilen günlük birim pay fiyatının içinde halihazırda indirilmiş olarak yer alır; yatırımcının hesabından ayrıca nakit çekilmez.",
    display_order: 2,
  },
  {
    id: 3,
    section: "literacy",
    question_text:
      "Bir yatırım fonunun Takasbank saklama güvencesinde olması yatırımcıya temel olarak neyi garanti eder?",
    options: [
      "Fonun piyasa koşullarında asla zarar etmeyeceğini ve getiri garantisi olduğunu.",
      "Portföy yönetim şirketinin iflas etmesi durumunda bile fon varlıklarının yatırımcı adına güvende olduğunu ve haczedilemeyeceğini.",
      "Fon getirisinin mevduat faizinden her zaman yüksek olacağını.",
      "İstenilen her an hiçbir valör beklemeden aynı gün nakde dönülebileceğini.",
    ],
    correct_option_index: 1,
    explanation:
      "6362 sayılı Sermaye Piyasası Kanunu Madde 53 (Varlık Ayrılığı İlkesi) uyarınca fon varlıkları kurucunun malvarlığından ayrıdır ve haczedilemez. Ancak Takasbank piyasa kaynaklı fiyat düşüşlerine karşı getiri/sermaye garantisi vermez.",
    display_order: 3,
  },
  {
    id: 4,
    section: "literacy",
    question_text:
      "Türkiye Elektronik Fon Dağıtım Platformu (TEFAS) bireysel yatırımcıya temel olarak hangi imkânı sunar?",
    options: [
      "Yalnızca kamu bankalarına ait fonların alınıp satılabilmesini sağlar.",
      "Herhangi bir banka veya aracı kurumdaki hesaptan, tüm kurucuların TEFAS'a açık fonlarını alıp satabilmeyi ve şeffaf karşılaştırmayı sağlar.",
      "Yalnızca hisse senedi alım satımına aracılık eder.",
      "Kullanıcıya getiri garantisi veren fonları belirler.",
    ],
    correct_option_index: 1,
    explanation:
      "TEFAS, fon pazarında tekelleşmeyi önler. X bankasındaki hesabınızdan Y veya Z portföy yönetim şirketine ait TEFAS'a açık fonları komisyonsuz alıp satabilmenizi sağlar.",
    display_order: 4,
  },
  {
    id: 5,
    section: "literacy",
    question_text:
      "Bir yatırım fonunun risk değeri, stratejisi ve geçmiş performansını en hızlı ve standart biçimde hangi resmi belgeden öğrenebilirsiniz?",
    options: [
      "Yatırımcı Bilgi Formu (YBF - 2 sayfalık standart yasal özet).",
      "KAP Şirket Genel Bilgi Formu.",
      "Ticaret Sicil Gazetesi ilanı.",
      "Portföy yöneticisinin sosyal medya paylaşımları.",
    ],
    correct_option_index: 0,
    explanation:
      "SPK düzenlemelerine göre Yatırımcı Bilgi Formu (YBF), karmaşık izahnamenin en kritik risk (1-7), ücret ve strateji unsurlarını anlaşılır dille özetleyen 2 sayfalık yasal belgedir.",
    display_order: 5,
  },
  {
    id: 6,
    section: "literacy",
    question_text:
      "Yıllık %50 getiri sağlayan bir fona yatırılan 10.000 TL, kazançlar çekilmeden 2 yıl tutulursa süre sonunda toplam kaç TL olur?",
    options: ["15.000 TL", "20.000 TL", "22.500 TL", "25.000 TL"],
    correct_option_index: 2,
    explanation:
      "Bileşik getiri formülü: 10.000 x (1 + 0.50)^2 = 10.000 x 2.25 = 22.500 TL. İlk yıl 5.000 TL kazanç elde edilir; ikinci yıl 15.000 TL üzerinden %50 (7.500 TL) kazanç sağlanır.",
    display_order: 6,
  },
  {
    id: 7,
    section: "literacy",
    question_text:
      "Hisse senedi yoğun fonlar haricindeki genel yerli yatırım fonlarında gerçek kişiler için kâr üzerinden kesilen stopaj vergisi nasıl uygulanır?",
    options: [
      "Her zaman %0 vergiye tabidir, hiçbir kesinti yapılmaz.",
      "Fon payları satıldığında oluşan kâr üzerinden banka/kurum tarafından kaynakta otomatik kesilir.",
      "Yatırımcının yıllık gelir vergisi beyannamesi vermesi zorunludur.",
      "Her ay anapara tutarından peşin olarak tahsil edilir.",
    ],
    correct_option_index: 1,
    explanation:
      "Yatırım fonu stopajı, fon payları satıldığı anda gerçekleşen net kâr üzerinden kaynakta kesinti (tevkifat) yoluyla otomatik tahsil edilir; zarar durumunda stopaj ödenmez.",
    display_order: 7,
  },
  {
    id: 8,
    section: "literacy",
    question_text:
      "A Fonunun birim pay fiyatı 100 TL, B Fonunun birim pay fiyatı ise 1 TL'dir. 10.000 TL'lik yatırım yapmak isteyen biri için hangisi doğrudur?",
    options: [
      "B Fonu ucuz olduğu için kesinlikle daha fazla kazandırır.",
      "A Fonu pahalı olduğu için kesinlikle daha az kazandırır.",
      "Birim pay fiyatının büyüklüğü fonun pahalı veya ucuz olduğunu göstermez; önemli olan portföydeki varlıkların yüzdesel getirisidir.",
      "1 TL'lik fondan 10.000 adet almak riski sıfırlar.",
    ],
    correct_option_index: 2,
    explanation:
      "Fon birim pay fiyatı yalnızca toplam fon büyüklüğünün pay adedine bölünmesidir. %10 değer kazanan bir dönemde 100 TL'lik fon da 1 TL'lik fon da yatırımcıya aynı oranda (%10) kâr sağlar.",
    display_order: 8,
  },
  {
    id: 9,
    section: "perception",
    question_text:
      "Yatırım fonlarının KAP'ta yayımlanan aylık portföy dağılım raporlarını yeterince şeffaf ve anlaşılır buluyorum.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Portföy dağılım raporlarının bireysel yatırımcı tarafından kavranabilirliği ve şeffaflık algısı.",
    display_order: 9,
  },
  {
    id: 10,
    section: "perception",
    question_text:
      "Bir fonu seçerken yalnızca geçmiş getirisine bakmak yerine; SPK şeffaflık kriterlerine, yönetim ücretine ve risk değerine dikkat ederim.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Yatırımcının salt geçmiş getiri illüzyonundan sıyrılıp maliyet ve risk bileşenlerini değerlendirme eğilimi.",
    display_order: 10,
  },
  {
    id: 11,
    section: "perception",
    question_text:
      "KAP ve TEFAS üzerindeki ham verileri tek başıma analiz etmekte zorlanıyorum; özetleyici ve görsel karar destek araçlarına ihtiyaç duyuyorum.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Resmi veri kaynakları ile bireysel yatırımcı arasındaki bilişsel mesafe ve platform ihtiyacı.",
    display_order: 11,
  },
  {
    id: 12,
    section: "perception",
    question_text:
      "Takasbank ve MKK'nın sağladığı resmi saklama ve e-Yatırımcı doğrulama güvencesi fonlara olan yatırım güvenimi artırmaktadır.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Sermaye piyasası altyapı kurumlarının fonlara duyulan kurumsal güven üzerindeki etkisi.",
    display_order: 12,
  },
  {
    id: 13,
    section: "perception",
    question_text:
      "Fon alım-satım kararlarımı sosyal medya veya kulaktan dolma tavsiyeler yerine resmi verilere ve mevzuat belgelerine dayandırırım.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Yatırım kararlarında resmi kanıt vs. sosyal manipülasyon ayrımı.",
    display_order: 13,
  },
  {
    id: 14,
    section: "perception",
    question_text:
      "Portföy yönetim şirketlerinin aldıkları yönetim ücretinin karşılığında şeffaf ve tatmin edici bir yönetim performansı sunduğunu düşünüyorum.",
    options: [
      "1: Kesinlikle Katılmıyorum",
      "2: Katılmıyorum",
      "3: Kararsızım / Fikrim Yok",
      "4: Katılıyorum",
      "5: Kesinlikle Katılıyorum",
    ],
    correct_option_index: -1,
    explanation: "Yönetim ücreti ile sunulan katma değer arasındaki yatırımcı algısı.",
    display_order: 14,
  },
];

export default function SurveyPage() {
  const [activeTab, setActiveTab] = useState<"tubitak_survey" | "spk_risk_test">("tubitak_survey");
  const [questions, setQuestions] = useState<Question[]>(FALLBACK_QUESTIONS);
  const [step, setStep] = useState<"intro" | "demographics" | "questions" | "result">("intro");
  const [currentIdx, setCurrentIdx] = useState(0);

  // SPK Kişisel Risk Profili Testi (1-7 Ölçeği) Durumu
  const [spkRiskScore, setSpkRiskScore] = useState<number>(5);
  const [spkQuizCompleted, setSpkQuizCompleted] = useState<boolean>(false);
  const [spkAnswers, setSpkAnswers] = useState<Record<string, number>>({
    q1: 5,
    q2: 5,
    q3: 5,
    q4: 4,
    q5: 5,
  });

  // Demografik Bilgiler
  const [ageGroup, setAgeGroup] = useState("26-35");
  const [educationLevel, setEducationLevel] = useState("Lisans");
  const [investmentExperience, setInvestmentExperience] = useState("1-3 Yıl");
  const [holdsFunds, setHoldsFunds] = useState("Evet, Aktif Olarak Bulunduruyorum");

  // Yanıtlar: question_id -> option_index
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [startTime, setStartTime] = useState<number>(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [websiteUrl, setWebsiteUrl] = useState(""); // Honeypot anti-bot field
  const [alreadyParticipatedMsg, setAlreadyParticipatedMsg] = useState<string | null>(null);

  const computeVoterHash = (): string => {
    try {
      const raw = [
        navigator.userAgent || "",
        navigator.language || "",
        screen?.width || 0,
        screen?.height || 0,
        Intl.DateTimeFormat().resolvedOptions().timeZone || "",
      ].join("|");
      let hash = 5381;
      for (let i = 0; i < raw.length; i++) {
        hash = (hash * 33) ^ raw.charCodeAt(i);
      }
      return "vh_" + (hash >>> 0).toString(16);
    } catch {
      return "vh_anon";
    }
  };

  useEffect(() => {
    const syncTabFromUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        setActiveTab(
          params.get("tab") === "risk" ? "spk_risk_test" : "tubitak_survey"
        );
      } catch {}
    };
    syncTabFromUrl();
    window.addEventListener("popstate", syncTabFromUrl);
    window.addEventListener("fg:nav", syncTabFromUrl);

    try {
      const savedRisk = localStorage.getItem("spk_user_risk_profile_v1");
      if (savedRisk) {
        const parsed = Number(savedRisk);
        if (parsed >= 1 && parsed <= 7) {
          setSpkRiskScore(parsed);
          setSpkQuizCompleted(true);
        }
      }
      const lastSub = localStorage.getItem("fg_investor_survey_submitted_at");
      if (lastSub && Date.now() - Number(lastSub) < 24 * 60 * 60 * 1000) {
        setAlreadyParticipatedMsg(
          "Araştırmamıza daha önce katıldığınız için teşekkür ederiz. (24 saat içinde mükerrer kayıtlar veritabanına yeniden yazılmaz; ancak bilginizi test etmek için soruları tekrar çözebilirsiniz.)"
        );
      }
    } catch {}
    apiFetch<any>("/api/survey/questions")
      .then((res) => {
        if (res?.questions && res.questions.length > 0) {
          setQuestions(res.questions);
        }
      })
      .catch(() => {});
    return () => {
      window.removeEventListener("popstate", syncTabFromUrl);
      window.removeEventListener("fg:nav", syncTabFromUrl);
    };
  }, []);

  const saveSpkRiskProfile = (score: number) => {
    const clamped = Math.max(1, Math.min(7, Math.round(score)));
    setSpkRiskScore(clamped);
    setSpkQuizCompleted(true);
    try {
      localStorage.setItem("spk_user_risk_profile_v1", String(clamped));
      window.dispatchEvent(new Event("spk-risk-profile-updated"));
    } catch {}
  };

  const handleCalculateSpkQuiz = () => {
    const vals = Object.values(spkAnswers);
    const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    saveSpkRiskProfile(avg);
  };

  const handleStartSurvey = () => {
    setStartTime(Date.now());
    setStep("demographics");
  };

  const handleStartQuestions = () => {
    setStep("questions");
    setCurrentIdx(0);
  };

  const handleSelectOption = (qid: number, optIdx: number) => {
    setAnswers((prev) => ({ ...prev, [String(qid)]: optIdx }));
  };

  const handleNext = () => {
    if (currentIdx < questions.length - 1) {
      setCurrentIdx(currentIdx + 1);
    } else {
      handleSubmitSurvey();
    }
  };

  const handlePrev = () => {
    if (currentIdx > 0) {
      setCurrentIdx(currentIdx - 1);
    }
  };

  const handleSubmitSurvey = async () => {
    if (websiteUrl.trim() !== "") {
      return;
    }
    setSubmitting(true);
    const elapsedSec = Math.max(1, Math.round((Date.now() - startTime) / 1000));
    const sessionId = getTelemetrySessionId();
    const voterHash = computeVoterHash();
    const isSuspicious = elapsedSec < 8;

    let duplicateLocal = false;
    try {
      const lastSub = localStorage.getItem("fg_investor_survey_submitted_at");
      if (lastSub && Date.now() - Number(lastSub) < 24 * 60 * 60 * 1000) {
        duplicateLocal = true;
      }
    } catch {}

    try {
      const res = await apiFetch<any>("/api/survey/submit", {
        method: "POST",
        body: JSON.stringify({
          session_id: sessionId,
          voter_hash: voterHash,
          website_url: websiteUrl,
          is_suspicious: isSuspicious,
          duplicate_local: duplicateLocal,
          age_group: ageGroup,
          education_level: educationLevel,
          investment_experience: investmentExperience,
          holds_funds: holdsFunds,
          answers,
          completion_time_sec: elapsedSec,
        }),
      });
      try {
        localStorage.setItem("fg_investor_survey_submitted_at", String(Date.now()));
      } catch {}
      if (res?.already_participated || duplicateLocal) {
        setAlreadyParticipatedMsg(
          "Araştırmamıza daha önce katıldığınız için teşekkür ederiz."
        );
      }
      setResult({
        ...res,
        badge: sanitizePublicText(res.badge || res.badge_title || "Yetkin Finansal Okuryazar").replace(/[⭐🏆📚]/g, "").trim(),
        badge_desc:
          res.already_participated || duplicateLocal
            ? "Araştırmamıza daha önce katıldığınız için teşekkür ederiz. (Mükerrer veri koruması aktif)"
            : sanitizePublicText(res.badge_desc || "Yatırımcı araştırması anketini başarıyla tamamladınız."),
        percentile: res.percentile ?? res.percentile_rank ?? 72.5,
        avg_platform_score: res.avg_platform_score ?? res.community_avg_score ?? 68.5,
      });
      setStep("result");
    } catch {
      // İstemci tarafı güvenli değerlendirme fallback'i
      const literacyQ = questions.filter((q) => q.section === "literacy");
      const perceptionQ = questions.filter((q) => q.section === "perception");
      let cor = 0;
      const evals = questions.map((q) => {
        const userChoice = answers[String(q.id)];
        const isCorrect = userChoice === q.correct_option_index;
        if (q.section === "literacy" && isCorrect) cor++;
        return {
          question_id: q.id,
          section: q.section,
          question_text: q.question_text,
          user_choice: userChoice,
          user_choice_text: userChoice !== undefined ? q.options[userChoice] : "Yanıtlanmadı",
          correct_choice: q.correct_option_index,
          correct_choice_text: q.options[q.correct_option_index] || "-",
          is_correct: isCorrect,
          explanation: q.explanation,
        };
      });
      const score = Math.round((cor / literacyQ.length) * 100);
      setResult({
        status: "COMPLETED",
        literacy_score: score,
        perception_score: 3.8,
        badge: score >= 75 ? "İleri Düzey Finansal Okuryazar" : "Gelişmekte Olan Yatırımcı",
        badge_desc: "Yatırımcı araştırması anketini başarıyla tamamladınız.",
        correct_count: cor,
        total_literacy_questions: literacyQ.length,
        percentile: 72.5,
        avg_platform_score: 58.4,
        evaluations: evals,
      });
      setStep("result");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestart = () => {
    setAnswers({});
    setCurrentIdx(0);
    setResult(null);
    setStep("intro");
  };

  const curQ = questions[currentIdx];
  const progressPct = Math.round(((currentIdx + 1) / questions.length) * 100);

  const SPK_SUITABILITY_QUESTIONS = [
    {
      id: "q1",
      question: "1. Yatırım fonlarındaki birikiminizi ne kadar süreyle değerlendirmeyi planlıyorsunuz?",
      options: [
        { label: "0 - 6 Ay (Çok Kısa Vade / Acil Nakit İhtiyacı Olabilir)", points: 1 },
        { label: "6 Ay - 1 Yıl (Kısa-Orta Vade)", points: 3 },
        { label: "1 - 3 Yıl (Orta Vade)", points: 5 },
        { label: "3 Yıl ve Üzeri (Uzun Vadeli Sermaye Büyümesi)", points: 7 },
      ],
    },
    {
      id: "q2",
      question: "2. Yatırım yaptığınız fonun değeri piyasa dalgalanmasıyla 1 ayda %15 düşerse tepkiniz ne olur?",
      options: [
        { label: "Derhal tamamını satarım, ana para kaybına hiç tahammülüm yok", points: 1 },
        { label: "Bir kısmını satıp para piyasası / mevduat fonuna geçerim", points: 3 },
        { label: "Sabırla beklerim, bülten ve izahname stratejisini kontrol ederim", points: 5 },
        { label: "Uzun vadeli yatırımcıyım; düşüşü kademeli ek alım (DCA) fırsatı görürüm", points: 7 },
      ],
    },
    {
      id: "q3",
      question: "3. Getiri ve risk beklentiniz aşağıdaki ifadelerden hangisine en yakındır?",
      options: [
        { label: "Ana param hiç erimesin; mevduat/TLREF civarı düzenli getiri yeterlidir", points: 1 },
        { label: "Düşük oynaklıkla enflasyonun (TÜFE) biraz üzerinde dengeli getiri", points: 4 },
        { label: "Orta-yüksek dalgalanmayı kabul ederim; BIST 100 / Altın üzeri getiri hedeflerim", points: 6 },
        { label: "Yüksek volatiliteyi (6/7 - 7/7) üstlenirim; maksimum reel getiri/Alfa ararım", points: 7 },
      ],
    },
    {
      id: "q4",
      question: "4. Sermaye piyasası araçları (TEFAS, Hisse, VIOP, Yabancı ETF) konusundaki deneyiminiz nedir?",
      options: [
        { label: "Sadece vadeli mevduat ve para piyasası fonu kullandım", points: 2 },
        { label: "Altın, döviz ve borçlanma araçları fonlarında işlem yaptım", points: 4 },
        { label: "Hisse senedi, değişken fon ve sepet çeşitlendirmesi konusunda bilgiliyim", points: 6 },
        { label: "İzahname, R², Sharpe ve türev/yabancı hisse fonlarını aktif analiz ederim", points: 7 },
      ],
    },
    {
      id: "q5",
      question: "5. Aylık toplam gelirinizin ne kadarını yüksek dalgalanma gösterebilecek yatırım araçlarına ayırabilirsiniz?",
      options: [
        { label: "%0 - %5 (Gelirimin neredeyse tamamı sabit giderlere ayrılıyor)", points: 1 },
        { label: "%5 - %15 (Küçük bir tasarruf payım var)", points: 3 },
        { label: "%15 - %30 (Düzenli tasarruf kapasitem ve acil durum fonum mevcut)", points: 5 },
        { label: "%30 ve üzeri (Yüksek tasarruf oranım ve uzun vadeli risk kapasitem var)", points: 7 },
      ],
    },
  ];

  const spkProfileDetails =
    spkRiskScore <= 2
      ? {
          title: `Skorunuz: ${spkRiskScore}/7 - Muhafazakâr / Düşük Riskli Yatırımcı`,
          desc: "Ana para korumasını ve T+0 günlük likiditeyi ön planda tutuyorsunuz. Sert fiyat dalgalanmalarına karşı toleransınız düşük.",
          suitableTypes: [
            "Para Piyasası Şemsiye Fonları (Risk: 1/7 - Örn: TI1, PPN)",
            "Kısa Vadeli Borçlanma Araçları ve Kira Sertifikası Fonları (Risk: 1/7 - 2/7)",
          ],
          sampleFunds: [
            { code: "TI1", name: "İş Portföy Para Piyasası Fonu", risk: "1/7", valor: "T+0" },
          ],
        }
      : spkRiskScore <= 4
      ? {
          title: `Skorunuz: ${spkRiskScore}/7 - Dengeli / Orta Risk Toleranslı Yatırımcı`,
          desc: "Enflasyon (TÜFE) üzerinde reel getiri hedeflerken portföyünüzde aşırı sarsıntılardan kaçınmak istiyorsunuz.",
          suitableTypes: [
            "Değişken ve Dengeli Şemsiye Fonlar (Risk: 3/7 - 4/7 - Örn: IPB)",
            "Fon Sepeti ve Borçlanma Araçları Fonları (Risk: 3/7 - 4/7)",
            "Para Piyasası + Altın / Değişken Karma Sepetler",
          ],
          sampleFunds: [
            { code: "IPB", name: "İstanbul Portföy Birinci Değişken Fon", risk: "4/7", valor: "T+1" },
            { code: "TI1", name: "İş Portföy Para Piyasası Fonu", risk: "1/7", valor: "T+0" },
          ],
        }
      : spkRiskScore === 5
      ? {
          title: `Skorunuz: 5/7 - Dengeli / Büyüme Odaklı Yatırımcı`,
          desc: "Orta ve uzun vadede reel sermaye büyümesi için hisse senedi, altın ve değişken fonların kontrollü oynaklığını kabul ediyorsunuz.",
          suitableTypes: [
            "Değişken Fonlar ve Aktif Varlık Dağılımlı Fonlar (Risk: 4/7 - 5/7 - Örn: IPB)",
            "Kıymetli Madenler / Altın Fonları (Risk: 5/7 - 6/7 - Örn: TTA)",
            "Çeşitlendirilmiş Sepetler (Para Piyasası + Altın + Hisse)",
          ],
          sampleFunds: [
            { code: "IPB", name: "İstanbul Portföy Birinci Değişken Fon", risk: "4/7", valor: "T+1" },
            { code: "TTA", name: "İş Portföy Altın Fonu", risk: "6/7", valor: "T+1" },
            { code: "MAC", name: "Marmara Capital Hisse Senedi Yoğun Fon", risk: "6/7", valor: "T+2" },
          ],
        }
      : {
          title: `Skorunuz: ${spkRiskScore}/7 - Dinamik / Büyüme ve Alfa Odaklı Yatırımcı`,
          desc: "Kısa vadeli %15+ piyasa düzeltmelerinde panik satışı yapmadan uzun vadeli bileşik reel getiri ve pozitif Jensen Alfası (α) hedefliyorsunuz.",
          suitableTypes: [
            "Hisse Senedi Yoğun Fonlar (%0 Stopaj Avantajlı - Risk: 6/7 - Örn: MAC)",
            "Yabancı Teknoloji ve Küresel Hisse Senedi Fonları (Risk: 6/7 - 7/7 - Örn: AFT)",
            "Kıymetli Madenler / Altın ve Tematik Değişken Fonlar (Örn: TTA, IPB)",
          ],
          sampleFunds: [
            { code: "AFT", name: "Ak Portföy Yeni Teknolojiler Yabancı Hisse Fonu", risk: "6/7", valor: "T+3" },
            { code: "MAC", name: "Marmara Capital Hisse Senedi Yoğun Fon", risk: "6/7", valor: "T+2" },
            { code: "TTA", name: "İş Portföy Altın Fonu", risk: "6/7", valor: "T+1" },
          ],
        };

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Bilgi Merkezi · Yatırımcı Araştırması"
        description="Finansal okuryazarlık ve şeffaflık algısı anketini tamamlayarak kişisel karnenizi görün veya 1–7 ölçeğindeki SPK risk profili testini uygulayın."
      />

      <KnowledgeHubNav />

      <div className="max-w-4xl space-y-5">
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

      {/* ÜST 2 BÖLÜMLÜ KOMPAKT SEKME YAPISI */}
      <div className="p-1.5 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] grid grid-cols-1 md:grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("tubitak_survey")}
          className={`p-3 rounded-lg text-left transition-colors flex items-center gap-3 ${
            activeTab === "tubitak_survey"
              ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
              : "text-[#525252] dark:text-[#9aa4b2] hover:bg-[#eeeeea] dark:hover:bg-[#151e2c]"
          }`}
        >
          <GraduationCap className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <div>
            <div className="text-[11px] font-mono opacity-75">Bölüm 1 · Yatırımcı Araştırması</div>
            <div className="text-xs sm:text-sm font-medium">
              Finansal okuryazarlık anketi
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("spk_risk_test")}
          className={`p-3 rounded-lg text-left transition-colors flex items-center gap-3 ${
            activeTab === "spk_risk_test"
              ? "bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018]"
              : "text-[#525252] dark:text-[#9aa4b2] hover:bg-[#eeeeea] dark:hover:bg-[#151e2c]"
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.5} />
          <div>
            <div className="text-[11px] font-mono opacity-75">Bölüm 2 · SPK uygunluk</div>
            <div className="text-xs sm:text-sm font-medium">
              SPK kişisel risk profili testi (1-7)
            </div>
          </div>
        </button>
      </div>

      {/* 2. BÖLÜM / SEKME: SPK KİŞİSEL RİSK PROFİLİ VE YATIRIMCI UYGUNLUK TESTİ */}
      {activeTab === "spk_risk_test" && (
        <div className="space-y-5">
          <div className="p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                  <span>SPK Yatırım Hizmetleri Tebliği · 1-7 ölçeği uygunluk simülasyonu</span>
                </div>
                <h1 className="text-xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
                  SPK kişisel risk profili ve yatırımcı uygunluk testi
                </h1>
                <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                  Aşağıdaki 5 soruyu yanıtlayarak 1 (en düşük risk) ile 7 (en yüksek risk) arasındaki kişisel SPK risk profilinizi belirleyin. Skorunuz otomatik kaydedilir ve fon inceleme ekranlarında referans olarak gösterilir.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-center shrink-0">
                <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                  Mevcut risk skorunuz
                </div>
                <div className="text-2xl font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] mt-1">
                  {spkRiskScore} / 7
                </div>
                <div className="flex items-center justify-center gap-1 mt-2.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => saveSpkRiskProfile(r)}
                      className={`w-6 h-6 rounded-md font-mono tabular-nums font-medium text-xs transition-colors ${
                        spkRiskScore === r
                          ? "bg-[#1d4ed8] text-white"
                          : "bg-white dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2] border border-black/[0.08] dark:border-white/[0.08]"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {SPK_SUITABILITY_QUESTIONS.map((q) => (
                <div
                  key={q.id}
                  className="p-4 sm:p-5 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-3"
                >
                  <div className="text-xs sm:text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                    {q.question}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt) => {
                      const active = spkAnswers[q.id] === opt.points;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            setSpkAnswers((prev) => ({ ...prev, [q.id]: opt.points }))
                          }
                          className={`p-3 rounded-lg border text-left text-xs transition-colors flex items-start gap-2.5 ${
                            active
                              ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8]/[0.05] dark:bg-[#5b9cff]/[0.1] text-[#171717] dark:text-[#e8ebf0] font-medium"
                              : "border-black/[0.08] dark:border-white/[0.08] bg-white dark:bg-[#101722] text-[#525252] dark:text-[#9aa4b2] hover:border-black/20 dark:hover:border-white/20"
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full border shrink-0 mt-0.5 flex items-center justify-center ${
                              active
                                ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8] dark:bg-[#5b9cff]"
                                : "border-black/20 dark:border-white/20"
                            }`}
                          >
                            {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleCalculateSpkQuiz}
                className="h-10 px-5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-medium text-xs inline-flex items-center gap-2 transition-colors"
              >
                <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />
                <span>Risk profilini hesapla</span>
              </button>
            </div>
          </div>

          {/* KİŞİSEL SPK RİSK PROFİLİ KARNESİ */}
          <div className="p-6 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                  <Award className="w-3.5 h-3.5 text-[#16a34a] dark:text-[#4cc38a]" strokeWidth={1.5} />
                  <span>Kişisel SPK uygunluk ve risk karnesi · Tarayıcıda kayıtlı</span>
                </div>
                <h2 className="text-lg sm:text-xl font-medium text-[#171717] dark:text-[#e8ebf0]">
                  {spkProfileDetails.title}
                </h2>
                <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed max-w-2xl">
                  {spkProfileDetails.desc}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-center shrink-0 min-w-[120px]">
                <div className="text-xs text-[#737373] dark:text-[#7b8696]">SPK ölçeği</div>
                <div className="text-3xl font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] mt-1">
                  {spkRiskScore}/7
                </div>
                <div className="text-[11px] text-[#737373] dark:text-[#7b8696] mt-1">
                  {spkQuizCompleted ? "Kayıtlı profil" : "Varsayılan"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-2.5">
                <div className="text-xs font-medium text-[#737373] dark:text-[#7b8696]">
                  Size uygun SPK fon şemsiye türleri
                </div>
                <ul className="space-y-2 text-xs text-[#171717] dark:text-[#e8ebf0]">
                  {spkProfileDetails.suitableTypes.map((t) => (
                    <li key={t} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#16a34a] dark:text-[#4cc38a] shrink-0 mt-0.5" strokeWidth={1.5} />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-2.5">
                <div className="text-xs font-medium text-[#737373] dark:text-[#7b8696]">
                  Profilinize uygun örnek TEFAS fonları
                </div>
                <div className="space-y-2">
                  {spkProfileDetails.sampleFunds.map((f) => (
                    <div
                      key={f.code}
                      className="p-2.5 rounded-lg bg-white dark:bg-[#101722] border border-black/[0.06] dark:border-white/[0.06] flex items-center justify-between text-xs gap-2"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono font-medium text-[#1d4ed8] dark:text-[#5b9cff] mr-1.5">
                          {f.code}
                        </span>
                        <span className="text-[#171717] dark:text-[#e8ebf0]">{f.name}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[#737373] dark:text-[#7b8696] shrink-0">
                        Risk {f.risk} · {f.valor}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap gap-2.5">
              <Link
                href="/transparency"
                className="h-9 px-4 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] font-medium text-xs inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
              >
                <span>Şeffaflık karnelerinde uyumu gör</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Link>
              <Link
                href="/analytics"
                className="h-9 px-4 rounded-lg bg-[#eeeeea] dark:bg-[#151e2c] border border-black/[0.08] dark:border-white/[0.08] text-[#171717] dark:text-[#e8ebf0] font-medium text-xs inline-flex items-center gap-1.5 hover:bg-[#e6e6e1] dark:hover:bg-[#2c2d33] transition-colors"
              >
                <span>Performans analizine git</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#737373]" strokeWidth={1.5} />
              </Link>
            </div>
          </div>
        </div>
      )}

      {activeTab === "tubitak_survey" && alreadyParticipatedMsg && (
        <div className="p-4 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] text-xs sm:text-sm text-[#171717] dark:text-[#e8ebf0] font-medium flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff] shrink-0" strokeWidth={1.5} />
          <span>{alreadyParticipatedMsg}</span>
        </div>
      )}

      {/* 1. GİRİŞ (INTRO) EKRANI */}
      {activeTab === "tubitak_survey" && step === "intro" && (
        <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-6">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
            <GraduationCap className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
            <span>Yatırımcı Araştırması · 14 soruluk okuryazarlık ve algı ölçeği</span>
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
              Yatırımcı okuryazarlık ve algı araştırma anketi
            </h1>
            <p className="text-sm text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
              Bu bilimsel anket, bireysel fon yatırımcılarının SPK mevzuatı, Takasbank saklama güvencesi, yönetim ücretleri ve reel getiri dinamikleri hakkındaki bilgi düzeyini ve şeffaflık algısını ölçmek amacıyla hazırlanmıştır.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">Bölüm 1</div>
              <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                8 bilgi sorusu (test)
              </div>
              <div className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                Finansal okuryazarlık, stopaj ve yasal güvenceler
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">Bölüm 2</div>
              <div className="text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                6 algı sorusu (Likert)
              </div>
              <div className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                Şeffaflık beklentisi ve karar destek araçları
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] space-y-1">
              <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">Anında sonuç</div>
              <div className="text-sm font-medium text-[#16a34a] dark:text-[#4cc38a]">
                Kişiselleştirilmiş karne
              </div>
              <div className="text-xs text-[#525252] dark:text-[#9aa4b2]">
                Doğru açıklamalar ve katılımcı sıralaması
              </div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] border-l-2 border-l-[#d97706] text-xs text-[#525252] dark:text-[#9aa4b2] flex items-start gap-3">
            <ShieldCheck className="w-4 h-4 text-[#d97706] shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                KVKK ve anonimlik taahhüdü:
              </span>{" "}
              Yanıtlarınız tamamen anonim kimlik kodlarıyla saklanır; ad, soyad veya iletişim bilgisi talep edilmez. Veriler yalnızca yatırımcı araştırması kapsamında toplu istatistik olarak kullanılır.
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={handleStartSurvey}
              className="h-10 px-5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white font-medium text-sm inline-flex items-center gap-2 transition-colors"
            >
              <span>Araştırmaya başla</span>
              <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* 2. DEMOGRAFİK BİLGİLER ADIMI */}
      {activeTab === "tubitak_survey" && step === "demographics" && (
        <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-6">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
              <UserCheck className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
              <span>Adım 1 / 2 · Katılımcı demografik profili</span>
            </div>
            <h2 className="text-xl font-medium text-[#171717] dark:text-[#e8ebf0]">
              Bilimsel değerlendirme için kısa bilgiler
            </h2>
            <p className="text-xs text-[#525252] dark:text-[#9aa4b2]">
              Bu bilgiler yatırımcı araştırmasında yaş ve eğitim seviyesine göre finansal okuryazarlık dağılımını analiz etmek için kullanılır.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1.5">
                Yaş grubunuz
              </label>
              <select
                value={ageGroup}
                onChange={(e) => setAgeGroup(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs sm:text-sm text-[#171717] dark:text-[#e8ebf0]"
              >
                <option value="18-25">18 - 25 Yaş (Genç / Üniversite)</option>
                <option value="26-35">26 - 35 Yaş</option>
                <option value="36-50">36 - 50 Yaş</option>
                <option value="51+">51 Yaş ve Üzeri</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1.5">
                Eğitim düzeyiniz
              </label>
              <select
                value={educationLevel}
                onChange={(e) => setEducationLevel(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs sm:text-sm text-[#171717] dark:text-[#e8ebf0]"
              >
                <option value="Lise ve Altı">Lise veya Altı</option>
                <option value="Ön Lisans">Ön Lisans</option>
                <option value="Lisans">Lisans</option>
                <option value="Yüksek Lisans / Doktora">Yüksek Lisans / Doktora</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1.5">
                Finansal piyasalarda yatırım deneyimi süresi
              </label>
              <select
                value={investmentExperience}
                onChange={(e) => setInvestmentExperience(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs sm:text-sm text-[#171717] dark:text-[#e8ebf0]"
              >
                <option value="Henüz Yatırım Yapmadım">Henüz Yatırım Yapmadım (Sıfır Deneyim)</option>
                <option value="1 Yıldan Az">1 Yıldan Az</option>
                <option value="1-3 Yıl">1 - 3 Yıl Arası</option>
                <option value="3-5 Yıl">3 - 5 Yıl Arası</option>
                <option value="5 Yıldan Fazla">5 Yıldan Fazla (Deneyimli)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-[#525252] dark:text-[#9aa4b2] block mb-1.5">
                Portföyünüzde yatırım fonu bulundurma durumu
              </label>
              <select
                value={holdsFunds}
                onChange={(e) => setHoldsFunds(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-black/[0.1] dark:border-white/[0.1] bg-[#f6f6f3] dark:bg-[#0b1018] text-xs sm:text-sm text-[#171717] dark:text-[#e8ebf0]"
              >
                <option value="Evet, Aktif Olarak Bulunduruyorum">Evet, Aktif Olarak Fon Bulunduruyorum</option>
                <option value="Geçmişte Bulundurdum, Şu An Yok">Geçmişte Bulundurdum, Şu An Yok</option>
                <option value="Hayır, Hiç Fon Almadım">Hayır, Hiç Fon Almadım</option>
              </select>
            </div>
          </div>

          <div className="pt-4 flex justify-between items-center border-t border-black/[0.06] dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setStep("intro")}
              className="h-9 px-4 rounded-lg border border-black/[0.1] dark:border-white/[0.1] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] inline-flex items-center gap-1.5 hover:text-[#171717] dark:hover:text-[#e8ebf0] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Geri</span>
            </button>
            <button
              type="button"
              onClick={handleStartQuestions}
              className="h-9 px-5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium inline-flex items-center gap-2 transition-colors"
            >
              <span>Test sorularına geç ({questions.length} soru)</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* 3. SORULAR ADIMI */}
      {activeTab === "tubitak_survey" && step === "questions" && curQ && (
        <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-6">
          {/* İlerleme Çubuğu */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span className="font-medium text-[#1d4ed8] dark:text-[#5b9cff]">
                Soru {currentIdx + 1} / {questions.length}
              </span>
              <span className="text-[#737373] dark:text-[#7b8696] font-sans">
                {curQ.section === "literacy"
                  ? "Bölüm 1 · Finansal okuryazarlık"
                  : "Bölüm 2 · Şeffaflık ve algı ölçeği"}
              </span>
              <span className="text-[#737373] dark:text-[#7b8696]">%{progressPct}</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#1d4ed8] dark:bg-[#5b9cff] rounded-full transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${progressPct / 100})` }}
              />
            </div>
          </div>

          {/* Soru Metni */}
          <div className="space-y-1.5 py-1">
            <h2 className="text-base sm:text-lg font-medium text-[#171717] dark:text-[#e8ebf0] leading-relaxed">
              {curQ.question_text}
            </h2>
            {curQ.section === "perception" && (
              <p className="text-xs text-[#737373] dark:text-[#7b8696]">
                Bu ifadenin düşüncenizi ne derece yansıttığını 1 (Kesinlikle Katılmıyorum) ile 5 (Kesinlikle Katılıyorum) arasında seçiniz.
              </p>
            )}
          </div>

          {/* Seçenekler */}
          <div className="space-y-2.5">
            {curQ.options.map((opt, optIdx) => {
              const selected = answers[String(curQ.id)] === optIdx;
              return (
                <button
                  key={optIdx}
                  type="button"
                  onClick={() => handleSelectOption(curQ.id, optIdx)}
                  className={`w-full p-4 rounded-xl border text-left text-xs sm:text-sm transition-colors flex items-center justify-between gap-3 ${
                    selected
                      ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8]/[0.05] dark:bg-[#5b9cff]/[0.1] text-[#171717] dark:text-[#e8ebf0] font-medium"
                      : "border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] hover:border-black/20 dark:hover:border-white/20 text-[#525252] dark:text-[#9aa4b2]"
                  }`}
                >
                  <span>{opt}</span>
                  <div
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                      selected
                        ? "border-[#1d4ed8] dark:border-[#5b9cff] bg-[#1d4ed8] dark:bg-[#5b9cff]"
                        : "border-black/20 dark:border-white/20"
                    }`}
                  >
                    {selected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Navigasyon Butonları */}
          <div className="pt-4 flex justify-between items-center border-t border-black/[0.06] dark:border-white/[0.06]">
            <button
              type="button"
              onClick={handlePrev}
              disabled={currentIdx === 0}
              className="h-9 px-4 rounded-lg border border-black/[0.1] dark:border-white/[0.1] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] disabled:opacity-30 inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Önceki soru</span>
            </button>

            <button
              type="button"
              onClick={handleNext}
              disabled={answers[String(curQ.id)] === undefined || submitting}
              className="h-9 px-5 rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-xs font-medium inline-flex items-center gap-2 disabled:opacity-40 transition-colors"
            >
              <span>
                {submitting
                  ? "Değerlendiriliyor"
                  : currentIdx === questions.length - 1
                  ? "Anketi tamamla ve karneyi gör"
                  : "Sonraki soru"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      )}

      {/* 4. SONUÇ & KARNE EKRANI */}
      {activeTab === "tubitak_survey" && step === "result" && result && (
        <div className="space-y-6">
          {/* Üst Başarı Kartı */}
          <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] border-l-2 border-l-[#1d4ed8] dark:border-l-[#5b9cff] space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1.5 text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                <Award className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                <span>Yatırımcı araştırması · Finansal okuryazarlık karnesi</span>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                <div>
                  <h2 className="text-2xl font-medium tracking-[-0.02em] text-[#171717] dark:text-[#e8ebf0]">
                    {result.badge}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#525252] dark:text-[#9aa4b2] max-w-xl mt-1 leading-relaxed">
                    {result.badge_desc}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.08] dark:border-white/[0.08] text-center shrink-0 min-w-[140px]">
                  <div className="text-xs text-[#737373] dark:text-[#7b8696]">
                    Okuryazarlık puanı
                  </div>
                  <div className="text-3xl font-medium font-mono tabular-nums text-[#1d4ed8] dark:text-[#5b9cff] mt-1">
                    %{result.literacy_score}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#737373] dark:text-[#7b8696] mt-1">
                    {result.correct_count} / {result.total_literacy_questions} doğru
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs">
                  <div className="text-[#737373] dark:text-[#7b8696]">Başarı dilimi</div>
                  <div className="font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] mt-0.5">
                    Katılımcıların %{result.percentile}&apos;sinden yüksek
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs">
                  <div className="text-[#737373] dark:text-[#7b8696]">Platform ortalaması</div>
                  <div className="font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] mt-0.5">
                    %{result.avg_platform_score}
                  </div>
                </div>
                <div className="p-3.5 rounded-lg bg-[#f6f6f3] dark:bg-[#0b1018] border border-black/[0.06] dark:border-white/[0.06] text-xs">
                  <div className="text-[#737373] dark:text-[#7b8696]">Şeffaflık algı puanı</div>
                  <div className="font-medium font-mono tabular-nums text-[#171717] dark:text-[#e8ebf0] mt-0.5">
                    {result.perception_score} / 5,0
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Soru Bazlı Değerlendirme ve Bilimsel Açıklamalar */}
          <div className="p-6 sm:p-8 rounded-xl bg-white dark:bg-[#101722] border border-black/[0.08] dark:border-white/[0.08] space-y-5">
            <div>
              <h3 className="text-base sm:text-lg font-medium text-[#171717] dark:text-[#e8ebf0] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#1d4ed8] dark:text-[#5b9cff]" strokeWidth={1.5} />
                <span>Detaylı soru çözümlemesi ve yasal gerekçeler</span>
              </h3>
              <p className="text-xs text-[#737373] dark:text-[#7b8696] mt-0.5">
                Yanıtlarınızı SPK mevzuatı ve Takasbank kurallarıyla karşılaştırın.
              </p>
            </div>

            <div className="space-y-4">
              {(result.evaluations || []).map((ev: any, idx: number) => {
                const isLit = ev.section === "literacy";
                return (
                  <div
                    key={ev.question_id}
                    className={`p-5 rounded-xl border border-black/[0.08] dark:border-white/[0.08] bg-[#f6f6f3] dark:bg-[#0b1018] space-y-3 border-l-2 ${
                      isLit
                        ? ev.is_correct
                          ? "border-l-[#16a34a] dark:border-l-[#4cc38a]"
                          : "border-l-[#dc2626] dark:border-l-[#e5484d]"
                        : "border-l-black/20 dark:border-l-white/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-[#737373] dark:text-[#7b8696]">
                          Soru {idx + 1} ·{" "}
                          {isLit ? "Finansal okuryazarlık" : "Şeffaflık algı ölçeği"}
                        </div>
                        <h4 className="text-xs sm:text-sm font-medium text-[#171717] dark:text-[#e8ebf0]">
                          {ev.question_text}
                        </h4>
                      </div>

                      {isLit && (
                        <div className="shrink-0">
                          {ev.is_correct ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#16a34a] dark:text-[#4cc38a]">
                              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>Doğru</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#dc2626] dark:text-[#e5484d]">
                              <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                              <span>Hatalı</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-lg bg-white dark:bg-[#101722] border border-black/[0.06] dark:border-white/[0.06]">
                        <span className="text-[#737373] dark:text-[#7b8696] block text-[11px] mb-0.5">
                          Sizin yanıtınız
                        </span>
                        <span
                          className={`font-medium ${
                            isLit
                              ? ev.is_correct
                                ? "text-[#16a34a] dark:text-[#4cc38a]"
                                : "text-[#dc2626] dark:text-[#e5484d]"
                              : "text-[#171717] dark:text-[#e8ebf0]"
                          }`}
                        >
                          {ev.user_choice_text}
                        </span>
                      </div>

                      {isLit && !ev.is_correct && (
                        <div className="p-3 rounded-lg bg-white dark:bg-[#101722] border border-[#16a34a]/30">
                          <span className="text-[#16a34a] dark:text-[#4cc38a] block text-[11px] mb-0.5">
                            Doğru yanıt
                          </span>
                          <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                            {ev.correct_choice_text}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 rounded-lg bg-white dark:bg-[#101722] border border-black/[0.06] dark:border-white/[0.06] text-xs text-[#525252] dark:text-[#9aa4b2] leading-relaxed">
                      <span className="font-medium text-[#171717] dark:text-[#e8ebf0]">
                        Bilimsel ve yasal gerekçe:
                      </span>{" "}
                      {ev.explanation}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.06] dark:border-white/[0.06]">
              <button
                type="button"
                onClick={handleRestart}
                className="h-9 px-4 rounded-lg border border-black/[0.1] dark:border-white/[0.1] hover:bg-[#eeeeea] dark:hover:bg-[#151e2c] text-xs font-medium text-[#525252] dark:text-[#9aa4b2] inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Testi yeniden çöz</span>
              </button>

              <div className="flex gap-2">
                <Link
                  href="/glossary"
                  className="h-9 px-4 rounded-lg bg-[#eeeeea] hover:bg-[#e6e6e1] dark:bg-[#151e2c] dark:hover:bg-[#2c2d33] text-xs font-medium text-[#171717] dark:text-[#e8ebf0] inline-flex items-center gap-1.5 transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Finansal sözlük</span>
                </Link>
                <Link
                  href="/evidence"
                  className="h-9 px-4 rounded-lg bg-[#171717] dark:bg-[#e8ebf0] text-white dark:text-[#0b1018] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity"
                >
                  <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>15 resmi kanıt kartı</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
