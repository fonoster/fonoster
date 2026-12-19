/**
 * Copyright (C) 2025 by Fonoster Inc (https://fonoster.com)
 * http://github.com/fonoster/fonoster
 *
 * This file is part of Fonoster
 *
 * Licensed under the MIT License (the "License");
 * you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 *
 *    https://opensource.org/licenses/MIT
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { CreateAgentDialog } from "~/agents/create-agent-dialog";
import { Panel } from "~/agents/parts";
import { PageHeader } from "~/app/shell/page";
import { Alert } from "~/components/ui/alert";
import { Skeleton } from "~/components/ui/skeleton";
import { formatDuration } from "~/calls/format";
import { errorMessage } from "~/lib/errors";
import { cn } from "~/lib/utils";
import { useWorkspace } from "~/lib/workspace";
import { NeedsAttention } from "./needs-attention";
import { MAX_CALLS, useRangeCalls, useSetup } from "./overview.service";
import { QuickLinks } from "./quick-links";
import { SetupChecklist } from "./setup-checklist";
import { RANGES, callStats, type Bucket, type Range } from "./stats";

const RANGE_TITLE: Record<Range, string> = {
  today: "today",
  "7d": "last 7 days",
  "30d": "last 30 days"
};

const COUNT = new Intl.NumberFormat("en-US");

function useRange(): [Range, (range: Range) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get("range");
  const range = RANGES.some((r) => r.value === value)
    ? (value as Range)
    : "30d";
  return [
    range,
    (next) =>
      setParams(next === "30d" ? {} : { range: next }, { replace: true })
  ];
}

function RangePicker({
  value,
  onChange
}: {
  value: Range;
  onChange: (range: Range) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Range"
      className="inline-flex items-center gap-1"
    >
      {RANGES.map((range) => (
        <button
          key={range.value}
          type="button"
          role="radio"
          aria-checked={value === range.value}
          onClick={() => onChange(range.value)}
          className={cn(
            "cursor-pointer rounded-[6px] px-3 py-1.5 font-display text-[13px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === range.value && "bg-sidebar-accent text-foreground"
          )}
        >
          {range.label}
        </button>
      ))}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-5 py-4">
      <dt className="font-display text-[13px] text-muted-foreground">
        {label}
      </dt>
      <dd className="text-[28px] font-medium leading-tight tracking-tight">
        {value}
      </dd>
    </div>
  );
}

const INBOUND = "bg-foreground/80";
const OUTBOUND = "bg-muted-foreground/45";
/** The last bar, today or the current hour, is green. */
const CURRENT_INBOUND = "bg-link-green-icon";
const CURRENT_OUTBOUND = "bg-link-green-icon/45";

function VolumeLegend() {
  return (
    <div
      className="flex gap-4 font-display text-xs text-muted-foreground"
      aria-hidden
    >
      <span className="flex items-center gap-1.5">
        <span className={cn("size-2 rounded-[2px]", INBOUND)} /> Inbound
      </span>
      <span className="flex items-center gap-1.5">
        <span className={cn("size-2 rounded-[2px]", OUTBOUND)} /> Outbound
      </span>
    </div>
  );
}

function VolumeChart({ volume }: { volume: Bucket[] }) {
  const peak = Math.max(1, ...volume.map((b) => b.inbound + b.outbound));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-44 items-end gap-[2px]" aria-hidden>
        {volume.map((bucket, index) => {
          const total = bucket.inbound + bucket.outbound;
          const current = index === volume.length - 1;
          return (
            <div
              key={bucket.label}
              title={`${bucket.label}: ${bucket.inbound} inbound, ${bucket.outbound} outbound`}
              className="group flex h-full min-w-0 flex-1 flex-col justify-end gap-[2px] rounded-t-[4px] hover:bg-muted/60"
            >
              {bucket.outbound > 0 && (
                <div
                  className={cn(
                    "rounded-t-[4px]",
                    current ? CURRENT_OUTBOUND : OUTBOUND
                  )}
                  style={{ height: `${(bucket.outbound / peak) * 100}%` }}
                />
              )}
              {bucket.inbound > 0 && (
                <div
                  className={cn(
                    bucket.outbound === 0 && "rounded-t-[4px]",
                    current ? CURRENT_INBOUND : INBOUND
                  )}
                  style={{ height: `${(bucket.inbound / peak) * 100}%` }}
                />
              )}
              {total === 0 && <div className="h-px bg-border" />}
            </div>
          );
        })}
      </div>
      <div
        className="flex justify-between font-display text-xs text-muted-foreground"
        aria-hidden
      >
        <span>{volume[0]?.label}</span>
        <span>{volume[volume.length - 1]?.label}</span>
      </div>
      {/* sr-only on a wrapper: a table ignores height: 1px and would stretch the page. */}
      <div className="sr-only">
        <table>
          <caption>Calls per period</caption>
          <thead>
            <tr>
              <th scope="col">Period</th>
              <th scope="col">Inbound</th>
              <th scope="col">Outbound</th>
            </tr>
          </thead>
          <tbody>
            {volume.map((bucket) => (
              <tr key={bucket.label}>
                <th scope="row">{bucket.label}</th>
                <td>{bucket.inbound}</td>
                <td>{bucket.outbound}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function OverviewScreen() {
  const workspace = useWorkspace();
  const [range, setRange] = useRange();
  const [creating, setCreating] = useState(false);
  const query = useRangeCalls(range);
  const setup = useSetup();

  const calls = query.data?.items ?? [];
  const stats = callStats(calls, range);
  const plus = query.data?.capped ? "+" : "";
  // No calls in the range: show the steps to a first call instead of empty charts.
  const noCalls = !query.isPending && !query.error && stats.calls === 0;
  const settingUp =
    noCalls &&
    Boolean(
      setup.data &&
      !(setup.data.hasApp && setup.data.hasTrunk && setup.data.hasRoutedNumber)
    );

  return (
    <>
      {settingUp ? (
        <PageHeader
          title={`Welcome to ${workspace.name}`}
          description="Four steps to your first call. Metrics show up here once calls start flowing."
        />
      ) : (
        <PageHeader
          title="Overview"
          description={`Calls in ${workspace.name}, ${RANGE_TITLE[range]}.`}
          actions={<RangePicker value={range} onChange={setRange} />}
        />
      )}
      <div className="flex flex-col gap-7 px-4 pb-8 sm:px-8">
        {query.error ? (
          <Alert variant="error">
            {errorMessage(query.error)}{" "}
            <button
              type="button"
              className="cursor-pointer underline"
              onClick={() => void query.refetch()}
            >
              Try again
            </button>
          </Alert>
        ) : query.isPending ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-[88px] rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-72 rounded-xl" />
          </>
        ) : noCalls ? (
          <SetupChecklist
            setup={setup.data}
            loading={setup.isPending}
            onCreateAgent={() => setCreating(true)}
          />
        ) : (
          <>
            <dl
              aria-label="Totals"
              className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
            >
              <Stat label="Calls" value={COUNT.format(stats.calls) + plus} />
              <Stat
                label="Minutes"
                value={COUNT.format(stats.minutes) + plus}
              />
              <Stat
                label="Completed"
                value={
                  stats.answerRate === undefined
                    ? "—"
                    : `${Math.round(stats.answerRate * 100)}%`
                }
              />
              <Stat
                label="Avg call length"
                value={formatDuration(stats.averageDuration)}
              />
            </dl>
            {query.data?.capped && (
              <p className="font-display text-xs text-muted-foreground">
                Totals and charts cover the latest {COUNT.format(MAX_CALLS)}{" "}
                calls in this range.
              </p>
            )}
            <QuickLinks onCreateAgent={() => setCreating(true)} />
            <NeedsAttention failedCalls={stats.failed} range={range} />
            <Panel title="Call volume" action={<VolumeLegend />}>
              <VolumeChart volume={stats.volume} />
            </Panel>
          </>
        )}
      </div>
      <CreateAgentDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}
