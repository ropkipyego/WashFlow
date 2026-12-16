export type PricedLine = { unit_price: number; quantity: number };
export type StockMovement = { movement_type: string; quantity: number };

export function calculateJobTotal(lines: PricedLine[]): number {
  return Math.round(lines.reduce((sum, line) => sum + Number(line.unit_price || 0) * Number(line.quantity || 0), 0) * 100) / 100;
}

export function calculateStockBalance(movements: StockMovement[]): number {
  return movements.reduce((balance, movement) => {
    const quantity = Number(movement.quantity || 0);
    if (movement.movement_type === "issue" || movement.movement_type === "transfer_out") return balance - quantity;
    if (movement.movement_type === "purchase" || movement.movement_type === "opening" || movement.movement_type === "transfer_in" || movement.movement_type === "adjustment") return balance + quantity;
    return balance;
  }, 0);
}

export function summarizeReport(input: {
  jobs: { status: string; price: number }[];
  payments: { status: string; amount: number }[];
  expenses: { amount: number }[];
}) {
  return {
    closedJobValue: input.jobs.filter(job => job.status === "closed").reduce((sum, job) => sum + Number(job.price || 0), 0),
    confirmedCollections: input.payments.filter(payment => payment.status === "confirmed").reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    pendingPayments: input.payments.filter(payment => payment.status === "pending").reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
    operatingExpenses: input.expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0),
  };
}
