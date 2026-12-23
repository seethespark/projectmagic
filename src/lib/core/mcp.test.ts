import { describe, expect, it } from 'vitest';
import { answer, parseRequest, TEXT_MOST, LIST_MOST, type McpProject } from './mcp.ts';

const MODERN = '2026-07-28';
const item = (id: string, o: Record<string, unknown> = {}) => ({
	id,
	titleText: `Title of ${id}`,
	status: 'todo',
	waiting: null,
	epic: null,
	assignee: null,
	size: null,
	type: null,
	meta: [{ key: 'Status', value: 'todo' }],
	body: 'The text.',
	...o
});
const project = (
	param: string,
	items: unknown[],
	o: Partial<McpProject> & { epics?: unknown[]; done?: unknown[] } = {}
) =>
	({
		param,
		name: param,
		owner: 'acme',
		repo: param,
		syncedAt: '2026-12-01T00:00:00.000Z',
		waiting: [],
		items,
		done: o.done ?? [],
		epics: o.epics ?? [],
		...o
	}) as unknown as McpProject;

const body = (method: string, params: Record<string, unknown> = {}, modern = true, id = 1) =>
	JSON.stringify({
		jsonrpc: '2.0',
		id,
		method,
		params: modern
			? { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': MODERN } }
			: params
	});
const headers = (method: string, name: string | null = null) => ({
	version: MODERN,
	method,
	name
});
const none = { version: null, method: null, name: null };

const call = (tool: string, args: Record<string, unknown>, projects: McpProject[]) => {
	const p = parseRequest(
		headers('tools/call', tool),
		body('tools/call', { name: tool, arguments: args })
	);
	if (p.kind !== 'call') throw new Error('not a call');
	const a = answer(p, { projects, signInAgain: [] });
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return a.body as { result: { isError?: boolean; structuredContent: any } };
};

describe('the MCP transport', () => {
	const refused = (h: Parameters<typeof parseRequest>[0], text: string) => {
		const p = parseRequest(h, text);
		if (p.kind !== 'refused') throw new Error(p.kind);
		return { status: p.status, code: (p.body as { error: { code: number } }).error.code };
	};

	it('refuses 2026-07-28 headers that are missing or differ from the body', () => {
		const text = body('tools/call', { name: 'get_item' });
		for (const h of [
			{ version: null, method: 'tools/call', name: 'get_item' },
			headers('tools/list', 'get_item'),
			headers('tools/call', null),
			headers('tools/call', 'list_projects')
		])
			expect(refused(h, text)).toEqual({ status: 400, code: -32020 });
	});

	it('decodes a Base64 Mcp-Name before comparing', () => {
		const h = headers('tools/call', `=?base64?${btoa('get_item')}?=`);
		expect(parseRequest(h, body('tools/call', { name: 'get_item' })).kind).toBe('call');
	});

	it('refuses a version it does not serve, listing those it does', () => {
		const p = parseRequest({ ...none, version: '2030-01-01' }, body('tools/list', {}, false));
		if (p.kind !== 'refused') throw new Error(p.kind);
		expect(p.status).toBe(400);
		expect(p.body).toMatchObject({ error: { code: -32022, data: { requested: '2030-01-01' } } });
	});

	it('answers an unknown method with 404 now, and 200 for an older client', () => {
		expect(refused(headers('resources/list'), body('resources/list'))).toEqual({
			status: 404,
			code: -32601
		});
		expect(refused(none, body('resources/list', {}, false))).toEqual({ status: 200, code: -32601 });
	});

	it('refuses what is not one JSON-RPC message', () => {
		expect(refused(none, 'not json')).toEqual({ status: 400, code: -32700 });
		expect(refused(none, '[]')).toEqual({ status: 400, code: -32600 });
	});

	it('takes a notification without answering it', () => {
		const p = parseRequest(none, '{"jsonrpc":"2.0","method":"notifications/initialized"}');
		expect(p.kind).toBe('notification');
	});

	it('serves the older handshake to a client with no header', () => {
		const p = parseRequest(none, body('initialize', { protocolVersion: '2025-06-18' }, false));
		if (p.kind !== 'call') throw new Error(p.kind);
		const a = answer(p, { projects: [], signInAgain: [] });
		expect(a.body).toMatchObject({
			result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
		});
		expect(JSON.stringify(a.body)).not.toContain('resultType');
	});

	it('marks 2026-07-28 results complete, and lists as private to cache', () => {
		for (const method of ['server/discover', 'tools/list']) {
			const p = parseRequest(headers(method), body(method));
			if (p.kind !== 'call') throw new Error(p.kind);
			expect(answer(p, { projects: [], signInAgain: [] }).body).toMatchObject({
				result: { resultType: 'complete', cacheScope: 'private', ttlMs: expect.any(Number) }
			});
		}
	});
});

describe('the MCP tools', () => {
	const web = project('web', [
		item('WB1', { status: 'blocked', waiting: 'api:AP1 being released' }),
		item('WB2', { epic: 'api:EP1' })
	]);
	const api = project(
		'api',
		[item('AP1', { status: 'in progress' }), item('AP2', { epic: 'EP1' })],
		{ epics: [{ id: 'EP1', title: 'Billing' }] as never }
	);

	it('says what an item waits on and what waits on it, across projects', () => {
		const one = call('get_item', { project: 'web', id: 'wb1' }, [web, api]).result;
		expect(one.structuredContent.waitsOn).toEqual([
			{ ref: 'api:AP1', status: 'in progress', title: 'Title of AP1' }
		]);
		const two = call('get_item', { project: 'api', id: 'AP1' }, [web, api]).result;
		expect(two.structuredContent.waitedOnBy).toEqual([
			{ ref: 'web:WB1', status: 'blocked', title: 'Title of WB1' }
		]);
	});

	it('gives a hidden reference the same answer as a missing one', () => {
		const seen = call('get_item', { project: 'web', id: 'WB1' }, [web]).result;
		expect(seen.structuredContent.waitsOn).toEqual([{ ref: 'api:AP1', seen: false }]);
		const hidden = call('get_item', { project: 'api', id: 'AP1' }, [web]).result;
		const missing = call('get_item', { project: 'nope', id: 'AP1' }, [web]).result;
		expect(hidden).toEqual(missing);
		expect(hidden.isError).toBe(true);
	});

	it('gathers an epic from every project', () => {
		const r = call('epic_items', { project: 'api', id: 'ep1' }, [web, api]).result;
		expect(r.structuredContent.title).toBe('Billing');
		expect(r.structuredContent.items.map((i: { ref: string }) => i.ref)).toEqual([
			'api:AP2',
			'web:WB2'
		]);
	});

	it('cuts a long list and a long text, and says so', () => {
		const many = project('web', [item('WB1', { body: 'x'.repeat(TEXT_MOST + 1) })], {
			waiting: Array.from({ length: LIST_MOST + 1 }, (_, i) => ({
				id: `WB${i}`,
				title: 't',
				kind: 'built',
				waiting: null,
				days: 1,
				url: 'u'
			}))
		});
		const one = call('get_item', { project: 'web', id: 'WB1' }, [many]).result;
		expect(one.structuredContent.text).toHaveLength(TEXT_MOST);
		expect(one.structuredContent.cut).toBe(true);
		const all = call('waiting_on_person', {}, [many]).result;
		expect(all.structuredContent.items).toHaveLength(LIST_MOST);
		expect(all.structuredContent.cut).toBe(true);
	});

	it('says which projects were left out until the person signs in again', () => {
		const p = parseRequest(
			headers('tools/call', 'list_projects'),
			body('tools/call', { name: 'list_projects' })
		);
		if (p.kind !== 'call') throw new Error(p.kind);
		const a = answer(p, { projects: [], signInAgain: ['web'] });
		expect(JSON.stringify(a.body)).toContain('Sign in');
	});

	it('tells someone to sign in again when what they ask for may have been left out', () => {
		for (const name of ['get_item', 'epic_items', 'waiting_on_person']) {
			const args = { name, arguments: { project: 'web', id: 'PM1' } };
			const p = parseRequest(headers('tools/call', name), body('tools/call', args));
			if (p.kind !== 'call') throw new Error(p.kind);
			expect(JSON.stringify(answer(p, { projects: [], signInAgain: ['web'] }).body)).toContain(
				'Sign in'
			);
			expect(JSON.stringify(answer(p, { projects: [], signInAgain: [] }).body)).not.toContain(
				'Sign in'
			);
		}
	});

	it('refuses an unknown tool as a protocol error', () => {
		const p = parseRequest(
			headers('tools/call', 'delete_item'),
			body('tools/call', { name: 'delete_item' })
		);
		if (p.kind !== 'call') throw new Error(p.kind);
		expect(answer(p, { projects: [], signInAgain: [] }).body).toMatchObject({
			error: { code: -32602 }
		});
	});
});
