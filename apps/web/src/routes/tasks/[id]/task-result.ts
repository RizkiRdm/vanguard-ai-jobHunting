/**
 * Decides what the task detail page shows above the raw JSON block.
 * Pure so the legacy null-result and empty-discovery branches are unit-testable
 * without a Svelte component-test harness.
 */

const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'cancelled']);

export type TaskResultSummary =
  | { kind: 'hidden' }
  | { kind: 'no_result' }
  | { kind: 'discovery_empty' }
  | { kind: 'discovery'; found: number; jobIds: string[] };

export function describeTaskResult(
  result: Record<string, unknown> | null,
  status: string,
): TaskResultSummary {
  if (result === null) {
    return TERMINAL_STATUSES.has(status) ? { kind: 'no_result' } : { kind: 'hidden' };
  }

  const found = result.found;
  if (typeof found === 'number') {
    const jobIds = Array.isArray(result.job_ids)
      ? result.job_ids.filter((id): id is string => typeof id === 'string')
      : [];
    return found === 0 ? { kind: 'discovery_empty' } : { kind: 'discovery', found, jobIds };
  }

  return { kind: 'hidden' };
}
