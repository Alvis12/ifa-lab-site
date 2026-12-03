// K 喵's words, by page. Owner, 11/29: every page should offer its own questions, and the cat on every page should
// have enough to say that a visitor keeps seeing new lines.
//   asks:  questions offered in the 問 K 喵 sheet. The sheet shows four, drawn at random each time it opens: the page's
//          own questions first, then the general ones. Every question must be answerable from this site.
//   lines: what the clay cat says when clicked. The page's lines are mixed with the shared ones and shuffled; nothing
//          repeats until all have been said. Keep each under ~30 characters (zh) / ~60 (en). No figures that change.
type Bi = { zh: string; en: string };
export type PageKey = 'home' | 'research' | 'paper' | 'advisor' | 'members' | 'member' | 'join' | 'history' | 'collaboration' | 'other';

export function pageKey(pathname: string): PageKey {
  const [, , seg = '', slug = ''] = pathname.split('/');
  if (!seg) return 'home';
  if (seg === 'papers') return 'paper';
  if (seg === 'members') return slug ? 'member' : 'members';
  return (['research', 'advisor', 'join', 'history', 'collaboration'] as const).find((k) => k === seg) ?? 'other';
}

const q = (zh: string, en: string): Bi => ({ zh, en });

export const asks: Record<PageKey | 'general', Bi[]> = {
  general: [
    q('碩士班收幾位？', 'How many master’s students does the lab take?'),
    q('一定要做金融題目嗎？', 'Do I have to work on finance?'),
    q('學長姐畢業後去哪？', 'Where did graduates go?'),
    q('老師開哪些課？', 'Which courses does Prof. Chiu teach?'),
    q('實驗室多久 meeting 一次？', 'How often does the lab meet?'),
    q('實驗室有哪些研究領域？', 'What research areas does the lab cover?'),
    q('沒有金融背景可以加入嗎？', 'Can I join without a finance background?'),
    q('實驗室什麼時候成立的？', 'When was the lab founded?'),
    q('怎麼聯絡邱老師？', 'How do I contact Prof. Chiu?'),
    q('實驗室有用到 AI 嗎？', 'Does the lab use AI?'),
    q('最新的論文是哪一篇？', 'What is the lab’s latest paper?'),
    q('實驗室有幾位成員？', 'How many members does the lab have?'),
  ],
  home: [
    q('首頁的 K 線代表什麼？', 'What does the K-line on the home page show?'),
    q('哪個研究領域的論文最多？', 'Which research area has the most papers?'),
    q('實驗室發表過幾篇期刊論文？', 'How many journal papers has the lab published?'),
    q('有幾個國科會計畫？', 'How many NSTC grants does the lab have?'),
    q('實驗室在中央哪個系？', 'Which NCU department is the lab in?'),
    q('什麼是資產定價？', 'What is asset pricing?'),
    q('什麼是行為財務？', 'What is behavioral finance?'),
  ],
  research: [
    q('哪些論文在做機器學習？', 'Which papers use machine learning?'),
    q('工作論文有哪些？', 'What are the working papers?'),
    q('期刊論文裡資產定價佔多少比例？', 'What share of the journal papers are in asset pricing?'),
    q('碩士論文有哪些？', 'What master’s theses has the lab produced?'),
    q('哪篇論文延伸自碩士論文？', 'Which paper grew out of a master’s thesis?'),
    q('國科會計畫在研究什麼？', 'What are the NSTC grants about?'),
    q('2024 年發表了哪些論文？', 'Which papers came out in 2024?'),
    q('有研究台股的論文嗎？', 'Are there papers on the Taiwan stock market?'),
    q('有關處分效果的論文有哪些？', 'Which papers study the disposition effect?'),
  ],
  paper: [
    q('這篇論文的資料是從哪來的？', 'Where does this paper’s data come from?'),
    q('這篇用了什麼方法？', 'What method does this paper use?'),
    q('這篇的作者有誰？', 'Who wrote this paper?'),
    q('這篇登在哪個期刊？', 'Which journal published this paper?'),
    q('還有哪些同領域的論文？', 'What other papers are in the same area?'),
  ],
  advisor: [
    q('邱老師的研究興趣是什麼？', 'What are Prof. Chiu’s research interests?'),
    q('老師以前在業界做過什麼？', 'What did Prof. Chiu do in industry?'),
    q('老師在哪裡念博士？', 'Where did Prof. Chiu do his PhD?'),
    q('老師有哪些證照？', 'Which certifications does Prof. Chiu hold?'),
    q('老師得過什麼獎？', 'What awards has Prof. Chiu received?'),
    q('老師有開英語授課的課嗎？', 'Does Prof. Chiu teach any courses in English?'),
    q('老師的研究室在哪？', 'Where is Prof. Chiu’s office?'),
    q('老師最近發表了哪些論文？', 'What has Prof. Chiu published recently?'),
  ],
  members: [
    q('現在有哪些在學成員？', 'Who are the current members?'),
    q('已經畢業的有誰？', 'Who has graduated?'),
    q('第一屆有哪些人？', 'Who was in the first cohort?'),
    q('學長姐的碩士論文做什麼？', 'What did the graduates write their theses on?'),
    q('有成員得過獎嗎？', 'Have any members won awards?'),
    q('成員都是什麼背景？', 'What backgrounds do members come from?'),
  ],
  member: [
    q('他的碩士論文在做什麼？', 'What was this member’s thesis about?'),
    q('他做過哪些專題或比賽？', 'What projects or competitions has this member done?'),
    q('他和誰同一屆？', 'Who else was in this member’s cohort?'),
  ],
  join: [
    q('怎麼申請加入實驗室？', 'How do I apply to join the lab?'),
    q('寄信給老師要附什麼？', 'What should I attach when emailing Prof. Chiu?'),
    q('入學前要先準備什麼？', 'What should I prepare before starting?'),
    q('要會寫程式嗎？', 'Do I need to know programming?'),
    q('管理組和資訊系統組都可以嗎？', 'Can students from either track join?'),
    q('碩士論文大概做多久？', 'How long does a master’s thesis take?'),
    q('實驗室有英語授課的課嗎？', 'Are there courses taught in English?'),
    q('可以先到實驗室參觀嗎？', 'Can I visit the lab first?'),
  ],
  history: [
    q('實驗室是怎麼開始的？', 'How did the lab start?'),
    q('實驗室得過哪些比賽獎項？', 'What competitions has the lab won?'),
    q('Ched.AI 是什麼？', 'What is Ched.AI?'),
    q('第一篇論文是什麼時候發表的？', 'When was the first paper published?'),
    q('今年實驗室發生了什麼事？', 'What happened at the lab this year?'),
  ],
  collaboration: [
    // the page's own chip already asks how to start (R103: two chips sent the same question)
    q('和兆豐做的是什麼研究？', 'What did the lab study with Mega Bank?'),
    q('實驗室能幫企業做什麼？', 'What can the lab do for a company?'),
    q('有做過金融科技的專案嗎？', 'Has the lab done fintech projects?'),
    q('合作要找誰聯絡？', 'Who do I contact about working together?'),
  ],
  other: [],
};

const l = (zh: string, en: string): Bi => ({ zh, en });

export const catLines: Record<PageKey | 'shared', Bi[]> = {
  shared: [
    l('喵。今天的盤勢是：想睡。', 'Meow. Today’s market outlook: sleepy.'),
    l('我是黏土做的，摸了不會掉毛。', 'I am made of clay. No shedding.'),
    l('我的名字是 K 線的 K。', 'The K in my name is for K-line.'),
    l('紅 K 是漲，綠 K 是跌，台灣是這樣看的。', 'In Taiwan, red candles go up and green go down.'),
    l('我最喜歡的指標是：罐罐指數。', 'My favorite indicator: the treat index.'),
    l('右上角可以問我問題喔。', 'Ask me anything with the button up top.'),
    l('論文要自己寫，我只負責陪。', 'You write the paper. I just keep you company.'),
    l('meeting 的時候我都坐在投影幕前面。', 'In meetings I sit right in front of the projector.'),
    l('我不會預測股價，我只會預測晚餐。', 'I cannot predict prices. I can predict dinner.'),
    l('多點幾下，我還有很多話。', 'Keep clicking. I have plenty more to say.'),
    l('資料清乾淨，模型才會乖。', 'Clean data makes a well-behaved model.'),
    l('p 值小於 0.05，我的尾巴就會翹起來。', 'When p < 0.05, my tail goes up.'),
    l('過度配適就像我吃太多，看起來很好，其實不好。', 'Overfitting is like overeating: looks great, isn’t.'),
    l('我也想上 Google Scholar。', 'I would like a Google Scholar page too.'),
    l('別忘了存檔，我曾經踩到鍵盤。', 'Save your work. I have stepped on keyboards before.'),
    l('相關不等於因果，貓在不等於有魚。', 'Correlation is not causation. A cat is not a fish.'),
    l('這個網站的積木都是黏土捏的。', 'Every brick on this site is shaped from clay.'),
    l('我在每一頁都有位置坐。', 'I have a seat on every page.'),
    l('深夜跑實驗的時候，我都在。', 'I am here for the late-night experiments.'),
    l('分散投資，就像把罐頭藏在不同地方。', 'Diversify, like hiding treats in different places.'),
    l('我的風險偏好：低，除非有罐罐。', 'My risk appetite: low, unless there are treats.'),
    l('回測很漂亮？先檢查有沒有偷看未來。', 'Backtest looks perfect? Check for look-ahead bias.'),
    l('我會說中文和英文，右上角可以切換。', 'I speak Chinese and English. Switch at the top.'),
    l('寫程式卡住？先去喝杯水。', 'Stuck on code? Get a glass of water first.'),
  ],
  home: [
    l('點一根 K 棒，就能看那個領域的論文。', 'Click a candle to see that area’s papers.'),
    l('這些 K 棒是一篇一篇疊起來的。', 'Each candle is stacked one paper at a time.'),
    l('金幣停在成果最多的那根 K 棒上。', 'The coin sits on the candle with the most work.'),
    l('按播放，看實驗室從 0 長大。', 'Press play to watch the lab grow from zero.'),
    l('拖一下 K 線，可以轉角度。', 'Drag the K-line to turn it around.'),
    l('六根 K 棒，六個研究領域。', 'Six candles, six research areas.'),
    l('往下滑，有每個領域的介紹。', 'Scroll down for each research area.'),
  ],
  research: [
    l('這一頁是實驗室的全部成果。', 'This page holds everything the lab has made.'),
    l('上面的按鈕可以只看一個領域。', 'Use the buttons above to show one area.'),
    l('滑過一列，會告訴你它疊在哪座塔。', 'Hover a row to see which tower it sits on.'),
    l('也可以直接搜尋標題或期刊。', 'You can also search titles or journals.'),
    l('即將刊登的論文，排在最前面。', 'Forthcoming papers come first.'),
    l('碩士論文也算成果喔。', 'Master’s theses count as work too.'),
  ],
  paper: [
    l('每篇論文都有一句話白話說明。', 'Every paper has a one-line plain summary.'),
    l('上一頁的積木，就是這一篇。', 'The brick you clicked is this paper.'),
    l('右邊的積木是同領域的其他論文。', 'The bricks nearby are papers in the same area.'),
    l('引用格式可以直接複製。', 'You can copy the citation directly.'),
    l('看不懂沒關係，可以問我。', 'If it is hard to follow, ask me.'),
  ],
  advisor: [
    l('老師愛貓，所以我住在這一頁。', 'The professor loves cats, so I live on this page.'),
    l('老師會彈電吉他，我負責聽。', 'He plays electric guitar. I listen.'),
    l('按照片旁邊的按鈕，老師會變成黏土。', 'Press the button by the photo for the clay version.'),
    l('老師在業界待過，再回來教書。', 'He worked in industry before teaching.'),
    l('那枚金幣是教學優良獎。', 'That gold coin is a teaching award.'),
    l('證照疊起來，也是一面牆。', 'Certificates stack into a wall too.'),
  ],
  members: [
    l('每一屆是一層，越新的越上面。', 'Each cohort is a course; the newest on top.'),
    l('點一塊積木，看那位成員。', 'Click a brick to meet that member.'),
    l('畢業的學長姐也還在牆上。', 'Graduates stay on the wall.'),
    l('下一塊積木，也許是你。', 'The next brick might be you.'),
  ],
  member: [
    l('每位成員都有自己的黏土公仔。', 'Every member has a clay figure.'),
    l('碩士論文都有白話說明。', 'Each thesis has a plain-language summary.'),
    l('想認識他？右上角可以問我。', 'Want to know more? Ask me at the top.'),
  ],
  join: [
    l('寫上名字，看你的積木疊上去。', 'Type your name and watch your brick go on top.'),
    l('寄信按鈕會幫你排好信的格式。', 'The email button lays out the letter for you.'),
    l('附上履歷和成績單，老師比較好認識你。', 'Attach a CV and transcripts so he can get to know you.'),
    l('不會金融也沒關係，我也不會。', 'No finance background? Neither do I.'),
    l('有問題先問我，再寄信也可以。', 'Ask me first, then send the email.'),
    l('每週 meeting 會有點心嗎？我不能說。', 'Snacks at the weekly meeting? I cannot say.'),
  ],
  history: [
    l('這是實驗室一年一年疊起來的樣子。', 'This is the lab, built up year by year.'),
    l('上面的按鈕可以只看一種事件。', 'The buttons above show one kind of event.'),
    l('最上面一層是今年。', 'The top course is this year.'),
    l('得獎那天，我也有吃到罐罐。', 'On award day I got treats too.'),
  ],
  collaboration: [
    l('企業想合作，寫信給老師就可以開始。', 'Companies can start with an email to Prof. Chiu.'),
    l('資料加上模型，可以回答很多問題。', 'Data plus models answers a lot of questions.'),
    l('合作的題目也可以變成碩士論文。', 'A joint project can become a master’s thesis.'),
  ],
  other: [
    l('這裡好像不是你要找的地方。', 'This might not be the page you wanted.'),
    l('上面的選單可以帶你回去。', 'The menu at the top will take you back.'),
  ],
};

/** The page's own items first, then the shared pool. */
export const linesFor = (k: PageKey, lang: 'zh-tw' | 'en') => [...catLines[k], ...catLines.shared].map((x) => (lang === 'en' ? x.en : x.zh));
export const asksFor = (k: PageKey, lang: 'zh-tw' | 'en') => ({
  page: asks[k].map((x) => (lang === 'en' ? x.en : x.zh)),
  general: asks.general.map((x) => (lang === 'en' ? x.en : x.zh)),
});
