import { describe, expect, it, vi } from 'vitest';
import type { Request, Route } from 'playwright';
import {
  createDestinationGuard,
  isAllowedDestination,
  isProhibitedIp,
  passesLiteralPolicy,
  type ResolveHost,
} from './url-policy.ts';

const resolvesTo =
  (ips: string[]): ResolveHost =>
  async () =>
    ips;
const failingResolve: ResolveHost = async () => {
  throw new Error('ENOTFOUND');
};

describe('isProhibitedIp', () => {
  it.each([
    '127.0.0.1',
    '127.1.2.3',
    '10.0.0.5',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '0.0.0.0',
    '100.64.0.1',
    '198.18.0.1',
    '224.0.0.1',
    '240.0.0.1',
    '255.255.255.255',
    '192.0.2.1',
    '198.51.100.1',
    '203.0.113.1',
    '::1',
    '::',
    'fe80::1',
    'febf::1',
    'fc00::1',
    'fd12::34',
    'ff02::1',
    '2001:db8::1',
    '100::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a9fe:a9fe',
    'not-an-ip',
  ])('blocks %s', (ip) => {
    expect(isProhibitedIp(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '172.15.0.1', '172.32.0.1', '100.63.0.1', '100.128.0.1', '192.169.0.1'])(
    'allows public IPv4 %s',
    (ip) => {
      expect(isProhibitedIp(ip)).toBe(false);
    },
  );

  it.each(['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:808:808', '64:ff9b::808:808'])(
    'allows public IPv6 %s',
    (ip) => {
      expect(isProhibitedIp(ip)).toBe(false);
    },
  );
});

describe('passesLiteralPolicy', () => {
  it.each([
    'https://example.com/jobs/1',
    'http://example.com',
    'https://8.8.8.8/jobs',
    'https://[2606:4700:4700::1111]/jobs',
  ])('allows %s', (url) => {
    expect(passesLiteralPolicy(url)).toBe(true);
  });

  it.each([
    'http://127.0.0.1/admin',
    'http://2130706433/admin',
    'http://0x7f000001/admin',
    'http://0177.0.0.1/admin',
    'http://10.0.0.5/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[fe80::1]/',
    'http://localhost:3000/',
    'http://api.localhost/',
    'http://localhost./',
    'http://printer.local/',
    'ftp://example.com/file',
    'file:///etc/passwd',
    'not-a-url',
    '',
  ])('blocks %s', (url) => {
    expect(passesLiteralPolicy(url)).toBe(false);
  });
});

describe('isAllowedDestination', () => {
  it('allows a public hostname resolving to public addresses', async () => {
    await expect(
      isAllowedDestination('https://jobs.example.com/1', resolvesTo(['93.184.216.34'])),
    ).resolves.toBe(true);
  });

  it('blocks a hostname resolving to a prohibited address', async () => {
    await expect(
      isAllowedDestination('https://sneaky.example.com/', resolvesTo(['127.0.0.1'])),
    ).resolves.toBe(false);
  });

  it('blocks when any resolved address is prohibited', async () => {
    await expect(
      isAllowedDestination('https://mixed.example.com/', resolvesTo(['8.8.8.8', '10.0.0.1'])),
    ).resolves.toBe(false);
  });

  it('fails closed when resolution fails or returns nothing', async () => {
    await expect(isAllowedDestination('https://jobs.example.com/', failingResolve)).resolves.toBe(
      false,
    );
    await expect(isAllowedDestination('https://jobs.example.com/', resolvesTo([]))).resolves.toBe(
      false,
    );
  });

  it('does not resolve IP literals or localhost names', async () => {
    const resolve = vi.fn<ResolveHost>(async () => ['8.8.8.8']);
    await expect(isAllowedDestination('http://169.254.169.254/', resolve)).resolves.toBe(false);
    await expect(isAllowedDestination('http://8.8.8.8/jobs', resolve)).resolves.toBe(true);
    await expect(isAllowedDestination('http://localhost:8080/', resolve)).resolves.toBe(false);
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe('createDestinationGuard', () => {
  const fakeRequest = (url: string, navigation: boolean) =>
    ({
      url: () => url,
      isNavigationRequest: () => navigation,
    }) as unknown as Request;

  function fakeRoute() {
    return {
      continue: vi.fn(async () => undefined),
      abort: vi.fn(async (_code?: string) => undefined),
    };
  }

  it('continues a public navigation and aborts a redirect hop to a prohibited address', async () => {
    const guard = createDestinationGuard(resolvesTo(['93.184.216.34']));
    const route = fakeRoute();

    await guard(route as unknown as Route, fakeRequest('https://jobs.example.com/1', true));
    expect(route.continue).toHaveBeenCalledOnce();
    expect(route.abort).not.toHaveBeenCalled();

    await guard(
      route as unknown as Route,
      fakeRequest('http://169.254.169.254/latest/meta-data/', true),
    );
    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
  });

  it('aborts a navigation whose hostname resolves to a prohibited address', async () => {
    const guard = createDestinationGuard(resolvesTo(['192.168.1.1']));
    const route = fakeRoute();

    await guard(route as unknown as Route, fakeRequest('https://jobs.example.com/', true));

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
    expect(route.continue).not.toHaveBeenCalled();
  });

  it('aborts prohibited literal subresources but leaves non-http subresources alone', async () => {
    const guard = createDestinationGuard(failingResolve);
    const route = fakeRoute();

    await guard(route as unknown as Route, fakeRequest('http://127.0.0.1/tracker.png', false));
    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');

    await guard(
      route as unknown as Route,
      fakeRequest('data:image/png;base64,iVBORw0KGgo=', false),
    );
    expect(route.continue).toHaveBeenCalledOnce();
  });

  it('aborts non-http navigations', async () => {
    const guard = createDestinationGuard(resolvesTo(['8.8.8.8']));
    const route = fakeRoute();

    await guard(route as unknown as Route, fakeRequest('file:///etc/passwd', true));

    expect(route.abort).toHaveBeenCalledWith('blockedbyclient');
  });
});
