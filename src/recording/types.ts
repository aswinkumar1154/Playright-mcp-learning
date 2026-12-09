import { z } from "zod";
import { LocatorSchema } from "../specification/schema.js";

const fingerprint = z
  .object({
    tag: z.string().max(40),
    role: z.string().max(40).optional(),
    name: z.string().max(200).optional(),
    testId: z.string().max(120).optional(),
    label: z.string().max(200).optional(),
    placeholder: z.string().max(200).optional(),
    type: z.string().max(40).optional(),
    container: z.string().max(120).optional(),
    text: z.string().max(200).optional()
  })
  .strip();

/** Untrusted event from the in-page recorder. Oversized or malformed events are dropped. */
export const RawRecorderEventSchema = z.object({
  kind: z.enum(["click", "fill", "select", "check", "assert", "unsupported"]),
  url: z.string().max(2000),
  ts: z.number(),
  value: z.string().max(500).optional(),
  sensitive: z.boolean().optional(),
  checked: z.boolean().optional(),
  assertion: z.enum(["visible", "textEquals", "valueEquals"]).optional(),
  expected: z.string().max(500).optional(),
  detail: z.string().max(500).optional(),
  candidates: z.array(z.unknown()).max(8).default([]),
  element: fingerprint.optional()
});

export const RecordedEventSchema = z.object({
  seq: z.number().int(),
  kind: z.enum(["navigate", "click", "fill", "select", "check", "assert", "unsupported"]),
  url: z.string().max(2000),
  ts: z.number(),
  value: z.string().max(500).optional(),
  sensitive: z.boolean().optional(),
  checked: z.boolean().optional(),
  assertion: z.enum(["visible", "textEquals", "valueEquals"]).optional(),
  expected: z.string().max(500).optional(),
  detail: z.string().max(500).optional(),
  candidates: z.array(LocatorSchema).max(8).default([]),
  element: fingerprint.optional(),
  /** Navigations caused by a preceding click are observations, not user actions. */
  observed: z.boolean().optional()
});
export type RecordedEvent = z.infer<typeof RecordedEventSchema>;

/** Editable timeline item submitted by the reviewer for conversion. */
export const TimelineItemSchema = z.strictObject({
  include: z.boolean(),
  kind: z.enum(["navigate", "click", "fill", "select", "check", "assert", "unsupported"]),
  url: z.string().max(2000),
  locator: LocatorSchema.optional(),
  value: z.string().max(500).optional(),
  sensitive: z.boolean().optional(),
  checked: z.boolean().optional(),
  assertion: z.enum(["visible", "hidden", "textEquals", "textContains", "valueEquals", "enabled", "disabled"]).optional(),
  expected: z.string().max(500).optional(),
  note: z.string().max(300).optional(),
  element: fingerprint.optional()
});
export type TimelineItem = z.infer<typeof TimelineItemSchema>;

export const ConvertRequestSchema = z.strictObject({
  name: z.string().trim().min(3).max(200),
  objective: z.string().trim().min(5).max(2000),
  expectedOutcomes: z.array(z.string().trim().min(3).max(300)).min(1).max(30),
  priority: z.enum(["critical", "high", "medium", "low"]).default("medium"),
  category: z.enum(["positive", "negative", "boundary", "regression", "smoke"]).default("positive"),
  timeline: z.array(TimelineItemSchema).min(1).max(300)
});
export type ConvertRequest = z.infer<typeof ConvertRequestSchema>;
