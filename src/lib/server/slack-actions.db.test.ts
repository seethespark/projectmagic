// Accept and Send back from Slack (PM43) against a real Postgres: who a press is, what they may still
// do, and the edit it asks for. The edit itself is the Board's (edits.ts, tested on its own), so it is
// recorded here rather than made. Skipped unless TEST_DATABASE_URL names a database this test may wipe.
import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatId } from '#lib/core/ids.ts';
import { freshSchema, testSql } from './test-database.ts';

const sql = testSql('slack_actions');
const SECRET = 'signing-secret';
vi.mock('./db.ts', () => ({ db: () => sql }));
const later: Promise<unknown>[] = [];
vi.mock('@vercel/functions', () => ({ waitUntil: (p: Promise<unknown>) => later.push(p) }));
vi.mock('$app/env/private', () => ({
	SESSION_SECRET: 's',
	SLACK_CLIENT_ID: 'cid',
	SLACK_CLIENT_SECRET: 'csecret',
	SLACK_SIGNING_SECRET: 'signing-secret',
	GITHUB_APP_ID: '1',
	GITHUB_APP_PRIVATE_KEY: 'k',
	GITHUB_WEBHOOK_SECRET: 's',
	CRON_SECRET: 'x',
	TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64')
}));
let status = 'built';
vi.mock('./project-state.ts', () => ({
	loadProjectState: async () => ({
		hasBacklog: true,
		bugsFile: 'bugs.md',
		bugPrefix: 'BUG',
		newIdPrefix: 'WE',
		usedIds: ['WE1', 'BUG1'],
		items: [
			{
				id: 'WE1',
				titleText: 'T',
				status,
				meta: [{ key: 'Status', value: status }],
				body: '',
				file: null,
				source: 'src',
				prs: []
			}
		]
	})
}));
type Call = { user: string; op: Record<string, unknown>; file?: string | null };
let made: Call[] = [];
let outcome: () => unknown = () => ({ kind: 'merged' });
vi.mock('./edits.ts', () => ({
	edits: {
		batching: async () => false,
		edit: async (
			user: { label: string },
			_p: unknown,
			op: Record<string, unknown>,
			_base: unknown,
			file?: string | null
		) => {
			made.push({ user: user.label, op, file });
			return outcome();
		},
		commentOnPrs: async () => 0
	}
}));

const O = 'https://pm.test';
const sign = (body: string, at = Math.floor(Date.now() / 1000)) => ({
	'x-slack-request-timestamp': String(at),
	'x-slack-signature': `v0=${createHmac('sha256', SECRET).update(`v0:${at}:${body}`).digest('hex')}`
});

describe.skipIf(!sql)('Accept and Send back from Slack', () => {
	let A: typeof import('./slack-actions.ts');
	let POST: typeof import('../../routes/api/slack/interact/+server.ts').POST;
	const ids: Record<string, string> = {};
	/** The project as a button or a form carries it. */
	let web = '';
	let replies: { to: string; text: string }[] = [];
	let slack: { method: string; params: Record<string, string> }[] = [];
	/** Holds Slack's answers back, while it is set. */
	let stall: Promise<void> | null = null;
	const press = async (payload: Record<string, unknown>, headers?: Record<string, string>) => {
		const body = new URLSearchParams({ payload: JSON.stringify(payload) }).toString();
		const res = await POST({
			request: new Request(`${O}/api/slack/interact`, {
				method: 'POST',
				body,
				headers: { 'content-type': 'application/x-www-form-urlencoded', ...(headers ?? sign(body)) }
			})
		} as never);
		await Promise.all(later.splice(0));
		return res;
	};
	const button = (who: string, action: string, value: string) => ({
		type: 'block_actions',
		team: { id: 'T1' },
		user: { id: who },
		trigger_id: 'trig',
		response_url: 'https://hooks.slack.com/actions/1',
		actions: [{ action_id: action, value }]
	});

	beforeAll(async () => {
		await freshSchema('slack_actions', sql!);
		for (const [n, login] of ['ana', 'bo', 'cy'].entries()) {
			const [u] = await sql!`insert into account (github_id, github_login)
				values (${n + 1}, ${login}) returning account_id as id`;
			ids[login] = String(u.id);
		}
		const [t] = await sql!`insert into tenant (slug, name, status)
			values ('acme', 'Acme', 'active') returning tenant_id as id`;
		ids.acme = String(t.id);
		await sql!`insert into tenant_setting (tenant_id, access) values (${t.id}, 'managed')`;
		const [inst] =
			await sql!`insert into installation (github_installation_id, tenant_id, github_account_login)
			values (99, ${t.id}, 'acme') returning installation_id as id`;
		const [p] =
			await sql!`insert into project (github_repo_id, owner, repo, installation_id, tenant_id)
			values (10, 'acme', 'web', ${inst.id}, ${t.id}) returning project_id as id`;
		ids.web = String(p.id);
		web = formatId('project', ids.web);
		// Ana runs the team, Bo edits web, and Cy can only look.
		await sql!`insert into tenant_membership (tenant_id, account_id, role) values
			(${t.id}, ${ids.ana}, 'admin'), (${t.id}, ${ids.bo}, 'member'), (${t.id}, ${ids.cy}, 'member')`;
		await sql!`insert into project_membership (account_id, project_id, role, source) values
			(${ids.bo}, ${ids.web}, 'editor', 'manual'), (${ids.cy}, ${ids.web}, 'viewer', 'manual')`;
		await sql!`insert into slack_installation (tenant_id, slack_team_id, slack_team_name, bot_token_enc, origin)
			values (${t.id}, 'T1', 'Acme Slack', 'x', ${O})`;
		await sql!`insert into slack_link (account_id, slack_team_id, slack_user_id) values
			(${ids.bo}, 'T1', 'U-BO'), (${ids.cy}, 'T1', 'U-CY')`;
		A = await import('./slack-actions.ts');
		POST = (await import('../../routes/api/slack/interact/+server.ts')).POST;
	});
	beforeEach(() => {
		made = [];
		replies = [];
		status = 'built';
		outcome = () => ({ kind: 'merged' });
		slack = [];
		vi.stubGlobal('fetch', async (to: string, init: RequestInit) => {
			if (to.startsWith('https://slack.com/api/')) {
				const params = Object.fromEntries(new URLSearchParams(String(init.body)));
				slack.push({ method: to.slice(22), params });
				if (stall) await stall;
				return Response.json({
					ok: true,
					view: { id: 'V1' },
					channel: { id: 'D1' },
					permalink: 'https://acme.slack.com/archives/C1/p9'
				});
			}
			replies.push({ to, text: JSON.parse(String(init.body)).text });
			return new Response('ok');
		});
	});
	afterAll(async () => {
		vi.unstubAllGlobals();
		await sql?.end();
	});

	it('reads only what Slack signed in the last five minutes', async () => {
		const body = 'payload=%7B%7D';
		const h = sign(body);
		const at = 'x-slack-request-timestamp';
		const by = 'x-slack-signature';
		const old = sign(body, Math.floor(Date.now() / 1000) - 600);
		expect(A.refusal(body, h[at], h[by])).toBeNull();
		expect(A.refusal(`${body}x`, h[at], h[by])).toMatch(/doesn’t match/);
		expect(A.refusal(body, old[at], old[by])).toMatch(/five minutes/);
		expect(A.refusal(body, h[at], null)).toMatch(/not signed/);
		expect(A.refusal(body, h[at], h[by], Date.now(), '')).toMatch(/not set/);
		const res = await press({}, { ...h, [by]: 'v0=00' });
		expect(res.status).toBe(401);
		expect(await res.text()).toBe('Not from Slack');
	});

	it('records a refused signature once an hour, and nothing for a request with none (BUG26)', async () => {
		const seen = () => sql!`select error from job_run where kind = 'slack signature'`;
		await sql!`delete from job_run`;
		await press({}, {});
		expect(await seen()).toHaveLength(0);
		for (let n = 0; n < 3; n++) await press({}, { ...sign('x'), 'x-slack-signature': 'v0=00' });
		expect(await seen()).toEqual([
			{ error: expect.stringContaining('doesn’t match the Slack signing secret') }
		]);
	});

	it('accepts as the linked person, recorded as an acceptance', async () => {
		const res = await press(button('U-BO', 'accept', `${web}:WE1`));
		expect(res.status).toBe(200);
		expect(made).toHaveLength(1);
		expect(made[0].user).toBe('bo');
		expect(made[0].op).toMatchObject({ op: 'edit', id: 'WE1', accepted: true });
		expect(JSON.stringify(made[0].op)).toContain('done');
		expect(replies).toEqual([{ to: 'https://hooks.slack.com/actions/1', text: 'Accepted WE1.' }]);
	});

	it('refuses someone who may only look, someone not linked, and an item no longer built', async () => {
		await press(button('U-CY', 'accept', `${web}:WE1`));
		await press(button('U-NOBODY', 'accept', `${web}:WE1`));
		status = 'done';
		await press(button('U-BO', 'accept', `${web}:WE1`));
		expect(made).toEqual([]);
		expect(replies.map((r) => r.text)).toEqual([
			'You can’t accept items in web now.',
			'Link your Slack account in your Project Magic settings first.',
			'WE1 is done now, so there is nothing to accept.'
		]);
	});

	it('sends back with their words as a comment', async () => {
		const res = await press({
			type: 'view_submission',
			team: { id: 'T1' },
			user: { id: 'U-BO' },
			view: {
				callback_id: 'send_back',
				private_metadata: JSON.stringify({
					value: `${web}:WE1`,
					responseUrl: 'https://hooks.slack.com/actions/2'
				}),
				state: { values: { why: { text: { value: 'The button is the wrong colour.' } } } }
			}
		});
		expect(res.status).toBe(200);
		expect(made[0].op).toMatchObject({
			op: 'comment',
			id: 'WE1',
			by: 'bo',
			text: 'The button is the wrong colour.'
		});
		expect(replies[0].text).toBe('Sent WE1 back.');
	});

	it('sends back only an item still waiting to be checked', async () => {
		status = 'todo';
		expect(await A.sendBackFromSlack(ids.bo, `${web}:WE1`, 'Wrong.', O)).toBe(
			`WE1 is todo now, so there is nothing to send back. Comment on it in Project Magic instead: ${O}/p/web/i/WE1`
		);
		expect(made).toEqual([]);
	});

	it('asks for words before sending back', async () => {
		const res = await press({
			type: 'view_submission',
			team: { id: 'T1' },
			user: { id: 'U-BO' },
			view: {
				callback_id: 'send_back',
				private_metadata: '{}',
				state: { values: { why: { text: { value: '  ' } } } }
			}
		});
		expect(await res.json()).toEqual({
			response_action: 'errors',
			errors: { why: 'Say what is wrong.' }
		});
		expect(made).toEqual([]);
	});

	it('says to sign in again when their GitHub sign-in has expired', async () => {
		const { ReauthRequired } = await import('./user-token.ts');
		outcome = () => {
			throw new ReauthRequired();
		};
		await press(button('U-BO', 'accept', `${web}:WE1`));
		expect(replies[0].text).toBe(
			`Your GitHub sign-in has expired. Sign in to Project Magic again, then try once more: ${O}/signin`
		);
	});

	it('logs what a press changes as its person’s, for an acceptance and a raised item (PM90)', async () => {
		const { actAs, write } = await import('./actor.ts');
		// As the hook wraps every request; and an edit that changes the database, as a held one does.
		outcome = () =>
			write`insert into pending_edit (project_id, account_id, item_id, op)
				values (${ids.web}, ${ids.bo}, 'WE1', '{}')`.then(() => ({ kind: 'queued' }));
		const by = async (payload: Record<string, unknown>) => {
			await sql!`delete from projectmagic_log.pending_edit_log`;
			await actAs(null, () => press(payload));
			return (await sql!`select modified_by from projectmagic_log.pending_edit_log`).map(
				(r) => r.modified_by
			);
		};
		expect(await by(button('U-BO', 'accept', `${web}:WE1`))).toEqual([ids.bo]);
		const pick = (v: string) => ({ value: { selected_option: { value: v } } });
		expect(
			await by({
				type: 'view_submission',
				team: { id: 'T1' },
				user: { id: 'U-BO' },
				view: {
					callback_id: 'raise',
					private_metadata: '{}',
					state: {
						values: {
							project: pick(web),
							type: pick('feature'),
							title: { value: { value: 'Export' } },
							detail: { value: { value: '' } }
						}
					}
				}
			})
		).toEqual([ids.bo]);
		await sql!`delete from pending_edit`;
	});

	it('posts replies only to Slack', async () => {
		await A.reply('https://evil.test/x', 'hi');
		expect(replies).toEqual([]);
	});

	describe('raising an item (PM69)', () => {
		const shortcut = (who: string, extra: Record<string, unknown> = {}) => ({
			type: 'shortcut',
			callback_id: 'raise',
			team: { id: 'T1' },
			user: { id: who },
			trigger_id: 'trig',
			...extra
		});
		/** What the form ends up showing: it opens at once, then is filled in (BUG26). */
		const viewOf = () => JSON.parse(slack.find((c) => c.method === 'views.update')!.params.view);
		const submit = (values: Record<string, unknown>, meta = '{}') =>
			press({
				type: 'view_submission',
				team: { id: 'T1' },
				user: { id: 'U-BO' },
				view: { callback_id: 'raise', private_metadata: meta, state: { values } }
			});
		const pick = (v: string) => ({ value: { selected_option: { value: v } } });
		const typed = (v: string) => ({ value: { value: v } });

		it('offers the projects they may edit, and starts from a message', async () => {
			await sql!`update slack_installation set bot_token_enc = ${(await import('./crypto.ts')).encrypt('xoxb', Buffer.alloc(32, 7).toString('base64'))}`;
			await press(
				shortcut('U-BO', {
					type: 'message_action',
					callback_id: 'raise_message',
					channel: { id: 'C1' },
					message: { text: 'The export is broken', ts: '1.2' }
				})
			);
			const view = viewOf();
			expect(view.callback_id).toBe('raise');
			expect(view.blocks[0].element.options).toEqual([
				{ text: { type: 'plain_text', text: 'web' }, value: web }
			]);
			expect(view.blocks[3].element.initial_value).toBe('The export is broken');
			expect(JSON.parse(view.private_metadata)).toEqual({
				link: 'https://acme.slack.com/archives/C1/p9'
			});
		});

		it('answers Slack before anything else, and opens the form before it knows what goes in it', async () => {
			let go = () => {};
			stall = new Promise((r) => (go = r));
			const payload = JSON.stringify(shortcut('U-BO'));
			const body = new URLSearchParams({ payload }).toString();
			const res = await POST({
				request: new Request(`${O}/api/slack/interact`, {
					method: 'POST',
					body,
					headers: { 'content-type': 'application/x-www-form-urlencoded', ...sign(body) }
				})
			} as never);
			// Answered, though Slack has answered nothing yet.
			expect(res.status).toBe(200);
			expect(slack.filter((c) => c.method === 'views.update')).toEqual([]);
			go();
			stall = null;
			await Promise.all(later.splice(0));
			expect(slack.map((c) => c.method)).toEqual(['views.open', 'views.update']);
			expect(slack[0].params.trigger_id).toBe('trig');
			expect(JSON.parse(slack[0].params.view).title.text).toBe('Raise Project Magic item');
			expect(slack[1].params.view_id).toBe('V1');
			expect(viewOf().callback_id).toBe('raise');
		});

		it('is never silent in a workspace no team connects (BUG27)', async () => {
			const stray = { team: { id: 'T-STRAY' }, user: { id: 'U-BO' }, trigger_id: 'trig' };
			const recorded = () =>
				sql!`select error from job_run where kind = 'slack' order by created_at`;
			await sql!`delete from job_run`;

			// A shortcut comes with nowhere to answer, so Slack is left to say it failed.
			const shortcut = await press({ type: 'shortcut', callback_id: 'raise', ...stray });
			expect(shortcut.status).toBe(404);
			expect(slack).toEqual([]);
			expect((await recorded())[0].error).toMatch(/Connect Slack/);

			// A message's menu can be answered in words.
			const menu = await press({
				type: 'message_action',
				callback_id: 'raise_message',
				channel: { id: 'C1' },
				message: { text: 'Broken', ts: '1.2' },
				response_url: 'https://hooks.slack.com/actions/2',
				...stray
			});
			expect(menu.status).toBe(200);
			expect(replies).toEqual([
				{
					to: 'https://hooks.slack.com/actions/2',
					text: expect.stringMatching(/connect it in Settings/)
				}
			]);
			expect(await recorded()).toHaveLength(2);
		});
		it('says why there is nothing to raise for someone who may only look or isn’t linked', async () => {
			await press(shortcut('U-CY'));
			expect(viewOf().blocks[0].text.text).toContain('can’t add items');
			slack = [];
			await press(shortcut('U-NOBODY'));
			expect(viewOf().blocks[0].text.text).toContain('Link your Slack account');
		});

		it('commits a feature to Triage and a bug to the bugs file, and links to it', async () => {
			await submit(
				{
					project: pick(web),
					type: pick('feature'),
					title: typed('Export to CSV'),
					detail: typed('Customers ask.')
				},
				JSON.stringify({ link: 'https://acme.slack.com/archives/C1/p9' })
			);
			expect(made[0]).toMatchObject({
				user: 'bo',
				file: null,
				op: { op: 'add', to: { triage: true }, item: { id: 'WE2', title: 'Export to CSV' } }
			});
			expect((made[0].op.item as { body: string }).body).toBe(
				'Raised by @bo in Slack, from [this message](https://acme.slack.com/archives/C1/p9), for triage.\n\n> Customers ask.'
			);
			const said = slack.find((c) => c.method === 'chat.postMessage')!.params.text;
			expect(said).toBe(`Raised WE2. ${O}/p/web/i/WE2`);
			made = [];
			await submit({ project: pick(web), type: pick('bug'), title: typed('Crash') });
			expect(made[0]).toMatchObject({ file: 'bugs.md', op: { item: { id: 'BUG2' } } });
		});

		it('asks for a title, and refuses a project they can’t edit', async () => {
			const res = await submit({
				project: pick(web),
				type: pick('feature'),
				title: typed(' ')
			});
			expect(await res.json()).toEqual({
				response_action: 'errors',
				errors: { title: 'Give it a title.' }
			});
			await sql!`update project_membership set role = 'viewer' where account_id = ${ids.bo}`;
			await submit({ project: pick(web), type: pick('feature'), title: typed('T') });
			await sql!`update project_membership set role = 'editor' where account_id = ${ids.bo}`;
			expect(made).toEqual([]);
			expect(slack.find((c) => c.method === 'chat.postMessage')!.params.text).toBe(
				'You can’t change web’s backlog now.'
			);
		});

		it('keeps an Enterprise Grid permalink', async () => {
			await submit(
				{ project: pick(web), type: pick('feature'), title: typed('T') },
				JSON.stringify({ link: 'https://acme.enterprise.slack.com/archives/C1/p9' })
			);
			expect((made[0].op.item as { body: string }).body).toContain(
				'[this message](https://acme.enterprise.slack.com/archives/C1/p9)'
			);
		});

		it('refuses a project whose team no longer connects the workspace', async () => {
			const { raiseFromSlack } = await import('./slack-raise.ts');
			await sql!`update slack_installation set slack_team_id = 'T9'`;
			let said: string;
			try {
				said = await raiseFromSlack(
					ids.bo,
					'T1',
					{ project: web, type: 'feature', title: 'T', detail: '', link: null },
					O
				);
			} finally {
				await sql!`update slack_installation set slack_team_id = 'T1'`;
			}
			expect(said).toBe('web’s team no longer connects this Slack workspace.');
			expect(made).toEqual([]);
		});

		it('drops a link that isn’t Slack’s', async () => {
			await submit(
				{ project: pick(web), type: pick('feature'), title: typed('T') },
				JSON.stringify({ link: 'https://evil.test/x' })
			);
			expect((made[0].op.item as { body: string }).body).toBe(
				'Raised by @bo in Slack, for triage.'
			);
		});
	});
});
