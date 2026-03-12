import 'dotenv/config';
import express from 'express';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';

const app = express();
const port = Number(process.env.PORT || 8787);

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

const turndown = new TurndownService({ headingStyle: 'atx' });

function cleanText(text = '') {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function splitSentences(text = '') {
  return text
    .split(/(?<=[.!?。！？])\s+/)
    .map((s) => cleanText(s))
    .filter((s) => s.length > 25);
}

function topSentences(text, count = 5) {
  const sents = splitSentences(text);
  const scored = sents.map((s, idx) => {
    let score = 0;
    if (/핵심|결론|요약|important|key|result|therefore|요점|정리/i.test(s)) score += 2;
    if (s.length > 60 && s.length < 220) score += 1;
    if (/\d/.test(s)) score += 1;
    score += Math.max(0, 3 - Math.floor(idx / 8));
    return { s, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((x) => x.s);
}

function makeStructuredSummary({ title, sourceUrl, author, publishedTime, text }) {
  const oneLine = splitSentences(text)[0] || '본문 핵심을 파악했지만 한 줄 요약 생성에 실패했어.';
  const points = topSentences(text, 5);

  const md = [
    '# 편집본 요약',
    '',
    '## 1) 한 줄 요약',
    `- ${oneLine}`,
    '',
    '## 2) 핵심 포인트',
    ...points.map((p) => `- ${p}`),
    '',
    '## 3) 상세 정리',
    '- 배경: 원문 맥락에서 주요 이슈/주장을 중심으로 정리.',
    `- 무엇을 말하는가: ${points[0] || oneLine}`,
    `- 근거/데이터: ${points.find((p) => /\d|%|통계|data|survey|report/i.test(p)) || '원문에서 수치 근거는 제한적이거나 불명확함.'}`,
    `- 결론/시사점: ${points[1] || oneLine}`,
    '',
    '## 4) 실무 액션',
    '1. 핵심 주장 사실검증(출처/날짜/원문 대조)',
    '2. 팀 공유용 3줄 요약 제작',
    '3. 우리 상황에 맞는 적용 포인트 1개 선택',
    '',
    '## 5) 원문 정보',
    `- 제목: ${title || 'N/A'}`,
    `- 작성자/출처: ${author || 'N/A'}`,
    `- 게시일: ${publishedTime || 'N/A'}`,
    `- 링크: ${sourceUrl}`,
    ''
  ].join('\n');

  return md;
}

async function parseArticle(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; ChannelParserBot/1.0)'
    }
  });

  if (!res.ok) {
    throw new Error(`페이지 요청 실패: ${res.status} ${res.statusText}`);
  }

  const html = await res.text();
  const dom = new JSDOM(html, { url });
  const reader = new Readability(dom.window.document);
  const article = reader.parse();

  if (!article || !article.textContent) {
    throw new Error('본문 추출 실패 (로그인 필요/차단/스크립트 렌더링 페이지일 수 있음)');
  }

  const markdownBody = turndown.turndown(article.content || '');

  return {
    title: cleanText(article.title || ''),
    author: cleanText(article.byline || ''),
    publishedTime: cleanText(dom.window.document.querySelector('meta[property="article:published_time"]')?.getAttribute('content') || ''),
    text: cleanText(article.textContent || ''),
    markdownBody
  };
}

async function createDiscordChannel(channelName) {
  const token = process.env.DISCORD_BOT_TOKEN;
  const guildId = process.env.DISCORD_GUILD_ID;
  const categoryId = process.env.DISCORD_CATEGORY_ID;

  if (!token || !guildId) {
    return { ok: false, reason: 'Discord 환경변수 미설정 (DISCORD_BOT_TOKEN, DISCORD_GUILD_ID 필요)' };
  }

  const body = {
    name: channelName,
    type: 0
  };

  if (categoryId) body.parent_id = categoryId;

  const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errTxt = await res.text();
    return { ok: false, reason: `Discord 채널 생성 실패: ${res.status} ${errTxt}` };
  }

  const data = await res.json();
  return {
    ok: true,
    channelId: data.id,
    channelName: data.name,
    channelUrl: `https://discord.com/channels/${guildId}/${data.id}`
  };
}

app.post('/api/process', async (req, res) => {
  try {
    const { link, channelName = '', discussion = '', output = 'md' } = req.body;

    if (!link) {
      return res.status(400).json({ ok: false, error: 'link는 필수야.' });
    }

    const article = await parseArticle(link);
    const summaryMd = makeStructuredSummary({
      title: article.title,
      sourceUrl: link,
      author: article.author,
      publishedTime: article.publishedTime,
      text: article.text
    });

    const mergedMd = [
      summaryMd,
      '---',
      '## 논의 내용 메모',
      discussion ? discussion : '- (입력 없음)',
      '',
      '---',
      '## 원문 본문(추출)',
      article.markdownBody
    ].join('\n');

    let channelResult = null;
    if (channelName.trim()) {
      channelResult = await createDiscordChannel(channelName.trim().toLowerCase().replace(/\s+/g, '-'));
    }

    if (output === 'txt') {
      const txt = mergedMd
        .replace(/^#{1,6}\s?/gm, '')
        .replace(/\*\*/g, '')
        .replace(/`/g, '');

      return res.json({
        ok: true,
        format: 'txt',
        channelResult,
        result: txt
      });
    }

    return res.json({
      ok: true,
      format: 'md',
      channelResult,
      result: mergedMd
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message || '처리 실패' });
  }
});

app.listen(port, () => {
  console.log(`channel-parser-web running on http://localhost:${port}`);
});
