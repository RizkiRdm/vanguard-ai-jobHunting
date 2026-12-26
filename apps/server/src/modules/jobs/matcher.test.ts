import { describe, expect, it } from 'vitest';
import { matchJobToProfile } from './matcher.ts';

describe('matchJobToProfile', () => {
  it('matches skills deterministically with boundary awareness and explicit evidence', () => {
    const result = matchJobToProfile(
      {
        title: 'Backend Engineer',
        company: 'Acme',
        location: 'Remote',
        work_mode: 'remote',
        description: 'We use Go, PostgreSQL, and REST APIs in production.',
      },
      {
        skills: ['Go', 'PostgreSQL', 'GraphQL'],
        target_role: 'Backend Engineer',
        location: 'Jakarta',
      },
    );

    expect(result.matched_skills).toEqual(['Go', 'PostgreSQL']);
    expect(result.missing_skills).toEqual(['GraphQL']);
    expect(result.role_match).toBe('matched');
    expect(result.location_match).toBe('remote');
    expect(result.evidence[0]).toContain('2 of 3');
  });

  it('does not false-match short skills inside unrelated words', () => {
    const result = matchJobToProfile(
      {
        title: 'Product Manager',
        company: 'Acme',
        location: 'Jakarta',
        work_mode: 'onsite',
        description: 'Lead product strategy and go-to-market planning.',
      },
      {
        skills: ['C', 'R'],
        target_role: 'Software Engineer',
        location: 'Bandung',
      },
    );

    expect(result.matched_skills).toEqual([]);
    expect(result.missing_skills).toEqual(['C', 'R']);
    expect(result.role_match).toBe('unmatched');
    expect(result.location_match).toBe('unmatched');
  });
});
