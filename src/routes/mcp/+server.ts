// The MCP endpoint (PM41). The caller is a person's agent with a token, checked in mcp().
import { BODY_MOST } from '#lib/core/mcp.ts';
import { mcp } from '#lib/server/mcp.ts';
import { errorBody } from '#lib/text.ts';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'no-store' };
const notAllowed = () =>
	new Response(null, { status: 405, headers: { ...headers, allow: 'POST' } });

export const GET: RequestHandler = notAllowed;
export const DELETE: RequestHandler = notAllowed;

export const POST: RequestHandler = async ({ request, url }) => {
	// A browser page on another site is refused (DNS rebinding); an agent sends no Origin.
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) return new Response(null, { status: 403, headers });
	// Refused by its declared size before it is read.
	if (Number(request.headers.get('content-length') ?? 0) > BODY_MOST)
		return new Response(null, { status: 413, headers });
	const reply = await mcp({
		headers: {
			version: request.headers.get('mcp-protocol-version'),
			method: request.headers.get('mcp-method'),
			name: request.headers.get('mcp-name')
		},
		authorization: request.headers.get('authorization'),
		body: await request.text(),
		origin: url.origin
	});
	if (reply.code)
		return Response.json(errorBody(reply.code), {
			status: reply.status,
			headers: reply.status === 401 ? { ...headers, 'www-authenticate': 'Bearer' } : headers
		});
	return reply.body
		? Response.json(reply.body, { status: reply.status, headers })
		: new Response(null, { status: reply.status, headers });
};
