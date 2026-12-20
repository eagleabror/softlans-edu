import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  BarChart3,
  Building2,
  CalendarDays,
  Check,
  CreditCard,
  Filter,
  LayoutGrid,
  Phone,
  Send,
  UserRound,
} from "lucide-react";
import { api, HttpError } from "../../api";
import "./Landing.css";

export const TELEGRAM_URL = "https://t.me/abrorOffi";
export const PHONE_HREF = "tel:+998900003347";
export const PHONE_LABEL = "+998 90 000 33 47";
/** Monthly price per active student, in so‘m, and prepaid-period discounts. */
export const PRICE_PER_STUDENT = 1200;
export const PERIOD_DISCOUNTS: Record<number, number> = {
  1: 0,
  3: 5,
  6: 10,
  12: 15,
};
export const STUDENT_COUNTS = [
  "100 tagacha",
  "100–300",
  "300–1000",
  "1000 dan ko‘p",
] as const;

export function formatSum(value: number) {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function priceFor(students: number, months: number) {
  const discount = PERIOD_DISCOUNTS[months] ?? 0;
  const perStudent = PRICE_PER_STUDENT * (1 - discount / 100);
  return { discount, perStudent, total: students * perStudent * months };
}

const audiences = [
  "Til markazlari",
  "IT akademiyalar",
  "Repetitorlik markazlari",
  "Xususiy maktablar",
  "Imtihonga tayyorlov",
  "Onlayn kurslar",
  "Ko‘p filialli markazlar",
];

const questions = [
  [
    "Moliya",
    "Bu oy qancha tushum bo‘ldi va kim qarzdor?",
    "Oy oxirida daftar va Excel’ni solishtirish",
    "Tushum va qarzdorlar ro‘yxati filial bo‘yicha bir ekranda",
  ],
  [
    "Sotuv",
    "Kelgan lidlarning nechtasi talabaga aylandi?",
    "“Taxminan yarmi” degan javob",
    "Manba bo‘yicha konversiya hisoboti",
  ],
  [
    "Davomat",
    "Qaysi talabalar darsni tez-tez qoldiryapti?",
    "Ustozning qog‘oz jurnalini so‘rash",
    "Guruh va ustoz bo‘yicha davomat foizi",
  ],
  [
    "Talabalar",
    "Bu oy nechta talaba keldi, nechtasi ketdi?",
    "Guruh ro‘yxatlarini qo‘lda sanash",
    "Faol va ketgan talabalar sababi bilan",
  ],
  [
    "Jamoa",
    "Kim to‘lovni o‘chira oladi, kim faqat ko‘radi?",
    "Hamma bitta parol bilan kiradi",
    "Har xodimga o‘z roli va ruxsatlari",
  ],
  [
    "Filiallar",
    "Qaysi filial yaxshi ishlayapti?",
    "Har filialga alohida qo‘ng‘iroq",
    "Barcha filiallar bitta filtr bilan",
  ],
] as const;

const journey = [
  [
    "Lid qabul qilish",
    "Telefon daftarida ism",
    "Manba, qiziqqan kurs va mas’ul xodim bilan",
  ],
  [
    "Sinov dars",
    "Esdan chiqqan qo‘ng‘iroq",
    "Eslatma va bir bosishda talabaga aylantirish",
  ],
  ["Guruhga yozish", "Excel’dagi ro‘yxat", "Ustoz, xona, vaqt va sig‘im bilan"],
  [
    "Har dars davomati",
    "Qog‘oz jurnal",
    "Ustoz telefonida belgilaydi, tarix saqlanadi",
  ],
  [
    "Oylik to‘lov",
    "Qo‘lda qarz hisoblash",
    "Avtomatik hisob, balans va kvitansiya",
  ],
] as const;

const roles = [
  ["Rahbar", "Barcha filiallar, tushum va hisobotlar"],
  ["Filial menejeri", "O‘z filiali: guruhlar, jadval, xodimlar"],
  ["Administrator", "Lidlar, talabalar va to‘lov qabul qilish"],
  ["Ustoz", "O‘z guruhlari, jadvali va davomat"],
  ["Buxgalter", "To‘lovlar, qarzdorlik va moliya hisoboti"],
] as const;

const dashboardPoints = [
  "Bugungi darslar va bo‘sh xonalar",
  "Oylik tushum: davr, filial va to‘lov usuli bo‘yicha",
  "Qarzdorlar ro‘yxati va umumiy qarz",
  "Yangi lidlar va konversiya",
  "Davomat foizi guruh va ustoz bo‘yicha",
  "Excel’ga bir bosishda eksport",
];

const features = [
  [
    Filter,
    "CRM va lidlar",
    "Kanban doska, manba, mas’ul xodim va qayta qo‘ng‘iroq eslatmasi.",
  ],
  [
    UserRound,
    "Talabalar",
    "Guruhlar, davomat, to‘lovlar, balans va ota-ona kontakti bitta kartada.",
  ],
  [
    LayoutGrid,
    "Kurslar va guruhlar",
    "Kurs narxi, ustoz, xona, sig‘im va guruhdan guruhga ko‘chirish tarixi.",
  ],
  [
    CalendarDays,
    "Dars jadvali",
    "Xona va ustoz bo‘yicha haftalik jadval, to‘qnashuv bo‘lsa ogohlantirish.",
  ],
  [
    Check,
    "Davomat",
    "Kelgan, kelmagan, sababli, kechikkan. Kim o‘zgartirgani saqlanadi.",
  ],
  [
    CreditCard,
    "To‘lov va qarzdorlik",
    "Naqd, karta, o‘tkazma, chegirmalar va chop etiladigan kvitansiya.",
  ],
  [
    BarChart3,
    "Hisobotlar",
    "Moliya, voronka, davomat, faol va ketgan talabalar. Excel’ga eksport.",
  ],
  [
    Building2,
    "Filiallar va rollar",
    "Bir nechta filial, har xodimga o‘z roli va ruxsatlari.",
  ],
] as const;

const attendance = [
  ["Sardor A.", "Keldi", "ok"],
  ["Malika Y.", "Keldi", "ok"],
  ["Bekzod N.", "Kelmadi", "bad"],
  ["Nilufar H.", "Sababli", "warn"],
  ["Aziz M.", "Keldi", "ok"],
  ["Shahzod R.", "Kechikdi", "late"],
] as const;

const teacherPoints = [
  ["Bugungi darslar", "Vaqt, xona va guruh bir ro‘yxatda"],
  ["Davomat", "To‘rt holat: keldi, kelmadi, sababli, kechikdi"],
  ["Faqat o‘z guruhlari", "Ustoz boshqa guruh va to‘lovlarni ko‘rmaydi"],
  ["Haftalik jadval", "Qaysi kun qaysi guruh dars o‘tadi"],
] as const;

const soon = [
  ["Ota-ona uchun", "Farzandining davomati va balansini Telegram’da ko‘radi."],
  ["Talaba uchun", "Jadval, davomat va to‘lov eslatmalari."],
  ["LMS", "Video darslar, uy vazifalari va testlar."],
  ["Onlayn to‘lov", "Click va Payme orqali to‘lov."],
] as const;

const steps = [
  [
    "Ariza qoldirasiz",
    "Forma, Telegram yoki telefon orqali. Biz siz bilan bog‘lanamiz.",
  ],
  ["Markazni sozlaysiz", "Filial, kurslar, guruhlar va talabalarni kiritasiz."],
  [
    "Jamoani taklif qilasiz",
    "Har xodim o‘z havolasi orqali qo‘shiladi va o‘z rolida ishlaydi.",
  ],
] as const;

const comparison = [
  ["Lidlar voronkasi va eslatmalar", true],
  ["Avtomatik qarzdorlik hisobi", true],
  ["To‘lov tarixini o‘chirib bo‘lmaydi", true],
  ["Xodim rollari va ruxsatlar", true],
  ["Jadvaldagi to‘qnashuvni aniqlash", true],
  ["Filiallar bo‘yicha hisobot", true],
  ["Telefonda davomat", true],
  ["Telegram ilova, onlayn to‘lov", false],
] as const;

const faq = [
  [
    "Ma’lumotlarim xavfsizmi?",
    "Har markaz ma’lumoti boshqalardan ajratilgan, ruxsatlar server tomonida tekshiriladi va moliyaviy yozuvlar o‘chirilmaydi.",
  ],
  [
    "Telefonda ishlaydimi?",
    "Ha, tizim telefon brauzeriga moslashgan. Telegram Mini App keyingi bosqichda.",
  ],
  [
    "Bir nechta filialni boshqara olamanmi?",
    "Ha. Har filialni alohida ko‘rasiz, xodimni bir yoki bir nechta filialga biriktirasiz, hisobotlar filial bo‘yicha filtrlanadi.",
  ],
  [
    "Narx qanday hisoblanadi?",
    "Faol talabalar soni va to‘lov davriga qarab. Aniq narxni yuqoridagi kalkulyatorda ko‘rasiz.",
  ],
  [
    "Qaysi tillarda ishlaydi?",
    "O‘zbek (lotin), rus va ingliz tillarida. Har xodim o‘z tilini tanlaydi.",
  ],
  [
    "Click yoki Payme bormi?",
    "Hozir to‘lovlar naqd, karta terminali yoki o‘tkazma sifatida kiritiladi. Click va Payme keyingi bosqichda.",
  ],
] as const;

function BrandMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path
        d="M9 11h14M9 16h10M9 21h6"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Calculator() {
  const [students, setStudents] = useState(300);
  const [months, setMonths] = useState(1);
  const { discount, perStudent, total } = priceFor(students, months);
  return (
    <div className="lp-calc">
      <div className="lp-calc-inputs">
        <label className="lp-range">
          <span className="lp-range-head">
            <span>Talabalar soni</span>
            <span className="lp-num">{students}</span>
          </span>
          <input
            type="range"
            min={10}
            max={1500}
            step={10}
            value={students}
            onChange={(e) => setStudents(Number(e.target.value))}
          />
        </label>
        <fieldset className="lp-periods">
          <legend>To‘lov davri</legend>
          <div>
            {[1, 3, 6, 12].map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={m === months}
                onClick={() => setMonths(m)}
              >
                <span>{m} oy</span>
                <small>
                  {PERIOD_DISCOUNTS[m] ? `−${PERIOD_DISCOUNTS[m]}%` : "\u00a0"}
                </small>
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="lp-calc-total" aria-live="polite">
        <span>Jami, {months} oy uchun</span>
        <strong className="lp-num">{formatSum(total)} so‘m</strong>
        <span>Bir talaba uchun oyiga {formatSum(perStudent)} so‘m</span>
        <span>{discount ? `Chegirma: ${discount}%` : "Oylik to‘lov"}</span>
        <a href="#ariza" className="lp-btn lp-btn-primary">
          Shu narxda boshlash
        </a>
      </div>
    </div>
  );
}

type Status = "idle" | "sending" | "ok" | "error";

function LeadForm() {
  const [form, setForm] = useState({
    name: "",
    phone: "",
    center: "",
    studentCount: STUDENT_COUNTS[0] as string,
    website: "",
  });
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});
  const set =
    (key: keyof typeof form) => (e: { target: { value: string } }) => {
      setForm({ ...form, [key]: e.target.value });
      if (status !== "sending") setStatus("idle");
    };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (status === "sending") return;
    const digits = form.phone.replace(/\D/g, "").length;
    const next = {
      name: form.name.trim() ? undefined : "Ismingizni yozing.",
      phone:
        digits >= 9 && digits <= 15
          ? undefined
          : "Telefon raqamini to‘liq yozing, masalan +998 90 123 45 67.",
    };
    setErrors(next);
    if (next.name || next.phone) return;
    setStatus("sending");
    try {
      await api("/public/landing-leads", {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          phone: form.phone.trim(),
          center: form.center.trim(),
          studentCount: form.studentCount,
          website: form.website,
        }),
      });
      setForm({ ...form, name: "", phone: "", center: "", website: "" });
      setStatus("ok");
      setMessage(
        "Rahmat! Arizangiz qabul qilindi, tez orada siz bilan bog‘lanamiz.",
      );
    } catch (error) {
      setStatus("error");
      setMessage(
        error instanceof HttpError && error.status !== 400
          ? error.message
          : "Ariza yuborilmadi. Iltimos, Telegram yoki telefon orqali bog‘laning.",
      );
    }
  }
  return (
    <form className="lp-form" onSubmit={submit} noValidate>
      <label>
        Ismingiz
        <input
          name="name"
          autoComplete="name"
          placeholder="Masalan, Aziz"
          maxLength={80}
          value={form.name}
          onChange={set("name")}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "lp-name-error" : undefined}
        />
        {errors.name && (
          <span id="lp-name-error" className="lp-field-error">
            {errors.name}
          </span>
        )}
      </label>
      <label>
        Telefon raqam
        <input
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="+998"
          maxLength={32}
          value={form.phone}
          onChange={set("phone")}
          aria-invalid={Boolean(errors.phone)}
          aria-describedby={errors.phone ? "lp-phone-error" : undefined}
        />
        {errors.phone && (
          <span id="lp-phone-error" className="lp-field-error">
            {errors.phone}
          </span>
        )}
      </label>
      <label>
        Markaz nomi
        <input
          name="center"
          autoComplete="organization"
          maxLength={120}
          value={form.center}
          onChange={set("center")}
        />
      </label>
      <label>
        Talabalar soni
        <select
          name="studentCount"
          value={form.studentCount}
          onChange={set("studentCount")}
        >
          {STUDENT_COUNTS.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </label>
      <label className="lp-honeypot" aria-hidden="true">
        Veb-sayt
        <input
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={form.website}
          onChange={set("website")}
        />
      </label>
      <button
        type="submit"
        className="lp-btn lp-btn-primary"
        disabled={status === "sending"}
      >
        {status === "sending" ? "Yuborilmoqda…" : "Ariza qoldirish"}
      </button>
      {status === "ok" && (
        <p role="status" className="lp-msg lp-msg-ok">
          {message}
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="lp-msg lp-msg-warn">
          {message}
        </p>
      )}
    </form>
  );
}

export function Landing() {
  return (
    <div className="landing">
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-inner">
          <a href="#top" className="lp-brand">
            <BrandMark />
            <span>
              SoftLans <span>Edu</span>
            </span>
          </a>
          <nav className="lp-navlinks" aria-label="Sahifa bo‘limlari">
            <a href="#rahbar">Rahbar</a>
            <a href="#imkoniyatlar">Imkoniyatlar</a>
            <a href="#ustoz">Ustoz</a>
            <a href="#narxlar">Narxlar</a>
            <a href="#savollar">Savollar</a>
          </nav>
          <div className="lp-nav-actions">
            <Link to="/login" className="lp-login">
              Kirish
            </Link>
            <a href="#ariza" className="lp-btn lp-btn-primary">
              Demo so‘rash
            </a>
          </div>
        </div>
      </header>

      <main>
        <section id="top" className="lp-hero lp-dots">
          <div className="lp-blob lp-blob-a" aria-hidden="true" />
          <div className="lp-blob lp-blob-b" aria-hidden="true" />
          <div className="lp-wrap lp-hero-inner">
            <div className="lp-hero-copy">
              <span className="lp-pill lp-in">
                <span className="lp-live" />
                O‘quv markazlar uchun CRM
              </span>
              <h1 className="lp-in lp-d1">
                O‘quv markazingizni{" "}
                <span className="lp-grad">bitta tizimdan</span> boshqaring
              </h1>
              <p className="lp-in lp-d2">
                Lid, talaba, guruh, davomat va to‘lov bir joyda. Har bir
                murojaat kuzatiladi, har bir so‘m hisobda turadi.
              </p>
              <div className="lp-row lp-in lp-d3">
                <a href="#ariza" className="lp-btn lp-btn-primary">
                  Demo so‘rash
                </a>
                <a href={TELEGRAM_URL} className="lp-btn lp-btn-light">
                  <Send size={18} aria-hidden="true" />
                  Telegram’da yozish
                </a>
              </div>
              <div className="lp-row lp-chips lp-in lp-d4">
                <span>O‘zbek · rus · ingliz</span>
                <span>Ko‘p filial</span>
                <span>Telefonda ham ishlaydi</span>
              </div>
            </div>
            <div className="lp-hero-visual lp-in lp-d2">
              <div className="lp-float lp-float-a" aria-hidden="true">
                <span className="lp-float-icon lp-ok">✓</span>To‘lov qabul
                qilindi
              </div>
              <div className="lp-float lp-float-b" aria-hidden="true">
                <span className="lp-float-icon lp-blue">+1</span>Yangi lid:
                Instagram
              </div>
              <div
                className="lp-board"
                role="img"
                aria-label="Lidlar doskasining namunaviy ko‘rinishi: yangi lidlar, sinov darsga yozilganlar va talaba bo‘lganlar"
              >
                <div className="lp-board-head">
                  <strong>Sotuv voronkasi</strong>
                  <span className="lp-tag">Namuna</span>
                </div>
                <div className="lp-board-cols">
                  <div className="lp-col">
                    <span>Yangi lid</span>
                    <p>
                      <b>Dilnoza R.</b>
                      <br />
                      IELTS · Instagram
                    </p>
                    <p>
                      <b>Jasur T.</b>
                      <br />
                      Python · Tavsiya
                    </p>
                    <p>
                      <b>Kamola U.</b>
                      <br />
                      Rus tili · Telegram
                    </p>
                  </div>
                  <div className="lp-col lp-col-warn">
                    <span>Sinov dars</span>
                    <p>
                      <b>Madina K.</b>
                      <br />
                      Ertaga 16:00
                    </p>
                    <p>
                      <b>Otabek S.</b>
                      <br />
                      Shanba 10:00
                    </p>
                  </div>
                  <div className="lp-col lp-col-ok">
                    <span>Talaba bo‘ldi</span>
                    <p>
                      <b>Sardor A.</b>
                      <br />
                      IELTS 6.5 · B guruh
                    </p>
                  </div>
                </div>
                <div className="lp-board-foot">
                  Birorta lid esdan chiqmaydi: har biriga mas’ul va keyingi
                  qo‘ng‘iroq vaqti bor
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="lp-marquee">
          <p className="lp-sr">Kimlar uchun: {audiences.join(", ")}</p>
          <div className="lp-track" aria-hidden="true">
            {[...audiences, ...audiences].map((a, i) => (
              <span key={i}>
                {a}
                <span className="lp-star">✦</span>
              </span>
            ))}
          </div>
        </div>

        <section id="rahbar" className="lp-wrap lp-section">
          <div className="lp-eyebrow">RAHBAR UCHUN 6 TA SAVOL</div>
          <h2 className="lp-reveal">
            Bu savollarga hozir javob bera olasizmi?
          </h2>
          <p className="lp-lead">
            Ko‘p markazda javob uchun jadval titkilash yoki xodimga qo‘ng‘iroq
            qilish kerak bo‘ladi. SoftLans Edu’da javob bosh sahifada turadi.
          </p>
          <div className="lp-grid lp-grid-300">
            {questions.map(([topic, question, before, after]) => (
              <article key={topic} className="lp-card lp-reveal lp-lift">
                <span className="lp-card-topic">{topic}</span>
                <h3>{question}</h3>
                <p className="lp-before">
                  <s>{before}</s>
                </p>
                <p className="lp-after">{after}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <div className="lp-journey">
            <h2 className="lp-reveal">Talabaning butun yo‘li bitta tizimda</h2>
            <p className="lp-lead">
              Birinchi murojaatdan oylik to‘lovgacha har qadam yozib boriladi.
            </p>
            <ol className="lp-grid lp-grid-200">
              {journey.map(([title, before, after], i) => (
                <li key={title} className="lp-step lp-reveal lp-lift">
                  <span className="lp-step-num">0{i + 1}</span>
                  <strong>{title}</strong>
                  <s>{before}</s>
                  <span>{after}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <h2 className="lp-reveal">Har bir xodimga o‘z ekrani</h2>
          <p className="lp-lead">
            Har kim faqat o‘z ishiga kerakli narsani ko‘radi.
          </p>
          <div className="lp-grid lp-grid-210">
            {roles.map(([role, text]) => (
              <div key={role} className="lp-soft lp-reveal lp-lift">
                <strong>{role}</strong>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="lp-band">
          <div className="lp-wrap lp-split">
            <div>
              <h2 className="lp-reveal">Markazingiz holati bitta ekranda</h2>
              <p className="lp-lead">
                Bosh sahifa ertalab nimaga e’tibor berish kerakligini darhol
                ko‘rsatadi.
              </p>
              <ul className="lp-checks">
                {dashboardPoints.map((point) => (
                  <li key={point}>
                    <Check size={18} aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
            </div>
            <div
              className="lp-dash"
              role="img"
              aria-label="Bosh sahifaning namunaviy ko‘rinishi: bugungi darslar, tushum, qarzdorlik, yangi lidlar va oylik tushum grafigi"
            >
              <div className="lp-dash-head">
                <strong>Bosh sahifa · Barcha filiallar</strong>
                <span className="lp-tag">Namuna ma’lumot</span>
              </div>
              <div className="lp-dash-kpis">
                <div>
                  <span>Bugungi darslar</span>
                  <b>14</b>
                </div>
                <div>
                  <span>Bu oy tushum</span>
                  <b>48,2 mln</b>
                </div>
                <div className="lp-kpi-warn">
                  <span>Qarzdorlar</span>
                  <b>23</b>
                </div>
                <div className="lp-kpi-ok">
                  <span>Yangi lidlar</span>
                  <b>31</b>
                </div>
              </div>
              <div className="lp-dash-chart">
                <span>Oylik tushum</span>
                <div className="lp-bars">
                  {[45, 55, 50, 68, 74, 90].map((h, i) => (
                    <i
                      key={i}
                      className={i === 5 ? "lp-bar lp-bar-now" : "lp-bar"}
                      style={{ height: `${h}%`, animationDelay: `${i / 10}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="imkoniyatlar" className="lp-wrap lp-section">
          <h2 className="lp-reveal">
            Markazni boshqarish uchun kerakli hamma narsa
          </h2>
          <p className="lp-lead">
            O‘quv markazning kundalik ishiga kerak bo‘lgan asosiy modullar.
          </p>
          <div className="lp-grid lp-grid-250">
            {features.map(([Icon, title, text]) => (
              <article key={title} className="lp-card lp-reveal lp-lift">
                <span className="lp-icon">
                  <Icon size={22} aria-hidden="true" />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="ustoz" className="lp-wrap lp-section">
          <div className="lp-teacher">
            <div
              className="lp-phone lp-float-slow"
              role="img"
              aria-label="Ustoz telefonidagi davomat ekranining namunasi"
            >
              <strong>IELTS 6.5 · B guruh</strong>
              <span className="lp-phone-sub">Bugun, 16:00 · 2-xona</span>
              {attendance.map(([name, state, tone], i) => (
                <div
                  key={name}
                  className={`lp-att lp-att-${tone}`}
                  style={{ animationDelay: `${0.3 + i * 0.15}s` }}
                >
                  <span>{name}</span>
                  <b>{state}</b>
                </div>
              ))}
              <div className="lp-phone-save">Saqlash</div>
            </div>
            <div>
              <div className="lp-eyebrow">USTOZ UCHUN</div>
              <h2 className="lp-reveal">Jurnal ustozning telefonida</h2>
              <p className="lp-lead">
                Dars boshlanganda ustoz guruh ro‘yxatini ochadi va bir necha
                soniyada davomatni belgilaydi.
              </p>
              <div className="lp-grid lp-grid-200">
                {teacherPoints.map(([title, text]) => (
                  <div key={title} className="lp-soft lp-reveal lp-lift">
                    <strong>{title}</strong>
                    <span>{text}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <div className="lp-eyebrow">TEZ ORADA</div>
          <h2 className="lp-reveal">Talaba va ota-ona uchun Telegram ilova</h2>
          <p className="lp-lead">
            Keyingi bosqichda talaba, ota-ona va ustoz uchun Telegram bot va
            Mini App, darslar uchun LMS qo‘shiladi.
          </p>
          <div className="lp-grid lp-grid-240">
            {soon.map(([title, text]) => (
              <div key={title} className="lp-soft lp-reveal lp-lift">
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <h2 className="lp-reveal">3 qadamda ishga tushasiz</h2>
          <ol className="lp-grid lp-grid-260 lp-onboard">
            {steps.map(([title, text], i) => (
              <li key={title} className="lp-card lp-reveal lp-lift">
                <span className="lp-step-badge">{i + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="narxlar" className="lp-band">
          <div className="lp-wrap lp-section lp-narrow">
            <h2 className="lp-reveal lp-center">
              Talabalar sonini kiriting, narxni ko‘ring
            </h2>
            <p className="lp-lead lp-center">
              Narx faol talabalar soniga qarab hisoblanadi. Uzoqroq muddatga
              to‘lasangiz, chegirma olasiz.
            </p>
            <Calculator />
          </div>
        </section>

        <section className="lp-wrap lp-section lp-narrow">
          <h2 className="lp-reveal">Nega SoftLans Edu?</h2>
          <div className="lp-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Imkoniyat</th>
                  <th scope="col">Excel / daftar</th>
                  <th scope="col">SoftLans Edu</th>
                </tr>
              </thead>
              <tbody>
                {comparison.map(([row, ready]) => (
                  <tr key={row}>
                    <th scope="row">{row}</th>
                    <td className="lp-no">
                      <span aria-hidden="true">✕</span>
                      <span className="lp-sr">Yo‘q</span>
                    </td>
                    <td className={ready ? "lp-yes" : "lp-soon"}>
                      {ready ? (
                        <>
                          <span aria-hidden="true">✓</span>
                          <span className="lp-sr">Bor</span>
                        </>
                      ) : (
                        "Tez orada"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section id="savollar" className="lp-wrap lp-section lp-narrow">
          <h2 className="lp-reveal">Ko‘p beriladigan savollar</h2>
          <div className="lp-faq">
            {faq.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="ariza" className="lp-cta lp-dots">
          <div className="lp-wrap lp-split">
            <div className="lp-cta-copy">
              <h2 className="lp-reveal">
                SoftLans Edu bilan markazingizni raqamlashtiring
              </h2>
              <p>
                Ariza qoldiring yoki to‘g‘ridan-to‘g‘ri yozing. Tizimni
                markazingiz misolida ko‘rsatamiz.
              </p>
              <div className="lp-row">
                <a href={TELEGRAM_URL} className="lp-btn lp-btn-primary">
                  <Send size={18} aria-hidden="true" />
                  @abrorOffi
                </a>
                <a href={PHONE_HREF} className="lp-btn lp-btn-light">
                  <Phone size={18} aria-hidden="true" />
                  {PHONE_LABEL}
                </a>
              </div>
            </div>
            <LeadForm />
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <div>
            <strong>SoftLans Edu</strong>
            <span>O‘quv markazlar uchun CRM</span>
          </div>
          <div>
            <a href="#imkoniyatlar">Imkoniyatlar</a>
            <a href="#narxlar">Narxlar</a>
            <a href="#savollar">Savollar</a>
          </div>
          <div>
            <a href={TELEGRAM_URL}>Telegram: @abrorOffi</a>
            <a href={PHONE_HREF}>{PHONE_LABEL}</a>
            <span>© 2026 SoftLans</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
