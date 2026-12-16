/* @meta
{
  "name": "ctrip/search",
  "description": "携程目的地搜索 (Ctrip destination search: name, type, displayType, city, province, country, score, lat/lon)",
  "domain": "www.ctrip.com",
  "args": {
    "query": {"required": true, "description": "搜索关键词，如城市名或景点名"},
    "count": {"description": "可选，最多返回的结果条数（正整数；不传则返回 API 全部结果，最多 15 条）"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site ctrip/search \"三亚\""
}
*/

async function ctripSearch(args) {
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query) {
    return {error: 'query is required', hint: 'Usage: bb-browser site ctrip/search "<keyword>"'};
  }

  // Optional client-side limit: the API ignores pageSize and always returns up to 15 items.
  let count = null;
  if (args.count !== undefined && args.count !== null && String(args.count).trim() !== '') {
    const parsed = Number(args.count);
    if (Number.isInteger(parsed) && parsed > 0) count = parsed;
  }

  const endpoint = 'https://m.ctrip.com/restapi/soa2/21881/json/gaHotelSearchEngine';
  const openHint = 'Open https://www.ctrip.com in bb-browser so the request runs from the ctrip.com origin, then retry.';

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;

  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify({searchType: 'D', keyword: query, pageIndex: 1, pageSize: count || 15}),
      signal: controller ? controller.signal : undefined
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    const reason = e && e.name === 'AbortError' ? 'timeout after 15000ms' : ((e && e.message) || String(e));
    return {
      error: 'Ctrip search request failed: ' + endpoint + ' (' + reason + ')',
      hint: openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }
  if (timer) clearTimeout(timer);

  if (!resp.ok) {
    return {
      error: 'Ctrip search request failed: ' + endpoint + ' (HTTP ' + resp.status + ')',
      hint: 'Ctrip search API returned an HTTP error. ' + openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  let data;
  try {
    data = await resp.json();
  } catch (e) {
    return {
      error: 'Ctrip search request failed: ' + endpoint + ' (invalid JSON response: ' + ((e && e.message) || String(e)) + ')',
      hint: 'Ctrip may have returned an HTML error page or verification challenge. ' + openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  if (!data || typeof data !== 'object') {
    return {
      error: 'Ctrip search request failed: ' + endpoint + ' (empty or non-object JSON response)',
      hint: openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  const apiErrorDetail = [];
  if (data.ErrorCode !== undefined && data.ErrorCode !== 0) apiErrorDetail.push('ErrorCode ' + data.ErrorCode);
  if (data.ErrorMsg) apiErrorDetail.push('ErrorMsg: ' + data.ErrorMsg);
  const apiErrorSuffix = apiErrorDetail.length ? ' (' + apiErrorDetail.join(', ') + ')' : '';

  if (data.Result !== true) {
    return {
      error: 'Ctrip search API error: request rejected' + apiErrorSuffix,
      hint: 'Ctrip search API did not accept the request. ' + openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  const list = data.Response && Array.isArray(data.Response.searchResults) ? data.Response.searchResults : null;
  if (!list) {
    if (data.ErrorCode !== undefined && data.ErrorCode !== 0) {
      return {
        error: 'Ctrip search API error' + apiErrorSuffix,
        hint: 'Ctrip search API returned an error envelope. ' + openHint,
        action: 'bb-browser open https://www.ctrip.com'
      };
    }
    return {
      error: 'Ctrip search API error: unexpected response (missing Response.searchResults)' + apiErrorSuffix,
      hint: openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  // Ctrip returns Result=true, ErrorCode=-1, searchResults=[] for a legitimate zero-match query.
  // An empty array means "no results", not a failed request.
  if (list.length === 0) {
    return {
      query: query,
      source: 'gaHotelSearchEngine',
      count: 0,
      results: [],
      message: 'No matching destinations or attractions found.'
    };
  }

  if (data.ErrorCode !== undefined && data.ErrorCode !== 0) {
    return {
      error: 'Ctrip search API error' + apiErrorSuffix,
      hint: 'Ctrip search API returned results with an error code. ' + openHint,
      action: 'bb-browser open https://www.ctrip.com'
    };
  }

  function pickCoord(item) {
    const pairs = [
      [item.gdLat, item.gdLon],
      [item.gLat, item.gLon],
      [item.lat, item.lon]
    ];
    for (const pair of pairs) {
      const lat = Number(pair[0]);
      const lon = Number(pair[1]);
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0 && lon !== 0) {
        return {lat: lat, lon: lon};
      }
    }
    return null;
  }

  const sliced = count ? list.slice(0, count) : list;
  const results = sliced.map(function(item, index) {
    const coord = pickCoord(item);
    const rawScore = Number(item.cStar) || Number(item.commentScore) || 0;
    const entry = {
      rank: index + 1,
      id: item.id !== undefined && item.id !== null ? String(item.id) : null,
      name: item.displayName || item.word || item.eName || '',
      type: item.type || '',
      displayType: item.displayType || '',
      cityName: item.cityName || '',
      provinceName: item.provinceName || '',
      countryName: item.countryName || '',
      eName: item.eName || '',
      score: rawScore > 0 ? rawScore : null,
      lat: coord ? coord.lat : null,
      lon: coord ? coord.lon : null
    };
    if (item.url) entry.url = item.url;
    return entry;
  });

  return {
    query: query,
    source: 'gaHotelSearchEngine',
    count: results.length,
    results: results
  };
}
