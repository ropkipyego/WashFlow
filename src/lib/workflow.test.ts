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

describe("operational edge cases", () => {
  it("returns zero for an empty service selection", () => {
    expect(calculateJobTotal([])).toBe(0);
  });
  it("supports multiple quantities across detailing add-ons", () => {
    expect(calculateJobTotal([
      {unit_price:500,quantity:1},
      {unit_price:150,quantity:2},
      {unit_price:1500,quantity:1}
    ])).toBe(2300);
  });
  it("includes positive stock adjustments and transfer receipts", () => {
    expect(calculateStockBalance([
      {movement_type:"opening",quantity:10},
      {movement_type:"adjustment",quantity:2},
      {movement_type:"transfer_in",quantity:4},
      {movement_type:"issue",quantity:3}
    ])).toBe(13);
  });
  it("does not count pending or failed payments as confirmed collections", () => {
    expect(summarizeReport({
      jobs:[{status:"closed",price:900},{status:"ready",price:700}],
      payments:[
        {status:"confirmed",amount:500},
        {status:"pending",amount:250},
        {status:"failed",amount:150}
      ],
      expenses:[{amount:100}]
    })).toEqual({
      closedJobValue:900,
      confirmedCollections:500,
      pendingPayments:250,
      operatingExpenses:100
    });
  });
});
