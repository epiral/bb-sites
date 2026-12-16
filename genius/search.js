/* @meta
{
  "name": "genius/search",
  "description": "Genius 歌曲/歌词搜索",
  "domain": "genius.com",
  "args": {
    "query": { "type": "string", "required": true, "description": "搜索关键词" }
  },
  "readOnly": true,
  "example": "bb-browser site genius/search \"bohemian rhapsody\""
}
*/

async function(args) {
  if (!args.query) return { error: 'Missing argument: query', hint: 'Provide a song or artist name to search' };

  const endpoint = 'https://genius.com/api/search/multi';
  const apiUrl = `${endpoint}?q=${encodeURIComponent(args.query)}`;

  let status = 0;
  let text = '';
  try {
    const resp = await fetch(apiUrl, { credentials: 'include' });
    status = resp.status;
    text = await resp.text();
  } catch (err) {
    const reason = (err && err.message) ? err.message : String(err);
    return {
      error: `Genius search request failed: ${reason} (${endpoint})`,
      hint: 'Open https://genius.com in bb-browser, wait for the page to finish loading, then retry',
      action: 'bb-browser open https://genius.com'
    };
  }

  let data = null;
  let parseFailed = false;
  try {
    data = JSON.parse(text);
  } catch (err) {
    parseFailed = true;
  }

  // Cloudflare challenge responses are HTML, not JSON. The API 403 page may use
  // <title>Genius</title> rather than "Just a moment", so inspect the body as well.
  const titleMatch = text.match(/<title[^>]*>([^<]*)<\/title>/i);
  const title = titleMatch ? titleMatch[1] : '';
  const challengeTitle = /just a moment|请稍候|attention required|checking your browser/i.test(title);
  const challengeMarker = /__cf_chl|challenge-platform|cf-turnstile|cf-challenge|cloudflare|just a moment|请稍候|attention required/i.test(text);

  if (parseFailed && (challengeTitle || challengeMarker)) {
    return {
      error: 'Cloudflare verification required',
      hint: 'Open https://genius.com in bb-browser and complete the Cloudflare check until the normal page loads, then retry',
      action: 'bb-browser open https://genius.com'
    };
  }

  if (status < 200 || status >= 300) {
    // Do not put 401/403 in the message/hint: the CLI treats those tokens as a login error.
    return {
      error: 'Genius API request failed',
      status: status,
      url: apiUrl,
      hint: 'Open https://genius.com in bb-browser and confirm the search page loads normally, then retry',
      action: 'bb-browser open https://genius.com'
    };
  }

  if (parseFailed) {
    return {
      error: 'Genius API returned a non-JSON response',
      status: status,
      url: apiUrl,
      hint: 'Open https://genius.com in bb-browser and confirm the search page loads normally, then retry',
      action: 'bb-browser open https://genius.com'
    };
  }

  const sections = data?.response?.sections || [];
  const songSection = sections.find(s => s.type === 'song') || sections[0];
  if (!songSection || !songSection.hits || songSection.hits.length === 0) {
    return { query: args.query, count: 0, results: [] };
  }

  const results = songSection.hits.map(hit => {
    const r = hit.result;
    return {
      title: r.title,
      artist: r.primary_artist?.name,
      url: r.url,
      image: r.song_art_image_url,
      pageviews: r.stats?.pageviews || null
    };
  });

  return { query: args.query, count: results.length, results };
}
