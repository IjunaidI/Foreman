import type { GateVerdict } from '../../shared/types';
import { STAMP_WORD } from './words';

export function GateStamp({ verdict }: { verdict: GateVerdict }) {
  return (
    <span
      className="foreman-stamp"
      data-verdict={verdict}
      data-testid={`stamp-${verdict}`}
    >
      {STAMP_WORD[verdict]}
    </span>
  );
}
