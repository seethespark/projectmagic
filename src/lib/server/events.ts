// Counts a feature's use (PM97). It never fails what it counts.
import type { Event, OutcomeOf } from '#lib/core/events.ts';
import { db } from './db.ts';
import { failed } from './ops.ts';

export async function countEvent<E extends Event>(event: E, outcome: OutcomeOf<E>): Promise<void> {
	try {
		await db()`insert into feature_event_day (event, outcome) values (${event}, ${outcome})
			on conflict (event, day, outcome) do update set count = feature_event_day.count + 1`;
	} catch (e) {
		// The table is added by a migration that runs after the deploy.
		if ((e as { code?: string }).code !== '42P01') await failed('events', {}, e);
	}
}
