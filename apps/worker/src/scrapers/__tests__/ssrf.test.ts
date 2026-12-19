import { describe, expect, it } from 'vitest';
import { assertHttpUrl, isPrivateAddress } from '../ssrf';

describe('isPrivateAddress', () => {
  it('блокує приватні та службові IPv4', () => {
    for (const ip of [
      '10.0.0.1',
      '10.255.255.255',
      '172.16.0.1',
      '172.31.255.1',
      '192.168.1.10',
      '127.0.0.1',
      '169.254.169.254',
      '0.0.0.0',
      '100.64.0.1',
      '224.0.0.1',
      '255.255.255.255',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it('пропускає публічні IPv4', () => {
    for (const ip of [
      '8.8.8.8',
      '172.15.0.1',
      '172.32.0.1',
      '192.167.1.1',
      '93.184.216.34',
      '100.63.0.1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(false);
    }
  });

  it('блокує приватні IPv6 та IPv4-mapped', () => {
    for (const ip of [
      '::1',
      '::',
      'fc00::1',
      'fd12:3456::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      '::ffff:7f00:1',
    ]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
  });

  it('пропускає публічні IPv6', () => {
    expect(isPrivateAddress('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateAddress('::ffff:8.8.8.8')).toBe(false);
  });

  it('усе незрозуміле вважає приватним', () => {
    expect(isPrivateAddress('not-an-ip')).toBe(true);
  });
});

describe('assertHttpUrl', () => {
  it('дозволяє лише http/https', () => {
    expect(assertHttpUrl('https://example.com/a').hostname).toBe('example.com');
    expect(() => assertHttpUrl('ftp://example.com')).toThrow();
    expect(() => assertHttpUrl('file:///etc/passwd')).toThrow();
    expect(() => assertHttpUrl('javascript:alert(1)')).toThrow();
    expect(() => assertHttpUrl('not a url')).toThrow();
  });

  it('відхиляє localhost та IP-літерали приватних мереж', () => {
    expect(() => assertHttpUrl('http://localhost:3001/')).toThrow();
    expect(() => assertHttpUrl('http://sub.localhost/')).toThrow();
    expect(() => assertHttpUrl('http://127.0.0.1/')).toThrow();
    expect(() => assertHttpUrl('http://192.168.0.1/admin')).toThrow();
    expect(() => assertHttpUrl('http://[::1]/')).toThrow();
    expect(() => assertHttpUrl('http://169.254.169.254/latest/meta-data')).toThrow();
  });

  it('відхиляє посилання з логіном і паролем', () => {
    expect(() => assertHttpUrl('http://user:pass@example.com/')).toThrow();
  });
});
