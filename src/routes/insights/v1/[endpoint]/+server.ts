// The Insights API (PM96). The caller is an agent with a token, checked in insights().
import { insights } from '#lib/server/insights.ts';
import { errorBody } from '#lib/text.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const a = await insights(params.endpoint, url.searchParams, request.headers.get('authorization'));
	const headers = { 'cache-control': 'no-store' };
	return 'body' in a
		? Response.json(a.body, { headers })
		: Response.json(errorBody(a.code as 'insights.unauthorised'), { status: a.status, headers });
};
