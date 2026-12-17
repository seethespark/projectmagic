// Reloading a page's data that nobody asked for. SvelteKit answers a reload that fails with the
// error page, in place of whatever the person was reading or typing (BUG11), so these first ask
// whether the server and its database answer, and otherwise leave the page alone and try later.
import { refreshAll } from '$app/navigation';

const RETRY_MS = 10_000;

async function reachable(): Promise<boolean> {
	try {
		const r = await fetch('/api/health', { signal: AbortSignal.timeout(5000) });
		// 503 also means a late cron or migration, which doesn't stop a page from loading.
		return (await r.json()).db.ok === true;
	} catch {
		return false;
	}
}

/** Reloads the data after `ms`, or as soon after that as the server answers. Returns its cancel. */
export function refreshIn(ms: number): () => void {
	let stopped = false;
	let t = setTimeout(async function look() {
		const ok = await reachable();
		if (stopped) return;
		const done =
			ok &&
			(await refreshAll().then(
				() => true,
				() => false
			));
		if (!done && !stopped) t = setTimeout(look, RETRY_MS);
	}, ms);
	return () => {
		stopped = true;
		clearTimeout(t);
	};
}

/** Reloads the page's data every few seconds while `waiting` gives something, for work that
 * finishes in the background. `waiting` must read the loaded data, so each load asks it again. It
 * gives up after three minutes: work that takes longer has probably stopped. */
export function lookAgain(waiting: () => unknown, everyMs = 4000, limitMs = 180_000) {
	let since = 0;
	$effect(() => {
		if (!waiting()) {
			since = 0;
			return;
		}
		since ||= Date.now();
		if (Date.now() - since < limitMs) return refreshIn(everyMs);
	});
}
