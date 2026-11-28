import { handleUpgradeReports } from './upgrade-reports.js';

const PRODUCTION_HOST = 'feiyastudio.com';
const REPORT_API = '/api/sxstx/upgrade-reports';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { hostname, pathname } = url;
    if (pathname === REPORT_API) return handleUpgradeReports(request, env);
    if (pathname.startsWith('/api/sxstx/')) return new Response(null, { status: 404 });

    if (['/submit-target-time', '/submit-target-time.html'].includes(pathname)) {
      url.pathname = '/';
      url.searchParams.set('tool', 'contribution');
      url.searchParams.delete('section');
      return Response.redirect(url, 302);
    }
    const homepage = pathname === '/' || pathname === '/index.html';
    if (hostname === PRODUCTION_HOST && !homepage && !pathname.startsWith('/assets/sxstx/')) {
      return fetch(request);
    }

    if (homepage) url.pathname = '/index.html';
    const response = await env.ASSETS.fetch(new Request(url, request));
    if (!homepage || hostname === PRODUCTION_HOST) return response;
    const preview = new Response(response.body, response);
    preview.headers.set('X-Robots-Tag', 'noindex');
    return preview;
  },
};
