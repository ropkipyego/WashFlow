import { describe, expect, it } from "vitest";
import { calculateJobTotal, calculateStockBalance, summarizeReport } from "./workflow";

describe("WashFlow operational calculations", () => {
  it("calculates multi-service POS totals and quantities", () => {
    expect(calculateJobTotal([{unit_price:300,quantity:1},{unit_price:250,quantity:2}])).toBe(800);
  });
  it("rounds totals to two decimal places", () => {
    expect(calculateJobTotal([{unit_price:10.125,quantity:1}])).toBe(10.13);
  });
  it("calculates inventory from openings, purchases and issues", () => {
    expect(calculateStockBalance([
      {movement_type:"opening",quantity:20},
      {movement_type:"purchase",quantity:15},
      {movement_type:"issue",quantity:7},
      {movement_type:"transfer_out",quantity:3},
      {movement_type:"transfer_in",quantity:2}
    ])).toBe(27);
  });
  it("does not treat unknown movement types as stock increases", () => {
    expect(calculateStockBalance([{movement_type:"unknown",quantity:99}])).toBe(0);
  });
  it("keeps sales, confirmed collections, pending payments and expenses separate", () => {
    expect(summarizeReport({
      jobs:[{status:"closed",price:1000},{status:"washing",price:500}],
      payments:[{status:"confirmed",amount:700},{status:"pending",amount:300}],
      expenses:[{amount:200}]
    })).toEqual({closedJobValue:1000,confirmedCollections:700,pendingPayments:300,operatingExpenses:200});
  });
});
