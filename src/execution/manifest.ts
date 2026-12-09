import path from "node:path";
import { z } from "zod";

export const RunOptionsSchema = z.strictObject({
  keepTestData: z.boolean().default(false),
  video: z.boolean().default(false),
  faultInjection: z.enum(["none", "locator-drift"]).default("none"),
  workers: z.number().int().min(1).max(4).default(2)
});
export type RunOptions = z.infer<typeof RunOptionsSchema>;

export const ManifestSchema = z.strictObject({
  runId: z.string().regex(/^run-[\w-]{6,60}$/),
  createdAt: z.string(),
  allowedHosts: z.array(z.string()).min(1),
  options: RunOptionsSchema,
  targets: z.record(
    z.string(),
    z.strictObject({ id: z.string(), baseUrl: z.string(), apiBaseUrl: z.string(), allowStateChange: z.boolean() })
  ),
  entries: z
    .array(
      z.strictObject({
        spec: z.unknown(),
        parameterSets: z.array(z.record(z.string(), z.unknown())).min(1).max(50)
      })
    )
    .min(1)
    .max(200)
});
export type RunManifest = z.infer<typeof ManifestSchema>;

export function runsRoot(artifactsRoot: string): string {
  return path.join(artifactsRoot, "runs");
}

export function testTagFor(runId: string, specIndex: number, paramIndex: number, retry: number): string {
  return `${runId}-s${specIndex}p${paramIndex}r${retry}`;
}

export function resultFileName(specIndex: number, paramIndex: number, retry: number): string {
  return `s${specIndex}-p${paramIndex}-r${retry}.json`;
}
