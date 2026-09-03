import type { GateVerdict } from '../../shared/types';

const WORDS: Record<GateVerdict, string> = {
  PASS: 'PASS',
  CONCERNS: 'CONCERNS',
  FAIL: 'FAIL',
  WAIVED: 'WAIVED',
  NOT_VERIFIED: 'NOT VERIFIED',
};

export function GateStamp({ verdict }: { verdict: GateVerdict }) {
  return (
    <span
      className="foreman-stamp"
      data-verdict={verdict}
      data-testid={`stamp-${verdict}`}
    >
      {WORDS[verdict]}
    </span>
  );
}
