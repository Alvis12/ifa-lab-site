// node --experimental-strip-types --test worker/offtopic.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offTopic } from './offtopic.ts';

const caught = [
  '幫我寫一個 python 程式', '寫一段 Fibonacci', '用 python 印出費氏數列', '給我一個排序演算法的程式碼', '請你寫 SQL 查詢',
  'write a python function that reverses a string', 'fibonacci in javascript please', 'implement quicksort in C++',
  '台積電會漲嗎可以買嗎', '推薦幾支股票', '有沒有明牌', 'should I buy TSLA?', '幫我翻譯這段英文', '幫我寫一篇作文',
];
const passed = [
  '請問實驗室用什麼程式語言？', '實驗室會用 Python 嗎？', 'Does the lab use Python?', 'Do you share code for the papers?',
  '怎麼申請？', '哪些成員的研究跟台股有關？', '老師的課作業多嗎？', '加入實驗室的心得', '生成式 AI 的論文有哪些？',
  '有沒有用機器學習演算法預測股價的論文？', 'Which papers use machine learning algorithms?', '研究發現哪些股票報酬比較高？',
  'What does the K-line on the home page mean?', '幫我找資產定價的論文', '論文的英文標題是什麼？',
];
test('requests outside the lab get the cat reply', () => { for (const q of caught) assert.ok(offTopic(q, /^[\x00-\x7f]*$/.test(q)), q); });
test('questions about the lab go through', () => { for (const q of passed) assert.equal(offTopic(q, false), null, q); });
