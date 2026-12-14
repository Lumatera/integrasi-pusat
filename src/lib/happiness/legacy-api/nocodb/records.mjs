export default async function handler(req, res) {
  try {
    const baseUrl = (
      process.env.VITE_NOCODB_URL ||
      process.env.NOCODB_URL ||
      'http://my-first-project-nocodb-084edc-103-253-245-232.sslip.io'
    ).replace(/\/$/, '');

    const token =
      process.env.VITE_NOCODB_TOKEN ||
      process.env.NOCODB_TOKEN ||
      '';

    const tableId =
      process.env.VITE_NOCODB_TABLE_ID ||
      process.env.NOCODB_TABLE_ID ||
      'm9p1t50903viz2k';

    const urlObj = new URL(req.url, 'http://localhost');
    const search = urlObj.search || '';
    const targetUrl = `${baseUrl}/api/v2/tables/${tableId}/records${search}`;

    const fetchOptions = {
      method: req.method || 'GET',
      headers: {
        'xc-token': token,
        Accept: 'application/json',
      },
    };

    if (req.method === 'PATCH' || req.method === 'POST' || req.method === 'PUT') {
      fetchOptions.headers['Content-Type'] = 'application/json';
      if (typeof req.body === 'string') {
        fetchOptions.body = req.body;
      } else if (req.body) {
        fetchOptions.body = JSON.stringify(req.body);
      } else {
        const chunks = [];
        for await (const chunk of req) {
          chunks.push(chunk);
        }
        fetchOptions.body = Buffer.concat(chunks).toString('utf8');
      }
    }

    const fetchRes = await fetch(targetUrl, fetchOptions);
    const data = await fetchRes.text();

    res.statusCode = fetchRes.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.method === 'GET') {
      res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    }
    return res.end(data);
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.end(
      JSON.stringify({
        ok: false,
        error: err && err.message ? err.message : 'Failed to connect to NocoDB',
      })
    );
  }
}
