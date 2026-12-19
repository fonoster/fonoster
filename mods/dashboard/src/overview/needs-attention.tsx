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
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAllNumbers } from "~/agents/agents.service";
import { Dialpad } from "~/components/icons/material";
import { formatNumber } from "~/lib/format";
import { useWorkspace } from "~/lib/workspace";
import type { Range } from "./stats";

/** Unanswered numbers listed one by one; the rest are counted in a last row. */
const MAX_NUMBERS = 3;

/** The Calls page's period for each range. */
const PERIOD: Record<Range, string> = { today: "1", "7d": "7", "30d": "30" };

const COUNT = new Intl.NumberFormat("en-US");

function Row({
  icon,
  title,
  detail,
  action,
  to
}: {
  icon: ReactNode;
  title: string;
  detail?: string;
  action: string;
  to: string;
}) {
  return (
    <li className="border-t border-border first:border-t-0">
      <Link
        to={to}
        className="flex items-center gap-3 px-5 py-3.5 font-display text-sm outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
      >
        {icon}
        <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
          <span className="font-medium">{title}</span>
          {detail && <span className="text-muted-foreground">{detail}</span>}
        </span>
        <span className="shrink-0 text-[13px] text-muted-foreground">
          {action}
        </span>
      </Link>
    </li>
  );
}

/** What to look at first: failed calls and numbers nobody answers. Nothing when all is well. */
export function NeedsAttention({
  failedCalls,
  range
}: {
  failedCalls: number;
  range: Range;
}) {
  const base = `/w/${useWorkspace().ref}`;
  const numbers = useAllNumbers();
  const unanswered = (numbers.data ?? []).filter(
    (n) => !n.appRef && !n.agentAor
  );
  const more = unanswered.length - MAX_NUMBERS;
  if (!failedCalls && !unanswered.length) return null;

  const dialpad = <Dialpad className="size-5 shrink-0 text-muted-foreground" />;
  return (
    <section aria-label="Needs attention" className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">Needs attention</h2>
      <ul className="overflow-hidden rounded-xl border border-border bg-card">
        {failedCalls > 0 && (
          <Row
            icon={
              <TriangleAlert
                className="size-5 shrink-0 text-destructive"
                strokeWidth={1.5}
                aria-hidden
              />
            }
            title={`${COUNT.format(failedCalls)} failed ${failedCalls === 1 ? "call" : "calls"}`}
            // The Calls page's Failed filter includes them.
            detail="Busy and unanswered calls not counted"
            action="View calls"
            to={`${base}/calls?status=failed&period=${PERIOD[range]}`}
          />
        )}
        {unanswered.slice(0, MAX_NUMBERS).map((number) => (
          <Row
            key={number.ref}
            icon={dialpad}
            title={formatNumber(number.telUrl)}
            detail="No agent or app answers this number"
            action="Assign"
            to={`${base}/numbers`}
          />
        ))}
        {more > 0 && (
          <Row
            icon={dialpad}
            title={`${COUNT.format(more)} more ${more === 1 ? "number" : "numbers"}`}
            detail="No agent or app answers them"
            action="View numbers"
            to={`${base}/numbers`}
          />
        )}
      </ul>
    </section>
  );
}
