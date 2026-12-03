// 2026-12-03 owner: asked to write Python or a Fibonacci sequence, K-meow (the model) did it. A request outside the lab
// gets a short reply in the cat's voice instead, with no model call (so no cost), and a pointer back to what it knows.
// Only requests to *produce* something are caught; questions about the lab ("does the lab use Python?", "do you share
// code?", "how much homework does the course give?") still go through. Tests: worker/offtopic.test.ts.

const BACK = { zh: '想知道實驗室的事可以問我：研究什麼、有哪些成員、怎麼加入。', en: ' Ask me about the lab instead: its research, its members, or how to join.' };

// a request: "help me / write a / give me / implement / debug …", not "請問" (a question)
const MAKE = /幫我|幫忙寫|給我|請你|寫(?:一|個|段|支|出|成)|實作|debug|修.{0,4}(?:bug|錯誤)|\b(write|implement|generate|code up|give me|solve|debug)\b/i;
const CODE = /程式|程式碼|代碼|函式|函數|演算法|腳本|爬蟲|python|javascript|\bjava\b|c\+\+|\bsql\b|\bhtml\b|leetcode|\bfunction\b|\bscript\b|\bprogram\b|\balgorithm\b|\bcode\b|質數|\bprimes?\b/i;
const TIP = /明牌|報牌|該買|要不要買|可以買嗎|能買嗎|推薦.{0,6}(?:股票|個股|標的|ETF)|\b(stock tips?|should i (buy|sell)|what stock should|price target)\b/i;
const CHORE = /幫我翻譯|翻譯(?:成|一下|這)|寫一篇|作文|讀書報告|寫作業|做作業|\b(translate (this|it|into)|do my homework|write (an|my|me an?) essay)\b/i;

export function offTopic(q: string, en: boolean): string | null {
  const back = en ? BACK.en : BACK.zh;
  if (/費氏|費波那契|費波納契|斐波那契|fibonacci/i.test(q))
    return en
      ? `1, 1, 2, 3, 5, 8… that is as far as a cat counts before wandering back to the candles. Fibonacci does turn up in markets, though: chart readers draw "retracement" lines at 38.2% and 61.8%. Writing out the sequence is not my job here.${back}`
      : `1、1、2、3、5、8……喵數到這裡就跑回去看 K 棒了。費氏數列在市場上倒是真的有人用：看線的人會在 38.2%、61.8% 畫「回撤線」找支撐。幫你寫數列就不是我的工作了。${back}`;
  if (MAKE.test(q) && CODE.test(q))
    return en ? `My paws only type print("meow"). Writing programs is not something I do here.${back}` : `喵的肉球只打得出 print("喵")，寫程式就不幫忙了。${back}`;
  if (TIP.test(q))
    return en
      ? `No tips from me. The lab studies how markets behave; it does not call where they go next, and neither does its cat. Investing involves risk.${back}`
      : `明牌我不報喔。實驗室研究市場怎麼運作，不預測明天漲跌，貓也一樣。投資有賺有賠，喵也是。${back}`;
  if (CHORE.test(q)) return en ? `That one is beyond a lab website's cat.${back}` : `這個超出實驗室網站小貓的範圍了。${back}`;
  return null;
}
