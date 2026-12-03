/** 陳昱斌's section: the lap chart's corners. Rules for this folder: CONTRIBUTING.md. */
export type Bi = { zh: string; en: string };
export type Stop = { when: string; title: Bi; text: Bi; next?: boolean };

export const STOPS: Stop[] = [
  {
    when: '2023/01',
    title: { zh: '開始當程式講師', en: 'Started teaching programming' },
    text: {
      zh: '在蘋果芽教國高中生 Python，後來也帶 APCS 課程。為了每天的課堂紀錄，自己寫了一個串 LLM 的小工具，每天省下約 1.5 小時。',
      en: 'Teaching Python to secondary-school students at AppleBud, and later APCS. For the daily class records I wrote a small LLM-backed tool that saves about 1.5 hours a day.',
    },
  },
  {
    when: '2023',
    title: { zh: '作業研究學會專題競賽 佳作', en: 'Honorable mention, ORSTW projects' },
    text: {
      zh: '用 YOLOv4 和 Arduino 自動估算便當熱量，拿下中華民國作業研究學會學生專題競賽佳作。',
      en: 'Estimating lunchbox calories automatically with YOLOv4 and Arduino: honorable mention in the ORSTW student project competition.',
    },
  },
  {
    when: '2024',
    title: { zh: '大專資訊服務創新賽 第一名', en: '1st place, InnoServe Awards' },
    text: {
      zh: '軟體漏洞監控系統（我負責爬蟲、MySQL 和 Flask 後端）拿下產學合作組第一名；同一年還有資安組佳作、中國工程師學會競賽第三名。',
      en: 'A software vulnerability monitor (I built the crawler, MySQL and the Flask backend) took 1st in the industry track; the same year brought an honorable mention in the security track and 3rd at the Chinese Institute of Engineers competition.',
    },
  },
  {
    when: '2025/01',
    title: { zh: '受邀到友達光電報告', en: 'Invited talk at AUO' },
    text: {
      zh: '帶著漏洞監控系統，受邀到友達光電報告。',
      en: 'Invited to present the vulnerability monitor at AUO.',
    },
  },
  {
    when: '2025/07',
    title: { zh: '兆豐證券產學合作', en: 'Mega Securities project' },
    text: {
      zh: '用 20 年以上、40 多項特徵的公開資料預測台股加權指數。台美交易時間先對齊，避免偷看到未來；比較 SVM、LightGBM、XGBoost、TCN，再用 SHAP 解釋模型。',
      en: 'Forecasting the TAIEX from 20+ years of public data and 40+ features. Taiwan and US sessions are aligned first so nothing peeks at the future; SVM, LightGBM, XGBoost and TCN are compared and explained with SHAP.',
    },
  },
  {
    when: '2025/09',
    title: { zh: '進入中央資管碩士班・IFA Lab', en: 'Joined NCU IM and IFA Lab' },
    text: {
      zh: '碩論用多重檢定檢驗台股券商分點的籌碼訊號，也就是上面那張圖想說的事。',
      en: 'My thesis tests Taiwan broker-branch trading signals with multiple-testing methods: the idea in the chart above.',
    },
  },
  {
    when: '2026/06',
    title: { zh: 'WorldQuant IQC Gold Level', en: 'Gold Level, WorldQuant IQC' },
    text: {
      zh: '國際量化競賽 Stage 1 達 Gold Level，成為 BRAIN 平台研究顧問。讓 Claude 想 alpha、基因演算法調參數、BRAIN API 自動回測。',
      en: 'Gold Level in Stage 1 of the International Quant Championship, and a research consultant on BRAIN since: Claude proposes alphas, a genetic algorithm tunes them, the BRAIN API backtests them.',
    },
  },
  {
    when: '2026/07',
    title: { zh: 'Qnity 暑期實習・專案冠軍', en: 'Qnity internship, project winner' },
    text: {
      zh: '一個人從需求訪談做到交接，把實驗室的紙本工單做成平板 App；實習生專案籌辦 100 人以上的 AI 活動，拿下冠軍。',
      en: 'On my own from requirements to handover, I turned the lab’s paper work orders into a tablet app; our intern project, an AI event for 100+ people, won first place.',
    },
  },
  {
    when: '2027/06',
    title: { zh: '預計畢業', en: 'Graduating' },
    text: { zh: '終點線，下一場比賽的起跑線。', en: 'The finish line, and the grid for the next race.' },
    next: true,
  },
];

/** The starting grid: projects, newest on pole. `stat` is the one number that sums each up. */
export type Project = { name: Bi; when: string; tag: Bi; stat: { value: string | Bi; label: Bi }; line: Bi; tech: string[] };

export const PROJECTS: Project[] = [
  {
    name: { zh: 'Alpha 研究自動化', en: 'Automated Alpha Research' },
    when: '2026–',
    tag: { zh: '量化研究・WorldQuant', en: 'Quant research · WorldQuant' },
    stat: { value: 'Gold', label: { zh: 'IQC 2026 Stage 1', en: 'IQC 2026, Stage 1' } },
    line: {
      zh: 'Claude 提出 alpha 想法、基因演算法搜尋參數，再透過 BRAIN API 自動回測，同時控制 LLM 的 token 用量。',
      en: 'Claude proposes alpha ideas, a genetic algorithm searches the parameters and the BRAIN API backtests them, with the LLM’s token use kept in check.',
    },
    tech: ['Python', 'Claude API', 'BRAIN API', 'GA'],
  },
  {
    name: { zh: '台股指數預測', en: 'TAIEX Forecasting' },
    when: '2025–2026',
    tag: { zh: '產學合作・兆豐證券', en: 'Industry project · Mega Securities' },
    stat: { value: '20+', label: { zh: '年的金融資料', en: 'years of market data' } },
    line: {
      zh: '40 多項特徵預測加權指數，先對齊台美交易時間避免前視偏誤；比較四種模型，再用 SHAP 解釋。',
      en: 'Forecasting the TAIEX from 40+ features, with Taiwan and US sessions aligned to avoid look-ahead bias; four models compared and explained with SHAP.',
    },
    tech: ['LightGBM', 'XGBoost', 'TCN', 'SHAP'],
  },
  {
    name: { zh: '實驗室工單 App', en: 'Lab Work-Order App' },
    when: '2026',
    tag: { zh: '實習・Qnity', en: 'Internship · Qnity' },
    stat: { value: '70→95%', label: { zh: 'AI 欄位抽取正確率', en: 'AI field-extraction accuracy' } },
    line: {
      zh: '把 pilot line 與 R&D 的紙本工單做成平板 App，從需求訪談、概念驗證到交接，一個人完成。',
      en: 'Paper work orders for the pilot line and R&D became a tablet app; requirements, proof of concept and handover, all on my own.',
    },
    tech: ['Power Apps', 'Power Automate', 'SharePoint'],
  },
  {
    name: { zh: '軟體漏洞監控', en: 'Software Vulnerability Detection' },
    when: '2024–2025',
    tag: { zh: '大學專題', en: 'Undergraduate project' },
    stat: { value: '1st', label: { zh: '大專資訊服務創新賽', en: 'InnoServe Awards' } },
    line: {
      zh: '我負責爬蟲、MySQL 資料庫與 Flask 後端；拿下產學合作組第一名，受邀到友達光電報告。',
      en: 'I built the crawler, the MySQL database and the Flask backend; 1st in the industry track and an invited talk at AUO.',
    },
    tech: ['Python', 'MySQL', 'Flask'],
  },
  {
    name: { zh: '便當熱量偵測', en: 'Lunchbox Calorie Detection' },
    when: '2023–2024',
    tag: { zh: '大學專題', en: 'Undergraduate project' },
    stat: { value: { zh: '佳作', en: 'Merit' }, label: { zh: '作業研究學會專題競賽', en: 'ORSTW project competition' } },
    line: {
      zh: '用 YOLOv4 與 Arduino 自動估算便當的熱量。',
      en: 'Estimating the calories in a lunchbox automatically with YOLOv4 and Arduino.',
    },
    tech: ['YOLOv4', 'Arduino'],
  },
];
