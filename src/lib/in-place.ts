// Sends a form to an endpoint and stays on the page. A plain form post leaves when its answer
// arrives, even if the person has moved on or is typing by then (BUG4). Without JavaScript the form
// still posts, and the endpoint redirects back (server/in-place.ts).
export async function sendInPlace(form: HTMLFormElement): Promise<string | null> {
	let res: Response;
	try {
		res = await fetch(form.action, {
			method: 'POST',
			body: new FormData(form),
			headers: { accept: 'application/json' }
		});
	} catch {
		return 'Project Magic could not be reached. Nothing on this page has changed.';
	}
	// The answer is JSON unless the request was sent somewhere else, as to the sign-in page.
	if (!res.headers.get('content-type')?.includes('application/json'))
		return 'That didn’t work. Your sign-in may have expired: sign in again in another tab.';
	const answer = (await res.json()) as { note?: string | null; message?: string };
	return res.ok ? (answer.note ?? null) : (answer.message ?? 'That didn’t work. Try again.');
}
