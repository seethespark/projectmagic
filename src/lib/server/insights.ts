// The Insights API (PM96; standards.md §6): read-only, counts and metadata. Everything that could say
// who or whose is left out or taken out here, and every answer is recorded before it is given.
import { mayMakeRows } from '#lib/core/settings.ts';
import { EVENTS } from '#lib/core/events.ts';
import { daysAsked, routePattern, scrub, small, SUPPRESSED_UNDER } from '#lib/core/insights.ts';
import type { Code } from '#lib/core/problem.ts';
import { db } from './db.ts';
import { builtAt, failed, version } from './ops.ts';
import { ROUTES } from './routes.ts';
import { agentFor } from './service-accounts.ts';

/** Calls an agent may make in an hour. */
export const CALLS_AN_HOUR = 60;

const routes = () => Object.keys(ROUTES);
const since = (days: number) => db()`now() - make_interval(days => ${days}::int)`;

/** The build that was live at `column`'s time, from the deploys seen. */
const buildAt = (column: 'f.created_at') =>
	db()`(select d.version from deploy d where d.first_seen_at <= ${db()(column)}
		order by d.first_seen_at desc limit 1)`;

/** Every name the service knows, so that a comment can't carry one out. */
async function knownNames(): Promise<string[]> {
	const rows = await db()<{ n: string | null }[]>`
		select name as n from account union select github_login from account
		union select name from tenant union select slug from tenant
		union select owner from project union select repo from project`;
	return rows.flatMap((r) => (r.n && r.n !== 'Deleted person' ? [r.n] : []));
}

async function feedback(days: number) {
	const rows = await db()<
		{
			account_id: string | null;
			week: string;
			page: string;
			build: string | null;
			score: number | null;
			comment: string;
		}[]
	>`select f.account_id, date_trunc('week', f.created_at)::date::text as week, f.page, f.score, f.comment,
			${buildAt('f.created_at')} as build
		from feedback f where f.created_at > ${since(days)} order by f.created_at desc`;
	const groups = new Map<
		string,
		{ week: string; page: string; build: string | null; of: number[]; who: Set<string> }
	>();
	for (const r of rows) {
		if (r.score === null) continue;
		const page = routePattern(r.page, routes());
		const key = `${r.week} ${page} ${r.build}`;
		const g = groups.get(key) ?? { week: r.week, page, build: r.build, of: [], who: new Set() };
		g.of.push(r.score);
		g.who.add(String(r.account_id));
		groups.set(key, g);
	}
	const all = [...groups.values()];
	const scores = all
		// People, not scores: one person's five are still theirs.
		.filter((g) => g.who.size >= SUPPRESSED_UNDER)
		.map(({ week, page, build, of }) => ({
			week,
			page,
			build,
			count: of.length,
			average: Math.round((of.reduce((a, b) => a + b, 0) / of.length) * 100) / 100
		}));
	const names = await knownNames();
	// A comment comes with its week and no more: with a page or a day it could be traced.
	const comments = rows
		.filter((r) => r.comment && r.comment !== '[erased]')
		.slice(0, 500)
		.map((r) => ({ week: r.week, score: r.score, comment: scrub(r.comment, names) }));
	return { scores, suppressedGroups: all.length - scores.length, comments };
}

async function errors(days: number) {
	const rows = await db()<
		{
			fingerprint: string;
			source: string;
			route: string | null;
			count: number;
			first_seen: Date;
			last_seen: Date;
			build: string | null;
		}[]
	>`select g.fingerprint, g.source, g.route, count(*)::int as count, g.first_seen, g.last_seen,
			(array_agg(e.version order by e.created_at desc))[1] as build
		from error_group g join error_occurrence e on e.fingerprint = g.fingerprint
		where e.created_at > ${since(days)}
		group by g.error_group_id order by count(*) desc limit 500`;
	// Never the message: logins, addresses and repository names turn up in them.
	return {
		errors: rows.map((r) => ({
			fingerprint: r.fingerprint,
			source: r.source,
			route: routePattern(r.route, routes()),
			count: r.count,
			firstSeen: r.first_seen.toISOString(),
			lastSeen: r.last_seen.toISOString(),
			build: r.build
		}))
	};
}

async function events(days: number) {
	const rows = await db()<{ event: string; day: string; outcome: string; count: number }[]>`
		select event, day::text as day, outcome, count from feature_event_day
		where day > current_date - ${days}::int order by day desc, event, outcome`;
	return { declared: EVENTS, events: rows.map((r) => ({ ...r, count: small(r.count) })) };
}

async function jobs(days: number) {
	const runs = await db()<{ kind: string; outcome: string; day: string; count: number }[]>`
		select kind, outcome, started_at::date::text as day, count(*)::int as count from job_run
		where started_at > ${since(days)} group by 1, 2, 3 order by 3 desc, 1, 2`;
	const cron = await db()<{ kind: string; outcome: string; day: string; count: number }[]>`
		select 'cron' as kind, case when ok then 'ok' when ok is null then 'running' else 'failed' end as outcome,
			started_at::date::text as day, count(*)::int as count from cron_run
		where started_at > ${since(days)} group by 1, 2, 3 order by 3 desc, 2`;
	return { jobs: [...runs, ...cron] };
}

async function deploys(days: number) {
	const rows = await db()<{ version: string; built_at: Date | null; first_seen_at: Date }[]>`
		select version, built_at, first_seen_at from deploy where first_seen_at > ${since(days)}
		order by first_seen_at desc`;
	return {
		deploys: rows.map((r) => ({
			build: r.version,
			builtAt: r.built_at?.toISOString() ?? null,
			firstSeen: r.first_seen_at.toISOString()
		}))
	};
}

const ENDPOINTS = { feedback, errors, events, jobs, deploys };

const rowsIn = (body: object) =>
	Object.values(body).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);

export type Answer = { status: 200; body: object } | { status: number; code: Code };

export async function insights(
	endpoint: string,
	params: URLSearchParams,
	authorization: string | null
): Promise<Answer> {
	try {
		const agent = await agentFor(authorization);
		if (!agent) return { status: 401, code: 'insights.unauthorised' };
		const [{ n }] = await db()<{ n: number }[]>`
			select count(*)::int as n from insights_request
			where service_account_id = ${agent} and created_at > now() - interval '1 hour'`;
		// Not recorded, or asking again and again would grow the record without end.
		if (n >= CALLS_AN_HOUR) return { status: 429, code: 'insights.too_many' };
		const known = Object.hasOwn(ENDPOINTS, endpoint);
		const days = daysAsked(params.get('days'));
		let answer: Answer;
		if (!known) answer = { status: 404, code: 'insights.not_found' };
		else if (days === null) answer = { status: 400, code: 'insights.bad_days' };
		else answer = { status: 200, body: await ENDPOINTS[endpoint as keyof typeof ENDPOINTS](days) };
		// Written before the answer is sent: one that can't be recorded isn't given.
		await db()`insert into insights_request (service_account_id, endpoint, parameters_json, status, row_count)
			values (${agent}, ${known ? endpoint : 'unknown'}, ${db().json(days === null ? {} : { days })},
				${answer.status}, ${'body' in answer ? rowsIn(answer.body) : 0})`;
		return answer;
	} catch (e) {
		if ((e as { code?: string }).code !== '42P01') await failed('insights', {}, e);
		return { status: 503, code: 'insights.not_ready' };
	}
}

const RETRY_MS = 60_000;
let seen = false;
let after = 0;
/**
 * Notes this build once for this instance, so that nothing has to call Vercel. A try that fails, as
 * before the migration has run, is made again a minute later. A preview is not a deploy.
 */
export async function noteDeploy(now = Date.now()): Promise<void> {
	if (seen || now < after || !mayMakeRows(process.env.VERCEL_ENV)) return;
	after = now + RETRY_MS;
	try {
		await db()`insert into deploy (version, built_at) values (${version()}, ${builtAt()})
			on conflict (version) do nothing`;
		seen = true;
	} catch (e) {
		if ((e as { code?: string }).code !== '42P01') await failed('insights', {}, e);
	}
}

/** Removes what is past its keeping: 400 days, so that a month can be set beside last year's. */
export async function purgeInsights(): Promise<number> {
	let gone = 0;
	try {
		for (const [table, column] of [
			['insights_request', 'created_at'],
			['feature_event_day', 'day'],
			['deploy', 'first_seen_at']
		] as const)
			gone += (
				await db()`delete from ${db()(table)} where ${db()(column)} < now() - interval '400 days'`
			).count;
	} catch (e) {
		if ((e as { code?: string }).code !== '42P01') throw e;
	}
	return gone;
}
