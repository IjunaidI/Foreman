import type { Chip } from '../../shared/types';

/** Short, typed labels. A chip labels; it does not also explain. */
function labelFor(chip: Chip): string {
  switch (chip.kind) {
    case 'requirements':
      return 'REQ';
    case 'impl-notes':
      return 'NOTES';
    case 'test-report':
      return 'TESTS';
    case 'gate':
      return chip.gate === 'design' ? 'GATE 1' : 'GATE 2';
    case 'retry':
      return `RETRY ${chip.attempt}/${chip.limit}`;
    case 'effort':
      return chip.effort.toUpperCase();
    case 'branch':
      return chip.branch;
    case 'no-branch':
      return 'NO BRANCH';
    case 'shipped':
      return chip.pushed ? 'SHIPPED' : 'SHIPPED · NOT PUSHED';
  }
}

export function ChipTag({ chip }: { chip: Chip }) {
  return <span className="foreman-chip" data-kind={chip.kind}>{labelFor(chip)}</span>;
}
