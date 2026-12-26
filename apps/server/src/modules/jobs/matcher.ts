import type { Job, JobMatchResult, Profile } from '@vanguard/contracts';

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(haystack: string, term: string): boolean {
  const cleaned = term.trim().toLowerCase();
  if (!cleaned) return false;
  // Use non-alphanumeric boundaries so short tokens like "go" or "c#" do not false-match inside words.
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegex(cleaned)}([^a-z0-9]|$)`, 'i');
  return pattern.test(haystack);
}

/**
 * Deterministic, explainable rule-based matching between a Job and a Profile.
 * Never invents probabilities or missing qualifications.
 */
export function matchJobToProfile(
  job: Pick<Job, 'title' | 'company' | 'location' | 'work_mode' | 'description'>,
  profile: Pick<Profile, 'skills' | 'target_role' | 'location'>,
): JobMatchResult {
  const searchable = `${job.title}\n${job.description ?? ''}`.toLowerCase();
  const evidence: string[] = [];

  const uniqueSkills = [...new Set(profile.skills.map((s) => s.trim()).filter(Boolean))];
  const matched_skills: string[] = [];
  const missing_skills: string[] = [];

  for (const skill of uniqueSkills) {
    if (containsTerm(searchable, skill)) {
      matched_skills.push(skill);
    } else {
      missing_skills.push(skill);
    }
  }

  if (uniqueSkills.length === 0) {
    evidence.push('No skills configured in your profile yet.');
  } else if (!job.description) {
    evidence.push(
      `Job description is empty; matched ${matched_skills.length} of ${uniqueSkills.length} profile skills against the title only.`,
    );
  } else {
    evidence.push(
      `${matched_skills.length} of ${uniqueSkills.length} profile skills found in job title/description.`,
    );
  }

  let role_match: JobMatchResult['role_match'] = 'unknown';
  if (profile.target_role?.trim()) {
    const roleTokens = profile.target_role
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    const titleLower = job.title.toLowerCase();
    const matchedRoleTokens = roleTokens.filter((token) => containsTerm(titleLower, token));
    if (roleTokens.length > 0 && matchedRoleTokens.length > 0) {
      role_match = 'matched';
      evidence.push(
        `Target role keywords matched in title: ${matchedRoleTokens.join(', ')}.`,
      );
    } else {
      role_match = 'unmatched';
      evidence.push(`Target role "${profile.target_role.trim()}" did not match the job title.`);
    }
  }

  let location_match: JobMatchResult['location_match'] = 'unknown';
  if (job.work_mode === 'remote' || job.location?.toLowerCase().includes('remote')) {
    location_match = 'remote';
    evidence.push('Job is marked as remote.');
  } else if (profile.location?.trim() && job.location?.trim()) {
    const profileTokens = profile.location
      .toLowerCase()
      .split(/[,\s]+/)
      .filter((t) => t.length >= 2);
    const jobLocLower = job.location.toLowerCase();
    const hit = profileTokens.some((token) => containsTerm(jobLocLower, token));
    location_match = hit ? 'matched' : 'unmatched';
    evidence.push(
      hit
        ? `Job location (${job.location}) overlaps with your profile location (${profile.location}).`
        : `Job location (${job.location}) differs from your profile location (${profile.location}).`,
    );
  }

  return {
    matched_skills,
    missing_skills,
    role_match,
    location_match,
    evidence,
  };
}
