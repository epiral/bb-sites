/* @meta
{
  "name": "boss/search",
  "description": "BOSS直聘搜索职位 (job search: name, salary, company, city, experience, degree, skills, jobId, url)",
  "domain": "www.zhipin.com",
  "args": {
    "query": {"required": true, "description": "Search keyword (e.g. AI agent, 前端)"},
    "city": {"required": false, "description": "City code (default 101010100=北京, 101020100=上海, 101280100=广州, 101210100=杭州, 101280600=深圳)"},
    "page": {"required": false, "description": "Page number (default 1)"},
    "experience": {"required": false, "description": "Experience filter (e.g. 101=在校, 102=应届, 103=1年以内, 104=1-3年, 105=3-5年, 106=5-10年, 107=10年以上)"},
    "degree": {"required": false, "description": "Degree filter (e.g. 209=高中, 208=大专, 206=本科, 203=硕士, 201=博士)"}
  },
  "readOnly": true,
  "example": "bb-browser site boss/search \"AI agent\""
}
*/

async function(args) {
  if (!args.query) return {error: 'Missing argument: query', hint: 'Provide a job search keyword'};
  const city = args.city || '101010100';
  const page = parseInt(args.page) || 1;
  const params = new URLSearchParams({
    scene: '1', query: args.query, city, page: String(page), pageSize: '15',
    experience: args.experience || '', degree: args.degree || '',
    payType: '', partTime: '', industry: '', scale: '', stage: '',
    position: '', jobType: '', salary: '', multiBusinessDistrict: '', multiSubway: ''
  });
  const url = 'https://www.zhipin.com/wapi/zpgeek/search/joblist.json?' + params.toString();

  // Classify the page the tab is currently on, so the hint can point at the
  // concrete blocker (login page / security check page) instead of guessing.
  function stateFromUrl(rawUrl) {
    try {
      const s = String(rawUrl || '');
      if (/\/web\/passport\/zp\/security|\/security\.html/i.test(s)) return 'verification';
      if (/\/web\/user\/|\/web\/passport\/login/i.test(s)) return 'login';
      return 'other';
    } catch (e) {
      return 'other';
    }
  }
  function currentPageState() {
    try {
      const href = typeof location !== 'undefined' ? String(location.href || '') : '';
      const title = typeof document !== 'undefined' ? String(document.title || '') : '';
      const fromUrl = stateFromUrl(href);
      if (fromUrl !== 'other') return fromUrl;
      if (title.includes('请稍候')) return 'verification';
      if (/登录|注册/.test(title)) return 'login';
      return 'other';
    } catch (e) {
      return 'unknown';
    }
  }
  const pageState = currentPageState();

  function pageStateNote(state) {
    if (state === 'verification') return '当前标签页停在 BOSS 安全验证页，请先在该页完成验证再重试。';
    if (state === 'login') return '当前标签页停在 BOSS 登录/注册页，请先在该页登录再重试。';
    return '';
  }

  let resp;
  try {
    resp = await fetch(url, {credentials: 'include'});
  } catch (e) {
    const detail = e && e.message ? e.message : String(e);
    return {
      error: 'BOSS search request failed before receiving a response: ' + detail,
      reason: 'network_error',
      hint: '浏览器内请求未到达 BOSS API（网络断开、请求被拦截或跨域限制）。请确认当前标签页位于 https://www.zhipin.com 后重试。',
      url,
      pageState
    };
  }

  const status = resp.status;
  let d = null;
  let parsed = false;
  try {
    d = await resp.json();
    parsed = d !== null && typeof d === 'object';
  } catch (e) {
    parsed = false;
  }
  const hasBody = parsed;
  const code = hasBody && d.code !== undefined && d.code !== null ? d.code : undefined;
  const message = hasBody && typeof d.message === 'string' ? d.message : '';

  // Success: HTTP 2xx and code 0. An empty jobList is a valid empty result.
  if (resp.ok && (code === 0 || code === '0')) {
    const zpData = d.zpData || {};
    const rawJobs = Array.isArray(zpData.jobList) ? zpData.jobList : [];
    const jobs = rawJobs.map(j => ({
      name: j.jobName, salary: j.salaryDesc, company: j.brandName,
      city: j.cityName, area: j.areaDistrict, district: j.businessDistrict,
      experience: j.jobExperience, degree: j.jobDegree,
      skills: j.skills, welfare: j.welfareList,
      boss: j.bossName, bossTitle: j.bossTitle, bossOnline: j.bossOnline,
      industry: j.brandIndustry, scale: j.brandScaleName, stage: j.brandStageName,
      jobId: j.encryptJobId, securityId: j.securityId,
      url: j.encryptJobId ? `https://www.zhipin.com/job_detail/${j.encryptJobId}.html` : undefined
    }));
    const total = typeof zpData.totalCount === 'number' ? zpData.totalCount : jobs.length;
    return {query: args.query, city, page, total, count: jobs.length, jobs};
  }

  const RISK_RE = /环境存在异常|环境异常|风控|风险控制|账号异常|risk\s*control/i;
  const LOGIN_RE = /登录|登入|未登|请先登|login|sign\s*in/i;
  const VERIFY_RE = /验证|安全校验|安全检测|人机|captcha|verify|verification/i;

  if (hasBody && (code !== undefined || message)) {
    if (code === 37 || code === '37' || RISK_RE.test(message)) {
      const detail = message || '风控拦截';
      return {
        error: code !== undefined
          ? `BOSS risk control blocked the request (code ${code})`
          : 'BOSS risk control blocked the request',
        reason: 'risk_control',
        code,
        message,
        status,
        hint: pageStateNote(pageState) +
          `BOSS 返回「${detail}」，请求被风控拦截。常见原因与处理：1) 未登录：先在浏览器打开 https://www.zhipin.com 登录后重试；2) 已登录仍报同样错误：多为当前出口 IP 或浏览器环境触发风控，稍后重试或切换网络；3) 若页面出现安全验证：先在浏览器完成验证再重试。`,
        action: 'bb-browser open https://www.zhipin.com',
        pageState,
        url
      };
    }
    if (LOGIN_RE.test(message)) {
      return {
        error: code !== undefined
          ? `BOSS login needed (code ${code}): ${message}`
          : `BOSS login needed: ${message}`,
        reason: 'login_required',
        code,
        message,
        status,
        hint: pageStateNote(pageState) +
          'BOSS 要求先登录才能搜索职位：请在浏览器打开 https://www.zhipin.com 并完成登录，然后重试。',
        action: 'bb-browser open https://www.zhipin.com',
        pageState,
        url
      };
    }
    if (VERIFY_RE.test(message)) {
      return {
        error: code !== undefined
          ? `BOSS security verification required (code ${code}): ${message}`
          : `BOSS security verification required: ${message}`,
        reason: 'verification_required',
        code,
        message,
        status,
        hint: pageStateNote(pageState) +
          'BOSS 要求先完成安全验证：请在浏览器打开 https://www.zhipin.com，按页面提示完成验证后重试。',
        action: 'bb-browser open https://www.zhipin.com',
        pageState,
        url
      };
    }
    if (code !== undefined || !resp.ok) {
      const label = code !== undefined ? `code ${code}` : `HTTP status ${status}`;
      return {
        error: `BOSS search API error (${label}): ${message || 'unknown error'}`,
        reason: 'api_error',
        code,
        message,
        status,
        hint: '这是 BOSS 站点 API 返回的错误，不是没有搜索到职位；可稍后重试，若持续出现请检查接口是否变更。',
        pageState,
        url
      };
    }
  }

  // No usable JSON envelope from the response.
  if (!resp.ok) {
    if (status === 401) {
      return {
        error: 'BOSS login needed (request rejected by site, see status field)',
        reason: 'login_required',
        status,
        hint: pageStateNote(pageState) +
          'BOSS 要求先登录才能搜索职位：请在浏览器打开 https://www.zhipin.com 并完成登录，然后重试。',
        action: 'bb-browser open https://www.zhipin.com',
        pageState,
        url
      };
    }
    if (status === 403 || status === 429) {
      return {
        error: 'BOSS risk control blocked the request (see status field)',
        reason: 'risk_control',
        status,
        hint: pageStateNote(pageState) +
          'BOSS 拒绝了搜索请求（可能是出口 IP 或浏览器环境触发风控/限流）。若未登录，请先在浏览器打开 https://www.zhipin.com 登录；已登录则稍后重试或切换网络；若页面出现安全验证，先完成验证再重试。',
        action: 'bb-browser open https://www.zhipin.com',
        pageState,
        url
      };
    }
    return {
      error: `BOSS search API returned an unexpected HTTP status: ${status}`,
      reason: 'api_error',
      status,
      hint: '这是 BOSS 站点返回的 HTTP 错误，不是没有搜索到职位；可稍后重试，若持续出现请检查接口是否变更。',
      pageState,
      url
    };
  }

  // HTTP 200 but the body is not a JSON envelope (e.g. redirected to an HTML
  // login or security page, or the API shape changed).
  const finalUrl = resp.url || '';
  const responseState = stateFromUrl(finalUrl);
  const effectiveState = pageState !== 'other' && pageState !== 'unknown' ? pageState : responseState;
  if (effectiveState === 'verification' || responseState === 'verification') {
    return {
      error: 'BOSS security verification required (the search request was answered with a verification page)',
      reason: 'verification_required',
      status,
      hint: 'BOSS 要求先完成安全验证：请在浏览器打开 https://www.zhipin.com，按页面提示完成验证后重试。',
      action: 'bb-browser open https://www.zhipin.com',
      pageState: effectiveState,
      url
    };
  }
  if (effectiveState === 'login' || responseState === 'login') {
    return {
      error: 'BOSS login needed (the search request was answered with a login page)',
      reason: 'login_required',
      status,
      hint: 'BOSS 要求先登录才能搜索职位：请在浏览器打开 https://www.zhipin.com 并完成登录，然后重试。',
      action: 'bb-browser open https://www.zhipin.com',
      pageState: effectiveState,
      url
    };
  }
  return {
    error: 'BOSS search API returned a non-JSON or unexpected response (status ' + status + ')',
    reason: 'invalid_response',
    status,
    hint: 'BOSS 返回的内容不是预期的 JSON 数据结构，可能是被重定向到登录/验证页或接口已变更；请先在浏览器打开 https://www.zhipin.com 确认页面状态后重试。',
    pageState,
    url
  };
}
