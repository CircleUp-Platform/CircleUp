import { formatApiAmountAsRupees } from '../../features/expenses/utils/money';

/**
 * Single shared currency formatter for CircleUp (INR / ₹).
 * Reuses the Expenses module's exact BigInt Indian-grouping formatter.
 */
export function formatCurrency(value: string | number): string {
  return formatApiAmountAsRupees(value);
}

/**
 * Formats a signed net balance into a human-readable INR status label.
 */
export function formatBalanceLabel(
  value: number,
  options?: { settledLabel?: string; owedLabel?: string; oweLabel?: string },
): string {
  const settled = options?.settledLabel ?? 'Settled up';
  const owed = options?.owedLabel ?? 'Owed';
  const owe = options?.oweLabel ?? 'You owe';
  if (!Number.isFinite(value) || Math.abs(value) < 0.005) {
    return settled;
  }
  const formatted = formatCurrency(Math.abs(value));
  return value > 0 ? `${owed} ${formatted}` : `${owe} ${formatted}`;
}
