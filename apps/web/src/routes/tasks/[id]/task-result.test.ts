import { describe, expect, it } from 'vitest';
import { describeTaskResult } from './task-result';

describe('describeTaskResult', () => {
  it('labels a terminal task with no result as a legacy task', () => {
    expect(describeTaskResult(null, 'succeeded')).toEqual({ kind: 'no_result' });
  });

  it('hides the summary for a task that is still running', () => {
    expect(describeTaskResult(null, 'running')).toEqual({ kind: 'hidden' });
  });

  it('reports a discovery count and job ids', () => {
    expect(describeTaskResult({ found: 2, job_ids: ['a', 'b'] }, 'succeeded')).toEqual({
      kind: 'discovery',
      found: 2,
      jobIds: ['a', 'b'],
    });
  });

  it('reports the explicit empty discovery state', () => {
    expect(describeTaskResult({ found: 0, job_ids: [] }, 'succeeded')).toEqual({
      kind: 'discovery_empty',
    });
  });

  it('ignores non-string job ids', () => {
    expect(describeTaskResult({ found: 1, job_ids: ['a', 2, null] }, 'succeeded')).toEqual({
      kind: 'discovery',
      found: 1,
      jobIds: ['a'],
    });
  });
});
