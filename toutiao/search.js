/* @meta
{
  "name": "toutiao/search",
  "description": "今日头条搜索 (Toutiao search: title, snippet, source)",
  "domain": "so.toutiao.com",
  "startPath": "/search?keyword=",
  "args": {
    "query": {"required": true, "description": "搜索关键词"},
    "count": {"required": false, "description": "返回结果数量 (默认 10, 最多 20)"}
  },
  "readOnly": true,
  "example": "bb-browser site toutiao/search AI"
}
*/

async function(args) {
  if (!args.query) return {error: 'Missing argument: query', hint: 'Provide a search keyword'};
  const count = Math.min(parseInt(args.count) || 10, 20);

  const url = 'https://so.toutiao.com/search?keyword=' + encodeURIComponent(args.query) + '&pd=information&dvpf=pc';

  // https://so.toutiao.com/ redirects to https://www.toutiao.com/. Fetching the
  // search page from there is cross-origin and gets blocked by Toutiao's security
  // SDK / CORS ("TypeError: Failed to fetch"), so the adapter must really run on
  // so.toutiao.com (meta.startPath makes the daemon open /search directly).
  if (location.hostname !== 'so.toutiao.com') {
    return {
      error: 'Wrong page origin: ' + location.hostname + ' (expected so.toutiao.com)',
      hint: 'The adapter is running on ' + location.hostname + ', so the request to ' + url + ' is cross-origin and gets blocked by Toutiao\'s security SDK / CORS. Open ' + url + ' and run the adapter on that tab.',
      action: 'bb-browser open https://so.toutiao.com/search',
      url
    };
  }

  let resp;
  try {
    resp = await fetch(url, {credentials: 'include'});
  } catch (e) {
    const msg = (e && e.message) ? e.message : String(e);
    return {
      error: 'Search request failed: ' + msg + ' (' + url + ')',
      hint: 'fetch(' + url + ') did not complete on ' + location.hostname + '; the request was aborted or blocked by the page security SDK before a response arrived.',
      action: 'bb-browser open https://so.toutiao.com/search',
      url
    };
  }

  if (!resp.ok) {
    const status = resp.status;
    if (status === 401 || status === 403) {
      return {
        error: 'HTTP ' + status + ' for ' + url,
        hint: 'Toutiao rejected the search request; the browser session may need login or human verification.',
        action: 'bb-browser open https://so.toutiao.com/search',
        url,
        status
      };
    }
    return {
      error: 'HTTP ' + status + ' for ' + url,
      hint: 'Search page returned HTTP ' + status + '; retry, or open ' + url + ' in the browser to inspect.',
      action: 'bb-browser open https://so.toutiao.com/search',
      url,
      status
    };
  }

  const html = await resp.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const results = [];
  const TIME_RE = /^(?:\d{1,2}(?:小时|分钟|天)前|前天[\d:]*|昨天[\d:]*|今天[\d:]*|\d{4}[-/.]\d{2}[-/.]\d{2}.*)$/;

  function clean(s) {
    return (s || '').replace(/\s+/g, ' ').trim();
  }

  // Helper: extract clean article URL from jump redirect chain
  function extractArticleUrl(href) {
    if (!href) return '';
    try {
      // Decode nested jump URLs to find the real toutiao article URL
      let decoded = href;
      for (let i = 0; i < 5; i++) {
        const match = decoded.match(/toutiao\.com(?:%2F|\/)+a?(\d{15,})/);
        if (match) return 'https://www.toutiao.com/article/' + match[1] + '/';
        const groupMatch = decoded.match(/group(?:%2F|\/)(\d{15,})/);
        if (groupMatch) return 'https://www.toutiao.com/article/' + groupMatch[1] + '/';
        decoded = decodeURIComponent(decoded);
      }
    } catch (e) {}
    return href;
  }

  // Parse one cs-card: title in .cs-header, snippet in .cs-text blocks,
  // source / comment count / time in the .cs-source-content row.
  function parseCard(card) {
    const titleLink = card.querySelector('.cs-header a') || card.querySelector('a[href*="search/jump"]');
    if (!titleLink) return null;

    const title = clean(titleLink.textContent);
    if (!title || title.length < 2) return null;
    // Skip non-result links like "去西瓜搜" / "去抖音搜"
    if (title.includes('去西瓜搜') || title.includes('去抖音搜')) return null;

    let snippet = '';
    const textBlocks = [];
    card.querySelectorAll('.cs-text').forEach(el => {
      if (el.closest('.cs-header') || el.closest('.cs-source')) return;
      const t = clean(el.textContent);
      if (t && !textBlocks.includes(t)) textBlocks.push(t);
    });
    snippet = textBlocks.join(' ');

    let source = '';
    let time = '';
    card.querySelectorAll('.cs-source-content span').forEach(span => {
      const t = clean(span.textContent);
      if (!t || /^\d+评论$/.test(t)) return;
      if (TIME_RE.test(t)) {
        if (!time) time = t;
        return;
      }
      if (!source) source = t;
    });

    // Fallback for older/alternate card markup: derive snippet/source/time from text
    if (!snippet || !source) {
      let rest = clean(card.textContent);
      const titleIdx = rest.indexOf(title);
      if (titleIdx >= 0) rest = rest.substring(titleIdx + title.length).trim();
      rest = rest.replace(/\d+评论/g, '').trim();

      const timeMatch = rest.match(/((?<=[^\d])|^)(\d{1,2}(?:小时|分钟|天)前|前天[\d:]*|昨天[\d:]*|\d{4}[-/.]\d{2}[-/.]\d{2}.*)$/);
      if (timeMatch) {
        if (!time) time = (timeMatch[2] || timeMatch[0]).trim();
        rest = rest.substring(0, rest.length - timeMatch[0].length).trim();
      }

      if (!source) {
        const sourceMatch = rest.match(/^([\s\S]+?)([\u4e00-\u9fa5A-Za-z0-9][\u4e00-\u9fa5A-Za-z0-9_\s]{1,19})$/);
        if (sourceMatch && sourceMatch[1].length > 10) {
          source = sourceMatch[2].trim();
          if (!snippet) snippet = sourceMatch[1].trim();
        }
      }
      if (!snippet) snippet = rest;
    }

    return {
      title,
      snippet: snippet.substring(0, 300),
      source,
      time,
      url: extractArticleUrl(titleLink.getAttribute('href') || '')
    };
  }

  // Strategy 1: SSR HTML uses cs-card containers
  const cards = doc.querySelectorAll('.cs-card');
  for (const card of cards) {
    const item = parseCard(card);
    if (!item) continue;
    results.push(item);
    if (results.length >= count) break;
  }

  // Strategy 2: Fallback to finding jump links with article IDs
  if (results.length === 0) {
    const links = doc.querySelectorAll('a[href*="search/jump"]');
    for (const link of links) {
      const text = clean(link.textContent);
      if (!text || text.length < 4) continue;
      // Skip navigation/promo links
      if (text.includes('去西瓜搜') || text.includes('去抖音搜') || text.includes('APP')) continue;

      const href = link.getAttribute('href') || '';
      // Only include links that point to actual articles
      if (!href.match(/toutiao\.com|group|a\d{10,}/)) continue;

      const articleUrl = extractArticleUrl(href);
      if (results.some(r => r.title === text)) continue;

      // Try to get snippet from sibling/parent context
      let snippet = '';
      const container = link.closest('[class*="card"]') || link.parentElement?.parentElement;
      if (container) {
        const containerText = clean(container.textContent);
        const afterTitle = containerText.indexOf(text);
        if (afterTitle >= 0) {
          const rest = containerText.substring(afterTitle + text.length).trim();
          if (rest.length > 10) snippet = rest.substring(0, 300);
        }
      }

      results.push({title: text, snippet, source: '', time: '', url: articleUrl});
      if (results.length >= count) break;
    }
  }

  if (results.length === 0) {
    const needVerify = /请完成人机验证|安全验证|验证码|滑动验证/.test(html);
    return {
      error: needVerify ? 'Toutiao requires human verification' : 'No results found',
      hint: needVerify
        ? 'Toutiao returned a verification page. Complete the verification in the browser tab, then retry.'
        : 'Toutiao may require login or changed its result markup. Open ' + url + ' in the browser and check the page, or use toutiao/hot instead.',
      action: 'bb-browser open https://so.toutiao.com/search',
      query: args.query,
      url
    };
  }

  return {
    query: args.query,
    count: results.length,
    results
  };
}
