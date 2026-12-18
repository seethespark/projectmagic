import { describe, expect, it } from 'vitest';
import { crossSiteForm } from './csrf.ts';

const SELF = 'https://projectmagic.work';
const req = (over: Partial<Parameters<typeof crossSiteForm>[0]> = {}) => ({
	method: 'POST',
	contentType: 'application/x-www-form-urlencoded',
	origin: 'https://evil.test',
	selfOrigin: SELF,
	routeId: '/settings',
	...over
});

describe('the cross-site form check (BUG14)', () => {
	it('refuses a form post from another site, or with no origin', () => {
		expect(crossSiteForm(req())).toBe(true);
		expect(crossSiteForm(req({ origin: null }))).toBe(true);
		expect(crossSiteForm(req({ contentType: 'multipart/form-data; boundary=x' }))).toBe(true);
		expect(crossSiteForm(req({ contentType: 'text/plain;charset=UTF-8' }))).toBe(true);
		expect(crossSiteForm(req({ contentType: null }))).toBe(true);
		expect(crossSiteForm(req({ method: 'delete' }))).toBe(true);
		expect(crossSiteForm(req({ routeId: null }))).toBe(true);
	});

	it('lets through the app’s own forms, other content types, and reads', () => {
		expect(crossSiteForm(req({ origin: SELF }))).toBe(false);
		expect(crossSiteForm(req({ contentType: 'application/json' }))).toBe(false);
		expect(crossSiteForm(req({ method: 'GET' }))).toBe(false);
	});

	it('lets Slack’s form posts reach the route that checks their signature, and no other', () => {
		expect(crossSiteForm(req({ origin: null, routeId: '/api/slack/interact' }))).toBe(false);
		expect(crossSiteForm(req({ origin: null, routeId: '/api/github/webhook' }))).toBe(true);
	});
});
