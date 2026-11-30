import type { Bi } from '@/i18n/ui';

/** Site-wide lab facts. Migrated from sites.google.com/view/ifa-lab on 2026-11-25. */
export const lab = {
  name: { zh: '智能金融分析實驗室', en: 'Intelligent Finance Analytics Lab' } satisfies Bi,
  short: 'IFA Lab',
  tagline: { zh: '在金融創新與洞察上領先', en: 'Leadership in finance innovation and insights' } satisfies Bi,
  dept: { zh: '國立中央大學 管理學院 資訊管理學系', en: 'Department of Information Management, National Central University' } satisfies Bi,
  founded: '2023-08',
  mission: [
    {
      zh: 'IFA Lab 是中央大學資管系的金融科技與 AI 實驗室，研究範圍涵蓋金融智慧、資料分析、AI 與機器學習、資產定價、行為財務、實證財務、財務預測，以及應用開發與視覺化。',
      en: 'IFA Lab is a fintech and AI research lab in the Department of Information Management at National Central University. Our work spans financial intelligence, data analytics, AI and machine learning, asset pricing, behavioral finance, empirical finance, forecasting, and application development and visualization.',
    },
    {
      zh: '我們做能把預測做得更準的模型，讓要做決策的人多一份可靠的依據。',
      en: 'We advance finance through innovative research and build models that improve forecast accuracy for decision-makers.',
    },
    {
      zh: '我們連結財務理論、資訊科技與實務，為產業、政府與學術界提供可用的成果。',
      en: 'We bridge financial theory, information technology and practice for industry, government and academia.',
    },
  ] satisfies Bi[],
  contact: {
    email: 'hychiu@ncu.edu.tw',
    phone: '+886-3-4227151 ext. 66533',
    /** Where the students work. */
    lab: { zh: '中央大學 志希館 712 室', en: 'Room 712, Zhixi Building, National Central University' } satisfies Bi,
    /** The advisor's office (department faculty page). */
    room: { zh: '邱信瑜老師辦公室：管理二館 I1‑932', en: 'Prof. Chiu’s office: Room I1‑932, Management Building II' } satisfies Bi,
    address: { zh: '32001 桃園市中壢區中大路 300 號', en: 'No. 300, Zhongda Rd., Zhongli District, Taoyuan City 32001, Taiwan' } satisfies Bi,
  },
};

export type AreaKey = 'empirical' | 'behavioral' | 'pricing' | 'ai' | 'forecast' | 'apps';

/** The six research areas. `clay` picks the block colour on the research city. */
export const areas: { key: AreaKey; name: Bi; blurb: Bi; clay: string; /** for tight spots like filter chips */ short?: Bi }[] = [
  { key: 'empirical', clay: 'blue', name: { zh: '實證財務', en: 'Empirical Finance' }, blurb: { zh: '資安事件與股價同步性、台股實證研究回顧。', en: 'Cyber incidents and stock price synchronicity; a review of Taiwan stock market research.' } },
  { key: 'behavioral', clay: 'pink', name: { zh: '行為財務', en: 'Behavioral Finance' }, blurb: { zh: '處分效果、投資人關注與情緒。', en: 'Disposition effect, investor attention and sentiment.' } },
  { key: 'pricing', clay: 'sun', name: { zh: '資產定價', en: 'Asset Pricing' }, blurb: { zh: '隨機優勢、異常報酬與衍生性商品定價。', en: 'Stochastic dominance, anomalies and derivative pricing.' } },
  { key: 'ai', clay: 'down', name: { zh: 'AI 與機器學習', en: 'AI and Machine Learning' }, blurb: { zh: '可解釋 AI、混合模型與大型語言模型。', en: 'Explainable AI, hybrid models and LLMs.' } },
  { key: 'forecast', clay: 'up', name: { zh: '財務預測', en: 'Financial Forecasting' }, blurb: { zh: '圖神經網路、相似性預測與時序模型。', en: 'Graph networks, similarity-based and time-series forecasting.' } },
  { key: 'apps', clay: 'violet', name: { zh: '應用與視覺化', en: 'Applications and Visualization' }, short: { zh: '應用與視覺化', en: 'Apps & Viz' }, blurb: { zh: '投資推薦系統、AI 助手與資料視覺化。', en: 'Investment recommenders, AI assistants and data visualization.' } },
];

export const advisor = {
  name: { zh: '邱信瑜', en: 'Hsin-Yu Chiu' } satisfies Bi,
  title: { zh: '副教授兼副系主任', en: 'Associate Professor and Deputy Chair' } satisfies Bi,
  /** College office role, from the College of Management site (mgt.ncu.edu.tw, 2025-08). The office runs AACSB accreditation. */
  office: { zh: '管理學院 學習確保與國際認證辦公室執行長', en: 'Executive Director, Office of Assurance of Learning and International Accreditation (AACSB), College of Management' } satisfies Bi,
  officeUrl: 'https://www.mgt.ncu.edu.tw/zh-TW/article/2025-08-01%2016:00:26',
  researchGateUrl: 'https://www.researchgate.net/profile/Hsin-Yu-Chiu-qiuxinyu',
  scholarUrl: 'https://scholar.google.com/citations?user=nU87o9kAAAAJ',
  /** Courses taught in 115-1 and 115-2 (NCU course catalogue; 115-2 from the owner's screenshot of the catalogue, 2026-11-30). Code prefix: MT college, IM dept, FM finance, MB IMBA; 1–4 = undergraduate year, 5–6 = graduate, A = in-service master's. */
  courses: [
    { level: 'ug', code: 'MT1051', name: { zh: '程式設計：Python', en: 'An Introduction to Computing: Python' }, note: { zh: '管理學院大一必修', en: 'College of Management, year 1, required' } },
    { level: 'ug', code: 'MT2042', name: { zh: '統計學', en: 'Statistics' }, note: { zh: '管理學院大二必修，全學年；115-2 有英語授課班', en: 'College of Management, year 2, required, full year; an English-taught section in spring 2027' } },
    { level: 'ug', code: 'IM2030', name: { zh: '財務管理', en: 'Financial Management' }, note: { zh: '資管系大二選修', en: 'Information Management, year 2, elective' } },
    { level: 'ug', code: 'IM2038', name: { zh: 'Python', en: 'Python' }, note: { zh: '資管系大二選修，英語授課', en: 'Information Management, year 2, elective, taught in English' } },
    { level: 'ug', code: 'FM3035', name: { zh: '財務資訊管理', en: 'Financial Information Management' }, note: { zh: '財金系大三選修', en: 'Finance, year 3, elective' } },
    { level: 'grad', code: 'IM6069', name: { zh: '財務管理', en: 'Financial Management' }, note: { zh: '資管所碩博同修；碩士班管理組必修六選三、系統組必修四選一', en: 'Information Management graduate program, master’s and PhD; one of the required-choice courses in both master’s tracks' } },
    { level: 'grad', code: 'MB5015', name: { zh: '商業研究方法', en: 'Business Research Methods' }, note: { zh: '國際經營管理碩士學位學程必修，英語授課，與鄭明松老師合開', en: 'IMBA program, required, taught in English, co-taught with Prof. Ming-Sung Cheng' } },
    { level: 'grad', code: 'IMA010', name: { zh: '電子商務財務管理', en: 'Financial Management in E-Commerce' }, note: { zh: '資管在職專班必修', en: 'Executive master’s program, required' } },
  ] satisfies { level: 'ug' | 'grad'; code: string; name: Bi; note: Bi }[],
  // NCU Scholars (scholars.ncu.edu.tw) stopped resolving in 2026-11; the department's faculty page is the official profile
  facultyUrl: 'https://im.mgt.ncu.edu.tw/teacher',
  /** NCU's own CV page for him (iTeacher); verified 2026-11-28 */
  iTeacherUrl: 'https://cis.ncu.edu.tw/iTeacher/home/0x19d05e8574cbe7058600d4b66bbde0aa',
  awards: [{ zh: '113 學年度管理學院教學優良獎', en: 'Teaching Excellence Award, College of Management, NCU (2024⁠–⁠25)' }] satisfies Bi[],
  bio: {
    zh: '政治大學金融學博士（指導教授：江彌修），曾任中央研究院經濟研究所博士後研究（與許育進合作）。進入學界前在宏泰人壽與元大銀行從事風險管理、衍生性商品定價與商品開發。研究聚焦資產定價、行為財務、AI 與機器學習，以及用歷史資料建構投資組合。',
    en: 'PhD in Money and Banking from National Chengchi University (advisor: Mi-Hsiu Chiang), followed by a postdoc at the Institute of Economics, Academia Sinica, with Yu-Chin Hsu. Before academia he worked on risk management, derivatives pricing and product development at Hontai Life Insurance and Yuanta Bank. His research focuses on asset pricing, behavioral finance, AI and machine learning, and portfolio formation from historical data.',
  } satisfies Bi,
  education: [
    { degree: { zh: '博士', en: 'PhD' }, school: { zh: '國立政治大學 金融學系', en: 'National Chengchi University, Money and Banking' }, period: '2009–2016' },
    { degree: { zh: '碩士', en: 'Master’s' }, school: { zh: '國立中央大學 財務金融學系', en: 'National Central University, Finance' }, period: '2004–2006' },
    { degree: { zh: '學士', en: 'B.B.A.' }, school: { zh: '國立臺灣大學 工商管理學系', en: 'National Taiwan University, Business Administration' }, period: '1999–2004' },
  ],
  experience: [
    { title: { zh: '副教授', en: 'Associate Professor' }, org: { zh: '中央大學 資訊管理學系', en: 'NCU, Information Management' }, kind: 'academia', period: '2023/02–' },
    { title: { zh: '副教授', en: 'Associate Professor' }, org: { zh: '屏東大學 財務金融學系', en: 'National Pingtung University, Finance' }, kind: 'academia', period: '2020/08–2023/01' },
    { title: { zh: '助理教授', en: 'Assistant Professor' }, org: { zh: '屏東大學 財務金融學系', en: 'National Pingtung University, Finance' }, kind: 'academia', period: '2017/08–2020/07' },
    { title: { zh: '博士後研究', en: 'Postdoctoral Researcher' }, org: { zh: '中央研究院 經濟研究所', en: 'Institute of Economics, Academia Sinica' }, kind: 'academia', period: '2017/01–2017/07' },
    { title: { zh: '襄理', en: 'Assistant Manager' }, org: { zh: '元大銀行 金融交易行銷部', en: 'Yuanta Bank, Treasury Marketing' }, kind: 'industry', period: '2009/03–2009/09' },
    { title: { zh: '風險管理專員', en: 'Risk Management Specialist' }, org: { zh: '宏泰人壽', en: 'Hontai Life Insurance' }, kind: 'industry', period: '2008/01–2009/02' },
  ],
  licenses: [
    { zh: '金融風險管理師（FRM）', en: 'Financial Risk Manager (FRM)' },
    { zh: '證券高級業務員', en: 'Senior Securities Specialist' },
    { zh: '期貨業務員', en: 'Futures Specialist' },
    { zh: '理財規劃人員', en: 'Financial Planning Personnel' },
    { zh: '外匯交易專業能力測驗', en: 'Proficiency Test on Foreign Exchange Trading' },
    { zh: '理財規劃人員專業能力測驗', en: 'Proficiency Test for Financial Planning Personnel' },
  ] satisfies Bi[],
  research: ['Data Science & Fintech', 'Behavioral & Empirical Finance', 'Asset Pricing', 'Similarity-based Prediction', 'Machine Learning', 'Derivatives Pricing', 'Risk Management', 'Credit Market'],
  /** Shown as tags; the bands go on their own line so a name like Porter Robinson never splits. */
  hobbies: [
    { zh: '電吉他與樂團', en: 'Electric guitar & band' },
    { zh: '搖滾', en: 'Rock' }, { zh: '金屬', en: 'Metal' },
    { zh: 'Breakbeat', en: 'Breakbeat' }, { zh: 'Trance', en: 'Trance' }, { zh: 'House', en: 'House' }, { zh: 'Fusion', en: 'Fusion' },
    { zh: '愛貓', en: 'Cat lover' },
  ] satisfies Bi[],
  artists: ['The Gathering', 'Porter Robinson', 'Snarky Puppy'],
};

export const studentProjects = [
  {
    name: 'Ched.AI',
    year: 2024,
    award: { zh: '2024 GenAI Stars 創意創客組優選', en: 'Merit Award, Creative Maker track, GenAI Stars 2024' } satisfies Bi,
    desc: {
      zh: '給企業金融授信人員（AO）用的生成式 AI 助手：上傳企業的財報與徵信資料，直接用對話問營運、財務比率與風險，省下翻文件寫授信報告的時間。可接 OpenAI，也能用 Ollama 在本機跑 Llama 3，敏感資料不必出門。',
      en: 'A generative-AI assistant for corporate-banking account officers: upload a company’s financial statements and credit files, then ask about operations, ratios and risks in plain conversation instead of digging through documents to write a credit report. Runs on OpenAI or locally on Llama 3 via Ollama, so sensitive data can stay in-house.',
    } satisfies Bi,
    members: ['yun-cheng-chiang', 'dao-en-liu', 'chia-en-tsai', 'ju-shen-huang'],
    links: [{ label: 'GitHub', url: 'https://github.com/OG-Matcha/Credit-Report' }],
    photo: 'chad-ai',
    photoAlt: { zh: 'Ched.AI 團隊四人在 2024 GenAI Stars 合影，手比 C 字', en: 'The four-person Ched.AI team at GenAI Stars 2024, making a C with their hands' } satisfies Bi,
  },
] as {
  name: string; year: number; desc: Bi; members: string[]; award?: Bi; by?: Bi;
  links: { label: string; url: string }[]; photo?: string; photoAlt?: Bi;
}[];
