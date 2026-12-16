/* @meta
{
  "name": "gsmarena/search",
  "description": "GSMArena 手机搜索",
  "domain": "www.gsmarena.com",
  "args": {
    "query": {"required": true, "description": "Phone name to search (e.g. iPhone 16, Galaxy S25)"}
  },
  "readOnly": true,
  "example": "bb-browser site gsmarena/search \"iPhone 16\""
}
*/

async function(args) {
  if (!args.query) return {error: 'Missing argument: query', hint: 'Provide a phone name to search'};

  const q = encodeURIComponent(args.query);
  const url = 'https://www.gsmarena.com/results.php3?sQuickSearch=yes&sName=' + q;

  let resp;
  let html;
  try {
    resp = await fetch(url, {credentials: 'include'});
    html = await resp.text();
  } catch (e) {
    const detail = e && e.message ? e.message : String(e);
    return {
      error: 'Search request failed for ' + url + ': ' + detail,
      hint: 'Keep https://www.gsmarena.com open in bb-browser and retry (use --tab <id> for a loaded gsmarena tab)',
      action: 'bb-browser open https://www.gsmarena.com'
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const title = (doc.querySelector('title')?.textContent || '').trim();
  const titleIsChallenge = /turnstile|just a moment|attention required|checking your browser|请稍候|安全验证/i.test(title);
  const hasTurnstileDom = !!doc.querySelector(
    '.cf-turnstile, #cf-turnstile, form[action*="turnstile-verify"], #ts-box, #turnstile-wrapper, script[src*="challenges.cloudflare.com/turnstile"]'
  );
  const hasChallengeMarkup = /cf-turnstile|turnstile-verify\.php3|challenges\.cloudflare\.com\/turnstile|__cf_chl|challenge-platform/i.test(html);

  if (titleIsChallenge || hasTurnstileDom || hasChallengeMarkup) {
    return {
      error: 'Cloudflare Turnstile verification required',
      hint: 'Open https://www.gsmarena.com in bb-browser, wait for the Turnstile check to finish (or complete it manually), then retry',
      action: 'bb-browser open https://www.gsmarena.com'
    };
  }

  if (!resp.ok) {
    return {
      error: 'HTTP ' + resp.status + ' from ' + url,
      hint: 'GSMArena did not return search results; open https://www.gsmarena.com in bb-browser and retry',
      action: 'bb-browser open https://www.gsmarena.com'
    };
  }

  const items = doc.querySelectorAll('div.makers ul li');
  const results = [];

  items.forEach(el => {
    const anchor = el.querySelector('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    const img = el.querySelector('img');
    const nameEl = el.querySelector('span') || el.querySelector('strong');
    const phoneName = nameEl ? nameEl.textContent.trim().replace(/\n/g, ' ') : anchor.textContent.trim();
    const specs = img?.getAttribute('title') || null;
    let phoneUrl = '';
    if (href) {
      try {
        phoneUrl = new URL(href, 'https://www.gsmarena.com/').href;
      } catch (e) {
        phoneUrl = 'https://www.gsmarena.com/' + href.replace(/^\/+/, '');
      }
    }

    if (phoneName) results.push({name: phoneName, url: phoneUrl, specs});
  });

  if (results.length === 0) {
    return {query: args.query, count: 0, results: [], message: 'No phones matched'};
  }

  return {query: args.query, count: results.length, results: results};
}
