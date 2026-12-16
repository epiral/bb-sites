/* @meta
{
  "name": "cnblogs/search",
  "description": "博客园技术文章搜索",
  "domain": "zzkx.cnblogs.com",
  "args": {
    "query": {"required": true, "description": "Search query"},
    "page": {"required": false, "description": "Page number (default 1)"}
  },
  "readOnly": true,
  "example": "bb-browser site cnblogs/search \"Python\""
}
*/

async function(args) {
  const query = args.query;
  if (!query) return {error: 'query is required'};
  const page = Math.max(1, parseInt(args.page, 10) || 1);

  const endpoint = 'https://zzkx.cnblogs.com/s';
  const url = endpoint + '?w=' + encodeURIComponent(query) + '&p=' + page;

  let resp;
  try {
    resp = await fetch(url, {credentials: 'include'});
  } catch (e) {
    // Keep the query and raw browser error text out of the error message so
    // neither can be mistaken for a session problem by the CLI hint logic.
    const reason = e && e.name ? String(e.name) : 'network error';
    return {error: 'Failed to fetch ' + endpoint + ' (' + reason + ')', hint: 'Check network access to zzkx.cnblogs.com and retry.'};
  }

  if (!resp.ok) {
    return {error: 'HTTP ' + resp.status + ' from ' + endpoint + ' (search request was not accepted)'};
  }

  const html = await resp.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const isChallengePage =
    /<title>\s*搜索结果提示\s*[-–—]\s*博客园找找看\s*<\/title>/i.test(html) ||
    html.includes('请完成人机验证') ||
    html.includes('拖动滑块') ||
    /id=["']captcha-button["']/i.test(html) ||
    /\/assets\/captcha\/captcha(?:\.min)?\.js/i.test(html) ||
    /\/scripts\/zzk-captcha\.js/i.test(html);

  if (isChallengePage) {
    return {
      error: 'Human verification required: cnblogs search returned a slider captcha page instead of results',
      hint: '在浏览器打开 https://zzkx.cnblogs.com 并点击“验证”完成滑块后重试（命令: bb-browser open https://zzkx.cnblogs.com）。'
        + '验证复用机制：前端 /scripts/zzk-captcha.js 只会把滑块结果 POST 到 /captcha/verify，成功后刷新页面；'
        + '验证状态由站点服务端基于会话 Cookie .AspNetCore.Session 判定（HttpOnly、会话级、响应头未给 Max-Age/Expires），'
        + '前端代码和验证接口没有公开具体有效期，adapter 也读不到该 HttpOnly Cookie。'
        + '本 adapter 每次运行都会自动检测验证页，验证未通过或失效时会再次返回本提示，届时重新过一次滑块即可。'
        + '（响应头里 affinity 的 Max-Age=14400 是网关会话粘滞，不是验证码有效期。）',
      action: 'bb-browser open https://zzkx.cnblogs.com'
    };
  }

  const items = doc.querySelectorAll('.searchItem');
  const results = [];

  items.forEach(item => {
    const titleEl = item.querySelector('.searchItemTitle a');
    if (!titleEl) return;

    const title = (titleEl.textContent || '').trim();
    if (!title) return;

    const href = titleEl.getAttribute('href') || '';

    const authorEl = item.querySelector('.searchItemInfo-userName a');
    const author = authorEl ? (authorEl.textContent || '').trim() : '';

    const snippetEl = item.querySelector('.searchCon');
    const snippet = snippetEl ? (snippetEl.textContent || '').trim() : '';

    const dateEl = item.querySelector('.searchItemInfo-publishDate');
    const date = dateEl ? (dateEl.textContent || '').trim() : '';

    const viewEl = item.querySelector('.searchItemInfo-views');
    const views = viewEl ? (viewEl.textContent || '').trim() : '';

    results.push({
      title: title,
      url: href,
      author: author,
      snippet: snippet.substring(0, 300),
      date: date,
      views: views
    });
  });

  if (results.length === 0) {
    return {
      query: query,
      page: page,
      count: 0,
      results: [],
      hint: 'No results found for this query/page on cnblogs search.'
    };
  }

  return {
    query: query,
    page: page,
    count: results.length,
    results: results
  };
}
